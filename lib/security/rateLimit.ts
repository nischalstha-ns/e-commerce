// Rate limiting with a distributed-ready store abstraction (Phase 2).
//
// Back-compatible sync API: rateLimit(key, limit, windowMs, now) is unchanged
// and always uses the in-process memory store (per-instance on serverless).
// New async API: rateLimitAsync(...) uses the configured shared store when
// env is present, falling back to memory on any store error (availability
// over strictness; the failure is logged, never silently unlimited — the
// memory fallback still caps this instance).
//
// Store selection (RATE_LIMIT_STORE env, default "auto"):
//   auto      -> Upstash if UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
//                are set, else Firestore if RATE_LIMIT_STORE=firestore is
//                NOT implied by auto (Firestore costs a write per hit, so
//                it is opt-in only), else memory.
//   upstash   -> Upstash Redis REST (INCR + PEXPIRE pipeline).
//   firestore -> Firestore transaction on rateLimits/{hash} via Admin SDK.
//   memory    -> in-process only.
// Custom stores can be injected with setRateLimitStore() (tests / other Redis).

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
  remaining: number;
  resetAt: number; // epoch ms
  store: string;
}

export interface RateLimitStore {
  name: string;
  hit(key: string, limit: number, windowMs: number, now?: number): Promise<RateLimitResult>;
}

function result(store: string, count: number, limit: number, resetAt: number): RateLimitResult {
  return {
    allowed: count <= limit,
    count,
    limit,
    remaining: Math.max(0, limit - count),
    resetAt,
    store,
  };
}

// --- Memory store (default) -------------------------------------------------

export class MemoryRateLimitStore implements RateLimitStore {
  name = 'memory';
  private buckets = new Map<string, { count: number; resetAt: number }>();

  hitSync(key: string, limit = 60, windowMs = 60000, now = Date.now()): RateLimitResult {
    if (this.buckets.size > 10000) {
      for (const [k, b] of this.buckets) if (b.resetAt <= now) this.buckets.delete(k);
    }
    const b = this.buckets.get(key);
    if (!b || b.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return result(this.name, 1, limit, now + windowMs);
    }
    b.count += 1;
    return result(this.name, b.count, limit, b.resetAt);
  }

  async hit(key: string, limit = 60, windowMs = 60000, now = Date.now()): Promise<RateLimitResult> {
    return this.hitSync(key, limit, windowMs, now);
  }

  reset(key?: string): void {
    if (key) this.buckets.delete(key);
    else this.buckets.clear();
  }
}

const memoryStore = new MemoryRateLimitStore();

// --- Upstash Redis REST store ------------------------------------------------

