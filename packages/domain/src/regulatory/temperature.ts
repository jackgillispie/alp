/**
 * Parse temperatures from free-text property strings such as those returned by PubChem:
 * "0 °F (NTP, 1992)", "-16.99 °C (1.42 °F) - closed cup", "56.00 to 57.00 °C. @ 760.00 mm Hg".
 */

const TEMP_RE = /(-?\d+(?:\.\d+)?)\s*(?:to\s*-?\d+(?:\.\d+)?\s*)?°?\s*(C|F|K)\b/i;

export function parseTemperatureC(text: string): number | null {
  const m = TEMP_RE.exec(text.replace(/deg(?:rees)?\.?\s*/gi, '°'));
  if (!m) return null;
  const value = Number(m[1]);
  switch (m[2]!.toUpperCase()) {
    case 'F':
      return round((value - 32) * (5 / 9));
    case 'K':
      return round(value - 273.15);
    default:
      return value;
  }
}

const round = (n: number) => Math.round(n * 10) / 10;

export interface TemperatureSummary {
  /** Lowest reported value: the conservative choice for flash point and initial boiling point. */
  lowestC: number;
  highestC: number;
  count: number;
}

export function summarizeTemperatures(texts: string[]): TemperatureSummary | null {
  const values = texts.map(parseTemperatureC).filter((v): v is number => v !== null);
  if (values.length === 0) return null;
  return { lowestC: Math.min(...values), highestC: Math.max(...values), count: values.length };
}

export const cToF = (c: number) => round((c * 9) / 5 + 32);
