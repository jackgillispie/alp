// Copies the tesseract.js worker, WebAssembly cores and English model into public/ocr so they are
// served from our own origin (no CDN, CSP-friendly, cacheable offline). Runs before build/serve.
import { cpSync, mkdirSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'ocr');
const pkgDir = (name) => dirname(require.resolve(`${name}/package.json`));

mkdirSync(join(out, 'core'), { recursive: true });
mkdirSync(join(out, 'lang'), { recursive: true });

cpSync(join(pkgDir('tesseract.js'), 'dist', 'worker.min.js'), join(out, 'worker.min.js'));

// Only the LSTM builds are needed (OEM.LSTM_ONLY); tesseract.js picks SIMD variants at runtime.
const core = pkgDir('tesseract.js-core');
for (const f of readdirSync(core).filter((f) => /^tesseract-core.*-lstm\.wasm(\.js)?$/.test(f))) {
  cpSync(join(core, f), join(out, 'core', f));
}

cpSync(
  join(pkgDir('@tesseract.js-data/eng'), '4.0.0_best_int', 'eng.traineddata.gz'),
  join(out, 'lang', 'eng.traineddata.gz'),
);
console.log(`OCR assets copied to ${out}`);
