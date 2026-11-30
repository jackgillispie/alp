import { describe, expect, it } from 'vitest';
import { parseHazardStatements } from '../regulatory/ghs.ts';
import { evaluateLabPack, type LabPack, type LabPackItem } from './lab-pack.ts';
import { incompatibilities, suggestReactiveGroups } from './reactive-groups.ts';
import { evaluateLoad, segregatePair, type HazmatItem } from './segregation.ts';

describe('reactive groups', () => {
  it.each([
    ['Hydrochloric acid', ['acid-mineral-nonoxidizing']],
    ['Nitric acid', ['acid-mineral-oxidizing']],
    ['Acetic acid', ['acid-organic']],
    ['Sodium hydroxide', ['base']],
    ['Sodium hypochlorite solution', ['hypochlorite', 'oxidizer', 'aqueous']],
    ['Potassium cyanide', ['cyanide']],
    ['Sodium sulfide', ['sulfide']],
    ['Benzoyl peroxide', ['organic-peroxide']],
    ['Hydrogen peroxide', ['oxidizer']],
    ['Diethyl ether', ['peroxide-former']],
    ['Sodium metal', ['reactive-metal', 'water-reactive']],
    ['Picric acid', ['shock-sensitive']],
    ['Dichloromethane', ['halogenated-organic']],
    ['Lead azide', ['azide', 'shock-sensitive']],
  ])('%s → %j', (name, groups) => {
    expect(suggestReactiveGroups({ name }).sort()).toEqual([...groups].sort());
  });

  it('adds groups from DOT class and GHS', () => {
    expect(suggestReactiveGroups({ name: 'Acetone', hazardClass: '3' })).toEqual([
      'flammable-organic',
    ]);
    expect(suggestReactiveGroups({ name: 'x', hazardClass: '1.1D' })).toEqual(['shock-sensitive']);
    expect(suggestReactiveGroups({ name: 'x', hazardClass: '8', subsidiary: ['5.1'] })).toEqual([
      'oxidizer',
    ]);
    const ghs = parseHazardStatements([
      'H250: pyro',
      'H260: wet',
      'H271: ox',
      'H240: boom',
      'EUH019: peroxides',
    ]);
    expect(suggestReactiveGroups({ hazardStatements: ghs }).sort()).toEqual([
      'oxidizer',
      'peroxide-former',
      'pyrophoric',
      'shock-sensitive',
      'water-reactive',
    ]);
    expect(suggestReactiveGroups({})).toEqual([]);
  });

  it('flags classic dangerous pairs in either order', () => {
    expect(incompatibilities(['acid-mineral-nonoxidizing'], ['cyanide'])[0]!.consequence).toMatch(
      /hydrogen cyanide/i,
    );
    expect(incompatibilities(['cyanide'], ['acid-organic'])).toHaveLength(1);
    expect(incompatibilities(['hypochlorite'], ['amine'])[0]!.consequence).toMatch(/chloramine/i);
    expect(incompatibilities(['oxidizer'], ['flammable-organic'])).toHaveLength(1);
    expect(incompatibilities(['water-reactive'], ['aqueous'])).toHaveLength(1);
    expect(incompatibilities(['flammable-organic'], ['halogenated-organic'])).toEqual([]);
  });
});

const item = (over: Partial<HazmatItem> & Pick<HazmatItem, 'id' | 'hazardClass'>): HazmatItem => ({
  name: over.id,
  physicalState: 'liquid',
  ...over,
});

