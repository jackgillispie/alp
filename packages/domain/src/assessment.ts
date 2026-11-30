/**
 * Combine what is known about an identified chemical (from PubChem or the user) with the bundled
 * regulations into one assessment for the chemist to review.
 */
import { isValidCas } from './identify/identifiers.ts';
import { suggestReactiveGroups, type ReactiveGroup } from './packing/reactive-groups.ts';
import {
  classifyFlammableLiquid,
  inhalationHazard,
  primaryClass,
  subsidiaryHazards,
  type FlammableLiquidResult,
} from './regulatory/dot.ts';
import type { Finding, Issue } from './regulatory/finding.ts';
import {
  dotClassHints,
  ghsFlags,
  type DotClassHint,
  type HazardStatement,
} from './regulatory/ghs.ts';
import { evaluateToxicity } from './regulatory/rcra.ts';
import type { RegulatoryIndex } from './regulatory/regulatory-index.ts';
import type {
  HmtEntry,
  ListedWaste,
  MarinePollutant,
  ReportableQuantity,
} from './regulatory/types.ts';

export interface ChemicalProfile {
  /** PubChem compound id, when identified through PubChem. */
  cid?: number;
  name: string;
  synonyms: string[];
  cas: string[];
  formula?: string;
  molecularWeight?: number;
  unNumbers: string[];
  hazardStatements: HazardStatement[];
  pictograms: string[];
  signalWord?: string;
  flashPointC?: number;
  boilingPointC?: number;
  /** Where each part of the profile came from, shown to the user. */
  sources: { name: string; url: string }[];
}

export interface DotDescription {
  entry: HmtEntry;
  matchedBy: 'id' | 'name';
  subsidiaryHazards: string[];
  inhalationHazard: { pih: boolean; zone: string | null };
}

export interface Assessment {
  profile: ChemicalProfile;
  rcra: {
    listed: { waste: ListedWaste; matchedBy: 'cas' | 'name' }[];
    toxicity: Finding[];
  };
  dot: {
    descriptions: DotDescription[];
    flammableLiquid: FlammableLiquidResult;
    ghsHints: DotClassHint[];
    reportableQuantity?: ReportableQuantity;
    marinePollutant?: MarinePollutant;
  };
  reactiveGroups: ReactiveGroup[];
  issues: Issue[];
  sources: { citation: string; url: string; ecfrDate: string }[];
}

/** How many synonyms to try for name-based regulatory matches; PubChem lists hundreds. */
const NAME_MATCH_LIMIT = 25;

export function assessChemical(profile: ChemicalProfile, index: RegulatoryIndex): Assessment {
  const names = [profile.name, ...profile.synonyms.slice(0, NAME_MATCH_LIMIT)];
  const cas = profile.cas.filter(isValidCas);
  const issues: Issue[] = [];

  const listed = index.listedWastes(cas, names);
  const toxicity = evaluateToxicity(index.toxicityConstituents(cas, names));

  const descriptions: DotDescription[] = [];
  const seen = new Set<HmtEntry>();
  const push = (entry: HmtEntry, matchedBy: 'id' | 'name') => {
    if (seen.has(entry) || !entry.hazardClass || entry.hazardClass === 'Forbidden') return;
    seen.add(entry);
    descriptions.push({
      entry,
      matchedBy,
      subsidiaryHazards: subsidiaryHazards(entry.labelCodes, entry.hazardClass),
      inhalationHazard: inhalationHazard(entry.specialProvisions),
    });
  };
  for (const name of names) index.hmtByProperShippingName(name).forEach((e) => push(e, 'name'));
  for (const id of profile.unNumbers) index.hmtByIdNumber(id).forEach((e) => push(e, 'id'));

  const flags = ghsFlags(profile.hazardStatements);
  const pih = descriptions.filter((d) => d.inhalationHazard.pih);
  if (pih.length) {
    const which = pih.map((d) => `${d.entry.id} ${d.entry.description}`).join('; ');
    issues.push({
      severity: 'warning',
      message: `Poison-inhalation hazard (PIH) entries: ${which}. If one of these describes the material, lab packs are prohibited and shipping papers need the inhalation hazard statement.`,
      citation: '49 CFR 173.12(b)(3); 172.203(m)',
    });
  } else if (flags.possibleInhalationHazard) {
    issues.push({
      severity: 'warning',
      message:
        'GHS H330 (fatal if inhaled): check whether the material meets the DOT poison-inhalation-hazard definition.',
      citation: '49 CFR 173.132–173.133',
    });
  }
  if (flags.pyrophoric)
    issues.push({
      severity: 'warning',
      message:
        'Pyrophoric: do not expose to air; package under inert atmosphere per its HMT packaging section.',
    });
  if (flags.explosiveOrSelfReactive)
    issues.push({
      severity: 'warning',
      message:
        'Explosive or self-reactive hazard statements: confirm the material is not forbidden and get specialist help before moving.',
    });
  if (listed.some((l) => l.waste.list === 'P')) {
    issues.push({
      severity: 'info',
      message:
        'P-listed (acute hazardous) when discarded unused: 1 kg/month acute hazardous waste threshold applies to generator category, and empty containers need triple rinsing to be RCRA-empty.',
      citation: '40 CFR 261.33(e); 261.7(b)(3); 262.13',
    });
  }
  if (listed.some((l) => l.matchedBy === 'name')) {
    issues.push({
      severity: 'info',
      message: 'Some listings matched by name only. Confirm with the CAS number.',
    });
  }
  if (descriptions.length === 0) {
    issues.push({
      severity: 'info',
      message:
        'No HMT entry matched by name or UN number. Select an appropriate generic (n.o.s.) description after classifying the hazards.',
      citation: '49 CFR 172.101(c); 173.2a',
    });
  }

  const reactiveGroups = suggestReactiveGroups({
    name: profile.name,
    hazardStatements: profile.hazardStatements,
    ...(descriptions[0] && {
      hazardClass: primaryClass(descriptions[0].entry.hazardClass),
      subsidiary: descriptions[0].subsidiaryHazards,
    }),
  });
  if (flags.peroxideFormer && !reactiveGroups.includes('peroxide-former'))
    reactiveGroups.push('peroxide-former');

  const reportableQuantity = index.reportableQuantity(names);
  const marinePollutant = index.marinePollutant(names);
  const d = index.data;

  return {
    profile,
    rcra: { listed, toxicity },
    dot: {
      descriptions,
      flammableLiquid: classifyFlammableLiquid(profile.flashPointC, profile.boilingPointC),
      ghsHints: dotClassHints(profile.hazardStatements),
      ...(reportableQuantity && { reportableQuantity }),
      ...(marinePollutant && { marinePollutant }),
    },
    reactiveGroups,
    issues,
    sources: [d.listed, d.toxicity, d.hmt, d.reportableQuantities, d.marinePollutants].map((s) => ({
      citation: s.source.citation,
      url: s.source.url,
      ecfrDate: s.source.ecfrDate,
    })),
  };
}
