/**
 * Chemical compatibility screening by reactive group, for deciding what may share an outer
 * packaging (lab pack) or be bulked. Groups and pairings follow the approach of EPA-600/2-80-076,
 * "A Method for Determining the Compatibility of Hazardous Wastes" (Hatayama et al., 1980), at a
 * deliberately coarse, conservative granularity. It flags common dangerous pairings; it does not
 * prove compatibility. Confirm unfamiliar combinations with the CAMEO Chemicals reactivity tool.
 */
import type { HazardStatement } from '../regulatory/ghs.ts';
import { ghsFlags } from '../regulatory/ghs.ts';
import { primaryClass } from '../regulatory/dot.ts';

export const REACTIVE_GROUPS = {
  'acid-mineral-nonoxidizing': 'Acid, mineral, non-oxidizing',
  'acid-mineral-oxidizing': 'Acid, mineral, oxidizing',
  'acid-organic': 'Acid, organic',
  base: 'Base / caustic',
  amine: 'Amine / ammonia',
  cyanide: 'Cyanide',
  sulfide: 'Sulfide',
  azide: 'Azide',
  hypochlorite: 'Hypochlorite',
  oxidizer: 'Oxidizer',
  'organic-peroxide': 'Organic peroxide',
  'peroxide-former': 'Peroxide former',
  'water-reactive': 'Water reactive',
  pyrophoric: 'Pyrophoric / self-heating',
  'reactive-metal': 'Alkali / reactive metal',
  'flammable-organic': 'Flammable or combustible organic',
  'halogenated-organic': 'Halogenated organic',
  'shock-sensitive': 'Explosive / shock sensitive',
  aqueous: 'Aqueous solution',
} as const;

export type ReactiveGroup = keyof typeof REACTIVE_GROUPS;

export interface Incompatibility {
  a: ReactiveGroup;
  b: ReactiveGroup;
  consequence: string;
}

const ACIDS: ReactiveGroup[] = [
  'acid-mineral-nonoxidizing',
  'acid-mineral-oxidizing',
  'acid-organic',
];
const FUELS: ReactiveGroup[] = [
  'flammable-organic',
  'acid-organic',
  'amine',
  'halogenated-organic',
  'peroxide-former',
];
const WET: ReactiveGroup[] = ['aqueous', ...ACIDS, 'base', 'hypochlorite'];

const pairs: Incompatibility[] = [
  ...ACIDS.map((a) => ({
    a,
    b: 'base' as const,
    consequence: 'Heat generation, violent reaction, spattering',
  })),
  ...ACIDS.map((a) => ({
    a,
    b: 'amine' as const,
    consequence: 'Heat generation, violent reaction',
  })),
  ...ACIDS.map((a) => ({ a, b: 'cyanide' as const, consequence: 'Hydrogen cyanide gas (toxic)' })),
  ...ACIDS.map((a) => ({
    a,
    b: 'sulfide' as const,
    consequence: 'Hydrogen sulfide gas (toxic, flammable)',
  })),
  ...ACIDS.map((a) => ({
    a,
    b: 'azide' as const,
    consequence: 'Hydrazoic acid (toxic, explosive)',
  })),
  ...ACIDS.map((a) => ({ a, b: 'hypochlorite' as const, consequence: 'Chlorine gas (toxic)' })),
  { a: 'acid-mineral-oxidizing', b: 'acid-organic', consequence: 'Heat, fire, possible explosion' },
  ...FUELS.map((b) => ({
    a: 'acid-mineral-oxidizing' as const,
    b,
    consequence: 'Heat, fire, toxic gas',
  })),
  ...FUELS.map((b) => ({ a: 'oxidizer' as const, b, consequence: 'Fire or explosion' })),
  { a: 'oxidizer', b: 'reactive-metal', consequence: 'Fire or explosion' },
  { a: 'oxidizer', b: 'pyrophoric', consequence: 'Fire or explosion' },
  { a: 'oxidizer', b: 'cyanide', consequence: 'Heat, possible explosion (some cyanides)' },
  { a: 'oxidizer', b: 'sulfide', consequence: 'Heat, fire, sulfur dioxide' },
  { a: 'hypochlorite', b: 'amine', consequence: 'Chloramine gas (toxic), possible explosion' },
  { a: 'hypochlorite', b: 'flammable-organic', consequence: 'Heat, fire; chlorinated byproducts' },
  ...WET.map((b) => ({
    a: 'water-reactive' as const,
    b,
    consequence: 'Flammable or toxic gas, heat, fire',
  })),
  ...WET.map((b) => ({ a: 'reactive-metal' as const, b, consequence: 'Hydrogen gas, heat, fire' })),
  ...WET.map((b) => ({ a: 'pyrophoric' as const, b, consequence: 'Ignition, flammable gas' })),
  { a: 'reactive-metal', b: 'halogenated-organic', consequence: 'Violent reaction, explosion' },
  ...[...ACIDS, 'base', 'amine', 'reactive-metal', 'flammable-organic', 'oxidizer'].map((b) => ({
    a: 'organic-peroxide' as const,
    b: b as ReactiveGroup,
    consequence: 'Accelerated decomposition, fire or explosion',
  })),
  {
    a: 'base',
    b: 'halogenated-organic',
    consequence: 'Heat; some combinations form explosive or toxic products',
  },
  { a: 'azide', b: 'reactive-metal', consequence: 'Shock-sensitive metal azides' },
];

