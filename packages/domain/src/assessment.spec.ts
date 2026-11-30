import { describe, expect, it } from 'vitest';
import { assessChemical, type ChemicalProfile } from './assessment.ts';
import { regulatoryIndex } from './regulatory/datasets.ts';
import { parseHazardStatements } from './regulatory/ghs.ts';

const index = regulatoryIndex();
const profile = (over: Partial<ChemicalProfile>): ChemicalProfile => ({
  name: 'x',
  synonyms: [],
  cas: [],
  unNumbers: [],
  hazardStatements: [],
  pictograms: [],
  sources: [],
  ...over,
});

describe('assessChemical', () => {
  it('acetone: U002, UN1090 Class 3 PG II, flammable-organic', () => {
    const a = assessChemical(
      profile({
        name: 'Acetone',
        synonyms: ['2-Propanone', 'Dimethyl ketone'],
        cas: ['67-64-1'],
        unNumbers: ['1090'],
        hazardStatements: parseHazardStatements(['H225: Highly flammable liquid and vapor']),
        flashPointC: -20,
        boilingPointC: 56,
      }),
      index,
    );
    expect(a.rcra.listed.map((l) => [l.waste.code, l.matchedBy])).toEqual([['U002', 'cas']]);
    expect(a.dot.descriptions).toHaveLength(1);
    expect(a.dot.descriptions[0]!.entry).toMatchObject({ id: 'UN1090', hazardClass: '3' });
    expect(a.dot.flammableLiquid).toMatchObject({ hazardClass: '3', packingGroup: 'II' });
    expect(a.dot.reportableQuantity?.rqPounds).toBe(5000);
    expect(a.reactiveGroups).toEqual(['flammable-organic']);
    expect(a.sources.map((s) => s.citation)).toContain('49 CFR 172.101');
  });

  it('P-listed, name-only and PIH materials raise issues', () => {
    const a = assessChemical(
      profile({
        name: 'Hydrogen cyanide',
        synonyms: ['Hydrocyanic acid'],
        hazardStatements: parseHazardStatements(['H330: Fatal if inhaled']),
      }),
      index,
    );
    const msgs = a.issues.map((i) => i.message).join('\n');
    expect(a.rcra.listed.some((l) => l.waste.list === 'P')).toBe(true);
    expect(msgs).toMatch(/acute hazardous/);
    expect(msgs).toMatch(/matched by name only/);
    expect(msgs).toMatch(/Poison-inhalation hazard|H330/);
  });

  it('benzene is a TC constituent', () => {
    const a = assessChemical(profile({ name: 'Benzene', cas: ['71-43-2'] }), index);
    expect(a.rcra.toxicity.map((t) => t.code)).toEqual(['D018']);
  });

  it('unknown materials point to generic descriptions; invalid CAS is ignored', () => {
    const a = assessChemical(
      profile({
        name: 'Proprietary blend 7',
        cas: ['67-64-2'],
        hazardStatements: parseHazardStatements([
          'H250: pyrophoric',
          'H241: heating may cause fire or explosion',
          'EUH019: peroxides',
          'H330: Fatal if inhaled',
        ]),
      }),
      index,
    );
    expect(a.rcra.listed).toEqual([]);
    const msgs = a.issues.map((i) => i.message).join('\n');
    expect(msgs).toMatch(/No HMT entry matched/);
    expect(msgs).toMatch(/Pyrophoric/);
    expect(msgs).toMatch(/self-reactive/);
    expect(msgs).toMatch(/H330/);
    expect(a.reactiveGroups).toContain('peroxide-former');
  });
});
