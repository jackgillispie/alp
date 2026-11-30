import {
  assessChemical,
  buildTestPlan,
  evaluateLabPack,
  evaluateLoad,
  extractLabelCandidates,
  interpretResults,
  parseQuery,
  type RegulatoryIndex,
} from '@alp/domain';
import { zValidator } from '@hono/zod-validator';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { requestId } from 'hono/request-id';
import { secureHeaders } from 'hono/secure-headers';
import type { ZodType } from 'zod';
import { UpstreamError, type PubChemClient } from './pubchem/client.ts';
import * as s from './schemas.ts';

export interface AppDeps {
  pubchem: PubChemClient;
  regulatory: RegulatoryIndex;
  /** Allowed browser origins; empty disables CORS (same-origin deployments). */
  allowedOrigins: string[];
  /** Path prefix, e.g. `/api` when served behind CloudFront on the web app's origin. */
  basePath?: string;
  log?: (entry: Record<string, unknown>) => void;
}

type Target = 'json' | 'query' | 'param';

/** zValidator with a consistent 400 body that never echoes the raw input back. */
const valid = <T extends ZodType>(target: Target, schema: T) =>
  zValidator(target, schema, (result, c) => {
    if (!result.success) {
      return c.json(
        {
          error: 'invalid_request',
          issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
        400,
      );
    }
    return undefined;
  });

export function createApp(deps: AppDeps) {
  const { pubchem, regulatory } = deps;
  const log = deps.log ?? ((e) => console.log(JSON.stringify(e)));
  const app = deps.basePath ? new Hono().basePath(deps.basePath) : new Hono();

  app.use('*', requestId());
  app.use('*', secureHeaders());
  if (deps.allowedOrigins.length) {
    app.use(
      '*',
      cors({
        origin: deps.allowedOrigins,
        allowMethods: ['GET', 'POST'],
        allowHeaders: ['Authorization', 'Content-Type'],
        maxAge: 600,
      }),
    );
  }
  app.use('*', bodyLimit({ maxSize: 64 * 1024 }));
  app.use('*', async (c, next) => {
    const started = Date.now();
    await next();
    // Log the route pattern, not the URL: query strings may contain whatever the user typed.
    log({
      level: 'info',
      msg: 'request',
      requestId: c.get('requestId'),
      method: c.req.method,
      route: c.req.routePath,
      status: c.res.status,
      ms: Date.now() - started,
    });
  });

  app.get('/health', (c) => c.json({ status: 'ok' }));

  app.get('/v1/regulatory/sources', (c) => {
    const d = regulatory.data;
    return c.json(
      [d.listed, d.toxicity, d.hmt, d.reportableQuantities, d.marinePollutants].map(
        (x) => x.source,
      ),
    );
  });

  /**
   * Resolve whatever the chemist typed or scanned: chemical name, CAS, UN/NA number, RCRA waste
   * code or PubChem CID. Returns compound candidates plus any direct regulatory matches.
   */
  app.get('/v1/identify', valid('query', s.identifyQuery), async (c) => {
    const { q } = c.req.valid('query');
    const query = parseQuery(q);
    let cids: number[] = [];
    let hmt = [] as ReturnType<RegulatoryIndex['hmtByIdNumber']>;
    let listed = regulatory.listedWaste(query.value);

    switch (query.kind) {
      case 'cid':
        cids = [Number(query.value)];
        break;
      case 'un':
      case 'na':
        hmt = regulatory.hmtByIdNumber(query.value);
        break;
      case 'rcra':
        if (listed?.cas) cids = await pubchem.resolveName(listed.cas, 1);
        break;
      case 'cas':
        if (query.valid) cids = await pubchem.resolveName(query.value);
        break;
      case 'name':
        cids = await pubchem.resolveName(query.value);
        hmt = regulatory.searchHmt(query.value, 10);
        listed = undefined;
        break;
    }
    const candidates = await pubchem.summaries(cids);
    return c.json({ query, candidates, hmt, ...(listed && { listed }) });
  });

  app.get('/v1/autocomplete', valid('query', s.autocompleteQuery), async (c) => {
    return c.json(await pubchem.autocomplete(c.req.valid('query').q));
  });

  app.get('/v1/chemicals/:cid', valid('param', s.cidParam), async (c) => {
    const profile = await pubchem.profile(c.req.valid('param').cid);
    if (!profile) throw new HTTPException(404, { message: 'Compound not found' });
    c.header('Cache-Control', 'private, max-age=3600');
    return c.json(assessChemical(profile, regulatory));
  });

  app.get('/v1/dot/hmt', valid('query', s.hmtQuery), (c) => {
    const { id, q } = c.req.valid('query');
    return c.json(id ? regulatory.hmtByIdNumber(id) : regulatory.searchHmt(q!, 25));
  });

  app.post('/v1/label/candidates', valid('json', s.labelText), (c) => {
    return c.json(extractLabelCandidates(c.req.valid('json').text));
  });

  app.post('/v1/field-tests/plan', valid('json', s.observations), (c) =>
    c.json(buildTestPlan(c.req.valid('json'))),
  );
  app.post('/v1/field-tests/interpret', valid('json', s.fieldResults), (c) =>
    c.json(interpretResults(c.req.valid('json'))),
  );
  app.post('/v1/packing/segregation', valid('json', s.segregationRequest), (c) =>
    c.json(evaluateLoad(c.req.valid('json').items)),
  );
  app.post('/v1/packing/lab-pack', valid('json', s.labPackRequest), (c) =>
    c.json(evaluateLabPack(c.req.valid('json'))),
  );

  app.notFound((c) => c.json({ error: 'not_found' }, 404));

  app.onError((err, c: Context) => {
    if (err instanceof HTTPException) {
      if (err.status === 413) return c.json({ error: 'payload_too_large' }, 413);
      return c.json({ error: err.message || 'error' }, err.status);
    }
    if (err instanceof UpstreamError) {
      log({
        level: 'warn',
        msg: 'upstream_error',
        requestId: c.get('requestId'),
        error: err.message,
        status: err.status,
      });
      return c.json(
        {
          error: 'upstream_unavailable',
          message: 'The chemical database is temporarily unavailable. Try again shortly.',
        },
        503,
      );
    }
    log({
      level: 'error',
      msg: 'unhandled_error',
      requestId: c.get('requestId'),
      error: err.message,
      stack: err.stack,
    });
    return c.json({ error: 'internal_error', requestId: c.get('requestId') }, 500);
  });

  return app;
}
