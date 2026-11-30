import { describe, expect, it } from 'vitest';
import {
  classifyFlammableLiquid,
  inhalationHazard,
  primaryClass,
  requiresTechnicalName,
  subsidiaryHazards,
} from './dot.ts';
import { dotClassHints, ghsFlags, hazardCodes, parseHazardStatements } from './ghs.ts';
import {
  evaluateCharacteristics,
  evaluateCorrosivity,
  evaluateIgnitability,
  evaluateReactivity,
  evaluateToxicity,
} from './rcra.ts';
import { cToF, parseTemperatureC, summarizeTemperatures } from './temperature.ts';

describe('temperature parsing', () => {
  it.each([
    ['0 °F (NTP, 1992)', -17.8],
    ['-18 °C', -18],
    ['-16.99 °C (1.42 °F) - closed cup', -16.99],
    ['56.00 to 57.00 °C. @ 760.00 mm Hg', 56],
    ['133 °F at 760 mmHg', 56.1],
    ['300 K', 26.9],
    ['100 deg C', 100],
    ['no data', null],
  ])('%s → %s', (input, expected) => expect(parseTemperatureC(input)).toBe(expected));

  it('summarizes to the conservative (lowest) value', () => {
    expect(summarizeTemperatures(['-20 °C', '0 °F', 'n/a'])).toEqual({
      lowestC: -20,
      highestC: -17.8,
      count: 2,
    });
    expect(summarizeTemperatures(['n/a'])).toBeNull();
    expect(cToF(60)).toBe(140);
  });
});

describe('GHS', () => {
  const statements = parseHazardStatements([
    'H225: Highly Flammable liquid and vapor [Danger Flammable liquids]',
    'H302+H312: Harmful if swallowed or in contact with skin',
    'H314 (100%): Causes severe skin burns',
    'EUH019: May form explosive peroxides',
    'H225: duplicate',
    'not a statement',
  ]);

  it('parses and de-duplicates statements', () => {
    expect(statements.map((s) => s.code)).toEqual(['H225', 'H302+H312', 'H314', 'EUH019']);
    expect(statements[0]!.text).toBe('Highly Flammable liquid and vapor');
    expect([...hazardCodes(statements)]).toEqual(['H225', 'H302', 'H312', 'H314', 'EUH019']);
  });

  it('suggests DOT classes as hints', () => {
    expect(dotClassHints(statements).map((h) => h.hazardClass)).toEqual(['3', '8']);
  });

  it('derives flags', () => {
    expect(ghsFlags(statements)).toMatchObject({
      corrosive: true,
      peroxideFormer: true,
      oxidizer: false,
      possibleInhalationHazard: false,
    });
    const pih = parseHazardStatements([
      'H330: Fatal if inhaled',
      'H250: Catches fire spontaneously',
      'H261: water',
      'H272: oxidizer',
      'H241: heat',
    ]);
    expect(ghsFlags(pih)).toMatchObject({
      possibleInhalationHazard: true,
      pyrophoric: true,
      waterReactive: true,
      oxidizer: true,
      explosiveOrSelfReactive: true,
      acuteToxic: true,
    });
  });
});

