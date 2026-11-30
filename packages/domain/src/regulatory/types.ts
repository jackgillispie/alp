/** Provenance attached to every generated dataset so users can see what a rule is based on. */
export interface DatasetSource {
  citation: string;
  url: string;
  /** eCFR "up to date as of" date used for the import (YYYY-MM-DD). */
  ecfrDate: string;
  retrievedAt: string;
}

export interface Dataset<T> {
  source: DatasetSource;
  records: T[];
}

/** 40 CFR 261.33(e)/(f): discarded commercial chemical products. */
export interface ListedWaste {
  code: string;
  list: 'P' | 'U';
  cas: string | null;
  /** False when the published CAS fails its check digit (kept verbatim, flagged for review). */
  casValid: boolean;
  /** All substance names published for this code (the list repeats codes under synonyms). */
  names: string[];
  /** Hazard codes per 261.30(b): H acute, T toxic, I ignitable, C corrosive, R reactive. */
  hazardCodes: string[];
}

/** 40 CFR 261.24 Table 1: toxicity characteristic contaminants. */
export interface ToxicityCharacteristic {
  code: string;
  contaminant: string;
  cas: string | null;
  regulatoryLevelMgL: number;
}

/** 49 CFR 172.101 Hazardous Materials Table row (one per packing group). */
export interface HmtEntry {
  symbols: string[];
  /** Full column (2) text, including italic qualifiers. */
  description: string;
  /** Roman type only; italics are not part of the proper shipping name (172.101(c)(1)). */
  properShippingName: string;
  hazardClass: string;
  id: string | null;
  packingGroup: 'I' | 'II' | 'III' | null;
  labelCodes: string[];
  specialProvisions: string[];
  packaging: { exceptions: string; nonBulk: string; bulk: string };
  quantity: { passengerAircraftRail: string; cargoAircraftOnly: string };
  vesselStowage: { location: string; other: string[] };
  /** For "X, see Y" cross references, the referenced name. */
  seeAlso?: string;
}

/** 49 CFR 172.101 Appendix A Table 1: hazardous substances and reportable quantities. */
export interface ReportableQuantity {
  name: string;
  rqPounds: number;
  rqKilograms: number;
}

/** 49 CFR 172.101 Appendix B: marine pollutants. */
export interface MarinePollutant {
  name: string;
  severe: boolean;
}

export type SegregationCode = 'X' | 'O' | '*' | '';

/** 49 CFR 177.848(d) segregation table, keyed by normalized class keys (see segregationKey). */
export interface SegregationTable {
  classes: string[];
  /** Rows carrying note "A" (ammonium nitrate exception, 177.848(e)(5)). */
  noteA: string[];
  matrix: Record<string, Record<string, SegregationCode>>;
}
