import { HttpTestingController } from '@angular/common/http/testing';
import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import type { Assessment, HmtEntry } from '@alp/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../../testing/a11y';
import { testProviders } from '../../testing/providers';
import { OcrService } from '../core/ocr.service';
import { PackStore } from '../core/pack.store';
import { ChemicalPage } from './chemical/chemical.page';
import { IdentifyPage } from './identify/identify.page';
import { PhotoIdentify } from './identify/photo-identify';
import { PackingPage } from './packing/packing.page';
import { SourcesPage } from './sources/sources.page';
import { UnknownPage } from './unknown/unknown.page';

const hmt = (over: Partial<HmtEntry> = {}): HmtEntry => ({
  symbols: [],
  description: 'Acetone',
  properShippingName: 'Acetone',
  hazardClass: '3',
  id: 'UN1090',
  packingGroup: 'II',
  labelCodes: ['3'],
  specialProvisions: [],
  packaging: { exceptions: '150', nonBulk: '202', bulk: '242' },
  quantity: { passengerAircraftRail: '5 L', cargoAircraftOnly: '60 L' },
  vesselStowage: { location: 'B', other: [] },
  ...over,
});

const assessment: Assessment = {
  profile: {
    cid: 180,
    name: 'Acetone',
    synonyms: ['2-Propanone'],
    cas: ['67-64-1'],
    formula: 'C3H6O',
    unNumbers: ['UN1090'],
    hazardStatements: [{ code: 'H225', text: 'Highly flammable liquid and vapor' }],
    pictograms: ['Flammable'],
    signalWord: 'Danger',
    flashPointC: -20,
    boilingPointC: 56,
    sources: [{ name: 'PubChem CID 180', url: 'https://pubchem.ncbi.nlm.nih.gov/compound/180' }],
  },
  rcra: {
    listed: [
      {
        waste: {
          code: 'U002',
          list: 'U',
          cas: '67-64-1',
          casValid: true,
          names: ['Acetone'],
          hazardCodes: ['I'],
        },
        matchedBy: 'cas',
      },
    ],
    toxicity: [],
  },
  dot: {
    descriptions: [
      {
        entry: hmt(),
        matchedBy: 'name',
        subsidiaryHazards: [],
        inhalationHazard: { pih: false, zone: null },
      },
      {
        entry: hmt({
          id: 'UN1993',
          properShippingName: 'Flammable liquids, n.o.s.',
          description: 'Flammable liquids, n.o.s.',
        }),
        matchedBy: 'id',
        subsidiaryHazards: [],
        inhalationHazard: { pih: false, zone: null },
      },
    ],
    flammableLiquid: {
      code: 'DOT-3',
      title: 'Flammable',
      hazardClass: '3',
      packingGroup: 'II',
      certainty: 'meets',
      basis: 'Flash point -20 °C',
      citation: '49 CFR 173.120(a)',
    },
    ghsHints: [{ hazardClass: '3', reason: 'GHS flammable liquid (H225)' }],
    reportableQuantity: { name: 'Acetone', rqPounds: 5000, rqKilograms: 2270 },
  },
  reactiveGroups: ['flammable-organic'],
  issues: [{ severity: 'info', message: 'Check something.', citation: '40 CFR 1' }],
  sources: [
    {
      citation: '49 CFR 172.101',
      url: 'https://www.ecfr.gov/current/title-49/section-172.101',
      ecfrDate: '2026-10-13',
    },
  ],
};

let http: HttpTestingController;
const flushMicrotasks = () => new Promise((r) => setTimeout(r));

beforeEach(() => {
  try {
    localStorage.clear();
  } catch {
    /* ignore */
  }
});
afterEach(() => {
  try {
    http?.verify();
  } finally {
    TestBed.resetTestingModule();
  }
});

async function render<T>(
  component: Type<T>,
  providers: unknown[] = [],
  inputs: Record<string, unknown> = {},
): Promise<ComponentFixture<T>> {
  TestBed.configureTestingModule({
    imports: [component],
    providers: [...testProviders(), ...(providers as never[])],
  });
  http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(component);
  for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
  await fixture.whenStable();
  return fixture;
}

