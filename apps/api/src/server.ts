// Local development server: `npm run dev:api` from the repo root.
import { serve } from '@hono/node-server';
import { appFromEnv } from './config.ts';

const port = Number(process.env.PORT ?? 3000);
const app = appFromEnv({ ALLOWED_ORIGINS: 'http://localhost:4300', ...process.env });

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`API listening on http://localhost:${info.port}`);
});
