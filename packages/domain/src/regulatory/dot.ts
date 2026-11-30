/**
 * DOT hazard class helpers that can be decided from measured properties alone.
 * 49 CFR 173.120 (flammable/combustible liquid) and 173.121 (Class 3 packing groups).
 */
import type { Finding } from './finding.ts';

export interface FlammableLiquidResult extends Finding {
  hazardClass: '3' | 'Combustible liquid' | null;
  packingGroup: 'I' | 'II' | 'III' | null;
}

export function classifyFlammableLiquid(
  flashPointC: number | undefined,
  initialBoilingPointC: number | undefined,
): FlammableLiquidResult {
  const base = { code: 'DOT-3', title: 'Flammable / combustible liquid' };
  if (flashPointC === undefined) {
    return {
      ...base,
      hazardClass: null,
      packingGroup: null,
      certainty: 'unknown',
      basis: 'Flash point unknown.',
      citation: '49 CFR 173.120',
    };
  }
  if (flashPointC <= 60) {
    if (initialBoilingPointC === undefined) {
      return {
        ...base,
        hazardClass: '3',
        packingGroup: null,
        certainty: 'possible',
        basis: `Flash point ${flashPointC} °C ≤ 60 °C. Initial boiling point needed to assign packing group (PG I if ≤ 35 °C). Check the 173.120(a)(1)–(5) exceptions (e.g. >90% water, does not sustain combustion).`,
        citation: '49 CFR 173.120(a), 173.121(a)(1)',
      };
    }
    const pg = initialBoilingPointC <= 35 ? 'I' : flashPointC < 23 ? 'II' : 'III';
    return {
      ...base,
      hazardClass: '3',
      packingGroup: pg,
      certainty: 'meets',
      basis: `Flash point ${flashPointC} °C, initial boiling point ${initialBoilingPointC} °C → PG ${pg}.`,
      citation: '49 CFR 173.120(a), 173.121(a)(1)',
    };
  }
  if (flashPointC < 93) {
    return {
      ...base,
      hazardClass: 'Combustible liquid',
      packingGroup: 'III',
      certainty: 'meets',
      basis: `Flash point ${flashPointC} °C is above 60 °C and below 93 °C. A flammable liquid with flash point ≥ 38 °C may be reclassed as combustible for domestic highway/rail (173.120(b)(2)).`,
      citation: '49 CFR 173.120(b)',
    };
  }
  return {
    ...base,
    hazardClass: null,
    packingGroup: null,
    certainty: 'not-met',
    basis: `Flash point ${flashPointC} °C is at or above 93 °C.`,
    citation: '49 CFR 173.120',
  };
}

/** Primary class from a column (3) value such as "1.1D", "2.3", "Comb liq", "Forbidden". */
export function primaryClass(hazardClass: string): string {
  const m = /^(\d(?:\.\d)?)/.exec(hazardClass.trim());
  return m ? m[1]! : hazardClass.trim();
}

/** Subsidiary hazards from column (6) label codes (the first code is the primary label). */
export function subsidiaryHazards(labelCodes: string[], hazardClass: string): string[] {
  const primary = primaryClass(hazardClass);
  return labelCodes
    .map((c) => c.trim())
    .filter((c) => /^\d(\.\d)?$/.test(c) && c !== primary && primaryClass(c) !== primary);
}

/** Symbol "+" fixes the PSN, "I" is international-only, "D" domestic, "W" water, "A" air, "G" requires technical name. */
export function requiresTechnicalName(symbols: string[]): boolean {
  return symbols.includes('G');
}

export interface InhalationHazard {
  pih: boolean;
  /** Hazard zone when the special provision states one; null for SP 6 (zone not specified). */
  zone: 'A' | 'B' | 'C' | 'D' | null;
}

/**
 * Special provisions 1–4 mark poison-inhalation-hazard materials in Hazard Zones A–D, and 6 marks
 * PIH without a zone (49 CFR 172.102(c)(1)).
 */
export function inhalationHazard(specialProvisions: string[]): InhalationHazard {
  const zones: Record<string, 'A' | 'B' | 'C' | 'D'> = { '1': 'A', '2': 'B', '3': 'C', '4': 'D' };
  for (const sp of specialProvisions) {
    if (zones[sp]) return { pih: true, zone: zones[sp]! };
  }
  return { pih: specialProvisions.includes('6'), zone: null };
}