const el = (f: ComponentFixture<unknown>) => f.nativeElement as HTMLElement;
const type = (input: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  input.value = value;
  input.dispatchEvent(new Event('input'));
};
const choose = (select: HTMLSelectElement, value: string) => {
  select.value = value;
  select.dispatchEvent(new Event('change'));
};

describe('IdentifyPage', () => {
  it('searches and lists compounds, HMT rows and listings; adds HMT rows to the pack', async () => {
    const f = await render(IdentifyPage);
    await expectNoA11yViolations(el(f));
    type(el(f).querySelector<HTMLInputElement>('#q')!, 'acetone');
    el(f).querySelector('form')!.dispatchEvent(new Event('submit'));
    http
      .expectOne((r) => r.url === '/api/v1/identify' && r.params.get('q') === 'acetone')
      .flush({
        query: { kind: 'name', value: 'acetone', valid: true },
        candidates: [
          { cid: 180, name: 'Acetone', formula: 'C3H6O' },
          { cid: 999, name: 'Acetone-d6' },
        ],
        hmt: [hmt()],
        listed: {
          code: 'U002',
          list: 'U',
          cas: '67-64-1',
          casValid: true,
          names: ['Acetone'],
          hazardCodes: ['I'],
        },
      });
    await f.whenStable();
    expect(el(f).textContent).toContain('RCRA U-listed waste U002');
    expect([...el(f).querySelectorAll('.result')].map((a) => a.getAttribute('href'))).toEqual([
      '/chemical/180',
      '/chemical/999',
    ]);
    await expectNoA11yViolations(el(f));

    el(f).querySelector<HTMLButtonElement>('alp-hmt-table button')!.click();
    await f.whenStable();
    expect(TestBed.inject(PackStore).items()[0]).toMatchObject({
      name: 'Acetone',
      hazardClass: '3',
      unNumber: 'UN1090',
    });
    expect(el(f).textContent).toContain('added to the lab pack');
    // Typing also requested suggestions after the debounce.
    http.match((r) => r.url === '/api/v1/autocomplete').forEach((r) => r.flush([]));
  });

  it('goes straight to the assessment for a single match', async () => {
    const f = await render(IdentifyPage);
    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    f.componentInstance.search('67-64-1');
    http
      .expectOne((r) => r.url === '/api/v1/identify')
      .flush({
        query: { kind: 'cas', value: '67-64-1', valid: true },
        candidates: [{ cid: 180, name: 'Acetone' }],
        hmt: [],
      });
    expect(nav).toHaveBeenCalledWith(['/chemical', 180]);
  });

  it('warns on invalid CAS, explains no matches, and reports errors', async () => {
    const f = await render(IdentifyPage);
    f.componentInstance.search('67-64-2');
    http
      .expectOne((r) => r.url === '/api/v1/identify')
      .flush({ query: { kind: 'cas', value: '67-64-2', valid: false }, candidates: [], hmt: [] });
    await f.whenStable();
    expect(el(f).textContent).toContain('fails the CAS check digit');
    expect(el(f).textContent).toContain('No matches');

    f.componentInstance.search('x');
    http
      .expectOne((r) => r.url === '/api/v1/identify')
      .flush('', { status: 503, statusText: 'busy' });
    await f.whenStable();
    expect(el(f).querySelector('[role=alert]')?.textContent).toContain('temporarily unavailable');

    f.componentInstance.search('   ');
    expect(f.componentInstance.query.touched).toBe(true);
  });

  it('suggests names as the user types', async () => {
    const f = await render(IdentifyPage);
    vi.useFakeTimers();
    try {
      f.componentInstance.query.setValue('sulfu');
      vi.advanceTimersByTime(300);
      http.expectOne((r) => r.url === '/api/v1/autocomplete').flush(['sulfuric acid']);
      expect(f.componentInstance.suggestions()).toEqual(['sulfuric acid']);
      f.componentInstance.query.setValue('7664-93-9');
      vi.advanceTimersByTime(300);
      http.expectNone((r) => r.url === '/api/v1/autocomplete');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('PhotoIdentify', () => {
  const ocr = {
    progress: () => ({ status: 'recognizing text', progress: 0.5 }),
    recognize: vi.fn(),
  };

  it('reads a label on-device and offers validated identifiers to search', async () => {
    globalThis.URL.createObjectURL ??= () => 'blob:x';
    globalThis.URL.revokeObjectURL ??= () => undefined;
    ocr.recognize.mockResolvedValue('ACETONE\nCAS 67-64-1\nUN1090\nFLAMMABLE');
    const f = await render(PhotoIdentify, [{ provide: OcrService, useValue: ocr }]);
    const searched: string[] = [];
    f.componentInstance.searchFor.subscribe((s: string) => searched.push(s));
    const file = new File(['x'], 'label.jpg', { type: 'image/jpeg' });
    await f.componentInstance.onFile({ target: { files: [file] } } as unknown as Event);
    await f.whenStable();
    expect(el(f).textContent).toContain('Search 67-64-1');
    expect(el(f).textContent).toContain('flammable');
    el(f).querySelector<HTMLButtonElement>('.actions button')!.click();
    expect(searched).toEqual(['67-64-1']);
    await expectNoA11yViolations(el(f));
    f.destroy();
  });

  it('rejects non-images and reports OCR failure', async () => {
    const f = await render(PhotoIdentify, [{ provide: OcrService, useValue: ocr }]);
    await f.componentInstance.onFile({
      target: { files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] },
    } as unknown as Event);
    expect(f.componentInstance.error()).toMatch(/image/);
    ocr.recognize.mockRejectedValue(new Error('wasm'));
    await f.componentInstance.onFile({
      target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] },
    } as unknown as Event);
    expect(f.componentInstance.error()).toMatch(/could not be read/);
    ocr.recognize.mockResolvedValue('');
    await f.componentInstance.onFile({
      target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] },
    } as unknown as Event);
    await f.whenStable();
    expect(el(f).textContent).toContain('No identifiers could be read');
    await f.componentInstance.onFile({ target: { files: [] } } as unknown as Event);
  });
});

