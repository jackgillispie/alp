/**
 * Extract identifier candidates from OCR text of a container label. OCR commonly confuses
 * O/0, l/I/1, S/5 and B/8 and drops or adds hyphens, so CAS candidates are repaired and kept only
 * when the CAS check digit validates. That checksum is what makes photo identification usable:
 * random OCR noise almost never produces a valid CAS number.
 */
import { isValidCas, normalizeCas } from './identifiers.ts';

export interface LabelCandidates {
  cas: string[];
  unNumbers: string[];
  rcraCodes: string[];
  /** Lines likely to be a product or chemical name, best first. */
  names: string[];
  /** Words found on the label that indicate hazards (e.g. "corrosive", "flammable"). */
  hazardWords: string[];
}

const DIGITISH: Record<string, string> = {
  O: '0',
  o: '0',
  D: '0',
  Q: '0',
  l: '1',
  I: '1',
  i: '1',
  '|': '1',
  S: '5',
  s: '5',
  B: '8',
  Z: '2',
  z: '2',
  G: '6',
  g: '9',
};
const toDigits = (s: string) => [...s].map((ch) => DIGITISH[ch] ?? ch).join('');

const HAZARD_WORDS = [
  'flammable',
  'combustible',
  'corrosive',
  'oxidizer',
  'oxidizing',
  'poison',
  'toxic',
  'fatal',
  'danger',
  'warning',
  'explosive',
  'peroxide',
  'water reactive',
  'dangerous when wet',
  'pyrophoric',
  'radioactive',
  'carcinogen',
  'acid',
  'caustic',
  'cyanide',
  'mercury',
  'irritant',
  'organic peroxide',
  'inhalation hazard',
  'biohazard',
];

const NOISE =
  /^(lot|batch|cat(alog)?|cas|un|na|exp|mfg|net|wt|vol|www|http|tel|phone|made in|keep|store|avoid|use|read|see|contains|hazard|precaution|danger|warning|p\d{3}|h\d{3})\b/i;

export function extractLabelCandidates(text: string): LabelCandidates {
  const cas = new Set<string>();
  const un = new Set<string>();
  const rcra = new Set<string>();

  // CAS: 2–7 digits, 2 digits, 1 check digit, allowing OCR look-alikes and spaced or missing dashes.
  const casRe =
    /(?<![\w-])([0-9OoDQlIi|SsBZzGg]{2,7})\s?[-–—~.]\s?([0-9OoDQlIi|SsBZzGg]{2})\s?[-–—~.]\s?([0-9OoDQlIi|SsBZzGg])(?![\w-])/g;
  for (const m of text.matchAll(casRe)) {
    const candidate = normalizeCas(`${toDigits(m[1]!)}-${toDigits(m[2]!)}-${toDigits(m[3]!)}`);
    if (candidate && /^\d+-\d\d-\d$/.test(candidate) && isValidCas(candidate)) cas.add(candidate);
  }
  // "CAS No. 67641" written without dashes.
  for (const m of text.matchAll(
    /CAS(?:\s*(?:No\.?|#|Number|RN))?\s*[:.]?\s*([0-9OoIl]{5,10})\b/gi,
  )) {
    const candidate = normalizeCas(toDigits(m[1]!));
    if (candidate && isValidCas(candidate)) cas.add(candidate);
  }

  for (const m of text.matchAll(/\b(UN|NA|ID)\s?[-#]?\s?([0-9OoIlSB]{4})\b/g)) {
    const digits = toDigits(m[2]!);
    if (/^\d{4}$/.test(digits)) un.add(`${m[1] === 'ID' ? 'ID' : m[1]}${digits}`);
  }
  // A bare 4-digit number on its own line is typically the UN number on a placard or label.
  for (const m of text.matchAll(/^\s*(\d{4})\s*$/gm)) un.add(`UN${m[1]}`);

  for (const m of text.matchAll(/\b([DFKPU])\s?(0\d\d|[1-4]\d\d)\b/g)) {
    const code = `${m[1]}${m[2]}`;
    // Only D001–D043 exist; avoid matching things like "D200" model numbers.
    if (m[1] !== 'D' || Number(m[2]) <= 43) rcra.add(code);
  }

  const lower = text.toLowerCase();
  const hazardWords = HAZARD_WORDS.filter((w) => lower.includes(w));

  const names = text
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/[^\p{L}\p{N}\s,()'%.-]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((l) => l.length >= 4 && l.length <= 60)
    .filter((l) => (l.match(/\p{L}/gu)?.length ?? 0) >= l.length * 0.6)
    .filter((l) => !NOISE.test(l))
    .filter((l) => !HAZARD_WORDS.includes(l.toLowerCase()))
    .sort((a, b) => scoreName(b) - scoreName(a))
    .filter((l, i, all) => all.findIndex((x) => x.toLowerCase() === l.toLowerCase()) === i)
    .slice(0, 5);

  return { cas: [...cas], unNumbers: [...un], rcraCodes: [...rcra], names, hazardWords };
}

/** Favor chemical-looking lines: suffixes like -ide, -ate, -ol, -ene, "acid", and title/upper case. */
function scoreName(line: string): number {
  let score = 0;
  if (/\b\w+(ide|ate|ite|ol|ene|ane|yne|one|ine|ium|acid)\b/i.test(line)) score += 3;
  if (/\bacid\b|\bhydroxide\b|\bsolution\b/i.test(line)) score += 2;
  if (line === line.toUpperCase()) score += 1;
  if (/\d+(\.\d+)?\s?%/.test(line)) score += 1;
  if (line.split(' ').length > 6) score -= 2;
  return score;
}
