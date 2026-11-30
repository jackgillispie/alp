/**
 * Regenerates src/data/*.json from the official eCFR (https://www.ecfr.gov/developers).
 *
 *   npm run import --workspace @alp/domain            # download current text
 *   npm run import --workspace @alp/domain -- --offline   # re-parse cached snapshots
 *
 * Raw XML is cached in scripts/ecfr-snapshots/ (git-ignored). Generated JSON is committed so
 * every regulatory change shows up as a reviewable diff; CI runs this monthly and opens a PR.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseHmt,
  parseListedWastes,
  parseMarinePollutants,
  parseReportableQuantities,
  parseSegregationTable,
  parseToxicityCharacteristic,
} from '../src/ingest/ecfr.ts';
import type { DatasetSource } from '../src/regulatory/types.ts';

const here = dirname(fileURLToPath(import.meta.url));
const snapshotDir = join(here, 'ecfr-snapshots');
const dataDir = join(here, '..', 'src', 'data');
const offline = process.argv.includes('--offline');

interface Section {
  title: 40 | 49;
  part: number;
  section: string;
}

const SECTIONS = {
  listed: { title: 40, part: 261, section: '261.33' },
  tc: { title: 40, part: 261, section: '261.24' },
  hmt: { title: 49, part: 172, section: '172.101' },
  segregation: { title: 49, part: 177, section: '177.848' },
} satisfies Record<string, Section>;

async function currentDate(title: number): Promise<string> {
  const res = await fetch('https://www.ecfr.gov/api/versioner/v1/titles.json');
  if (!res.ok) throw new Error(`eCFR titles: HTTP ${res.status}`);
  const body = (await res.json()) as { titles: { number: number; up_to_date_as_of: string }[] };
  const t = body.titles.find((x) => x.number === title);
  if (!t) throw new Error(`eCFR title ${title} not found`);
  return t.up_to_date_as_of;
}

async function load(s: Section, date: string): Promise<string> {
  const file = join(snapshotDir, `${s.title}-${s.section}.xml`);
  if (offline) return readFile(file, 'utf8');
  const url = `https://www.ecfr.gov/api/versioner/v1/full/${date}/title-${s.title}.xml?part=${s.part}&section=${s.section}`;
  const res = await fetch(url, { headers: { 'user-agent': 'alp-regulatory-import' } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const xml = await res.text();
  await mkdir(snapshotDir, { recursive: true });
  await writeFile(file, xml);
  return xml;
}

function source(s: Section, date: string, suffix = ''): DatasetSource {
  return {
    citation: `${s.title} CFR ${s.section}${suffix}`,
    url: `https://www.ecfr.gov/current/title-${s.title}/section-${s.section}`,
    ecfrDate: date,
    retrievedAt: new Date().toISOString().slice(0, 10),
  };
}

async function write(name: string, src: DatasetSource, records: unknown) {
  await mkdir(dataDir, { recursive: true });
  const json = JSON.stringify({ source: src, records }, null, Array.isArray(records) ? 0 : 2);
  // One record per line keeps diffs reviewable without bloating the file with indentation.
  const pretty = json.replace(/,\{"/g, ',\n{"').replace('"records":[{', '"records":[\n{');
  await writeFile(join(dataDir, `${name}.json`), pretty + '\n');
  const count = Array.isArray(records) ? records.length : Object.keys(records as object).length;
  console.log(`${name}.json: ${count} records (${src.citation}, eCFR ${src.ecfrDate})`);
}

const offlineDate = 'snapshot';
const [d40, d49] = offline
  ? [offlineDate, offlineDate]
  : await Promise.all([currentDate(40), currentDate(49)]);

const listedXml = await load(SECTIONS.listed, d40);
const tcXml = await load(SECTIONS.tc, d40);
const hmtXml = await load(SECTIONS.hmt, d49);
const segXml = await load(SECTIONS.segregation, d49);

await write('rcra-listed', source(SECTIONS.listed, d40, '(e)-(f)'), parseListedWastes(listedXml));
await write('rcra-tc', source(SECTIONS.tc, d40, ' Table 1'), parseToxicityCharacteristic(tcXml));
await write('dot-hmt', source(SECTIONS.hmt, d49), parseHmt(hmtXml));
await write(
  'dot-rq',
  source(SECTIONS.hmt, d49, ' Appendix A Table 1'),
  parseReportableQuantities(hmtXml),
);
await write(
  'dot-marine-pollutants',
  source(SECTIONS.hmt, d49, ' Appendix B'),
  parseMarinePollutants(hmtXml),
);
await write(
  'dot-segregation',
  source(SECTIONS.segregation, d49, '(d)'),
  parseSegregationTable(segXml),
);
