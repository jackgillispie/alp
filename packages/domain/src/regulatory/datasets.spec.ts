/**
 * Integrity tests over the committed regulatory data. These catch a bad import (format change on
 * eCFR) and keep hard-coded references in the code honest against the regulation text.
 */
import { describe, expect, it } from 'vitest';
import { NOS } from '../field-testing/interpret.ts';
import { datasets, regulatoryIndex } from './datasets.ts';
import segregation from '../data/dot-segregation.json' with { type: 'json' };

const index = regulatoryIndex();

describe('bundled datasets', () => {
  it('have provenance', () => {
    for (const d of Object.values(datasets)) {
      expect(d.source.citation).toMatch(/^(40|49) CFR/);
      expect(d.source.url).toMatch(/^https:\/\/www\.ecfr\.gov\//);
    }
  });

  it('have plausible sizes', () => {
    expect(datasets.listed.records.filter((r) => r.list === 'P').length).toBeGreaterThan(100);
    expect(datasets.listed.records.filter((r) => r.list === 'U').length).toBeGreaterThan(200);
    expect(datasets.toxicity.records).toHaveLength(40);
    expect(datasets.hmt.records.length).toBeGreaterThan(3000);
    expect(datasets.reportableQuantities.records.length).toBeGreaterThan(1000);
  });

  it('toxicity codes run D004–D043', () => {
    const codes = datasets.toxicity.records.map((r) => r.code);
    expect(codes[0]).toBe('D004');
    expect(codes.at(-1)).toBe('D043');
  });

  it.each(Object.entries(NOS))('n.o.s. reference %s exists in the HMT', (_, nos) => {
    const entries = index.hmtByIdNumber(nos.id);
    expect(entries.length, `${nos.id} missing from HMT`).toBeGreaterThan(0);
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
    const match = entries.find((e) => norm(e.properShippingName) === norm(nos.description));
    expect(match, `${nos.id} name differs from HMT`).toBeDefined();
    expect(match!.hazardClass).toBe(nos.hazardClass);
  });

  it('segregation table is complete and contains known 177.848(d) cells', () => {
    const t = segregation.records as {
      classes: string[];
      matrix: Record<string, Record<string, string>>;
    };
    expect(t.classes).toHaveLength(18);
    expect(t.matrix['4.2']!['8L']).toBe('X'); // also 177.848(c)
    expect(t.matrix['3']!['5.1']).toBe('O');
    expect(t.matrix['6.1A']!['3']).toBe('X');
    expect(t.matrix['2.2']!['3']).toBe('');
  });
});

describe('RegulatoryIndex against real data', () => {
  it('finds acetone by CAS: U002 ignitable, UN1090 Class 3, RQ 5000 lb', () => {
    expect(index.listedWastes(['67-64-1']).map((l) => l.waste.code)).toEqual(['U002']);
    expect(index.hmtByIdNumber('UN1090')[0]).toMatchObject({
      properShippingName: 'Acetone',
      hazardClass: '3',
      packingGroup: 'II',
    });
    expect(index.hmtByIdNumber('1090')).toHaveLength(1);
    expect(index.reportableQuantity(['Acetone'])).toMatchObject({ rqPounds: 5000 });
  });

  it('finds benzene as a TC constituent', () => {
    expect(index.toxicityConstituents(['71-43-2']).map((t) => t.code)).toEqual(['D018']);
    expect(index.toxicityConstituents([], ['Benzene']).map((t) => t.code)).toEqual(['D018']);
  });

  it('resolves HMT "see" cross references', () => {
    const entries = index.hmtByProperShippingName('Accellerene');
    expect(entries.length).toBeGreaterThan(0);
    expect(entries[0]!.properShippingName).toMatch(/Nitrosodimethylaniline/i);
  });

  it('matches names despite trailing formulas', () => {
    expect(index.reportableQuantity(['Calcium cyanide'])).toBeDefined();
  });

  it('searches proper shipping names', () => {
    const results = index.searchHmt('sulfuric acid', 5);
    expect(results[0]!.properShippingName).toBe('Sulfuric acid');
    expect(index.searchHmt('a')).toEqual([]);
  });

  it('looks up listed wastes by code', () => {
    expect(index.listedWaste('p030')?.list).toBe('P');
    expect(index.listedWaste('Z999')).toBeUndefined();
  });

  it('reports marine pollutants', () => {
    expect(index.marinePollutant(['Aldrin'])?.severe).toBe(true);
    expect(index.marinePollutant(['Water'])).toBeUndefined();
  });
});