describe('segregation (49 CFR 177.848)', () => {
  it('allows Class 3 with Class 8 liquids', () => {
    expect(
      segregatePair(
        item({ id: 'acetone', hazardClass: '3' }),
        item({ id: 'hcl', hazardClass: '8' }),
      ).code,
    ).toBe('');
  });

  it('requires separation (O) for Class 3 with Division 5.1', () => {
    const r = segregatePair(
      item({ id: 'acetone', hazardClass: '3' }),
      item({ id: 'nitrate', hazardClass: '5.1', physicalState: 'solid' }),
    );
    expect(r.code).toBe('O');
    expect(r.issues[0]!.severity).toBe('warning');
  });

  it('prohibits (X) Division 4.2 with Class 8 liquids, but not Class 8 solids', () => {
    expect(
      segregatePair(
        item({ id: 'a', hazardClass: '4.2', physicalState: 'solid' }),
        item({ id: 'b', hazardClass: '8' }),
      ).code,
    ).toBe('X');
    expect(
      segregatePair(
        item({ id: 'a', hazardClass: '4.2', physicalState: 'solid' }),
        item({ id: 'b', hazardClass: '8', physicalState: 'solid' }),
      ).code,
    ).toBe('');
  });

  it('applies subsidiary hazards', () => {
    // Class 8 liquid with a 4.2 subsidiary loaded with another Class 8 liquid: same primary class.
    const r = segregatePair(
      item({ id: 'a', hazardClass: '3', subsidiary: ['4.2'] }),
      item({ id: 'b', hazardClass: '8' }),
    );
    expect(r.code).toBe('X');
    const same = segregatePair(
      item({ id: 'a', hazardClass: '8', subsidiary: ['4.2'] }),
      item({ id: 'b', hazardClass: '8' }),
    );
    expect(same.issues.some((i) => i.citation === '49 CFR 177.848(e)(6)')).toBe(true);
  });

  it('handles 6.1 PG I Zone A and 2.3 zones', () => {
    const pih = item({
      id: 'pih',
      hazardClass: '6.1',
      packingGroup: 'I',
      inhalationHazardZone: 'A',
    });
    expect(segregatePair(pih, item({ id: 'f', hazardClass: '3' })).code).toBe('X');
    expect(
      segregatePair(
        item({ id: 't', hazardClass: '6.1', packingGroup: 'II' }),
        item({ id: 'f', hazardClass: '3' }),
      ).code,
    ).toBe('');
    expect(
      segregatePair(
        item({ id: 'g', hazardClass: '2.3', physicalState: 'gas' }),
        item({ id: 'f', hazardClass: '3' }),
      ).code,
    ).toBe('X');
    expect(
      segregatePair(
        item({ id: 'g', hazardClass: '2.3', inhalationHazardZone: 'B' }),
        item({ id: 'f', hazardClass: '3' }),
      ).code,
    ).toBe('O');
    expect(
      segregatePair(
        item({ id: 'g', hazardClass: '2.3', inhalationHazardZone: 'C' }),
        item({ id: 'f', hazardClass: '3' }),
      ).code,
    ).toBe('');
  });

  it('defers Class 1 pairs to the compatibility table and applies note A', () => {
    expect(
      segregatePair(item({ id: 'a', hazardClass: '1.1D' }), item({ id: 'b', hazardClass: '1.4S' }))
        .code,
    ).toBe('*');
    const an = segregatePair(
      item({ id: 'x', hazardClass: '1.1D' }),
      item({ id: 'an', name: 'Ammonium nitrate', hazardClass: '5.1', unNumber: 'UN1942' }),
    );
    expect(an.code).toBe('');
    expect(an.issues[0]!.citation).toBe('49 CFR 177.848(e)(5)');
  });

  it('applies 177.848(c) cyanide/acid and 177.848(e)(3) corrosive adjacency rules', () => {
    const r = segregatePair(
      item({ id: 'cn', hazardClass: '6.1', tags: ['cyanide'] }),
      item({ id: 'acid', hazardClass: '8', tags: ['acid'] }),
    );
    expect(r.issues.some((i) => i.citation === '49 CFR 177.848(c)')).toBe(true);
    const adj = segregatePair(
      item({ id: 'c', hazardClass: '8' }),
      item({ id: 'o', hazardClass: '4.1', physicalState: 'solid' }),
    );
    expect(adj.issues.some((i) => i.citation === '49 CFR 177.848(e)(3)')).toBe(true);
  });

  it('evaluates a whole load', () => {
    const load = [
      item({ id: 'a', hazardClass: '4.2', physicalState: 'solid' }),
      item({ id: 'b', hazardClass: '8' }),
      item({ id: 'c', hazardClass: '3' }),
    ];
    expect(evaluateLoad(load).ok).toBe(false);
    expect(evaluateLoad(load.slice(1)).ok).toBe(true);
  });
});

const lp = (over: Partial<LabPackItem> & Pick<LabPackItem, 'id'>): LabPackItem => ({
  name: over.id,
  hazardClass: '3',
  physicalState: 'liquid',
  inner: { material: 'glass', capacityL: 1 },
  reactiveGroups: ['flammable-organic'],
  ...over,
});
const pack = (items: LabPackItem[], over: Partial<LabPack> = {}): LabPack => ({
  outer: '1A2',
  performanceLevel: 'II',
  absorbentSufficient: true,
  grossKg: 100,
  items,
  ...over,
});

