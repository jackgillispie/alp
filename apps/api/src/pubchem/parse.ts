/**
 * Pure parsers for PubChem PUG REST and PUG View responses. Kept separate from the HTTP client so
 * they can be tested against recorded fixtures (test/fixtures/pubchem).
 *
 * PUG REST: https://pubchem.ncbi.nlm.nih.gov/docs/pug-rest
 * PUG View: https://pubchem.ncbi.nlm.nih.gov/docs/pug-view
 */
import { isValidCas, normalizeCas } from '@alp/domain';

export interface PugViewInformation {
  ReferenceNumber?: number;
  Name?: string;
  Value?: {
    StringWithMarkup?: {
      String?: string;
      Markup?: { Type?: string; Extra?: string; URL?: string }[];
    }[];
    Number?: number[];
    Unit?: string;
  };
}

interface PugViewSection {
  TOCHeading?: string;
  Section?: PugViewSection[];
  Information?: PugViewInformation[];
}

export interface PugViewResponse {
  Record?: { Section?: PugViewSection[] };
}

/** All Information blocks anywhere under the record (PUG View nests sections arbitrarily deep). */
export function pugViewInformation(res: PugViewResponse): PugViewInformation[] {
  const walk = (s: PugViewSection): PugViewInformation[] => [
    ...(s.Information ?? []),
    ...(s.Section ?? []).flatMap(walk),
  ];
  return (res.Record?.Section ?? []).flatMap(walk);
}

/** Plain strings from Information values; numeric values are rendered with their unit. */
export function informationStrings(info: PugViewInformation[]): string[] {
  return info.flatMap((i) => {
    const strings = (i.Value?.StringWithMarkup ?? [])
      .map((s) => s.String?.trim() ?? '')
      .filter(Boolean);
    if (strings.length) return strings;
    return (i.Value?.Number ?? []).map((n) => `${n} ${i.Value?.Unit ?? ''}`.trim());
  });
}

export interface GhsSummary {
  signalWord?: string;
  pictograms: string[];
  hazardStatements: string[];
}

/**
 * GHS Classification section. PubChem includes one block per notifier/source; statements are
 * combined (and de-duplicated downstream) so screening errs toward reporting a hazard.
 */
export function parseGhs(res: PugViewResponse): GhsSummary {
  const info = pugViewInformation(res);
  const named = (name: string) => info.filter((i) => i.Name === name);
  const signals = informationStrings(named('Signal'));
  const pictograms = new Set<string>();
  for (const i of named('Pictogram(s)')) {
    for (const s of i.Value?.StringWithMarkup ?? []) {
      for (const m of s.Markup ?? []) if (m.Type === 'Icon' && m.Extra) pictograms.add(m.Extra);
    }
  }
  return {
    // "Danger" outranks "Warning" when sources disagree.
    ...(signals.length && { signalWord: signals.includes('Danger') ? 'Danger' : signals[0] }),
    pictograms: [...pictograms],
    hazardStatements: informationStrings(named('GHS Hazard Statements')),
  };
}

/** UN numbers from the "UN Number" heading, normalized to `UN1090`. */
export function parseUnNumbers(res: PugViewResponse): string[] {
  const out = new Set<string>();
  for (const s of informationStrings(pugViewInformation(res))) {
    for (const m of s.matchAll(/\b(UN|NA)?\s?(\d{4})\b/g)) out.add(`${m[1] ?? 'UN'}${m[2]}`);
  }
  return [...out];
}

/** CAS numbers among synonyms, check-digit validated. */
export function casFromSynonyms(synonyms: string[]): string[] {
  const out = new Set<string>();
  for (const s of synonyms) {
    const cas = /^\d{2,7}-\d{2}-\d$/.test(s) ? normalizeCas(s) : null;
    if (cas && isValidCas(cas)) out.add(cas);
  }
  return [...out];
}

export interface PropertyRow {
  CID: number;
  Title?: string;
  IUPACName?: string;
  MolecularFormula?: string;
  MolecularWeight?: string | number;
}

export function parseProperties(res: unknown): PropertyRow[] {
  return (
    (res as { PropertyTable?: { Properties?: PropertyRow[] } } | null)?.PropertyTable?.Properties ??
    []
  );
}

export function parseCids(res: unknown): number[] {
  return (res as { IdentifierList?: { CID?: number[] } } | null)?.IdentifierList?.CID ?? [];
}

export function parseSynonyms(res: unknown): string[] {
  const info = (res as { InformationList?: { Information?: { Synonym?: string[] }[] } } | null)
    ?.InformationList?.Information;
  return info?.[0]?.Synonym ?? [];
}

export function parseAutocomplete(res: unknown): string[] {
  return (
    (res as { dictionary_terms?: { compound?: string[] } } | null)?.dictionary_terms?.compound ?? []
  );
}
