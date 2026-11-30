import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';

/** Key/value cache for responses from upstream data sources. Values must be JSON-serializable. */
export interface Cache {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
}

/** Per-process cache with a size cap. Used locally, in tests, and as a Lambda L1 cache. */
export class MemoryCache implements Cache {
  private readonly entries = new Map<string, { value: unknown; expires: number }>();
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(maxEntries = 500, now: () => number = Date.now) {
    this.maxEntries = maxEntries;
    this.now = now;
  }

  async get<T>(key: string): Promise<T | undefined> {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (hit.expires <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    // Refresh recency so the map's insertion order approximates LRU.
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit.value as T;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    this.entries.delete(key);
    this.entries.set(key, { value, expires: this.now() + ttlSeconds * 1000 });
    while (this.entries.size > this.maxEntries) {
      this.entries.delete(this.entries.keys().next().value!);
    }
  }
}

/**
 * DynamoDB-backed cache shared by all Lambda instances. Uses the table's TTL attribute for
 * expiry; reads also check `expiresAt` because DynamoDB deletes expired items lazily.
 */
export class DynamoCache implements Cache {
  private readonly tableName: string;
  private readonly doc: Pick<DynamoDBDocumentClient, 'send'>;
  private readonly now: () => number;

  constructor(
    tableName: string,
    doc: Pick<DynamoDBDocumentClient, 'send'> = DynamoDBDocumentClient.from(new DynamoDBClient({})),
    now: () => number = Date.now,
  ) {
    this.tableName = tableName;
    this.doc = doc;
    this.now = now;
  }

  async get<T>(key: string): Promise<T | undefined> {
    const res = await this.doc.send(
      new GetCommand({ TableName: this.tableName, Key: { pk: key } }),
    );
    const item = res.Item as { value: string; expiresAt: number } | undefined;
    if (!item || item.expiresAt * 1000 <= this.now()) return undefined;
    return JSON.parse(item.value) as T;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        // Stored as a JSON string: avoids DynamoDB type quirks (empty strings, floats) in nested data.
        Item: {
          pk: key,
          value: JSON.stringify(value),
          expiresAt: Math.floor(this.now() / 1000) + ttlSeconds,
        },
      }),
    );
  }
}

/** Memory in front of a shared cache. Failures of the shared tier degrade to a miss, never an error. */
export class TieredCache implements Cache {
  private readonly l1: Cache;
  private readonly l2: Cache;
  private readonly onError: (err: unknown) => void;

  constructor(l1: Cache, l2: Cache, onError: (err: unknown) => void = () => {}) {
    this.l1 = l1;
    this.l2 = l2;
    this.onError = onError;
  }

  async get<T>(key: string): Promise<T | undefined> {
    const local = await this.l1.get<T>(key);
    if (local !== undefined) return local;
    try {
      const shared = await this.l2.get<T>(key);
      if (shared !== undefined) await this.l1.set(key, shared, 300);
      return shared;
    } catch (err) {
      this.onError(err);
      return undefined;
    }
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    await this.l1.set(key, value, Math.min(ttlSeconds, 300));
    try {
      await this.l2.set(key, value, ttlSeconds);
    } catch (err) {
      this.onError(err);
    }
  }
}
