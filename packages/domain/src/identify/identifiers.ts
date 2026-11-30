/**
 * Identifier parsing and validation for the ways a field chemist may refer to a chemical.
 */

export type IdentifierKind = 'cas' | 'un' | 'na' | 'cid' | 'rcra' | 'name';

export interface ParsedQuery {
  kind: IdentifierKind;
  /** Canonical form: `67-64-1`, `UN1090`, `NA1993`, `180`, `U002`, or the trimmed name. */
  value: string;
  /** For CAS numbers: whether the check digit is valid. Always true for other kinds. */
  valid: boolean;
}

const CAS_RE = /^(\d{2,7})-(\d{2})-(\d)$/;

/** CAS Registry Number check digit: weighted sum of the other digits, right to left, mod 10. */
export function casCheckDigit(body: string): number {
  const digits = body.replace(/\D/g, '');
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    sum += Number(digits[digits.length - 1 - i]) * (i + 1);
  }
  return sum % 10;
}

export function isValidCas(cas: string): boolean {
  const m = CAS_RE.exec(cas.trim());
  if (!m) return false;
  return casCheckDigit(m[1]! + m[2]!) === Number(m[3]);
}

/** Normalize `67641`, `0067-64-1` or ` 67-64-1 ` to `67-64-1`. Returns null if not CAS-shaped. */
export function normalizeCas(input: string): string | null {
  const compact = input.trim();
  const dashed = CAS_RE.exec(compact);
  if (dashed) return `${Number(dashed[1])}-${dashed[2]}-${dashed[3]}`;
  if (/^\d{5,10}$/.test(compact)) {
    const n = compact.replace(/^0+/, '');
    if (n.length < 5) return null;
    return `${n.slice(0, -3)}-${n.slice(-3, -1)}-${n.slice(-1)}`;
  }
  return null;
}

/** Classify free text typed into the identification box. */
export function parseQuery(input: string): ParsedQuery {
  const q = input.trim().replace(/\s+/g, ' ');

  const cas = CAS_RE.test(q) ? normalizeCas(q) : null;
  if (cas) return { kind: 'cas', value: cas, valid: isValidCas(cas) };

  const un = /^(UN|NA|ID)\s?-?(\d{4})$/i.exec(q);
  if (un) {
    const prefix = un[1]!.toUpperCase();
    const kind = prefix === 'NA' ? 'na' : 'un';
    return { kind, value: `${prefix === 'ID' ? 'ID' : prefix}${un[2]}`, valid: true };
  }

  const rcra = /^([DFKPU])\s?(\d{3})$/i.exec(q);
  if (rcra) return { kind: 'rcra', value: `${rcra[1]!.toUpperCase()}${rcra[2]}`, valid: true };

  const cid = /^(?:CID[:\s]?)(\d{1,10})$/i.exec(q);
  if (cid) return { kind: 'cid', value: String(Number(cid[1])), valid: true };

  // A bare 4-digit number is far more likely to be a UN number on a placard than a PubChem CID.
  if (/^\d{4}$/.test(q)) return { kind: 'un', value: `UN${q}`, valid: true };
  if (/^\d+$/.test(q)) return { kind: 'cid', value: String(Number(q)), valid: true };

  return { kind: 'name', value: q, valid: q.length > 0 };
}

/** Normalize a chemical name for matching across sources (case, punctuation, whitespace). */
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
