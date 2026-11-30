/**
 * Lab pack checks: DOT 49 CFR 173.12(b) packaging exception for waste, and RCRA 40 CFR
 * 264.316(d) / 265.316(d) (incompatible wastes may not share an outside container). The RCRA
 * landfill-specific requirements of 264.316 (metal overpack ≤ 416 L, reactive treatment) are
 * not evaluated here because they depend on the receiving facility's disposal method.
 */
import type { Issue } from '../regulatory/finding.ts';
import { primaryClass } from '../regulatory/dot.ts';
import {
  incompatibilities,
  ISOLATE,
  REACTIVE_GROUPS,
  type ReactiveGroup,
} from './reactive-groups.ts';

export type OuterPackaging = '1A2' | '1B2' | '1N2' | '1D' | '1G' | '1H2' | '4G' | '11G' | '11HH2';
export type PerformanceLevel = 'I' | 'II' | 'III';

export const OUTER_PACKAGINGS: Record<
  OuterPackaging,
  { label: string; minLevel: PerformanceLevel }
> = {
  '1A2': { label: 'Steel drum, removable head (1A2)', minLevel: 'III' },
  '1B2': { label: 'Aluminum drum, removable head (1B2)', minLevel: 'III' },
  '1N2': { label: 'Metal drum, removable head (1N2)', minLevel: 'III' },
  '1D': { label: 'Plywood drum (1D)', minLevel: 'III' },
  '1G': { label: 'Fiber drum (1G)', minLevel: 'III' },
  '1H2': { label: 'Plastic drum, removable head (1H2)', minLevel: 'III' },
  '4G': { label: 'Fiberboard box, double-walled with 3-mil PE liner (4G)', minLevel: 'II' },
  '11G': { label: 'Fiberboard IBC with 6-mil PE liner (11G)', minLevel: 'II' },
  '11HH2': { label: 'Composite IBC with 6-mil PE liner (11HH2)', minLevel: 'II' },
};

export const LAB_PACK_CLASSES = ['3', '4.1', '4.2', '4.3', '5.1', '5.2', '6.1', '8', '9'];
const LEVEL_RANK: Record<PerformanceLevel, number> = { I: 3, II: 2, III: 1 };
const MAX_GROSS_KG = 205;

export interface LabPackItem {
  id: string;
  name: string;
  hazardClass: string;
  packingGroup?: 'I' | 'II' | 'III' | null;
  physicalState: 'solid' | 'liquid';
  inner: { material: 'glass' | 'metal' | 'plastic'; capacityL: number };
  reactiveGroups: ReactiveGroup[];
  poisonInhalationHazard?: boolean;
  temperatureControlled?: boolean;
  unNumber?: string | null;
}

export interface LabPack {
  outer: OuterPackaging;
  performanceLevel: PerformanceLevel;
  grossKg?: number;
  absorbentSufficient?: boolean;
  items: LabPackItem[];
}

export interface LabPackResult {
  ok: boolean;
  issues: Issue[];
}

const PROHIBITED_NAMES: [RegExp, string][] = [
  [/\bchloric acid\b/i, 'chloric acid'],
  [/\boleum\b|fuming sulfuric/i, 'oleum (fuming sulfuric acid)'],
];

