/**
 * Parsers that turn eCFR section XML into typed datasets. Kept pure (string in, records out) so
 * they can be unit tested against small fixtures; network access lives in scripts/import-ecfr.ts.
 */
import { isValidCas, nameKey, normalizeCas } from '../identify/identifiers.ts';
import type {
  HmtEntry,
  ListedWaste,
  MarinePollutant,
  ReportableQuantity,
  SegregationCode,
  SegregationTable,
  ToxicityCharacteristic,
} from '../regulatory/types.ts';
import { extractTables, findTable, type Cell } from './html-table.ts';

const text = (cells: Cell[], i: number) => cells[i]?.text ?? '';
const splitList = (s: string) =>
  s
    .split(/[,;]\s*/)
    .map((x) => x.trim())
    .filter(Boolean);

/** 40 CFR 261.33: the first table is the P list (acute), the second is the U list (toxic). */
export function parseListedWastes(xml: string): ListedWaste[] {
  const tables = extractTables(xml);
  if (tables.length < 2) throw new Error('Expected P and U list tables in 40 CFR 261.33');
  const byCode = new Map<string, ListedWaste>();

  tables.slice(0, 2).forEach((table, idx) => {
    const list = idx === 0 ? 'P' : 'U';
    for (const row of table.body) {
      const code = text(row, 0);
      if (!new RegExp(`^${list}\\d{3}$`).test(code)) continue;
      const rawCas = text(row, 1);
      const rawName = text(row, 2);
      const hazard = /\(([RTIC](?:\s*,\s*[RTIC])*)\)\s*$/.exec(rawName);
      const name = hazard ? rawName.slice(0, hazard.index).trim() : rawName;
      const cas = /^\d+-\d+-\d$/.test(rawCas) ? (normalizeCas(rawCas) ?? rawCas) : null;

      let entry = byCode.get(code);
      if (!entry) {
        entry = {
          code,
          list,
          cas,
          casValid: cas ? isValidCas(cas) : false,
          names: [],
          hazardCodes: list === 'P' ? ['H'] : [],
        };
        byCode.set(code, entry);
      }
      if (!entry.names.some((n) => nameKey(n) === nameKey(name))) entry.names.push(name);
      for (const c of hazard ? splitList(hazard[1]!) : []) {
        if (!entry.hazardCodes.includes(c)) entry.hazardCodes.push(c);
      }
    }
  });

  // Toxic (T) is the default designation for the U list (261.33(f)) when no code is printed.
  for (const e of byCode.values()) {
    if (e.list === 'U' && e.hazardCodes.length === 0) e.hazardCodes.push('T');
  }
  return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code));
}