describe('lab packs (49 CFR 173.12(b))', () => {
  const messages = (p: LabPack) =>
    evaluateLabPack(p).issues.map((i) => `${i.severity}: ${i.message}`);

  it('accepts a compatible single-class pack', () => {
    const r = evaluateLabPack(pack([lp({ id: 'acetone' }), lp({ id: 'methanol' })]));
    expect(r.ok).toBe(true);
  });

  it('rejects mixed classes and ineligible or prohibited materials', () => {
    expect(
      messages(
        pack([lp({ id: 'a' }), lp({ id: 'b', hazardClass: '8', reactiveGroups: ['base'] })]),
      ).join(),
    ).toMatch(/only one class/);
    expect(messages(pack([lp({ id: 'gas', hazardClass: '2.1' })])).join()).toMatch(/not eligible/);
    expect(
      messages(pack([lp({ id: 'pih', hazardClass: '6.1', poisonInhalationHazard: true })])).join(),
    ).toMatch(/poison-inhalation/);
    expect(
      messages(pack([lp({ id: 'tox', hazardClass: '6.1', packingGroup: 'I' })])).join(),
    ).toMatch(/Packing Group I is prohibited/);
    expect(messages(pack([lp({ id: 'Oleum', hazardClass: '8' })])).join()).toMatch(/oleum/);
    expect(
      messages(pack([lp({ id: 'Chloric acid solution', hazardClass: '5.1' })])).join(),
    ).toMatch(/chloric acid/);
    expect(messages(pack([lp({ id: 'tc', temperatureControlled: true })])).join()).toMatch(
      /temperature-controlled/,
    );
  });

  it('enforces inner packaging, weight and absorbent limits', () => {
    expect(
      messages(pack([lp({ id: 'big', inner: { material: 'glass', capacityL: 5 } })])).join(),
    ).toMatch(/exceeds 4 L/);
    expect(
      messages(pack([lp({ id: 'ok', inner: { material: 'plastic', capacityL: 19 } })])).join(),
    ).not.toMatch(/exceeds/);
    expect(
      messages(pack([lp({ id: 'big', inner: { material: 'metal', capacityL: 21 } })])).join(),
    ).toMatch(/exceeds 20 L/);
    expect(messages(pack([lp({ id: 'a' })], { grossKg: 210 })).join()).toMatch(/205 kg/);
    expect(messages(pack([lp({ id: 'a' })], { absorbentSufficient: false })).join()).toMatch(
      /absorbent/,
    );
  });

  it('enforces outer packaging rules', () => {
    expect(
      messages(pack([lp({ id: 'a' })], { outer: '4G', performanceLevel: 'III' })).join(),
    ).toMatch(/at least Packing Group II/);
    const pyro = lp({
      id: 'p',
      hazardClass: '4.2',
      packingGroup: 'I',
      physicalState: 'solid',
      reactiveGroups: ['pyrophoric'],
    });
    expect(messages(pack([pyro], { outer: '1G', performanceLevel: 'I' })).join()).toMatch(
      /steel or plastic drum/,
    );
    expect(messages(pack([pyro], { outer: '1A2', performanceLevel: 'I' })).join()).not.toMatch(
      /steel or plastic drum/,
    );
    expect(
      messages(
        pack(
          [lp({ id: 'Bromine trifluoride', hazardClass: '5.1', reactiveGroups: ['oxidizer'] })],
          { outer: '4G' },
        ),
      ).join(),
    ).toMatch(/4G/);
    expect(
      messages(pack([lp({ id: 'a', packingGroup: 'I' })], { performanceLevel: 'II' })).join(),
    ).toMatch(/warning: Contents include Packing Group I/);
  });

  it('rejects chemically incompatible items in the same class', () => {
    const acid = lp({ id: 'HCl', hazardClass: '8', reactiveGroups: ['acid-mineral-nonoxidizing'] });
    const base = lp({ id: 'NaOH', hazardClass: '8', reactiveGroups: ['base'] });
    const r = evaluateLabPack(pack([acid, base]));
    expect(r.ok).toBe(false);
    expect(r.issues.find((i) => i.items?.length === 2)?.citation).toMatch(/264\.316\(d\)/);
  });

  it('isolates high-hazard groups and warns on peroxide formers and missing groups', () => {
    const perox = lp({
      id: 'BPO',
      hazardClass: '5.2',
      physicalState: 'solid',
      reactiveGroups: ['organic-peroxide'],
    });
    expect(
      messages(pack([perox, lp({ id: 'x', hazardClass: '5.2', reactiveGroups: [] })])).join(),
    ).toMatch(/packed alone/);
    expect(
      messages(
        pack([lp({ id: 'ether', reactiveGroups: ['flammable-organic', 'peroxide-former'] })]),
      ).join(),
    ).toMatch(/peroxide former/);
    expect(messages(pack([lp({ id: 'mystery', reactiveGroups: [] })])).join()).toMatch(
      /no reactive group/,
    );
  });
});
