import { describe, expect, it } from 'vitest';
import { interpretResults } from './interpret.ts';
import { buildTestPlan } from './plan.ts';

const ids = (plan: ReturnType<typeof buildTestPlan>) => plan.steps.map((s) => s.id);

describe('buildTestPlan', () => {
  it('runs the full sequence for an unknown liquid, survey first', () => {
    const plan = buildTestPlan({ physicalState: 'liquid', label: 'none' });
    expect(plan.stop).toEqual([]);
    expect(ids(plan)).toEqual([
      'radiation',
      'visual',
      'sample',
      'water',
      'ph',
      'oxidizer',
      'flammability',
      'cyanide-sulfide',
      'halogen',
    ]);
    expect(plan.ppe.join()).toMatch(/Level B/);
    expect(plan.disclaimer).toMatch(/1910\.120/);
  });

  it('tests peroxides before adding water or flame to old or peroxide-forming liquids', () => {
    const plan = buildTestPlan({ physicalState: 'liquid', conditions: ['past-expiration'] });
    expect(ids(plan).indexOf('peroxide')).toBeLessThan(ids(plan).indexOf('water'));
    expect(ids(plan).indexOf('peroxide')).toBeLessThan(ids(plan).indexOf('flammability'));
  });

  it('skips flame tests for suspected oxidizers and liquid-only tests for solids', () => {
    expect(ids(buildTestPlan({ physicalState: 'liquid', suspected: ['oxidizer'] }))).not.toContain(
      'flammability',
    );
    const solid = ids(buildTestPlan({ physicalState: 'solid' }));
    expect(solid).not.toContain('halogen');
    expect(solid).not.toContain('flammability');
  });

  it('adds the PCB screen for oils from electrical equipment', () => {
    expect(
      ids(buildTestPlan({ physicalState: 'liquid', notes: 'drained from transformer' })),
    ).toContain('pcb');
    expect(ids(buildTestPlan({ physicalState: 'liquid', suspected: ['pcb'] }))).toContain('pcb');
  });

  it.each([
    [{ conditions: ['crystals-at-closure'] }, 'shock-sensitive'],
    [{ suspected: ['peroxide-former'], conditions: ['dried-out'] }, 'shock-sensitive'],
    [{ suspected: ['explosive'] }, 'explosive'],
    [{ radiationAboveBackground: true }, 'radiation'],
    [{ suspected: ['radioactive'] }, 'radiation'],
    [{ conditions: ['bulging'] }, 'pressurized'],
    [{ conditions: ['warm-to-touch'] }, 'pressurized'],
    [{ containerType: 'cylinder' }, 'gas-cylinder'],
    [{ physicalState: 'gas' }, 'gas-cylinder'],
    [{ suspected: ['pyrophoric'] }, 'pyrophoric'],
    [{ suspected: ['infectious'] }, 'infectious'],
    [{ conditions: ['fuming'] }, 'release'],
  ] as const)('stops for %j', (obs, stopId) => {
    const plan = buildTestPlan(obs as Parameters<typeof buildTestPlan>[0]);
    expect(plan.stop.map((s) => s.id)).toContain(stopId);
    // Only the non-invasive survey and description remain when field work must stop.
    expect(ids(plan)).toEqual(['radiation', 'visual']);
  });

  it('lists laboratory work', () => {
    const plan = buildTestPlan({
      suspected: ['mercury', 'asbestos'],
      conditions: ['stratified'],
      physicalState: 'liquid',
    });
    expect(plan.laboratory.join()).toMatch(/7470A/);
    expect(plan.laboratory.join()).toMatch(/microscopy/);
    expect(plan.ppe.join()).toMatch(/Flame-resistant/);
  });
});

