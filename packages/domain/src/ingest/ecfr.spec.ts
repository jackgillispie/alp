import { describe, expect, it } from 'vitest';
import {
  parseHmt,
  parseListedWastes,
  parseMarinePollutants,
  parseReportableQuantities,
  parseSegregationTable,
  parseToxicityCharacteristic,
  segregationKey,
} from './ecfr.ts';
import { decodeEntities, extractTables, findTable, toText } from './html-table.ts';

const td = (...cells: string[]) =>
  `<TR>${cells.map((c) => `<TD class="left">${c}</TD>`).join('')}</TR>`;
const table = (caption: string, rows: string, head = '') =>
  `<TABLE border="1"><CAPTION><P class="title">${caption}</P></CAPTION>${head ? `<THEAD>${head}</THEAD>` : ''}<TBODY>${rows}</TBODY></TABLE>`;

describe('html-table', () => {
  it('drops footnote markers and italics on request', () => {
    expect(toText('<sup>1</sup> 81-81-2')).toBe('81-81-2');
    expect(
      toText('Sulfuric acid <E T="03">with more than 51 percent acid</E>', { dropItalic: true }),
    ).toBe('Sulfuric acid');
    expect(toText('a<br></br>b')).toBe('a b');
  });

  it('decodes entities', () => {
    expect(decodeEntities('&lt;23 &#176;C &#x2014; &amp; &nbsp;&unknown;')).toBe(
      '<23 °C — &  &unknown;',
    );
  });

  it('tolerates rows without closing tags and reads spans', () => {
    const xml = table('T', '<TR><TD colspan="2" rowspan="3">a</TD><TD>b</TD><TR><TD>c</TD></TR>');
    const [t] = extractTables(xml);
    expect(t!.body.map((r) => r.map((c) => c.text))).toEqual([['a', 'b'], ['c']]);
    expect(t!.body[0]![0]).toMatchObject({ colspan: 2, rowspan: 3 });
  });

  it('throws when a table is missing', () => {
    expect(() => findTable('<P/>', /x/)).toThrow(/No table/);
  });
});

describe('parseListedWastes', () => {
  const xml =
    table(
      '',
      td('P023', '107-20-0', 'Acetaldehyde, chloro-') +
        td('P006', '20859-73-8', 'Aluminum phosphide (R,T)') +
        td('P030', '', 'Cyanides (soluble cyanide salts)') +
        td('P128', '315-8-4', 'Mexacarbate'),
    ) +
    table(
      '',
      td('U002', '67-64-1', 'Acetone (I)') +
        td('U002', '67-64-1', '2-Propanone (I)') +
        td('U002', '67-64-1', 'acetone (I)') +
        td('U044', '67-66-3', 'Chloroform') +
        td('X999', '', 'ignored'),
    );

  const result = parseListedWastes(xml);

  it('merges synonyms under one code and keeps hazard codes', () => {
    expect(result.find((w) => w.code === 'U002')).toEqual({
      code: 'U002',
      list: 'U',
      cas: '67-64-1',
      casValid: true,
      names: ['Acetone', '2-Propanone'],
      hazardCodes: ['I'],
    });
  });

  it('marks P-list as acute (H) and U-list without codes as toxic (T)', () => {
    expect(result.find((w) => w.code === 'P006')!.hazardCodes).toEqual(['H', 'R', 'T']);
    expect(result.find((w) => w.code === 'U044')!.hazardCodes).toEqual(['T']);
  });

  it('flags malformed CAS numbers rather than dropping them', () => {
    expect(result.find((w) => w.code === 'P128')).toMatchObject({
      cas: '315-8-4',
      casValid: false,
    });
    expect(result.find((w) => w.code === 'P030')).toMatchObject({ cas: null, casValid: false });
  });

  it('requires both tables', () => {
    expect(() => parseListedWastes(table('', td('P001', '81-81-2', 'x')))).toThrow();
  });
});

describe('parseToxicityCharacteristic', () => {
  it('parses codes, CAS and levels, ignoring footnotes', () => {
    const xml = table(
      'Table 1 —Maximum Concentration of Contaminants for the Toxicity Characteristic',
      td('D018', 'Benzene', '71-43-2', '0.5') +
        td('D026', 'Cresol', '', '<sup>4</sup>200.0') +
        td('note', 'x', '', ''),
    );
    expect(parseToxicityCharacteristic(xml)).toEqual([
      { code: 'D018', contaminant: 'Benzene', cas: '71-43-2', regulatoryLevelMgL: 0.5 },
      { code: 'D026', contaminant: 'Cresol', cas: null, regulatoryLevelMgL: 200 },
    ]);
  });
});