describe('RCRA characteristics', () => {
  it('D001: liquid flash point below 60 °C', () => {
    expect(evaluateIgnitability({ physicalState: 'liquid', flashPointC: -20 }).certainty).toBe(
      'meets',
    );
    expect(evaluateIgnitability({ physicalState: 'liquid', flashPointC: 60 }).certainty).toBe(
      'not-met',
    );
  });

  it('D001: aqueous alcohol exclusion', () => {
    const r = evaluateIgnitability({
      physicalState: 'liquid',
      flashPointC: 40,
      aqueous: true,
      alcoholPercent: 10,
      waterPercent: 85,
    });
    expect(r).toMatchObject({ certainty: 'not-met', citation: '40 CFR 261.21(a)(1)' });
  });

  it('D001: oxidizers, compressed gases, solids and unknowns', () => {
    expect(evaluateIgnitability({ oxidizer: true }).citation).toBe('40 CFR 261.21(a)(4)');
    expect(evaluateIgnitability({ ignitableCompressedGas: true }).certainty).toBe('meets');
    expect(evaluateIgnitability({ physicalState: 'solid', ignitableSolid: true }).certainty).toBe(
      'possible',
    );
    expect(evaluateIgnitability({ physicalState: 'liquid' }).basis).toMatch(/1010B/);
    expect(evaluateIgnitability({}).certainty).toBe('unknown');
  });

  it.each([
    [1.5, 'meets'],
    [2, 'meets'],
    [2.1, 'not-met'],
    [12.4, 'not-met'],
    [12.5, 'meets'],
  ])('D002: aqueous pH %s → %s', (pH, certainty) => {
    expect(evaluateCorrosivity({ physicalState: 'liquid', aqueous: true, pH }).certainty).toBe(
      certainty,
    );
  });

  it('D002: solids and missing pH', () => {
    expect(evaluateCorrosivity({ physicalState: 'solid', pH: 1 }).certainty).toBe('not-met');
    expect(evaluateCorrosivity({ physicalState: 'solid' }).basis).toMatch(/aqueous phase/);
    expect(evaluateCorrosivity({ physicalState: 'liquid' }).certainty).toBe('unknown');
  });

  it('D003 is narrative: possible, never meets', () => {
    expect(evaluateReactivity({ cyanideBearing: true }).certainty).toBe('possible');
    expect(evaluateReactivity({ explosive: true, sulfideBearing: true }).citation).toContain(
      '261.23(a)(5)',
    );
    expect(
      evaluateReactivity({ waterReactive: false, cyanideBearing: false, sulfideBearing: false })
        .certainty,
    ).toBe('not-met');
    expect(evaluateReactivity({}).certainty).toBe('unknown');
  });

  it('TC: presence is possible; the 20x rule can rule it out', () => {
    const benzene = {
      code: 'D018',
      contaminant: 'Benzene',
      cas: '71-43-2',
      regulatoryLevelMgL: 0.5,
    };
    expect(evaluateToxicity([benzene])[0]!.certainty).toBe('possible');
    expect(evaluateToxicity([benzene], { D018: 5 })[0]!.certainty).toBe('not-met');
    expect(evaluateToxicity([benzene], { D018: 50 })[0]!.certainty).toBe('possible');
  });

  it('evaluates all three characteristics', () => {
    expect(evaluateCharacteristics({}).map((f) => f.code)).toEqual(['D001', 'D002', 'D003']);
  });
});

describe('DOT helpers', () => {
  it.each([
    [-20, 56, '3', 'II'], // acetone
    [-45, 34.6, '3', 'I'], // diethyl ether
    [30, 120, '3', 'III'],
    [23, 100, '3', 'III'],
    [22.9, 100, '3', 'II'],
    [70, 200, 'Combustible liquid', 'III'],
    [100, 200, null, null],
  ])('flash %s °C / IBP %s °C → %s PG %s', (fp, bp, cls, pg) => {
    expect(classifyFlammableLiquid(fp, bp)).toMatchObject({ hazardClass: cls, packingGroup: pg });
  });

  it('needs boiling point for PG and flash point for anything', () => {
    expect(classifyFlammableLiquid(10, undefined)).toMatchObject({
      hazardClass: '3',
      packingGroup: null,
      certainty: 'possible',
    });
    expect(classifyFlammableLiquid(undefined, 50).certainty).toBe('unknown');
  });

  it('parses classes and subsidiary labels', () => {
    expect(primaryClass('1.1D')).toBe('1.1');
    expect(primaryClass('Comb liq')).toBe('Comb liq');
    expect(subsidiaryHazards(['3', '8'], '3')).toEqual(['8']);
    expect(subsidiaryHazards(['6.1', '3', '8'], '6.1')).toEqual(['3', '8']);
    expect(requiresTechnicalName(['G'])).toBe(true);
  });

  it('reads PIH zones from special provisions (172.102(c)(1))', () => {
    expect(inhalationHazard(['1', 'B9'])).toEqual({ pih: true, zone: 'A' });
    expect(inhalationHazard(['3'])).toEqual({ pih: true, zone: 'C' });
    expect(inhalationHazard(['4'])).toEqual({ pih: true, zone: 'D' });
    expect(inhalationHazard(['6'])).toEqual({ pih: true, zone: null });
    expect(inhalationHazard(['IB2'])).toEqual({ pih: false, zone: null });
  });
});
