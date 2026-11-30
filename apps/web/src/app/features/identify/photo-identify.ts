import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { extractLabelCandidates, type LabelCandidates } from '@alp/domain';
import { OcrService } from '../../core/ocr.service';

const MAX_BYTES = 25 * 1024 * 1024;

/**
 * Read a container label from a photo. OCR runs on the device; the chemist confirms which
 * extracted identifier to search, so OCR mistakes are never acted on silently.
 */
@Component({
  selector: 'alp-photo-identify',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card" aria-labelledby="photo-h">
      <h2 id="photo-h">Read a label</h2>
      <p class="hint">
        Photograph the label straight on, in good light, filling the frame. The photo stays on this
        device. Do not handle a container to photograph it if it shows any stop condition (bulging,
        crystals at the cap, leaking).
      </p>
      <div class="field">
        <label for="photo">Label photo</label>
        <input
          id="photo"
          type="file"
          accept="image/*"
          capture="environment"
          (change)="onFile($event)"
          [disabled]="busy()"
        />
      </div>
      @if (preview()) {
        <img class="preview" [src]="preview()" alt="Photo of the container label being read" />
      }
    </section>

    <div aria-live="polite">
      @if (busy()) {
        <p role="status">
          Reading label… {{ progressText() }}
          <progress
            [value]="ocr.progress()?.progress ?? 0"
            max="1"
            aria-label="Label reading progress"
          ></progress>
        </p>
      }
      @if (error()) {
        <div class="sev sev-violation" role="alert"><strong>Error:</strong> {{ error() }}</div>
      }
      @if (found(); as c) {
        <section class="card" aria-labelledby="found-h">
          <h2 id="found-h">Found on the label</h2>
          @if (!hasAny()) {
            <p>
              No identifiers could be read. Retake the photo closer and steadier, or type what you
              can read.
            </p>
          }
          @if (c.cas.length) {
            <h3>CAS numbers (check digit valid)</h3>
            <div class="actions">
              @for (x of c.cas; track x) {
                <button class="btn" type="button" (click)="searchFor.emit(x)">
                  Search {{ x }}
                </button>
              }
            </div>
          }
          @if (c.unNumbers.length) {
            <h3>UN/NA numbers</h3>
            <div class="actions">
              @for (x of c.unNumbers; track x) {
                <button class="btn" type="button" (click)="searchFor.emit(x)">
                  Search {{ x }}
                </button>
              }
            </div>
          }
          @if (c.rcraCodes.length) {
            <h3>RCRA waste codes</h3>
            <div class="actions">
              @for (x of c.rcraCodes; track x) {
                <button class="btn secondary" type="button" (click)="searchFor.emit(x)">
                  Search {{ x }}
                </button>
              }
            </div>
          }
          @if (c.names.length) {
            <h3>Possible names</h3>
            <div class="actions">
              @for (x of c.names; track x) {
                <button class="btn secondary" type="button" (click)="searchFor.emit(x)">
                  Search “{{ x }}”
                </button>
              }
            </div>
          }
          @if (c.hazardWords.length) {
            <p><strong>Hazard words on label:</strong> {{ c.hazardWords.join(', ') }}</p>
          }
          <details>
            <summary>Text read from the photo</summary>
            <pre>{{ text() }}</pre>
          </details>
        </section>
      }
    </div>
  `,
  styles: `
    .preview {
      max-width: 100%;
      max-height: 50vh;
      border-radius: var(--radius);
    }
    progress {
      display: block;
      width: 100%;
      height: 1rem;
    }
    pre {
      white-space: pre-wrap;
    }
  `,
})
export class PhotoIdentify implements OnDestroy {
  readonly ocr = inject(OcrService);
  readonly searchFor = output<string>();
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly preview = signal<string | null>(null);
  readonly text = signal('');
  readonly found = signal<LabelCandidates | null>(null);
  readonly hasAny = computed(() => {
    const c = this.found();
    return !!c && c.cas.length + c.unNumbers.length + c.rcraCodes.length + c.names.length > 0;
  });
  readonly progressText = computed(() => {
    const p = this.ocr.progress();
    return p ? `${p.status} ${Math.round(p.progress * 100)}%` : '';
  });

  async onFile(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.error.set(null);
    this.found.set(null);
    if (!file.type.startsWith('image/') || file.size > MAX_BYTES) {
      this.error.set('Choose an image file under 25 MB.');
      return;
    }
    this.revoke();
    this.preview.set(URL.createObjectURL(file));
    this.busy.set(true);
    try {
      const text = await this.ocr.recognize(file);
      this.text.set(text);
      this.found.set(extractLabelCandidates(text));
    } catch {
      this.error.set(
        'The label could not be read on this device. Type the name or number instead.',
      );
    } finally {
      this.busy.set(false);
    }
  }

  private revoke() {
    const url = this.preview();
    if (url) URL.revokeObjectURL(url);
  }

  ngOnDestroy() {
    this.revoke();
  }
}