export function evaluateLabPack(pack: LabPack): LabPackResult {
  const issues: Issue[] = [];
  const v = (message: string, citation: string, items?: string[]) =>
    issues.push({ severity: 'violation', message, citation, ...(items && { items }) });

  for (const item of pack.items) {
    const cls = primaryClass(item.hazardClass);
    const ids = [item.id];
    if (!LAB_PACK_CLASSES.includes(cls)) {
      v(
        `${item.name}: Class ${item.hazardClass} is not eligible for the lab-pack exception.`,
        '49 CFR 173.12(b)(1)',
        ids,
      );
    }
    if (item.poisonInhalationHazard)
      v(
        `${item.name}: poison-inhalation-hazard materials are prohibited in lab packs.`,
        '49 CFR 173.12(b)(3)',
        ids,
      );
    if (cls === '6.1' && item.packingGroup === 'I')
      v(
        `${item.name}: Division 6.1 Packing Group I is prohibited in lab packs.`,
        '49 CFR 173.12(b)(3)',
        ids,
      );
    if (item.temperatureControlled)
      v(
        `${item.name}: temperature-controlled material is prohibited unless it complies with 173.21(f)(1).`,
        '49 CFR 173.12(b)(3)',
        ids,
      );
    for (const [re, label] of PROHIBITED_NAMES) {
      if (re.test(item.name))
        v(`${item.name}: ${label} is prohibited in lab packs.`, '49 CFR 173.12(b)(3)', ids);
    }

    const max = item.inner.material === 'glass' ? 4 : 20;
    if (item.inner.capacityL > max) {
      v(
        `${item.name}: ${item.inner.material} inner packaging of ${item.inner.capacityL} L exceeds ${max} L.`,
        '49 CFR 173.12(b)(2)(i)',
        ids,
      );
    }
    if (cls === '4.2' && item.packingGroup === 'I') {
      const steelOrPlastic = ['1A2', '1H2'].includes(pack.outer);
      if (!steelOrPlastic || pack.performanceLevel !== 'I') {
        v(
          `${item.name}: Division 4.2 PG I requires a UN steel or plastic drum marked to Packing Group I.`,
          '49 CFR 173.12(b)(2)(ii)',
          ids,
        );
      }
    }
    if (/bromine (penta|tri)fluoride/i.test(item.name) && pack.outer === '4G') {
      v(`${item.name}: may not be packed in a 4G fiberboard box.`, '49 CFR 173.12(b)(2)(ii)', ids);
    }
  }

  const classes = [...new Set(pack.items.map((i) => primaryClass(i.hazardClass)))];
  if (classes.length > 1) {
    v(
      `An outer packaging may contain only one class of waste; found ${classes.join(', ')}.`,
      '49 CFR 173.12(b)(2)(ii)',
    );
  }

  const spec = OUTER_PACKAGINGS[pack.outer];
  if (LEVEL_RANK[pack.performanceLevel] < LEVEL_RANK[spec.minLevel]) {
    v(
      `${spec.label} must be tested to at least Packing Group ${spec.minLevel}.`,
      '49 CFR 173.12(b)(2)(ii)',
    );
  }
  const highestPg = pack.items.reduce<PerformanceLevel | null>((acc, i) => {
    const pg = i.packingGroup;
    if (!pg) return acc;
    return !acc || LEVEL_RANK[pg] > LEVEL_RANK[acc] ? pg : acc;
  }, null);
  if (highestPg && LEVEL_RANK[highestPg] > LEVEL_RANK[pack.performanceLevel]) {
    issues.push({
      severity: 'warning',
      message: `Contents include Packing Group ${highestPg}; outer packaging is marked to PG ${pack.performanceLevel}. The 173.12(b) exception sets the minimum, but confirm against your packaging SOP and TSDF acceptance criteria.`,
      citation: '49 CFR 173.12(b)(2)(ii)',
    });
  }

  if (pack.grossKg !== undefined && pack.grossKg > MAX_GROSS_KG) {
    v(
      `Gross weight ${pack.grossKg} kg exceeds ${MAX_GROSS_KG} kg (452 lb).`,
      '49 CFR 173.12(b)(2)(iii)',
    );
  }
  if (pack.items.some((i) => i.physicalState === 'liquid') && pack.absorbentSufficient !== true) {
    v(
      'Inner packagings containing liquid must be surrounded by compatible absorbent sufficient for the total liquid contents.',
      '49 CFR 173.12(b)(2)(i)',
    );
  }

  // Chemical compatibility between items in the same outer packaging.
  for (let i = 0; i < pack.items.length; i++) {
    const a = pack.items[i]!;
    for (const g of a.reactiveGroups) {
      if (ISOLATE.has(g) && pack.items.length > 1) {
        v(
          `${a.name} (${REACTIVE_GROUPS[g]}) should be packed alone.`,
          'Industry practice; EPA-600/2-80-076',
          [a.id],
        );
      }
    }
    for (let j = i + 1; j < pack.items.length; j++) {
      const b = pack.items[j]!;
      for (const x of incompatibilities(a.reactiveGroups, b.reactiveGroups)) {
        v(
          `${a.name} (${REACTIVE_GROUPS[x.a]}) is incompatible with ${b.name} (${REACTIVE_GROUPS[x.b]}): ${x.consequence}.`,
          '40 CFR 264.316(d) / 265.316(d); EPA-600/2-80-076',
          [a.id, b.id],
        );
      }
    }
  }

  for (const item of pack.items) {
    if (item.reactiveGroups.includes('peroxide-former')) {
      issues.push({
        severity: 'warning',
        message: `${item.name}: peroxide former. Test for peroxides before packing; do not pack if crystals are present or peroxides exceed your SOP limit.`,
        items: [item.id],
      });
    }
    if (item.reactiveGroups.length === 0) {
      issues.push({
        severity: 'warning',
        message: `${item.name}: no reactive group assigned, so compatibility could not be checked.`,
        items: [item.id],
      });
    }
  }

  return { ok: !issues.some((i) => i.severity === 'violation' || i.severity === 'stop'), issues };
}
