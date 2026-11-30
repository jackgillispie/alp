/**
 * GHS hazard statements → screening hints. GHS (OSHA HazCom, 29 CFR 1910.1200) and DOT
 * classification use different criteria, so these are candidates to investigate, never a DOT
 * classification. Shippers must classify per 49 CFR 173 Subpart D.
 */

export interface HazardStatement {
  code: string;
  text: string;
}

export interface DotClassHint {
  hazardClass: string;
  reason: string;
}

/** Extract `H225`, `H314`, `H302+H312` style codes from statement strings. */
export function parseHazardStatements(lines: string[]): HazardStatement[] {
  const seen = new Map<string, HazardStatement>();
  for (const line of lines) {
    const m = /^((?:EU)?H\d{3}[A-Za-z]{0,2}(?:\+H\d{3}[A-Za-z]{0,2})*)\s*[:(]?\s*(.*)$/.exec(
      line.trim(),
    );
    if (!m) continue;
    const code = m[1]!;
    if (!seen.has(code)) {
      seen.set(code, {
        code,
        text: m[2]!
          .replace(/\s*\[.*\]\s*$/, '')
          .replace(/\)$/, '')
          .trim(),
      });
    }
  }
  return [...seen.values()];
}

/** Individual H codes, splitting combined statements like `H302+H312`. */
export function hazardCodes(statements: HazardStatement[]): Set<string> {
  return new Set(
    statements.flatMap((s) => s.code.split('+').map((c) => /^(?:EU)?H\d{3}/.exec(c)![0])),
  );
}

const RULES: { codes: string[]; hazardClass: string; reason: string }[] = [
  {
    codes: ['H200', 'H201', 'H202', 'H203', 'H204', 'H205'],
    hazardClass: '1',
    reason: 'GHS explosive',
  },
  { codes: ['H220', 'H221'], hazardClass: '2.1', reason: 'GHS flammable gas' },
  { codes: ['H280', 'H281'], hazardClass: '2.2', reason: 'GHS gas under pressure' },
  { codes: ['H270'], hazardClass: '2.2', reason: 'GHS oxidizing gas (subsidiary 5.1)' },
  { codes: ['H224', 'H225', 'H226'], hazardClass: '3', reason: 'GHS flammable liquid' },
  { codes: ['H228'], hazardClass: '4.1', reason: 'GHS flammable solid' },
  {
    codes: ['H240', 'H241', 'H242'],
    hazardClass: '4.1',
    reason: 'GHS self-reactive / heat-sensitive (or 5.2 if an organic peroxide)',
  },
  { codes: ['H250'], hazardClass: '4.2', reason: 'GHS pyrophoric' },
  { codes: ['H251', 'H252'], hazardClass: '4.2', reason: 'GHS self-heating' },
  {
    codes: ['H260', 'H261'],
    hazardClass: '4.3',
    reason: 'GHS emits flammable gas in contact with water',
  },
  { codes: ['H271', 'H272'], hazardClass: '5.1', reason: 'GHS oxidizer' },
  {
    codes: ['H300', 'H301', 'H310', 'H311', 'H330', 'H331'],
    hazardClass: '6.1',
    reason: 'GHS acute toxicity (categories 1–3)',
  },
  {
    codes: ['H314', 'H290'],
    hazardClass: '8',
    reason: 'GHS skin corrosion or corrosive to metals',
  },
  {
    codes: ['H400', 'H410', 'H411'],
    hazardClass: '9',
    reason: 'GHS aquatic hazard (environmentally hazardous / marine pollutant)',
  },
];

export function dotClassHints(statements: HazardStatement[]): DotClassHint[] {
  const codes = hazardCodes(statements);
  const out: DotClassHint[] = [];
  for (const rule of RULES) {
    const hit = rule.codes.filter((c) => codes.has(c));
    if (hit.length && !out.some((o) => o.hazardClass === rule.hazardClass)) {
      out.push({ hazardClass: rule.hazardClass, reason: `${rule.reason} (${hit.join(', ')})` });
    }
  }
  return out;
}

export interface GhsFlags {
  /** H330 "Fatal if inhaled": may be a DOT poison-inhalation-hazard (PIH) material. */
  possibleInhalationHazard: boolean;
  pyrophoric: boolean;
  waterReactive: boolean;
  oxidizer: boolean;
  explosiveOrSelfReactive: boolean;
  corrosive: boolean;
  acuteToxic: boolean;
  /** EUH019 "May form explosive peroxides". */
  peroxideFormer: boolean;
}

export function ghsFlags(statements: HazardStatement[]): GhsFlags {
  const c = hazardCodes(statements);
  const any = (...codes: string[]) => codes.some((x) => c.has(x));
  return {
    possibleInhalationHazard: any('H330'),
    pyrophoric: any('H250'),
    waterReactive: any('H260', 'H261') || statements.some((s) => s.code.startsWith('EUH014')),
    oxidizer: any('H270', 'H271', 'H272'),
    explosiveOrSelfReactive: any('H200', 'H201', 'H202', 'H203', 'H204', 'H205', 'H240', 'H241'),
    corrosive: any('H314', 'H290'),
    acuteToxic: any('H300', 'H301', 'H310', 'H311', 'H330', 'H331'),
    peroxideFormer: statements.some((s) => s.code.startsWith('EUH019')),
  };
}