const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const TABLE = new Map<string, string[]>();
for (const p of pairs) {
  const k = key(p.a, p.b);
  const existing = TABLE.get(k) ?? [];
  if (!existing.includes(p.consequence)) TABLE.set(k, [...existing, p.consequence]);
}

/** Groups that must never share an outer packaging with anything else. */
export const ISOLATE: ReadonlySet<ReactiveGroup> = new Set([
  'shock-sensitive',
  'pyrophoric',
  'organic-peroxide',
]);

export function incompatibilities(a: ReactiveGroup[], b: ReactiveGroup[]): Incompatibility[] {
  const out: Incompatibility[] = [];
  for (const x of a) {
    for (const y of b) {
      for (const consequence of TABLE.get(key(x, y)) ?? []) out.push({ a: x, b: y, consequence });
    }
  }
  return out;
}

interface Hints {
  name?: string;
  hazardClass?: string;
  subsidiary?: string[];
  physicalState?: string;
  hazardStatements?: HazardStatement[];
}

const NAME_RULES: [RegExp, ReactiveGroup[]][] = [
  [
    /\b(nitric|perchloric|chromic|chloric)\s+acid|\boleum\b|fuming sulfuric|\bsulfuric acid\b/i,
    ['acid-mineral-oxidizing'],
  ],
  [
    /\b(hydrochloric|hydrobromic|hydriodic|hydrofluoric|phosphoric|sulfamic)\s+acid|muriatic/i,
    ['acid-mineral-nonoxidizing'],
  ],
  [
    /\b(acetic|formic|propionic|butyric|oxalic|citric|lactic|trichloroacetic|benzoic|acrylic)\s+acid|\w+oic acid\b/i,
    ['acid-organic'],
  ],
  [/\bhydroxide\b|\bcaustic\b|\bsodium carbonate\b|\blime\b|\bcalcium oxide\b|\blye\b/i, ['base']],
  [
    /\bammonia\b|ammonium hydroxide|\bamines?\b|ethanolamine|aniline|pyridine|hydrazine/i,
    ['amine'],
  ],
  [/hypochlorite|bleach/i, ['hypochlorite', 'oxidizer']],
  [/\bcyanide\b|cyanide salt/i, ['cyanide']],
  [/\bsulfide\b|\bsulphide\b|hydrosulfide/i, ['sulfide']],
  [/\bazide\b/i, ['azide']],
  [
    /\b(nitrate|nitrite|permanganate|dichromate|chromate|chlorate|perchlorate|bromate|iodate|persulfate|peroxide)\b/i,
    ['oxidizer'],
  ],
  [
    /\b(benzoyl|methyl ethyl ketone|cumene|tert-butyl|di-tert-butyl|lauroyl|dicumyl)\s+(hydro)?peroxide|peroxy/i,
    ['organic-peroxide'],
  ],
  [
    /\b(diethyl|diisopropyl|isopropyl|dimethyl|ethyl vinyl|divinyl)\s+ether\b|\bether\b|tetrahydrofuran|\bthf\b|dioxane|cyclohexene|decahydronaphthalene|decalin|tetralin|dicyclopentadiene|cumene|isopropyl alcohol|2-propanol|butadiene|styrene|vinyl acetate|acetaldehyde/i,
    ['peroxide-former'],
  ],
  [
    /\b(sodium|potassium|lithium|calcium|magnesium|aluminum)\s+(metal|powder|dust|ribbon|turnings)|^(sodium|potassium|lithium)$/i,
    ['reactive-metal', 'water-reactive'],
  ],
  [
    /hydride|carbide|phosphide|chlorosilane|thionyl chloride|phosphorus (tri|penta|oxy)chloride|acetyl chloride|sulfuryl chloride/i,
    ['water-reactive'],
  ],
  [
    /picric|trinitro|nitroglycerin|perchlorate.*(organic|ammonium)|fulminate|(lead|silver|copper|mercury)\s+azide/i,
    ['shock-sensitive'],
  ],
  [
    /chloro|bromo|iodo|fluoro|dichloromethane|methylene chloride|chloroform|carbon tetrachloride|trichloroethylene|perchloroethylene|tetrachloroethylene|freon/i,
    ['halogenated-organic'],
  ],
];

