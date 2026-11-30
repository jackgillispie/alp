import { handle } from 'hono/aws-lambda';
import { appFromEnv } from './config.ts';

// Built once per execution environment and reused across invocations.
export const handler = handle(appFromEnv());
