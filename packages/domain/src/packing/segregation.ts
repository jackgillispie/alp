/**
 * Highway segregation of hazardous materials, 49 CFR 177.848, using the table imported from eCFR.
 */
import segregationData from '../data/dot-segregation.json' with { type: 'json' };
import type { Issue } from '../regulatory/finding.ts';
import { primaryClass } from '../regulatory/dot.ts';
import type { Dataset, SegregationCode, SegregationTable } from '../regulatory/types.ts';

const data = segregationData as unknown as Omit<Dataset<never>, 'records'> & {
  records: SegregationTable;
};
export const segregationSource = data.source;
const table = data.records;

export interface HazmatItem {
  id: string;
  name: string;
  /** Column (3) value, e.g. "3", "8", "2.3", "1.1D". */
  hazardClass: string;
  subsidiary?: string[];
  packingGroup?: 'I' | 'II' | 'III' | null;
  physicalState?: 'solid' | 'liquid' | 'gas';
  /** Poison-inhalation hazard zone, from special provisions 1–4. */
  inhalationHazardZone?: 'A' | 'B' | 'C' | 'D' | null;
  unNumber?: string | null;
  /** Free-form tags; `cyanide` and `acid` drive the 177.848(c) cyanide/acid rule. */
  tags?: string[];
}

/** Table keys an item participates in for one hazard (primary or subsidiary). */
function keysForHazard(hazard: string, item: HazmatItem): string[] {
  const cls = primaryClass(hazard);
  if (/^1\.[12]/.test(cls)) return ['1.1/1.2'];
  if (/^1\.[3-6]/.test(cls)) return [cls];
  if (cls === '1') return ['1.1/1.2'];
  if (cls === '2.3') {
    if (item.inhalationHazardZone === 'A') return ['2.3A'];
    if (item.inhalationHazardZone === 'B') return ['2.3B'];
    // Zones C and D are not rows in the table; unknown zone is treated as Zone A (most restrictive).
    return item.inhalationHazardZone ? [] : ['2.3A'];
  }
  if (cls === '6.1') {
    const pihA = item.inhalationHazardZone === 'A';
    const liquidPgI = item.packingGroup === 'I' && item.physicalState !== 'solid';
    return pihA && liquidPgI ? ['6.1A'] : [];
  }
  if (cls === '8') return item.physicalState === 'solid' ? [] : ['8L'];
  return table.classes.includes(cls) ? [cls] : [];
}

function keysFor(item: HazmatItem): { key: string; subsidiary: boolean }[] {
  return [
    ...keysForHazard(item.hazardClass, item).map((key) => ({ key, subsidiary: false })),
    ...(item.subsidiary ?? []).flatMap((s) =>
      keysForHazard(s, item).map((key) => ({ key, subsidiary: true })),
    ),
  ];
}

const RANK: Record<SegregationCode, number> = { '': 0, '*': 1, O: 2, X: 3 };

function lookup(a: string, b: string): SegregationCode {
  const ab = table.matrix[a]?.[b] ?? '';
  const ba = table.matrix[b]?.[a] ?? '';
  return RANK[ab] >= RANK[ba] ? ab : ba;
}

const isAmmoniumNitrate = (i: HazmatItem) =>
  i.unNumber === 'UN1942' || /ammonium nitrate/i.test(i.name);

export interface PairResult {
  code: SegregationCode;
  issues: Issue[];
}

export function segregatePair(a: HazmatItem, b: HazmatItem): PairResult {
  const issues: Issue[] = [];
  const items = [a.id, b.id];
  let worst: SegregationCode = '';
  const sameClass = primaryClass(a.hazardClass) === primaryClass(b.hazardClass);

  for (const ka of keysFor(a)) {
    for (const kb of keysFor(b)) {
      const code = lookup(ka.key, kb.key);
      if (!code) continue;
      const noteA =
        code === 'X' &&
        ((table.noteA.includes(ka.key) &&
          isAmmoniumNitrate(b) &&
          ['1.1/1.2', '1.5'].includes(ka.key)) ||
          (table.noteA.includes(kb.key) &&
            isAmmoniumNitrate(a) &&
            ['1.1/1.2', '1.5'].includes(kb.key)));
      if (noteA) {
        issues.push({
          severity: 'info',
          message: `Note A: ammonium nitrate may be loaded with Division ${ka.key}/${kb.key} unless prohibited by 177.835(c).`,
          citation: '49 CFR 177.848(e)(5)',
          items,
        });
        continue;
      }
      if (sameClass && (ka.subsidiary || kb.subsidiary)) {
        issues.push({
          severity: 'warning',
          message: `Same primary class: subsidiary-hazard segregation (${ka.key} vs ${kb.key}) may be waived only if the materials cannot react dangerously with each other.`,
          citation: '49 CFR 177.848(e)(6)',
          items,
        });
        continue;
      }
      if (code === '*') {
        issues.push({
          severity: 'warning',
          message: 'Both are Class 1: apply the Class 1 compatibility table.',
          citation: '49 CFR 177.848(f)',
          items,
        });
      }
      if (RANK[code] > RANK[worst]) worst = code;
    }
  }

  if (worst === 'X') {
    issues.push({
      severity: 'violation',
      message: `${a.name} (${a.hazardClass}) and ${b.name} (${b.hazardClass}) may not be loaded, transported or stored together.`,
      citation: '49 CFR 177.848(d), (e)(2)',
      items,
    });
  } else if (worst === 'O') {
    issues.push({
      severity: 'warning',
      message: `${a.name} (${a.hazardClass}) and ${b.name} (${b.hazardClass}) must be separated so that leakage could not commingle them.`,
      citation: '49 CFR 177.848(d), (e)(3)',
      items,
    });
  }

  const tag = (i: HazmatItem, t: string) => i.tags?.includes(t) ?? false;
  if ((tag(a, 'cyanide') && tag(b, 'acid')) || (tag(b, 'cyanide') && tag(a, 'acid'))) {
    issues.push({
      severity: 'violation',
      message:
        'Cyanides may not be stored, loaded or transported with acids if mixing would generate hydrogen cyanide (see 173.12(e) for lab-pack waste exception).',
      citation: '49 CFR 177.848(c)',
      items,
    });
  }

  const corrosiveLiquid = (i: HazmatItem) =>
    primaryClass(i.hazardClass) === '8' && i.physicalState !== 'solid';
  const flammableOrOxidizer = (i: HazmatItem) => /^[45]/.test(primaryClass(i.hazardClass));
  if (
    (corrosiveLiquid(a) && flammableOrOxidizer(b)) ||
    (corrosiveLiquid(b) && flammableOrOxidizer(a))
  ) {
    issues.push({
      severity: 'warning',
      message:
        'Class 8 liquids may not be loaded above or adjacent to Class 4 or Class 5 materials.',
      citation: '49 CFR 177.848(e)(3)',
      items,
    });
  }

  return { code: worst, issues };
}

export interface LoadResult {
  ok: boolean;
  issues: Issue[];
}

/** Check every pair in a load. `ok` is false if any pair is prohibited (X or 177.848(c)). */
export function evaluateLoad(items: HazmatItem[]): LoadResult {
  const issues: Issue[] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++)
      issues.push(...segregatePair(items[i]!, items[j]!).issues);
  }
  return { ok: !issues.some((x) => x.severity === 'violation'), issues };
}