describe('parseHmt', () => {
  const row = (...c: string[]) => td(...c.concat(Array(14 - c.length).fill('')));
  const xml = table(
    '§ 172.101 Hazardous Materials Table',
    row('', 'Accellerene, <E T="03">see</E> p-Nitrosodimethylaniline') +
      row(
        '',
        'Acetone',
        '3',
        'UN1090',
        'II',
        '3',
        'IB2, T4, TP1',
        '150',
        '202',
        '242',
        '5 L',
        '60 L',
        'B',
        '',
      ) +
      row(
        'G',
        'Corrosive liquids, n.o.s.',
        '8',
        'UN1760',
        'I',
        '8',
        'A7, B10',
        'None',
        '201',
        '243',
        '0.5 L',
        '2.5 L',
        'B',
        '40',
      ) +
      row('', '', '', '', 'II', '', 'B2, IB2', '154', '202', '242', '1 L', '30 L', '', '') +
      row('', '\\') +
      row(
        '',
        'Sulfuric acid <E T="03">with more than 51 percent acid</E>',
        '8',
        'UN1830',
        'II',
        '8',
      ) +
      td('short', 'row'),
  );
  const entries = parseHmt(xml);

  it('parses a simple entry', () => {
    expect(entries.find((e) => e.id === 'UN1090')).toMatchObject({
      properShippingName: 'Acetone',
      hazardClass: '3',
      packingGroup: 'II',
      labelCodes: ['3'],
      specialProvisions: ['IB2', 'T4', 'TP1'],
      packaging: { exceptions: '150', nonBulk: '202', bulk: '242' },
      quantity: { passengerAircraftRail: '5 L', cargoAircraftOnly: '60 L' },
      vesselStowage: { location: 'B', other: [] },
    });
  });

  it('expands continuation rows into one record per packing group', () => {
    const corrosive = entries.filter((e) => e.id === 'UN1760');
    expect(corrosive.map((e) => e.packingGroup)).toEqual(['I', 'II']);
    expect(corrosive[1]).toMatchObject({
      symbols: ['G'],
      hazardClass: '8',
      specialProvisions: ['B2', 'IB2'],
      vesselStowage: { location: 'B', other: ['40'] },
    });
  });

  it('uses Roman type only for the proper shipping name', () => {
    expect(entries.find((e) => e.id === 'UN1830')!.properShippingName).toBe('Sulfuric acid');
  });

  it('records cross references and skips junk rows', () => {
    expect(entries[0]).toMatchObject({
      properShippingName: 'Accellerene',
      seeAlso: 'p-Nitrosodimethylaniline',
      hazardClass: '',
    });
    expect(entries).toHaveLength(5);
  });
});

describe('appendices', () => {
  it('parses reportable quantities', () => {
    const xml = table(
      'Table 1 to Appendix A—Hazardous Substances Other Than Radionuclides',
      td('Acetone', '5000 (2270)') + td('(b) Acetone', '') + td('Big', '1,000 (454)'),
    );
    expect(parseReportableQuantities(xml)).toEqual([
      { name: 'Acetone', rqPounds: 5000, rqKilograms: 2270 },
      { name: 'Big', rqPounds: 1000, rqKilograms: 454 },
    ]);
  });

  it('parses marine pollutants', () => {
    const xml = table(
      'List of Marine Pollutants',
      td('', 'Acetylene tetrabromide') + td('PP', 'Aldrin') + td('', ''),
    );
    expect(parseMarinePollutants(xml)).toEqual([
      { name: 'Acetylene tetrabromide', severe: false },
      { name: 'Aldrin', severe: true },
    ]);
  });
});

describe('segregation table', () => {
  it.each([
    ['1.1 1.2', '1.1/1.2'],
    ['1.1 and 1.2 Explosives', '1.1/1.2'],
    ['2.3 gas zone A', '2.3A'],
    ['2.3 Poisonous gas Zone B', '2.3B'],
    ['6.1 liquids PG I zone A', '6.1A'],
    ['8 liquids only', '8L'],
    ['4.2', '4.2'],
  ])('normalizes %s', (label, key) => expect(segregationKey(label)).toBe(key));

  it('rejects unknown labels', () => expect(() => segregationKey('Notes')).toThrow());

  const th = (...c: string[]) => `<TR>${c.map((x) => `<TH>${x}</TH>`).join('')}</TR>`;
  const caption = 'Segregation Table for Hazardous Materials';

  it('parses the matrix and note A', () => {
    const xml = table(
      caption,
      td('Flammable liquids', '3', '', '', 'O') + td('Oxidizers', '5.1', 'A', 'O', ''),
      th('Class', '', 'Notes', '3', '5.1'),
    );
    expect(parseSegregationTable(xml)).toEqual({
      classes: ['3', '5.1'],
      noteA: ['5.1'],
      matrix: { '3': { '3': '', '5.1': 'O' }, '5.1': { '3': 'O', '5.1': '' } },
    });
  });

  it('fails loudly if rows and columns diverge', () => {
    const xml = table(
      caption,
      td('Flammable liquids', '3', '', ''),
      th('Class', '', 'Notes', '4.1'),
    );
    expect(() => parseSegregationTable(xml)).toThrow(/do not match/);
    expect(() => parseSegregationTable(table(caption, ''))).toThrow(/header/);
  });
});
