/**
 * RCRA hazardous waste characteristics, 40 CFR 261 Subpart C. Listed-waste lookups live in
 * RegulatoryIndex; this module evaluates what the chemist knows or measured about a material.
 */
import type { Finding } from './finding.ts';
import type { ToxicityCharacteristic } from './types.ts';

export type PhysicalState = 'solid' | 'liquid' | 'gas' | 'sludge';

export interface WasteProperties {
  physicalState?: PhysicalState;
  /** Closed-cup flash point. */
  flashPointC?: number;
  /** pH of the waste (aqueous) or of a 1:1 aqueous extract. */
  pH?: number;
  aqueous?: boolean;
  /** Percent alcohol by volume, for the 261.21(a)(1) aqueous-alcohol exclusion. */
  alcoholPercent?: number;
  waterPercent?: number;
  oxidizer?: boolean;
  waterReactive?: boolean;
  /** Reacts violently, forms explosive mixtures, or generates toxic gas with water. */
  violentWithWater?: boolean;
  cyanideBearing?: boolean;
  sulfideBearing?: boolean;
  explosive?: boolean;
  /** Spontaneously combustible / ignitable through friction, moisture or spontaneous change. */
  ignitableSolid?: boolean;
  ignitableCompressedGas?: boolean;
}

const D001 = 'Ignitability';
const D002 = 'Corrosivity';
const D003 = 'Reactivity';

export function evaluateIgnitability(p: WasteProperties): Finding {
  const base = { code: 'D001', title: D001 };
  if (p.oxidizer) {
    return {
      ...base,
      certainty: 'meets',
      basis: 'Material is an oxidizer as defined in 49 CFR 173.127.',
      citation: '40 CFR 261.21(a)(4)',
    };
  }
  if (p.ignitableCompressedGas) {
    return {
      ...base,
      certainty: 'meets',
      basis: 'Ignitable compressed gas.',
      citation: '40 CFR 261.21(a)(3)',
    };
  }
  if (p.physicalState === 'liquid' && p.flashPointC !== undefined) {
    const excluded = p.aqueous && (p.alcoholPercent ?? 100) < 24 && (p.waterPercent ?? 0) >= 50;
    if (p.flashPointC < 60 && !excluded) {
      return {
        ...base,
        certainty: 'meets',
        basis: `Liquid with flash point ${p.flashPointC} °C, below 60 °C (140 °F).`,
        citation: '40 CFR 261.21(a)(1)',
      };
    }
    if (p.flashPointC < 60 && excluded) {
      return {
        ...base,
        certainty: 'not-met',
        basis: 'Aqueous solution with <24% alcohol by volume and ≥50% water is excluded.',
        citation: '40 CFR 261.21(a)(1)',
      };
    }
    return {
      ...base,
      certainty: 'not-met',
      basis: `Flash point ${p.flashPointC} °C is at or above 60 °C (140 °F).`,
      citation: '40 CFR 261.21(a)(1)',
    };
  }
  if (p.ignitableSolid) {
    return {
      ...base,
      certainty: 'possible',
      basis:
        'Non-liquid that may cause fire through friction, absorption of moisture, or spontaneous chemical change; confirm it burns vigorously and persistently.',
      citation: '40 CFR 261.21(a)(2)',
    };
  }
  if (p.physicalState === 'liquid' || p.physicalState === 'sludge') {
    return {
      ...base,
      certainty: 'unknown',
      basis:
        'Flash point not known. Determine by Pensky-Martens (SW-846 1010B) or Setaflash (SW-846 1020C) closed cup.',
      citation: '40 CFR 261.21(a)(1)',
    };
  }
  return {
    ...base,
    certainty: 'unknown',
    basis: 'Insufficient information to evaluate ignitability.',
    citation: '40 CFR 261.21',
  };
}