const CLASS_RULES: Record<string, ReactiveGroup[]> = {
  '3': ['flammable-organic'],
  '4.2': ['pyrophoric'],
  '4.3': ['water-reactive'],
  '5.1': ['oxidizer'],
  '5.2': ['organic-peroxide'],
  '1': ['shock-sensitive'],
};

/**
 * Suggest reactive groups from name, DOT class and GHS statements. This is a starting point for
 * the chemist to confirm or override in the UI; it never removes a group the chemist assigned.
 */
export function suggestReactiveGroups(h: Hints): ReactiveGroup[] {
  const groups = new Set<ReactiveGroup>();
  const name = h.name ?? '';
  for (const [re, gs] of NAME_RULES) if (re.test(name)) gs.forEach((g) => groups.add(g));
  // Peroxide-salt names like "sodium peroxide" are oxidizers; organic peroxides are handled above.
  if (groups.has('organic-peroxide')) groups.delete('oxidizer');
  // Halogenated acids (e.g. trichloroacetic) are acids first; "chloro" alone shouldn't add fuel.
  if ([...groups].some((g) => g.startsWith('acid-mineral'))) groups.delete('halogenated-organic');

  for (const c of [h.hazardClass, ...(h.subsidiary ?? [])]) {
    if (!c) continue;
    const p = primaryClass(c);
    for (const g of CLASS_RULES[p] ?? CLASS_RULES[p.split('.')[0]!] ?? []) groups.add(g);
  }

  if (h.hazardStatements?.length) {
    const f = ghsFlags(h.hazardStatements);
    if (f.pyrophoric) groups.add('pyrophoric');
    if (f.waterReactive) groups.add('water-reactive');
    if (f.oxidizer && !groups.has('organic-peroxide')) groups.add('oxidizer');
    if (f.explosiveOrSelfReactive) groups.add('shock-sensitive');
    if (f.peroxideFormer) groups.add('peroxide-former');
  }

  if (/\b(solution|aqueous)\b/i.test(name) && h.physicalState !== 'solid') groups.add('aqueous');
  return [...groups];
}
