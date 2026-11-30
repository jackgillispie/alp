/**
 * Minimal, dependency-free extractor for the GPO-style HTML tables embedded in eCFR XML.
 *
 * eCFR tables are machine generated and regular, but not always well formed (some rows omit
 * `</TR>`), so rows are split on the opening tag rather than matched as balanced elements.
 */

export interface Cell {
  /** Plain text with tags removed and whitespace collapsed. */
  text: string;
  /** Text with italic (`<E T="03">`) runs removed; Roman type only. */
  roman: string;
  colspan: number;
  rowspan: number;
}

export interface Table {
  caption: string;
  head: Cell[][];
  body: Cell[][];
}

const ENTITY: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
  '&#x2014;': '—',
  '&#x2013;': '–',
  '&nbsp;': ' ',
};

export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&[a-z]+;/gi, (e) => ENTITY[e] ?? e);
}

/** Strip markup. Footnote markers (`<sup>`) are dropped entirely so they don't pollute values. */
export function toText(html: string, { dropItalic = false } = {}): string {
  let s = html.replace(/<sup>[\s\S]*?<\/sup>/gi, '');
  if (dropItalic) s = s.replace(/<E T="03">[\s\S]*?<\/E>/g, ' ');
  s = s.replace(/<br\s*\/?>(<\/br>)?/gi, ' ').replace(/<[^>]+>/g, '');
  return decodeEntities(s).replace(/\s+/g, ' ').trim();
}

function parseRows(html: string, cellTag: 'TD' | 'TH' | 'T[HD]'): Cell[][] {
  const cellRe = new RegExp(`<(${cellTag})([^>]*)>([\\s\\S]*?)</\\1>`, 'g');
  return html
    .split(/<TR[^>]*>/)
    .slice(1)
    .map((row) =>
      [...row.matchAll(cellRe)].map((m) => {
        const attrs = m[2] ?? '';
        const inner = m[3] ?? '';
        return {
          text: toText(inner),
          roman: toText(inner, { dropItalic: true }),
          colspan: Number(/colspan="(\d+)"/.exec(attrs)?.[1] ?? 1),
          rowspan: Number(/rowspan="(\d+)"/.exec(attrs)?.[1] ?? 1),
        };
      }),
    )
    .filter((cells) => cells.length > 0);
}

/** Return every `<TABLE>` in the document, in order. */
export function extractTables(xml: string): Table[] {
  const tables: Table[] = [];
  const re = /<TABLE[^>]*>([\s\S]*?)<\/TABLE>/g;
  for (const m of xml.matchAll(re)) {
    const body = m[1] ?? '';
    const caption = toText(/<CAPTION>([\s\S]*?)<\/CAPTION>/.exec(body)?.[1] ?? '');
    const head = /<THEAD>([\s\S]*?)<\/THEAD>/.exec(body)?.[1] ?? '';
    const tbody = /<TBODY>([\s\S]*?)(<\/TBODY>|$)/.exec(body)?.[1] ?? body;
    tables.push({ caption, head: parseRows(head, 'TH'), body: parseRows(tbody, 'T[HD]') });
  }
  return tables;
}

export function findTable(xml: string, captionPattern: RegExp): Table {
  const table = extractTables(xml).find((t) => captionPattern.test(t.caption));
  if (!table) throw new Error(`No table with caption matching ${captionPattern}`);
  return table;
}