describe('ChemicalPage', () => {
  it('renders the assessment and adds a chosen entry to the pack', async () => {
    const f = await render(ChemicalPage, [], { cid: '180' });
    http.expectOne('/api/v1/chemicals/180').flush(assessment);
    await f.whenStable();
    const text = el(f).textContent!;
    expect(text).toContain('67-64-1');
    expect(text).toContain('-20 °C (-4 °F)');
    expect(text).toContain('U002');
    expect(text).toContain('RQ 5000 lb');
    expect(text).toContain('Flammable or combustible organic');
    expect(el(f).querySelectorAll('alp-hmt-table').length).toBe(2);
    await expectNoA11yViolations(el(f));

    el(f).querySelector<HTMLButtonElement>('alp-hmt-table button')!.click();
    await f.whenStable();
    expect(TestBed.inject(PackStore).items()[0]).toMatchObject({
      name: 'Acetone',
      reactiveGroups: ['flammable-organic'],
      poisonInhalationHazard: false,
    });
  });

  it('handles invalid ids and errors', async () => {
    const f = await render(ChemicalPage, [], { cid: 'abc' });
    expect(f.componentInstance.error()).toMatch(/Invalid/);
    f.componentRef.setInput('cid', '5');
    await f.whenStable();
    http.expectOne('/api/v1/chemicals/5').flush('', { status: 404, statusText: 'Not Found' });
    await f.whenStable();
    expect(el(f).querySelector('[role=alert]')?.textContent).toContain('Not found');
  });
});

