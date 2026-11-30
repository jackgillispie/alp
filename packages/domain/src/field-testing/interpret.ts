/**
 * Turn field screening results into hazard categories, RCRA characteristic findings, reactive
 * groups for compatibility, and candidate DOT n.o.s. descriptions to investigate.
 */
import type { ReactiveGroup } from '../packing/reactive-groups.ts';
import type { Finding, Issue } from '../regulatory/finding.ts';
import { evaluateCharacteristics, type PhysicalState } from '../regulatory/rcra.ts';

export interface FieldResults {
  physicalState: PhysicalState;
  waterReaction?: 'none' | 'heat' | 'gas' | 'fire' | 'violent';
  waterSolubility?: 'soluble' | 'floats' | 'sinks' | 'partial';
  pH?: number;
  oxidizer?: boolean;
  peroxidePpm?: number;
  /** Ignitability screen: ignites, does not ignite, or not done. */
  ignites?: boolean;
  /** Measured closed-cup flash point, if a lab or field tester result exists. */
  flashPointC?: number;
  cyanide?: boolean;
  sulfide?: boolean;
  halogen?: boolean;
  pcb?: boolean;
}

export type HazardCategory =
  | 'water-reactive'
  | 'oxidizer'
  | 'peroxide-hazard'
  | 'flammable'
  | 'corrosive-acid'
  | 'corrosive-base'
  | 'cyanide'
  | 'sulfide'
  | 'halogenated-organic'
  | 'non-halogenated-organic'
  | 'pcb'
  | 'no-hazard-indicated';

export interface DotCandidate {
  id: string;
  description: string;
  hazardClass: string;
  reason: string;
}

export interface Interpretation {
  categories: HazardCategory[];
  rcra: Finding[];
  reactiveGroups: ReactiveGroup[];
  dotCandidates: DotCandidate[];
  issues: Issue[];
}

/**
 * Candidate generic descriptions. The ids are verified against the imported 49 CFR 172.101 table
 * in the unit tests; the shipper still selects the most specific accurate description (172.101(c)).
 */
export const NOS: Record<string, { id: string; description: string; hazardClass: string }> = {
  flammableLiquid: { id: 'UN1993', description: 'Flammable liquids, n.o.s.', hazardClass: '3' },
  flammableCorrosive: {
    id: 'UN2924',
    description: 'Flammable liquids, corrosive, n.o.s.',
    hazardClass: '3',
  },
  corrosiveAcidicInorganic: {
    id: 'UN3264',
    description: 'Corrosive liquid, acidic, inorganic, n.o.s.',
    hazardClass: '8',
  },
  corrosiveAcidicOrganic: {
    id: 'UN3265',
    description: 'Corrosive liquid, acidic, organic, n.o.s.',
    hazardClass: '8',
  },
  corrosiveBasicInorganic: {
    id: 'UN3266',
    description: 'Corrosive liquid, basic, inorganic, n.o.s.',
    hazardClass: '8',
  },
  corrosiveBasicOrganic: {
    id: 'UN3267',
    description: 'Corrosive liquid, basic, organic, n.o.s.',
    hazardClass: '8',
  },
  corrosiveSolid: { id: 'UN1759', description: 'Corrosive solids, n.o.s.', hazardClass: '8' },
  oxidizingLiquid: { id: 'UN3139', description: 'Oxidizing liquid, n.o.s.', hazardClass: '5.1' },
  oxidizingSolid: { id: 'UN1479', description: 'Oxidizing solid, n.o.s.', hazardClass: '5.1' },
  waterReactiveLiquid: {
    id: 'UN3148',
    description: 'Water-reactive liquid, n.o.s.',
    hazardClass: '4.3',
  },
  waterReactiveSolid: {
    id: 'UN2813',
    description: 'Water-reactive solid, n.o.s.',
    hazardClass: '4.3',
  },
  hazardousWasteLiquid: {
    id: 'NA3082',
    description: 'Hazardous waste, liquid, n.o.s.',
    hazardClass: '9',
  },
  hazardousWasteSolid: {
    id: 'NA3077',
    description: 'Hazardous waste, solid, n.o.s.',
    hazardClass: '9',
  },
};