/** 40 CFR 261.24 Table 1. */
export function parseToxicityCharacteristic(xml: string): ToxicityCharacteristic[] {
  const table = findTable(xml, /Toxicity Characteristic/i);
  return table.body
    .filter((row) => /^D0\d\d$/.test(text(row, 0)))
    .map((row) => ({
      code: text(row, 0),
      contaminant: text(row, 1),
      cas: normalizeCas(text(row, 2)),
      regulatoryLevelMgL: Number(text(row, 3).replace(/[^\d.]/g, '')),
    }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

const PG = new Set(['I', 'II', 'III']);

function emptyHmtEntry(description: string): HmtEntry {
  return {
    symbols: [],
    description,
    properShippingName: description,
    hazardClass: '',
    id: null,
    packingGroup: null,
    labelCodes: [],
    specialProvisions: [],
    packaging: { exceptions: '', nonBulk: '', bulk: '' },
    quantity: { passengerAircraftRail: '', cargoAircraftOnly: '' },
    vesselStowage: { location: '', other: [] },
  };
}

/**
 * 49 CFR 172.101 Hazardous Materials Table. Entries with several packing groups are printed as
 * one named row followed by rows with an empty description; each becomes its own record that
 * inherits any blank columns from the named row.
 */
export function parseHmt(xml: string): HmtEntry[] {
  const table = findTable(xml, /§ 172\.101 Hazardous Materials Table/);
  const entries: HmtEntry[] = [];
  let parent: HmtEntry | undefined;

  for (const row of table.body) {
    if (row.length < 14) continue;
    const description = text(row, 1);
    if (description === '' && !parent) continue;
    // A few rows in the published table contain only stray markup characters.
    if (description !== '' && !/[a-z0-9]/i.test(description)) continue;

    let base: HmtEntry;
    if (description === '') {
      base = parent!;
    } else {
      base = emptyHmtEntry(description);
      base.symbols = [...text(row, 0).replace(/\s+/g, '')];
      base.properShippingName = (row[1]?.roman || description).replace(/\s+,/g, ',').trim();
    }

    const pg = text(row, 4);
    const entry: HmtEntry = {
      ...base,
      hazardClass: text(row, 2) || base.hazardClass,
      id: text(row, 3) || base.id,
      packingGroup: PG.has(pg) ? (pg as HmtEntry['packingGroup']) : base.packingGroup,
      labelCodes: text(row, 5) ? splitList(text(row, 5)) : base.labelCodes,
      specialProvisions: text(row, 6) ? splitList(text(row, 6)) : base.specialProvisions,
      packaging: {
        exceptions: text(row, 7) || base.packaging.exceptions,
        nonBulk: text(row, 8) || base.packaging.nonBulk,
        bulk: text(row, 9) || base.packaging.bulk,
      },
      quantity: {
        passengerAircraftRail: text(row, 10) || base.quantity.passengerAircraftRail,
        cargoAircraftOnly: text(row, 11) || base.quantity.cargoAircraftOnly,
      },
      vesselStowage: {
        location: text(row, 12) || base.vesselStowage.location,
        other: text(row, 13) ? splitList(text(row, 13)) : base.vesselStowage.other,
      },
    };

    const see = /^(.*?),?\s+see\s+(.+)$/i.exec(description);
    if (see && entry.hazardClass === '') {
      entry.properShippingName = see[1]!.replace(/,$/, '').trim();
      entry.seeAlso = see[2]!.trim();
    }

    entries.push(entry);
    if (description !== '') parent = entry;
  }
  return entries;
}

/** 49 CFR 172.101 Appendix A, Table 1. Indented constituent rows without an RQ are skipped. */
export function parseReportableQuantities(xml: string): ReportableQuantity[] {
  const table = findTable(xml, /Appendix A—Hazardous Substances Other Than Radionuclides/);
  const out: ReportableQuantity[] = [];
  for (const row of table.body) {
    const m = /^([\d.,]+)\s*\(([\d.,]+)\)/.exec(text(row, 1));
    if (!m) continue;
    out.push({
      name: text(row, 0),
      rqPounds: Number(m[1]!.replace(/,/g, '')),
      rqKilograms: Number(m[2]!.replace(/,/g, '')),
    });
  }
  return out;
}

/** 49 CFR 172.101 Appendix B. */
export function parseMarinePollutants(xml: string): MarinePollutant[] {
  const table = findTable(xml, /List of Marine Pollutants/);
  return table.body
    .filter((row) => text(row, 1))
    .map((row) => ({ name: text(row, 1), severe: /PP/.test(text(row, 0)) }));
}

/**
 * Normalize 177.848(d) row/column labels ("2.3 gas zone A", "1.1 and 1.2", "8 liquids only") to
 * stable keys: `1.1/1.2`, `2.3A`, `2.3B`, `6.1A` (PG I Zone A liquids), `8L` (liquids), etc.
 */
export function segregationKey(label: string): string {
  const l = label.toLowerCase();
  if (/1\.1\s+(and\s+)?1\.2/.test(l)) return '1.1/1.2';
  const cls = /(\d(?:\.\d)?)/.exec(l)?.[1];
  if (!cls) throw new Error(`Unrecognized segregation label: ${label}`);
  if (cls === '2.3') return /zone a/.test(l) ? '2.3A' : '2.3B';
  if (cls === '6.1') return '6.1A';
  if (cls === '8') return '8L';
  return cls;
}

/** 49 CFR 177.848(d) Segregation Table for Hazardous Materials. */
export function parseSegregationTable(xml: string): SegregationTable {
  const table = findTable(xml, /Segregation Table for Hazardous Materials/);
  const header = table.head[0];
  const rows = table.body;
  if (!header) throw new Error('Segregation table has no header row');
  const columns = header.slice(3).map((c) => segregationKey(c.text));
  const matrix: SegregationTable['matrix'] = {};
  const noteA: string[] = [];
  const rowKeys: string[] = [];

  for (const row of rows) {
    // Row label: column 1 holds the class number ("1.1 and 1.2", "2.3"); column 0 the name.
    const key = segregationKey(`${text(row, 1)} ${text(row, 0)}`);
    rowKeys.push(key);
    if (text(row, 2) === 'A') noteA.push(key);
    const cells: Record<string, SegregationCode> = {};
    columns.forEach((col, i) => {
      const v = text(row, i + 3);
      cells[col] = (['X', 'O', '*'].includes(v) ? v : '') as SegregationCode;
    });
    matrix[key] = cells;
  }
  if (rowKeys.join() !== columns.join()) {
    throw new Error(`Segregation rows [${rowKeys}] do not match columns [${columns}]`);
  }
  return { classes: columns, noteA, matrix };
}
