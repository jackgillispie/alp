// Bundles the Lambda handler into a single ESM file. The AWS SDK v3 is provided by the Node.js
// Lambda runtime, so it is left external to keep the artifact small and cold starts fast.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/lambda.ts'],
  outfile: 'dist/lambda/index.mjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  minify: true,
  sourcemap: 'linked',
  external: ['@aws-sdk/*'],
  // Some dependencies still use require(); give the ESM bundle a require shim.
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
  logLevel: 'info',
});