export class UpstashRateLimitStore implements RateLimitStore {
  name = 'upstash';
  constructor(
    private url: string,
    private token: string,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  async hit(key: string, limit = 60, windowMs = 60000, now = Date.now()): Promise<RateLimitResult> {
    const redisKey = `rl:${key}`;
    // INCR then set expiry only if none (PEXPIRE NX, Redis >= 7 / Upstash ok);
    // PTTL tells us when the window resets.
    const res = await this.fetchImpl(`${this.url.replace(/\/$/, '')}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', redisKey],
        ['PEXPIRE', redisKey, String(windowMs), 'NX'],
        ['PTTL', redisKey],
      ]),
    });
    if (!res.ok) throw new Error(`Upstash rate limit failed: ${res.status}`);
    const data: any = await res.json();
    const count = Number(data?.[0]?.result);
    const ttl = Number(data?.[2]?.result);
    if (!Number.isFinite(count)) throw new Error('Upstash rate limit: bad response');
    const resetAt = now + (Number.isFinite(ttl) && ttl > 0 ? ttl : windowMs);
    return result(this.name, count, limit, resetAt);
  }
}

// --- Firestore store (opt-in; one transactional write per hit) ---------------

export class FirestoreRateLimitStore implements RateLimitStore {
  name = 'firestore';
  /** dbGetter is injectable for tests; default loads the Admin SDK lazily. */
  constructor(private dbGetter?: () => Promise<any>) {}

  private async db(): Promise<any> {
    if (this.dbGetter) return this.dbGetter();
    const { getAdminDb } = await import('../saas/firebase-admin');
    return getAdminDb();
  }

  async hit(key: string, limit = 60, windowMs = 60000, now = Date.now()): Promise<RateLimitResult> {
    const db = await this.db();
    // Hash the key so IPs/phones are not stored raw as document ids.
    const { createHash } = await import('crypto');
    const id = createHash('sha256').update(key).digest('hex');
    const ref = db.collection('rateLimits').doc(id);
    let out: RateLimitResult | null = null;
    await db.runTransaction(async (tx: any) => {
      const snap = await tx.get(ref);
      const data = snap.exists ? snap.data() : null;
      if (!data || Number(data.resetAt) <= now) {
        const resetAt = now + windowMs;
        tx.set(ref, { count: 1, resetAt, updatedAt: now });
        out = result(this.name, 1, limit, resetAt);
      } else {
        const count = Number(data.count || 0) + 1;
        tx.update(ref, { count, updatedAt: now });
        out = result(this.name, count, limit, Number(data.resetAt));
      }
    });
    return out as unknown as RateLimitResult;
  }
}

// --- Store selection ----------------------------------------------------------

let injectedStore: RateLimitStore | null = null;
let cachedStore: RateLimitStore | null = null;

export function setRateLimitStore(store: RateLimitStore | null): void {
  injectedStore = store;
}

export function getRateLimitStore(env: NodeJS.ProcessEnv = process.env): RateLimitStore {
  if (injectedStore) return injectedStore;
  if (cachedStore) return cachedStore;
  const mode = String(env.RATE_LIMIT_STORE || 'auto').toLowerCase();
  if (mode === 'firestore') {
    cachedStore = new FirestoreRateLimitStore();
  } else if (
    (mode === 'upstash' || mode === 'auto') &&
    env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN
  ) {
    cachedStore = new UpstashRateLimitStore(
      env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN,
    );
  } else {
    cachedStore = memoryStore;
  }
  return cachedStore;
}

/** Async, distributed-ready check. Falls back to memory if the store errors. */
export async function rateLimitAsync(
  key: string, limit = 60, windowMs = 60000, now = Date.now(),
): Promise<boolean> {
  return (await checkRateLimitDetailed(key, limit, windowMs, now)).allowed;
}

export async function checkRateLimitDetailed(
  key: string, limit = 60, windowMs = 60000, now = Date.now(),
): Promise<RateLimitResult> {
  const store = getRateLimitStore();
  if (store === memoryStore) return memoryStore.hit(key, limit, windowMs, now);
  try {
    return await store.hit(key, limit, windowMs, now);
  } catch (e: any) {
    console.error(`Rate limit store "${store.name}" failed, using memory:`, e?.message || e);
    return memoryStore.hit(key, limit, windowMs, now);
  }
}

// --- Back-compatible sync API (existing callers unchanged) --------------------

export function rateLimit(key: string, limit = 60, windowMs = 60000, now = Date.now()): boolean {
  // NOTE: fixed-window count check. The original returned false without
  // incrementing once at the limit; hitSync increments then compares, which
  // is equivalent for allow/deny (count only grows within the window).
  return memoryStore.hitSync(key, limit, windowMs, now).allowed;
}

const IP_RE = /^[0-9a-fA-F:.]{3,45}$/;
/**
 * Client IP for rate-limit keys. x-forwarded-for is only trusted behind a
 * known proxy (Vercel sets VERCEL=1; otherwise set TRUST_PROXY=1) — on a
 * direct Node server any client could spoof it and dodge rate limits.
 */
export function clientIp(headers: Headers): string {
  const trustProxy = process.env.VERCEL === '1' || process.env.TRUST_PROXY === '1';
  const candidates = trustProxy
    ? [headers.get('x-forwarded-for')?.split(',')[0]?.trim(), headers.get('x-real-ip')]
    : [headers.get('x-real-ip')];
  for (const c of candidates) if (c && IP_RE.test(c)) return c;
  return 'unknown';
}

export async function readCappedJson(request: Request, maxBytes = 8192) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > maxBytes) return null;
  const text = await request.text();
  const bytes = typeof TextEncoder !== 'undefined'
    ? new TextEncoder().encode(text).length
    : unescape(encodeURIComponent(text)).length;
  if (bytes > maxBytes) return null;
  try { return JSON.parse(text || '{}'); } catch { return null; }
}