export function evaluateCorrosivity(p: WasteProperties): Finding {
  const base = { code: 'D002', title: D002, citation: '40 CFR 261.22(a)(1)' };
  if (p.pH === undefined) {
    const solid = p.physicalState === 'solid';
    return {
      ...base,
      certainty: 'unknown',
      basis: solid
        ? 'Corrosivity applies to aqueous wastes and liquids; check pH of any free liquid or aqueous phase (SW-846 9040C/9041A).'
        : 'pH not known. Measure with SW-846 9040C (electrode) or 9041A (pH paper).',
    };
  }
  if (p.physicalState === 'solid' && !p.aqueous) {
    return {
      ...base,
      certainty: 'not-met',
      basis: `pH ${p.pH} measured on a solid; D002 applies to aqueous wastes and liquids. A 1:1 extract pH indicates likely DOT Class 8 behavior only.`,
    };
  }
  if (p.pH <= 2 || p.pH >= 12.5) {
    return {
      ...base,
      certainty: 'meets',
      basis: `Aqueous pH ${p.pH} is ${p.pH <= 2 ? '≤ 2' : '≥ 12.5'}.`,
    };
  }
  return {
    ...base,
    certainty: 'not-met',
    basis: `Aqueous pH ${p.pH} is between 2 and 12.5. (Steel corrosion rate > 6.35 mm/yr, 261.22(a)(2), not evaluated.)`,
  };
}

export function evaluateReactivity(p: WasteProperties): Finding {
  const base = { code: 'D003', title: D003 };
  const reasons: [boolean | undefined, string, string][] = [
    [p.explosive, 'Capable of detonation or explosive reaction.', '40 CFR 261.23(a)(6)-(8)'],
    [
      p.violentWithWater,
      'Reacts violently with water or forms potentially explosive mixtures / toxic gases with water.',
      '40 CFR 261.23(a)(2)-(4)',
    ],
    [
      p.cyanideBearing,
      'Cyanide-bearing waste that can generate toxic gases at pH 2–12.5.',
      '40 CFR 261.23(a)(5)',
    ],
    [
      p.sulfideBearing,
      'Sulfide-bearing waste that can generate toxic gases at pH 2–12.5.',
      '40 CFR 261.23(a)(5)',
    ],
  ];
  const hits = reasons.filter(([flag]) => flag);
  if (hits.length) {
    return {
      ...base,
      certainty: 'possible',
      basis: `${hits.map(([, b]) => b).join(' ')} D003 is a narrative standard; confirm with generator knowledge.`,
      citation: hits.map(([, , c]) => c).join('; '),
    };
  }
  if (p.waterReactive === false && p.cyanideBearing === false && p.sulfideBearing === false) {
    return {
      ...base,
      certainty: 'not-met',
      basis: 'No water reactivity, cyanide or sulfide indicated by field tests.',
      citation: '40 CFR 261.23',
    };
  }
  return {
    ...base,
    certainty: 'unknown',
    basis: 'Reactivity not evaluated.',
    citation: '40 CFR 261.23',
  };
}

/**
 * Toxicity characteristic constituents present by CAS. Presence is "possible" only: D004–D043
 * require TCLP (SW-846 1311) results at or above the regulatory level, or generator knowledge.
 */
export function evaluateToxicity(
  matches: ToxicityCharacteristic[],
  totalMgPerKg?: Record<string, number>,
): Finding[] {
  return matches.map((tc) => {
    const total = totalMgPerKg?.[tc.code];
    // For a 100% solid, the TCLP extract is a 20:1 dilution, so total/20 bounds the leachate.
    if (total !== undefined && total / 20 < tc.regulatoryLevelMgL) {
      return {
        code: tc.code,
        title: `Toxicity: ${tc.contaminant}`,
        certainty: 'not-met' as const,
        basis: `Total ${total} mg/kg ÷ 20 = ${total / 20} mg/L, below ${tc.regulatoryLevelMgL} mg/L; TCLP cannot exceed the limit.`,
        citation: '40 CFR 261.24; SW-846 Method 1311 §1.2',
      };
    }
    return {
      code: tc.code,
      title: `Toxicity: ${tc.contaminant}`,
      certainty: 'possible' as const,
      basis: `Contains ${tc.contaminant} (regulatory level ${tc.regulatoryLevelMgL} mg/L TCLP). Confirm by TCLP (SW-846 1311) or generator knowledge.`,
      citation: '40 CFR 261.24',
    };
  });
}

export function evaluateCharacteristics(p: WasteProperties): Finding[] {
  return [evaluateIgnitability(p), evaluateCorrosivity(p), evaluateReactivity(p)];
}
