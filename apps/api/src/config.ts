import { regulatoryIndex } from '@alp/domain/regulatory-data';
import { createApp } from './app.ts';
import { DynamoCache, MemoryCache, TieredCache, type Cache } from './cache/cache.ts';
import { PubChemClient } from './pubchem/client.ts';

/** Build the app from environment variables. Shared by the Lambda handler and the local server. */
export function appFromEnv(env: NodeJS.ProcessEnv = process.env) {
  const log = (e: Record<string, unknown>) => console.log(JSON.stringify(e));
  const memory = new MemoryCache(1000);
  const cache: Cache = env.CACHE_TABLE
    ? new TieredCache(memory, new DynamoCache(env.CACHE_TABLE), (err) =>
        log({ level: 'warn', msg: 'cache_error', error: (err as Error).message }),
      )
    : memory;

  return createApp({
    pubchem: new PubChemClient({ cache }),
    regulatory: regulatoryIndex(),
    allowedOrigins: (env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    basePath: env.BASE_PATH ?? '/api',
    log,
  });
}
