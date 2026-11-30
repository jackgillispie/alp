import { describe, expect, it, vi } from 'vitest';
import { DynamoCache, MemoryCache, TieredCache } from '../src/cache/cache.ts';
import { PubChemClient, Throttle, UpstreamError } from '../src/pubchem/client.ts';
import {
  casFromSynonyms,
  informationStrings,
  parseGhs,
  parseUnNumbers,
  pugViewInformation,
} from '../src/pubchem/parse.ts';
import ghs from './fixtures/pubchem/180-ghs.json' with { type: 'json' };
import un from './fixtures/pubchem/180-un-number.json' with { type: 'json' };

describe('PubChem parsers', () => {
  it('reads GHS signal word, pictograms and statements', () => {
    const g = parseGhs(ghs);
    expect(g.signalWord).toBe('Danger');
    expect(g.pictograms).toEqual(expect.arrayContaining(['Flammable', 'Irritant']));
    expect(g.hazardStatements.some((h) => h.startsWith('H225'))).toBe(true);
    expect(parseGhs({})).toEqual({ pictograms: [], hazardStatements: [] });
  });

  it('reads UN numbers', () => {
    expect(parseUnNumbers(un)).toEqual(['UN1090']);
    expect(
      parseUnNumbers({
        Record: {
          Section: [
            { Information: [{ Value: { StringWithMarkup: [{ String: 'NA1993; 1203' }] } }] },
          ],
        },
      }),
    ).toEqual(['NA1993', 'UN1203']);
  });

  it('renders numeric values with units', () => {
    expect(informationStrings([{ Value: { Number: [56], Unit: '°C' } }])).toEqual(['56 °C']);
    expect(pugViewInformation({})).toEqual([]);
  });

  it('keeps only valid CAS numbers from synonyms', () => {
    expect(casFromSynonyms(['acetone', '67-64-1', '67-64-2', '200-662-2', '0067-64-1'])).toEqual([
      '67-64-1',
    ]);
  });
});

describe('PubChemClient', () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  it('retries 503 then succeeds', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('busy', { status: 503 }))
      .mockResolvedValueOnce(json({ IdentifierList: { CID: [1, 2, 3, 4, 5, 6] } }));
    const client = new PubChemClient({
      cache: new MemoryCache(),
      fetch,
      throttle: new Throttle(0),
    });
    expect(await client.resolveName('Thing')).toEqual([1, 2, 3, 4, 5]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('retries network errors, then raises UpstreamError', async () => {
    const fetch = vi.fn().mockRejectedValue(new Error('ECONNRESET'));
    const client = new PubChemClient({
      cache: new MemoryCache(),
      fetch,
      throttle: new Throttle(0),
      retries: 1,
    });
    await expect(client.resolveName('x')).rejects.toBeInstanceOf(UpstreamError);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('caches negative lookups', async () => {
    const fetch = vi.fn().mockResolvedValue(json({}, 404));
    const client = new PubChemClient({
      cache: new MemoryCache(),
      fetch,
      throttle: new Throttle(0),
    });
    expect(await client.resolveName('nothing')).toEqual([]);
    expect(await client.resolveName('NOTHING')).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await client.summaries([])).toEqual([]);
  });

  it('returns null profile for missing CIDs', async () => {
    const client = new PubChemClient({
      cache: new MemoryCache(),
      fetch: vi.fn().mockResolvedValue(json({}, 404)),
      throttle: new Throttle(0),
    });
    expect(await client.profile(1)).toBeNull();
  });

  it('throttle spaces calls', async () => {
    let t = 0;
    const sleeps: number[] = [];
    const throttle = new Throttle(
      200,
      () => t,
      async (ms) => {
        sleeps.push(ms);
      },
    );
    await throttle.wait();
    await throttle.wait();
    t = 1000;
    await throttle.wait();
    expect(sleeps).toEqual([200]);
  });
});

describe('caches', () => {
  it('memory cache expires and evicts least recently used', async () => {
    let now = 0;
    const c = new MemoryCache(2, () => now);
    await c.set('a', 1, 10);
    await c.set('b', 2, 10);
    await c.get('a');
    await c.set('c', 3, 10);
    expect(await c.get('b')).toBeUndefined();
    expect(await c.get('a')).toBe(1);
    now = 11_000;
    expect(await c.get('a')).toBeUndefined();
  });

  it('dynamo cache stores JSON with a TTL and ignores expired items', async () => {
    const sent: { input: Record<string, unknown> }[] = [];
    const store = new Map<string, unknown>();
    const client = {
      send: async (cmd: { input: { Key?: { pk: string }; Item?: { pk: string } } }) => {
        sent.push(cmd as never);
        if (cmd.input.Item) store.set(cmd.input.Item.pk, cmd.input.Item);
        return { Item: cmd.input.Key ? store.get(cmd.input.Key.pk) : undefined };
      },
    };
    let now = 1_000_000;
    const c = new DynamoCache('tbl', client as never, () => now);
    await c.set('k', { a: [1, ''] }, 60);
    expect(sent[0]!.input).toMatchObject({
      TableName: 'tbl',
      Item: { pk: 'k', value: '{"a":[1,""]}', expiresAt: 1060 },
    });
    expect(await c.get('k')).toEqual({ a: [1, ''] });
    now = 1_061_000;
    expect(await c.get('k')).toBeUndefined();
    expect(await c.get('missing')).toBeUndefined();
  });

  it('tiered cache falls back to L1 when L2 fails', async () => {
    const errors: unknown[] = [];
    const l2 = {
      get: () => Promise.reject(new Error('down')),
      set: () => Promise.reject(new Error('down')),
    };
    const c = new TieredCache(new MemoryCache(), l2, (e) => errors.push(e));
    await c.set('k', 1, 3600);
    expect(await c.get('k')).toBe(1);
    expect(await c.get('other')).toBeUndefined();
    expect(errors).toHaveLength(2);
  });

  it('tiered cache promotes L2 hits', async () => {
    const l2 = new MemoryCache();
    await l2.set('k', 'v', 3600);
    const l1 = new MemoryCache();
    const c = new TieredCache(l1, l2);
    expect(await c.get('k')).toBe('v');
    expect(await l1.get('k')).toBe('v');
  });
});
