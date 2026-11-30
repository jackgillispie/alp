/**
 * Every rule outcome carries its basis and citation. The app is decision support for a trained
 * chemist; a finding is never presented as a determination without the reason behind it.
 */
export type Certainty =
  /** Data provided meets the regulatory criterion. */
  | 'meets'
  /** Indicated by available data but must be confirmed (testing or generator knowledge). */
  | 'possible'
  /** Data provided shows the criterion is not met. */
  | 'not-met'
  /** Not enough data to evaluate. */
  | 'unknown';

export interface Finding {
  code: string;
  title: string;
  certainty: Certainty;
  basis: string;
  citation: string;
}

export type Severity = 'stop' | 'violation' | 'warning' | 'info';

export interface Issue {
  severity: Severity;
  message: string;
  citation?: string;
  /** Ids of the items involved, when the issue concerns specific items. */
  items?: string[];
}
