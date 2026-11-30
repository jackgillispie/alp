import { nameKey, normalizeCas } from '../identify/identifiers.ts';
import type {
  Dataset,
  HmtEntry,
  ListedWaste,
  MarinePollutant,
  ReportableQuantity,
  ToxicityCharacteristic,
} from './types.ts';

export interface RegulatoryDatasets {
  listed: Dataset<ListedWaste>;
  toxicity: Dataset<ToxicityCharacteristic>;
  hmt: Dataset<HmtEntry>;
  reportableQuantities: Dataset<ReportableQuantity>;
  marinePollutants: Dataset<MarinePollutant>;
}

function group<T>(items: T[], keys: (item: T) => (string | null | undefined)[]) {
  const map = new Map<string, T[]>();
  for (const item of items) {
    for (const key of new Set(keys(item))) {
      if (!key) continue;
      const list = map.get(key);
      if (list) list.push(item);
      else map.set(key, [item]);
    }
  }
  return map;
}

/**
 * Strip qualifiers that differ between sources: trailing formulas ("Sodium cyanide Na(CN)"),
 * "solution", "anhydrous", "stabilized" and the like, so names from PubChem match regulation text.
 */
export function looseNameKey(name: string): string {
  return nameKey(
    name
      .replace(/\s+[A-Z][a-z]?(?:\([A-Za-z0-9]+\)\d*|[A-Z][a-z]?\d*)+\s*$/, '')
      .replace(/\b(anhydrous|stabilized|solution|solutions|technical|pure)\b/gi, ''),
  );
}

/** Indexed, read-only access to the regulatory datasets. Build once and reuse. */
export class RegulatoryIndex {
  private readonly listedByCas: Map<string, ListedWaste[]>;
  private readonly listedByName: Map<string, ListedWaste[]>;
  private readonly listedByCode: Map<string, ListedWaste>;
  private readonly tcByCas: Map<string, ToxicityCharacteristic[]>;
  private readonly tcByName: Map<string, ToxicityCharacteristic[]>;
  private readonly hmtById: Map<string, HmtEntry[]>;
  private readonly hmtByName: Map<string, HmtEntry[]>;
  private readonly rqByName: Map<string, ReportableQuantity[]>;
  private readonly marineByName: Map<string, MarinePollutant[]>;

  readonly data: RegulatoryDatasets;

  constructor(data: RegulatoryDatasets) {
    this.data = data;
    this.listedByCas = group(data.listed.records, (w) => [w.cas]);
    this.listedByName = group(data.listed.records, (w) =>
      w.names.flatMap((n) => [nameKey(n), looseNameKey(n)]),
    );
    this.listedByCode = new Map(data.listed.records.map((w) => [w.code, w]));
    this.tcByCas = group(data.toxicity.records, (t) => [t.cas]);
    this.tcByName = group(data.toxicity.records, (t) => [nameKey(t.contaminant)]);
    this.hmtById = group(data.hmt.records, (e) => [e.id]);
    this.hmtByName = group(data.hmt.records, (e) => [
      nameKey(e.properShippingName),
      nameKey(e.description),
      looseNameKey(e.properShippingName),
    ]);
    this.rqByName = group(data.reportableQuantities.records, (r) => [
      nameKey(r.name),
      looseNameKey(r.name),
    ]);
    this.marineByName = group(data.marinePollutants.records, (m) => [
      nameKey(m.name),
      looseNameKey(m.name),
    ]);
  }

  listedWaste(code: string): ListedWaste | undefined {
    return this.listedByCode.get(code.toUpperCase());
  }

  /** P/U listings matching any CAS or name. CAS matches are authoritative; name matches are not. */
  listedWastes(
    cas: string[],
    names: string[] = [],
  ): { waste: ListedWaste; matchedBy: 'cas' | 'name' }[] {
    const out = new Map<string, { waste: ListedWaste; matchedBy: 'cas' | 'name' }>();
    for (const c of cas) {
      const n = normalizeCas(c);
      for (const w of (n && this.listedByCas.get(n)) || [])
        out.set(w.code, { waste: w, matchedBy: 'cas' });
    }
    for (const name of names) {
      for (const w of this.byName(this.listedByName, name)) {
        if (!out.has(w.code)) out.set(w.code, { waste: w, matchedBy: 'name' });
      }
    }
    return [...out.values()];
  }

  toxicityConstituents(cas: string[], names: string[] = []): ToxicityCharacteristic[] {
    const out = new Map<string, ToxicityCharacteristic>();
    for (const c of cas) {
      const n = normalizeCas(c);
      for (const t of (n && this.tcByCas.get(n)) || []) out.set(t.code, t);
    }
    for (const name of names)
      for (const t of this.tcByName.get(nameKey(name)) ?? []) out.set(t.code, t);
    return [...out.values()].sort((a, b) => a.code.localeCompare(b.code));
  }

  /** HMT rows for an identification number (`UN1090`, `NA1993`; bare digits assume UN). */
  hmtByIdNumber(id: string): HmtEntry[] {
    const norm = /^\d{4}$/.test(id.trim())
      ? `UN${id.trim()}`
      : id.trim().toUpperCase().replace(/\s|-/g, '');
    return this.hmtById.get(norm) ?? [];
  }

  /** HMT rows whose proper shipping name matches, following "see" cross references once. */
  hmtByProperShippingName(name: string): HmtEntry[] {
    const direct = this.byName(this.hmtByName, name);
    const resolved = direct.flatMap((e) =>
      e.seeAlso ? this.byName(this.hmtByName, e.seeAlso) : [e],
    );
    return [...new Set(resolved)].filter((e) => e.hazardClass !== '');
  }

  /** Simple ranked text search over proper shipping names for type-ahead. */
  searchHmt(query: string, limit = 20): HmtEntry[] {
    const q = nameKey(query);
    if (q.length < 2) return [];
    const scored: [number, HmtEntry][] = [];
    for (const e of this.data.hmt.records) {
      if (!e.hazardClass) continue;
      const k = nameKey(e.properShippingName);
      const score =
        k === q ? 0 : k.startsWith(q) ? 1 : k.includes(` ${q}`) ? 2 : k.includes(q) ? 3 : -1;
      if (score >= 0) scored.push([score, e]);
    }
    return scored
      .sort((a, b) => a[0] - b[0] || a[1].properShippingName.localeCompare(b[1].properShippingName))
      .slice(0, limit)
      .map(([, e]) => e);
  }

  reportableQuantity(names: string[]): ReportableQuantity | undefined {
    for (const n of names) {
      const hit = this.byName(this.rqByName, n)[0];
      if (hit) return hit;
    }
    return undefined;
  }

  marinePollutant(names: string[]): MarinePollutant | undefined {
    for (const n of names) {
      const hit = this.byName(this.marineByName, n)[0];
      if (hit) return hit;
    }
    return undefined;
  }

  private byName<T>(map: Map<string, T[]>, name: string): T[] {
    return map.get(nameKey(name)) ?? map.get(looseNameKey(name)) ?? [];
  }
}