describe('interpretResults', () => {
  const codes = (r: ReturnType<typeof interpretResults>) => r.dotCandidates.map((d) => d.id);
  const rcra = (r: ReturnType<typeof interpretResults>, code: string) =>
    r.rcra.find((f) => f.code === code)!.certainty;

  it('aqueous strong acid', () => {
    const r = interpretResults({
      physicalState: 'liquid',
      waterSolubility: 'soluble',
      pH: 0.5,
      oxidizer: false,
      ignites: false,
    });
    expect(r.categories).toEqual(['corrosive-acid']);
    expect(r.reactiveGroups).toEqual(['acid-mineral-nonoxidizing', 'aqueous']);
    expect(codes(r)).toEqual(['UN3264']);
    expect(rcra(r, 'D002')).toBe('meets');
  });

  it('oxidizing acid', () => {
    const r = interpretResults({
      physicalState: 'liquid',
      waterSolubility: 'soluble',
      pH: 1,
      oxidizer: true,
    });
    expect(r.reactiveGroups).toContain('acid-mineral-oxidizing');
    expect(codes(r)).toEqual(['UN3139', 'UN3264']);
    expect(rcra(r, 'D001')).toBe('meets');
  });

  it('organic acid and organic or inorganic bases', () => {
    expect(
      codes(interpretResults({ physicalState: 'liquid', waterSolubility: 'floats', pH: 1 })),
    ).toEqual(['UN3265']);
    expect(
      codes(interpretResults({ physicalState: 'liquid', waterSolubility: 'soluble', pH: 13 })),
    ).toEqual(['UN3266']);
    expect(
      codes(interpretResults({ physicalState: 'liquid', waterSolubility: 'sinks', pH: 13 })),
    ).toEqual(['UN3267']);
    expect(codes(interpretResults({ physicalState: 'solid', pH: 13 }))).toContain('UN1759');
  });

  it('flammable solvent, halogenated or not', () => {
    const r = interpretResults({
      physicalState: 'liquid',
      waterSolubility: 'floats',
      ignites: true,
      halogen: false,
    });
    expect(r.categories).toEqual(['flammable', 'non-halogenated-organic']);
    expect(codes(r)).toEqual(['UN1993']);
    expect(rcra(r, 'D001')).toBe('possible');
    const measured = interpretResults({ physicalState: 'liquid', flashPointC: 10, halogen: true });
    expect(rcra(measured, 'D001')).toBe('meets');
    expect(measured.categories).toContain('halogenated-organic');
    expect(codes(interpretResults({ physicalState: 'liquid', ignites: true, pH: 1 }))).toEqual([
      'UN2924',
    ]);
  });

  it('water-reactive and violent reactions stop testing', () => {
    const r = interpretResults({ physicalState: 'solid', waterReaction: 'violent' });
    expect(codes(r)).toEqual(['UN2813']);
    expect(r.issues[0]!.severity).toBe('stop');
    expect(codes(interpretResults({ physicalState: 'liquid', waterReaction: 'gas' }))).toContain(
      'UN3148',
    );
  });

  it('peroxides by level', () => {
    expect(interpretResults({ physicalState: 'liquid', peroxidePpm: 10 }).categories).not.toContain(
      'peroxide-hazard',
    );
    expect(interpretResults({ physicalState: 'liquid', peroxidePpm: 50 }).issues[0]!.severity).toBe(
      'warning',
    );
    expect(
      interpretResults({ physicalState: 'liquid', peroxidePpm: 150 }).issues[0]!.severity,
    ).toBe('stop');
  });

  it('cyanide in acid is a stop condition; sulfide and PCB are flagged', () => {
    expect(
      interpretResults({ physicalState: 'liquid', pH: 1, cyanide: true }).issues.some(
        (i) => i.severity === 'stop',
      ),
    ).toBe(true);
    const r = interpretResults({
      physicalState: 'liquid',
      pH: 7,
      sulfide: true,
      pcb: true,
      cyanide: false,
    });
    expect(r.categories).toEqual(['sulfide', 'pcb']);
    expect(rcra(r, 'D003')).toBe('possible');
    expect(codes(r)).toEqual(['NA3082']);
  });

  it('nothing indicated still reminds about TC and listings', () => {
    const r = interpretResults({
      physicalState: 'liquid',
      waterSolubility: 'soluble',
      pH: 7,
      oxidizer: false,
      ignites: false,
      cyanide: false,
      sulfide: false,
      waterReaction: 'none',
    });
    expect(r.categories).toEqual(['no-hazard-indicated']);
    expect(r.issues[0]!.message).toMatch(/D004–D043/);
    expect(rcra(r, 'D003')).toBe('not-met');
    expect(codes(r)).toEqual([]);
  });

  it('untested properties stay unknown', () => {
    expect(rcra(interpretResults({ physicalState: 'liquid' }), 'D003')).toBe('unknown');
  });
});
