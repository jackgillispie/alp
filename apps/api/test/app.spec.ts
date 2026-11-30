import { regulatoryIndex } from '@alp/domain/regulatory-data';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { appFromEnv } from '../src/config.ts';
import { MemoryCache } from '../src/cache/cache.ts';
import { PubChemClient, Throttle } from '../src/pubchem/client.ts';
import { fakePubChemFetch } from './fake-pubchem.ts';

const noWait = new Throttle(0);
let calls: string[];
let logs: Record<string, unknown>[];
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  calls = [];
  logs = [];
  app = createApp({
    pubchem: new PubChemClient({
      cache: new MemoryCache(),
      fetch: fakePubChemFetch(calls),
      throttle: noWait,
    }),
    regulatory: regulatoryIndex(),
    allowedOrigins: ['https://app.example.com'],
    log: (e) => logs.push(e),
  });
});

const get = (path: string, headers: Record<string, string> = {}) =>
  app.request(path, { headers }) as Promise<JsonResponse>;
const post = (path: string, body: unknown) =>
  app.request(path, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  }) as Promise<JsonResponse>;

// Response bodies are asserted structurally; typing every endpoint's shape here adds nothing.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type JsonResponse = Omit<Response, 'json'> & { json(): Promise<any> };

describe('API', () => {
  it('health check with security headers', async () => {
    const res = await get('/health');
    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('strict-transport-security')).toBeTruthy();
  });

  it('CORS only for configured origins', async () => {
    const ok = await get('/health', { origin: 'https://app.example.com' });
    expect(ok.headers.get('access-control-allow-origin')).toBe('https://app.example.com');
    const other = await get('/health', { origin: 'https://evil.example' });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('identifies by name, CAS, UN number, RCRA code and CID', async () => {
    const byName = await (await get('/v1/identify?q=Acetone')).json();
    expect(byName.query.kind).toBe('name');
    expect(byName.candidates).toEqual([{ cid: 180, name: 'Acetone', formula: 'C3H6O' }]);
    expect(byName.hmt[0].properShippingName).toBe('Acetone');

    const byCas = await (await get('/v1/identify?q=67-64-1')).json();
    expect(byCas.candidates[0].cid).toBe(180);

    const badCas = await (await get('/v1/identify?q=67-64-2')).json();
    expect(badCas.query.valid).toBe(false);
    expect(badCas.candidates).toEqual([]);

    const byUn = await (await get('/v1/identify?q=UN1090')).json();
    expect(byUn.hmt[0].id).toBe('UN1090');
    expect(byUn.candidates).toEqual([]);

    const byCode = await (await get('/v1/identify?q=U002')).json();
    expect(byCode.listed.names).toContain('Acetone');
    expect(byCode.candidates[0].cid).toBe(180);

    const byCid = await (await get('/v1/identify?q=CID%20180')).json();
    expect(byCid.candidates[0].name).toBe('Acetone');
  });

  it('assesses a compound from PubChem data', async () => {
    const res = await get('/v1/chemicals/180');
    expect(res.status).toBe(200);
    const a = await res.json();
    expect(a.profile).toMatchObject({
      cid: 180,
      name: 'Acetone',
      cas: ['67-64-1'],
      unNumbers: ['UN1090'],
      signalWord: 'Danger',
    });
    expect(a.profile.pictograms).toEqual(expect.arrayContaining(['Flammable']));
    expect(a.profile.flashPointC).toBeLessThan(-15);
    expect(a.profile.boilingPointC).toBeCloseTo(56, 0);
    expect(a.rcra.listed[0].waste.code).toBe('U002');
    expect(a.dot.descriptions[0].entry.id).toBe('UN1090');
    expect(a.dot.flammableLiquid).toMatchObject({ hazardClass: '3', packingGroup: 'II' });
  });

  it('caches PubChem responses', async () => {
    await get('/v1/chemicals/180');
    const first = calls.length;
    await get('/v1/chemicals/180');
    expect(calls.length).toBe(first);
  });

  it('404s for unknown compounds and routes', async () => {
    expect((await get('/v1/chemicals/999999')).status).toBe(404);
    expect((await get('/nope')).status).toBe(404);
  });

  it('validates input without echoing it', async () => {
    const res = await get('/v1/chemicals/abc');
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain('abc');
    expect((await get('/v1/identify')).status).toBe(400);
    expect((await get(`/v1/identify?q=${'x'.repeat(201)}`)).status).toBe(400);
    expect((await get('/v1/dot/hmt')).status).toBe(400);
  });

  it('rejects oversized bodies', async () => {
    const res = await post('/v1/label/candidates', { text: 'x'.repeat(70_000) });
    expect(res.status).toBe(413);
  });

  it('autocompletes and searches the HMT', async () => {
    expect(await (await get('/v1/autocomplete?q=acet')).json()).toEqual(['acetone', 'acetic acid']);
    expect(await (await get('/v1/autocomplete?q=ac')).json()).toEqual([]);
    expect((await (await get('/v1/dot/hmt?id=UN1830')).json())[0].properShippingName).toBe(
      'Sulfuric acid',
    );
    expect((await (await get('/v1/dot/hmt?q=sulfuric')).json()).length).toBeGreaterThan(1);
  });

  it('lists regulatory sources', async () => {
    const sources = await (await get('/v1/regulatory/sources')).json();
    expect(sources.map((s: { citation: string }) => s.citation)).toContain('49 CFR 172.101');
  });

  it('extracts label candidates', async () => {
    const res = await post('/v1/label/candidates', { text: 'ACETONE\nCAS 67-64-1\nUN1090' });
    expect(await res.json()).toMatchObject({ cas: ['67-64-1'], unNumbers: ['UN1090'] });
  });

  it('plans and interprets field tests', async () => {
    const plan = await (
      await post('/v1/field-tests/plan', {
        physicalState: 'liquid',
        conditions: ['crystals-at-closure'],
      })
    ).json();
    expect(plan.stop[0].id).toBe('shock-sensitive');
    const bad = await post('/v1/field-tests/plan', { conditions: ['on-fire'] });
    expect(bad.status).toBe(400);
    const interp = await (
      await post('/v1/field-tests/interpret', {
        physicalState: 'liquid',
        pH: 1,
        waterSolubility: 'soluble',
      })
    ).json();
    expect(interp.dotCandidates[0].id).toBe('UN3264');
  });

  it('checks segregation and lab packs', async () => {
    const load = await (
      await post('/v1/packing/segregation', {
        items: [
          { id: 'a', name: 'Charcoal', hazardClass: '4.2', physicalState: 'solid' },
          { id: 'b', name: 'Hydrochloric acid', hazardClass: '8', physicalState: 'liquid' },
        ],
      })
    ).json();
    expect(load.ok).toBe(false);

    const pack = await (
      await post('/v1/packing/lab-pack', {
        outer: '1H2',
        performanceLevel: 'II',
        absorbentSufficient: true,
        items: [
          {
            id: 'a',
            name: 'Acetone',
            hazardClass: '3',
            physicalState: 'liquid',
            inner: { material: 'glass', capacityL: 1 },
            reactiveGroups: ['flammable-organic'],
          },
        ],
      })
    ).json();
    expect(pack.ok).toBe(true);
    expect((await post('/v1/packing/lab-pack', { outer: '9Z', items: [] })).status).toBe(400);
  });

  it('logs the route pattern, not user input', async () => {
    await get('/v1/identify?q=secret-name');
    expect(JSON.stringify(logs)).not.toContain('secret-name');
    expect(logs.at(-1)).toMatchObject({ route: '/v1/identify', status: 200 });
  });
});

describe('API failure modes', () => {
  it('maps upstream failures to 503 and unexpected errors to 500', async () => {
    const failing = createApp({
      pubchem: new PubChemClient({
        cache: new MemoryCache(),
        fetch: (async () => new Response('busy', { status: 500 })) as typeof fetch,
        throttle: noWait,
      }),
      regulatory: regulatoryIndex(),
      allowedOrigins: [],
      log: () => {},
    });
    const res = await failing.request('/v1/identify?q=acetone');
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: 'upstream_unavailable' });

    const broken = createApp({
      pubchem: { resolveName: () => Promise.reject(new Error('boom')) } as unknown as PubChemClient,
      regulatory: regulatoryIndex(),
      allowedOrigins: [],
      log: () => {},
    });
    const err = await broken.request('/v1/identify?q=acetone');
    expect(err.status).toBe(500);
    expect(await err.text()).not.toContain('boom');
  });
});

describe('appFromEnv', () => {
  it('builds with a memory cache locally and a tiered cache when a table is configured', async () => {
    const local = appFromEnv({ ALLOWED_ORIGINS: 'http://localhost:4200, ', BASE_PATH: '' });
    expect((await local.request('/health')).status).toBe(200);
    const deployed = appFromEnv({ CACHE_TABLE: 'cache', AWS_REGION: 'us-east-1' });
    expect((await deployed.request('/api/health')).status).toBe(200);
    expect((await deployed.request('/health')).status).toBe(404);
  });
});
