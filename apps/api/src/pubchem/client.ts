/**
 * PubChem client (free, no API key). Respects PubChem's usage policy of at most 5 requests per
 * second, with timeouts, retry on 503 "server busy", and caching of everything it fetches.
 * https://pubchem.ncbi.nlm.nih.gov/docs/programmatic-access
 */
import { summarizeTemperatures, parseHazardStatements, type ChemicalProfile } from '@alp/domain';
import type { Cache } from '../cache/cache.ts';
import {
  casFromSynonyms,
  informationStrings,
  parseAutocomplete,
  parseCids,
  parseGhs,
  parseProperties,
  parseSynonyms,
  parseUnNumbers,
  pugViewInformation,
  type PugViewResponse,
} from './parse.ts';

const BASE = 'https://pubchem.ncbi.nlm.nih.gov';
const DAY = 86_400;

export interface CompoundSummary {
  cid: number;
  name: string;
  formula?: string;
}

export class UpstreamError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    if (status !== undefined) this.status = status;
  }
}

type Fetch = typeof fetch;
const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Spaces requests at least `intervalMs` apart within this process. */
export class Throttle {
  private next = 0;
  private readonly intervalMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(intervalMs: number, now: () => number = Date.now, sleep = delay) {
    this.intervalMs = intervalMs;
    this.now = now;
    this.sleep = sleep;
  }

  async wait(): Promise<void> {
    const t = this.now();
    const start = Math.max(t, this.next);
    this.next = start + this.intervalMs;
    if (start > t) await this.sleep(start - t);
  }
}

export interface PubChemOptions {
  cache: Cache;
  fetch?: Fetch;
  throttle?: Throttle;
  timeoutMs?: number;
  retries?: number;
}

export class PubChemClient {
  private readonly cache: Cache;
  private readonly fetch: Fetch;
  private readonly throttle: Throttle;
  private readonly timeoutMs: number;
  private readonly retries: number;

  constructor(opts: PubChemOptions) {
    this.cache = opts.cache;
    this.fetch = opts.fetch ?? fetch;
    this.throttle = opts.throttle ?? new Throttle(220);
    this.timeoutMs = opts.timeoutMs ?? 8000;
    this.retries = opts.retries ?? 2;
  }

  /** GET JSON; returns null for PubChem's 404 "not found" so callers can cache negatives. */
  private async getJson(path: string): Promise<unknown | null> {
    for (let attempt = 0; ; attempt++) {
      await this.throttle.wait();
      let res: Response;
      try {
        res = await this.fetch(`${BASE}${path}`, {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (err) {
        if (attempt < this.retries) continue;
        throw new UpstreamError(`PubChem request failed: ${(err as Error).message}`);
      }
      if (res.status === 404) return null;
      if ((res.status === 503 || res.status === 429) && attempt < this.retries) {
        await new Promise((r) => setTimeout(r, 250 * 2 ** attempt));
        continue;
      }
      if (!res.ok) throw new UpstreamError(`PubChem responded ${res.status}`, res.status);
      return res.json();
    }
  }

  private async cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
    const hit = await this.cache.get<T>(key);
    if (hit !== undefined) return hit;
    const value = await load();
    await this.cache.set(key, value, ttl);
    return value;
  }

  /** Name or CAS number → up to `limit` CIDs, best match first. */
  async resolveName(nameOrCas: string, limit = 5): Promise<number[]> {
    const q = nameOrCas.trim().toLowerCase();
    return this.cached(`pc:cids:${q}`, 7 * DAY, async () => {
      const res = await this.getJson(`/rest/pug/compound/name/${encodeURIComponent(q)}/cids/JSON`);
      return parseCids(res).slice(0, limit);
    });
  }

  async summaries(cids: number[]): Promise<CompoundSummary[]> {
    if (cids.length === 0) return [];
    const ids = cids.join(',');
    return this.cached(`pc:summ:${ids}`, 30 * DAY, async () => {
      const res = await this.getJson(
        `/rest/pug/compound/cid/${ids}/property/Title,MolecularFormula/JSON`,
      );
      return parseProperties(res).map((p) => ({
        cid: p.CID,
        name: p.Title ?? `CID ${p.CID}`,
        ...(p.MolecularFormula && { formula: p.MolecularFormula }),
      }));
    });
  }

  async autocomplete(q: string, limit = 8): Promise<string[]> {
    const key = q.trim().toLowerCase();
    if (key.length < 3) return [];
    return this.cached(`pc:ac:${key}:${limit}`, 7 * DAY, async () =>
      parseAutocomplete(
        await this.getJson(
          `/rest/autocomplete/compound/${encodeURIComponent(key)}/json?limit=${limit}`,
        ),
      ),
    );
  }

  private async heading(cid: number, heading: string): Promise<PugViewResponse> {
    const res = await this.getJson(
      `/rest/pug_view/data/compound/${cid}/JSON?heading=${encodeURIComponent(heading)}`,
    );
    return (res ?? {}) as PugViewResponse;
  }

  /** Everything the assessment needs about one compound. Returns null if the CID doesn't exist. */
  async profile(cid: number): Promise<ChemicalProfile | null> {
    return this.cached(`pc:profile:${cid}`, 30 * DAY, async () => {
      const props = parseProperties(
        await this.getJson(
          `/rest/pug/compound/cid/${cid}/property/Title,IUPACName,MolecularFormula,MolecularWeight/JSON`,
        ),
      )[0];
      if (!props) return null;

      const synonyms = parseSynonyms(
        await this.getJson(`/rest/pug/compound/cid/${cid}/synonyms/JSON`),
      );
      const ghs = parseGhs(await this.heading(cid, 'GHS Classification'));
      const un = parseUnNumbers(await this.heading(cid, 'UN Number'));
      const flash = summarizeTemperatures(
        informationStrings(pugViewInformation(await this.heading(cid, 'Flash Point'))),
      );
      const boil = summarizeTemperatures(
        informationStrings(pugViewInformation(await this.heading(cid, 'Boiling Point'))),
      );
      const page = `${BASE}/compound/${cid}`;

      const profile: ChemicalProfile = {
        cid,
        name: props.Title ?? props.IUPACName ?? `CID ${cid}`,
        synonyms: synonyms.slice(0, 50),
        cas: casFromSynonyms(synonyms),
        ...(props.MolecularFormula && { formula: props.MolecularFormula }),
        ...(props.MolecularWeight !== undefined && {
          molecularWeight: Number(props.MolecularWeight),
        }),
        unNumbers: un,
        hazardStatements: parseHazardStatements(ghs.hazardStatements),
        pictograms: ghs.pictograms,
        ...(ghs.signalWord && { signalWord: ghs.signalWord }),
        // Lowest reported values are the conservative choice for flash point and boiling point.
        ...(flash && { flashPointC: flash.lowestC }),
        ...(boil && { boilingPointC: boil.lowestC }),
        sources: [{ name: `PubChem CID ${cid}`, url: page }],
      };
      return profile;
    });
  }
}
