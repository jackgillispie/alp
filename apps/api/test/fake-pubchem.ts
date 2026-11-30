import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const fixture = (name: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'pubchem', name), 'utf8'));

/** Routes PubChem URLs to recorded fixtures for acetone (CID 180); everything else is a 404. */
export function fakePubChemFetch(calls: string[] = []): typeof fetch {
  const routes: [RegExp, () => unknown][] = [
    [
      /\/compound\/name\/(acetone|67-64-1)\/cids\/JSON$/,
      () => ({ IdentifierList: { CID: [180] } }),
    ],
    [
      /\/compound\/name\/hydrogen%20cyanide\/cids\/JSON$/,
      () => ({ IdentifierList: { CID: [768] } }),
    ],
    [
      /\/compound\/cid\/180\/property\/Title,MolecularFormula\/JSON$/,
      () => ({
        PropertyTable: { Properties: [{ CID: 180, MolecularFormula: 'C3H6O', Title: 'Acetone' }] },
      }),
    ],
    [
      /\/compound\/cid\/180\/property\/Title,IUPACName,MolecularFormula,MolecularWeight\/JSON$/,
      () => ({
        PropertyTable: {
          Properties: [
            {
              CID: 180,
              MolecularFormula: 'C3H6O',
              MolecularWeight: '58.08',
              IUPACName: 'propan-2-one',
              Title: 'Acetone',
            },
          ],
        },
      }),
    ],
    [
      /\/compound\/cid\/180\/synonyms\/JSON$/,
      () => ({
        InformationList: {
          Information: [
            {
              CID: 180,
              Synonym: ['acetone', '2-propanone', '67-64-1', 'Dimethyl ketone', '200-662-2'],
            },
          ],
        },
      }),
    ],
    [
      /\/pug_view\/data\/compound\/180\/JSON\?heading=GHS%20Classification$/,
      () => fixture('180-ghs.json'),
    ],
    [
      /\/pug_view\/data\/compound\/180\/JSON\?heading=UN%20Number$/,
      () => fixture('180-un-number.json'),
    ],
    [
      /\/pug_view\/data\/compound\/180\/JSON\?heading=Flash%20Point$/,
      () => fixture('180-flash-point.json'),
    ],
    [
      /\/pug_view\/data\/compound\/180\/JSON\?heading=Boiling%20Point$/,
      () => fixture('180-boiling-point.json'),
    ],
    [
      /\/autocomplete\/compound\/acet\/json\?limit=8$/,
      () => ({ dictionary_terms: { compound: ['acetone', 'acetic acid'] } }),
    ],
  ];
  return (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    for (const [re, body] of routes) {
      if (re.test(url))
        return new Response(JSON.stringify(body()), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
    }
    return new Response(JSON.stringify({ Fault: { Code: 'PUGREST.NotFound' } }), { status: 404 });
  }) as typeof fetch;
}