describe('UnknownPage', () => {
  it('stops for crystals at the closure', async () => {
    const f = await render(UnknownPage);
    await expectNoA11yViolations(el(f));
    const crystals = [...el(f).querySelectorAll('label.check')]
      .find((l) => l.textContent?.includes('Crystals'))!
      .querySelector('input')!;
    crystals.click();
    el(f).querySelector('form')!.dispatchEvent(new Event('submit'));
    await f.whenStable();
    expect(el(f).querySelector('.sev-stop')?.textContent).toContain('shock-sensitive');
    expect(el(f).textContent).not.toContain('3. Test results');
  });

  it('plans, interprets results and adds the unknown to the pack', async () => {
    const f = await render(UnknownPage);
    choose(el(f).querySelector<HTMLSelectElement>('#physicalState')!, 'liquid');
    el(f).querySelector('form')!.dispatchEvent(new Event('submit'));
    await f.whenStable();
    await flushMicrotasks();
    expect(document.activeElement?.id === 'plan-h' || el(f).querySelector('#plan-h')).toBeTruthy();
    expect([...el(f).querySelectorAll('ol.steps > li h3')].map((h) => h.textContent)).toContain(
      'pH',
    );

    type(el(f).querySelector<HTMLInputElement>('#r-ph')!, '1');
    choose(el(f).querySelector<HTMLSelectElement>('#r-sol')!, 'soluble');
    choose(el(f).querySelector<HTMLSelectElement>('#r-oxidizer')!, 'no');
    el(f).querySelectorAll('form')[1]!.dispatchEvent(new Event('submit'));
    await f.whenStable();
    expect(el(f).textContent).toContain('UN3264 Corrosive liquid, acidic, inorganic, n.o.s.');
    expect(el(f).textContent).toContain('D002');
    await expectNoA11yViolations(el(f));

    [...el(f).querySelectorAll('button')]
      .find((b) => b.textContent?.includes('Add to lab pack'))!
      .click();
    await f.whenStable();
    expect(TestBed.inject(PackStore).items()[0]).toMatchObject({
      hazardClass: '8',
      unNumber: 'UN3264',
    });
  });
});

describe('PackingPage', () => {
  it('adds items, suggests groups, flags incompatibility, edits and removes', async () => {
    const f = await render(PackingPage);
    const page = f.componentInstance;
    await expectNoA11yViolations(el(f));
    expect(el(f).textContent).toContain('No items yet');

    page.form.patchValue({ name: 'Hydrochloric acid', hazardClass: '8', physicalState: 'liquid' });
    page.suggest();
    expect(page.form.controls.groups.controls['acid-mineral-nonoxidizing'].value).toBe(true);
    page.save();
    page.form.patchValue({ name: 'Sodium hydroxide solution', hazardClass: '8' });
    page.suggest();
    page.save();
    page.setAbsorbent(true);
    page.setGross('100');
    page.setOuter('1A2');
    page.setLevel('II');
    await f.whenStable();

    const text = el(f).textContent!;
    expect(text).toContain('is incompatible with');
    expect(text).toContain('264.316(d)');
    expect(TestBed.inject(PackStore).labPack()?.ok).toBe(false);
    await expectNoA11yViolations(el(f));

    const [acid, base] = TestBed.inject(PackStore).items();
    page.edit(base!);
    expect(page.editing()).toBe(base!.id);
    page.form.patchValue({ name: 'Acetic acid' });
    page.form.controls.groups.controls.base.setValue(false);
    page.form.controls.groups.controls['acid-organic'].setValue(true);
    page.save();
    expect(TestBed.inject(PackStore).labPack()?.ok).toBe(true);

    page.remove(acid!);
    expect(TestBed.inject(PackStore).items()).toHaveLength(1);
    page.form.patchValue({ name: '' });
    page.save();
    expect(page.form.touched).toBe(true);
    page.setGross('');
    expect(TestBed.inject(PackStore).settings().grossKg).toBeNull();
  });

  it('persists the pack on the device', async () => {
    const f = await render(PackingPage);
    TestBed.inject(PackStore).add({
      name: 'Acetone',
      hazardClass: '3',
      physicalState: 'liquid',
      inner: { material: 'glass', capacityL: 1 },
      reactiveGroups: ['flammable-organic'],
    });
    await f.whenStable();
    expect(JSON.parse(localStorage.getItem('alp.pack.v1')!).items[0].name).toBe('Acetone');
  });
});

describe('SourcesPage', () => {
  it('lists regulatory data versions', async () => {
    const f = await render(SourcesPage);
    http.expectOne('/api/v1/regulatory/sources').flush([
      {
        citation: '49 CFR 172.101',
        url: 'https://www.ecfr.gov/x',
        ecfrDate: '2026-10-13',
        retrievedAt: '2026-10-20',
      },
    ]);
    await f.whenStable();
    expect(el(f).textContent).toContain('eCFR as of 2026-10-13');
    await expectNoA11yViolations(el(f));
  });

  it('degrades offline', async () => {
    const f = await render(SourcesPage);
    http.expectOne('/api/v1/regulatory/sources').error(new ProgressEvent('error'));
    await f.whenStable();
    expect(el(f).textContent).toContain('unavailable offline');
  });
});