export function interpretResults(r: FieldResults): Interpretation {
  const categories: HazardCategory[] = [];
  const groups = new Set<ReactiveGroup>();
  const dot: DotCandidate[] = [];
  const issues: Issue[] = [];
  const liquid = r.physicalState === 'liquid' || r.physicalState === 'sludge';
  const add = (key: keyof typeof NOS, reason: string) => {
    const n = NOS[key]!;
    if (!dot.some((d) => d.id === n.id)) dot.push({ ...n, reason });
  };

  const waterReactive = r.waterReaction !== undefined && r.waterReaction !== 'none';
  if (waterReactive) {
    categories.push('water-reactive');
    groups.add('water-reactive');
    add(
      liquid ? 'waterReactiveLiquid' : 'waterReactiveSolid',
      `Reaction with water: ${r.waterReaction}.`,
    );
    if (r.waterReaction === 'fire' || r.waterReaction === 'violent') {
      issues.push({
        severity: 'stop',
        message:
          'Violent reaction or ignition with water. Do not continue aqueous testing; package dry and isolated per your SOP.',
      });
    }
  }

  if (r.peroxidePpm !== undefined && r.peroxidePpm >= 25) {
    categories.push('peroxide-hazard');
    groups.add('peroxide-former');
    issues.push(
      r.peroxidePpm > 100
        ? {
            severity: 'stop',
            message: `Peroxides ${r.peroxidePpm} ppm (> 100 ppm). Stop; arrange specialist stabilization before handling.`,
          }
        : {
            severity: 'warning',
            message: `Peroxides ${r.peroxidePpm} ppm. Do not concentrate; pack promptly and isolated.`,
          },
    );
  }

  if (r.oxidizer) {
    categories.push('oxidizer');
    groups.add('oxidizer');
    add(liquid ? 'oxidizingLiquid' : 'oxidizingSolid', 'Positive KI-starch oxidizer screen.');
  }

  const flammable = r.ignites === true || (r.flashPointC !== undefined && r.flashPointC < 60);
  if (flammable && liquid) {
    categories.push('flammable');
    groups.add('flammable-organic');
  }

  const acid = r.pH !== undefined && r.pH <= 2;
  const base = r.pH !== undefined && r.pH >= 12.5;
  const organic = r.waterSolubility === 'floats' || r.waterSolubility === 'sinks' || flammable;
  if (acid) {
    categories.push('corrosive-acid');
    groups.add(organic ? 'acid-organic' : 'acid-mineral-nonoxidizing');
    if (r.oxidizer && !organic) groups.add('acid-mineral-oxidizing');
  }
  if (base) {
    categories.push('corrosive-base');
    groups.add('base');
  }
  if (liquid && !organic) groups.add('aqueous');

  if (flammable && liquid) {
    if (acid || base) add('flammableCorrosive', 'Ignitable and corrosive pH.');
    else
      add(
        'flammableLiquid',
        r.flashPointC !== undefined
          ? `Flash point ${r.flashPointC} °C.`
          : 'Positive ignitability screen.',
      );
  }
  if ((acid || base) && liquid && !flammable) {
    const key = acid
      ? organic
        ? 'corrosiveAcidicOrganic'
        : 'corrosiveAcidicInorganic'
      : organic
        ? 'corrosiveBasicOrganic'
        : 'corrosiveBasicInorganic';
    add(
      key,
      `pH ${r.pH}. Class 8 assignment requires skin-corrosion or steel-corrosion data (49 CFR 173.136–173.137); pH indicates likelihood only.`,
    );
  }
  if ((acid || base) && !liquid)
    add(
      'corrosiveSolid',
      `pH ${r.pH} of 1:1 extract. Class 8 assignment requires corrosion data (173.137).`,
    );

  if (r.cyanide) {
    categories.push('cyanide');
    groups.add('cyanide');
    if (acid)
      issues.push({
        severity: 'stop',
        message:
          'Cyanide detected in an acidic material: hydrogen cyanide risk. Stop and ventilate.',
      });
  }
  if (r.sulfide) {
    categories.push('sulfide');
    groups.add('sulfide');
  }
  if (r.halogen) {
    categories.push('halogenated-organic');
    groups.add('halogenated-organic');
  } else if (organic) {
    categories.push('non-halogenated-organic');
  }
  if (r.pcb) {
    categories.push('pcb');
    issues.push({
      severity: 'warning',
      message: 'PCB screen positive: manage under TSCA 40 CFR 761 pending laboratory confirmation.',
    });
  }

  const rcra = evaluateCharacteristics({
    physicalState: r.physicalState,
    ...(r.flashPointC !== undefined && { flashPointC: r.flashPointC }),
    ...(r.pH !== undefined && { pH: r.pH }),
    aqueous: liquid && !organic,
    // Leave untested properties undefined so they report "unknown" rather than "not met".
    oxidizer: r.oxidizer,
    waterReactive: r.waterReaction === undefined ? undefined : waterReactive,
    violentWithWater: waterReactive,
    cyanideBearing: r.cyanide,
    sulfideBearing: r.sulfide,
  });
  // A positive ignitability screen without a flash point is presumptive, not "meets".
  if (r.ignites && r.flashPointC === undefined && liquid) {
    const d001 = rcra.find((f) => f.code === 'D001')!;
    if (d001.certainty !== 'meets') {
      d001.certainty = 'possible';
      d001.basis =
        'Positive field ignitability screen. Confirm flash point < 60 °C by SW-846 1010B/1020C, or manage as D001.';
    }
  }

  if (categories.length === 0) {
    categories.push('no-hazard-indicated');
    issues.push({
      severity: 'info',
      message:
        'No characteristic hazard indicated by field screens. Toxicity characteristic (D004–D043) and listed-waste status still require generator knowledge or TCLP before managing as non-hazardous.',
    });
  }
  if (dot.length === 0 && rcra.some((f) => f.certainty === 'meets' || f.certainty === 'possible')) {
    add(
      liquid ? 'hazardousWasteLiquid' : 'hazardousWasteSolid',
      'RCRA hazardous waste that may not meet any DOT hazard class 1–8.',
    );
  }

  return { categories, rcra, reactiveGroups: [...groups], dotCandidates: dot, issues };
}
