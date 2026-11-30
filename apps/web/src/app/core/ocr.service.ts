import { Injectable, signal } from '@angular/core';
import type { Worker as TesseractWorker } from 'tesseract.js';

export interface OcrProgress {
  status: string;
  /** 0–1 */
  progress: number;
}

/**
 * On-device OCR for container labels using tesseract.js (WebAssembly). The engine, worker and
 * English model are self-hosted under /ocr (copied at build time), so photos never leave the
 * device, no third-party CDN is contacted, and the strict CSP stays intact. The ~3 MB model is
 * downloaded on first use only and then cached by the service worker for offline use.
 */
@Injectable({ providedIn: 'root' })
export class OcrService {
  readonly progress = signal<OcrProgress | null>(null);
  private worker: Promise<TesseractWorker> | null = null;

  private getWorker(): Promise<TesseractWorker> {
    this.worker ??= import('tesseract.js').then(({ createWorker, OEM }) =>
      createWorker('eng', OEM.LSTM_ONLY, {
        workerPath: '/ocr/worker.min.js',
        corePath: '/ocr/core',
        langPath: '/ocr/lang',
        gzip: true,
        workerBlobURL: false,
        logger: (m: { status: string; progress: number }) =>
          this.progress.set({ status: m.status, progress: m.progress }),
      }),
    );
    return this.worker;
  }

  async recognize(image: Blob): Promise<string> {
    const worker = await this.getWorker();
    try {
      const { data } = await worker.recognize(await downscale(image));
      return data.text;
    } finally {
      this.progress.set(null);
    }
  }
}

/**
 * Phone photos are often 12+ MP; OCR is faster and no less accurate on labels at ~2000 px.
 * Falls back to the original image where canvas APIs are unavailable.
 */
async function downscale(image: Blob, maxSide = 2000): Promise<Blob> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined')
    return image;
  const bitmap = await createImageBitmap(image);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  if (scale === 1) return image;
  const canvas = new OffscreenCanvas(
    Math.round(bitmap.width * scale),
    Math.round(bitmap.height * scale),
  );
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.convertToBlob({ type: 'image/png' });
}
