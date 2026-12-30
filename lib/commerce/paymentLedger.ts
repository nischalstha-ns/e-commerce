// Payment ledger + idempotency + webhook replay guard (Phase 3). Pure logic.
//
// Every money movement gets an append-only ledger entry keyed by a
// deterministic idempotency key, so a retried webhook / double submit can
// never double-credit. Amounts are stored in minor units (paisa/cents) as
// integers to avoid float drift; display amounts are derived.

export const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
export const toMinor = (amount: number) => Math.round((Number(amount) || 0) * 100);
export const fromMinor = (minor: number) => round2((Number(minor) || 0) / 100);

/**
 * Deterministic, dependency-free hash (cyrb53 x2) for idempotency keys.
 * Not a security primitive — keys only need stability + low collision risk;
 * the ledger document id / unique key is what enforces exactly-once.
 */
export function stableHash(input: string): string {
  const str = String(input);
  const hash = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  };
  return hash(0) + hash(1);
}

/** Sanitise a client-supplied Idempotency-Key header/body value. */
export function sanitizeIdempotencyKey(raw: unknown): string | null {
  const key = String(raw || '').trim();
  if (!key || key.length > 200) return null;
  return /^[A-Za-z0-9._:-]+$/.test(key) ? key : null;
}

/**
 * Derive the stored idempotency key for an operation. Scoping by actor /
 * operation prevents one customer's key colliding with another's.
 */
export function deriveIdempotencyKey(parts: {
  scope: string;
  actor?: string | null;
  clientKey?: string | null;
  fallbackParts?: Array<string | number | null | undefined>;
}): string {
  const clientKey = sanitizeIdempotencyKey(parts.clientKey);
  const material = clientKey
    ? [parts.scope, parts.actor || 'guest', clientKey].join('|')
    : [parts.scope, parts.actor || 'guest',
       ...(parts.fallbackParts || []).map((p) => String(p ?? ''))].join('|');
  return `${parts.scope}_${stableHash(material)}`;
}

export type LedgerEntryType =
  | 'payment' | 'refund' | 'partial_refund' | 'cod_collection'
  | 'qr_payment' | 'adjustment' | 'chargeback';

export interface PaymentLedgerEntry {
  idempotencyKey: string;
  type: LedgerEntryType;
  orderId: string | null;
  /** Signed minor units: money in positive, money out negative. */
  amountMinor: number;
  amount: number;
  currency: string;
  method: string; // stripe | cod | esewa | fonepay | khalti | cash | ...
  providerRef?: string; // payment intent / session / txn id
  actor: string;
  note?: string;
  createdAt: string;
}

const OUTBOUND: LedgerEntryType[] = ['refund', 'partial_refund', 'chargeback'];

export function buildLedgerEntry(input: {
  type: LedgerEntryType;
  orderId?: string | null;
  amount: number; // major units, always passed positive
  currency?: string;
  method: string;
  providerRef?: string;
  actor?: string;
  note?: string;
  idempotencyKey?: string;
  now?: Date | string;
}): PaymentLedgerEntry {
  const amount = round2(Math.abs(Number(input.amount) || 0));
  if (amount <= 0) throw new Error('Ledger amount must be positive');
  if (!input.method) throw new Error('Ledger method is required');
  const sign = OUTBOUND.includes(input.type) ? -1 : 1;
  const createdAt = input.now instanceof Date
    ? input.now.toISOString() : input.now || new Date().toISOString();
  const idempotencyKey = input.idempotencyKey || deriveIdempotencyKey({
    scope: 'ledger',
    fallbackParts: [input.type, input.orderId, input.providerRef, toMinor(amount), input.method],
  });
  return {
    idempotencyKey,
    type: input.type,
    orderId: input.orderId ?? null,
    amountMinor: sign * toMinor(amount),
    amount: sign * amount,
    currency: String(input.currency || 'NPR').toUpperCase(),
    method: String(input.method),
    ...(input.providerRef ? { providerRef: String(input.providerRef) } : {}),
    actor: String(input.actor || 'system'),
    ...(input.note ? { note: String(input.note).slice(0, 300) } : {}),
    createdAt,
  };
}

/** Net ledger balance (major units) and duplicate-key detection. */
export function reconcileLedger(entries: PaymentLedgerEntry[]): {
  balance: number;
  balanceMinor: number;
  count: number;
  duplicateKeys: string[];
} {
  const seen = new Map<string, number>();
  let balanceMinor = 0;
  for (const e of entries || []) {
    balanceMinor += Number(e.amountMinor) || 0;
    seen.set(e.idempotencyKey, (seen.get(e.idempotencyKey) || 0) + 1);
  }
  return {
    balance: fromMinor(balanceMinor),
    balanceMinor,
    count: (entries || []).length,
    duplicateKeys: [...seen.entries()].filter(([, n]) => n > 1).map(([k]) => k),
  };
}

/**
 * Verify a provider payment against the server-created order before marking
 * paid: amount (minor units) must match the order total (or the expected
 * amount bound into provider metadata), owner must match, currency must
 * match when the order carries one.
 */
export function verifyPaymentAgainstOrder(input: {
  order: { total?: number; totalAmount?: number; userId?: string | null; currency?: string } | null;
  amountMinor: number;
  expectedAmountMinor?: number | null;
  providerUserId?: string | null;
  currency?: string | null;
}): { ok: boolean; reason?: string } {
  if (!input.order) return { ok: false, reason: 'order not found' };
  const expected = input.expectedAmountMinor != null &&
      Number.isFinite(input.expectedAmountMinor) && input.expectedAmountMinor > 0
    ? Math.round(input.expectedAmountMinor)
    : toMinor(Number(input.order.total ?? input.order.totalAmount ?? 0));
  if (!Number.isFinite(input.amountMinor) || Math.round(input.amountMinor) !== expected)
    return { ok: false, reason: 'amount mismatch' };
  if (input.order.userId && input.providerUserId &&
      input.order.userId !== input.providerUserId)
    return { ok: false, reason: 'owner mismatch' };
  if (input.order.currency && input.currency &&
      String(input.order.currency).toUpperCase() !== String(input.currency).toUpperCase())
    return { ok: false, reason: 'currency mismatch' };
  return { ok: true };
}

// --- Webhook replay guard ------------------------------------------------------

export type WebhookClaimStatus = 'processing' | 'processed' | 'failed';

export interface WebhookClaim {
  eventId: string;
  type: string;
  status: WebhookClaimStatus;
  claimedAt: string;
  processedAt?: string;
  attempts: number;
}

export type WebhookDecision =
  | { action: 'process'; reason: string }
  | { action: 'duplicate'; reason: string }
  | { action: 'in_progress'; reason: string };

/**
 * Decide what to do with an incoming webhook event given any existing claim.
 * - no claim / failed claim / stale processing claim -> process (retry-safe)
 * - processed claim -> duplicate, ack without reprocessing
 * - fresh processing claim -> in_progress, ask provider to retry later
 * Marking processed must happen only AFTER handling succeeds, and a failed
 * handler must mark the claim failed, otherwise retries would be swallowed.
 */
export function decideWebhookEvent(
  existing: WebhookClaim | null | undefined,
  opts: { now?: number; staleMs?: number } = {},
): WebhookDecision {
  if (!existing) return { action: 'process', reason: 'first delivery' };
  if (existing.status === 'processed')
    return { action: 'duplicate', reason: 'already processed' };
  if (existing.status === 'failed')
    return { action: 'process', reason: 'retry after failure' };
  const now = opts.now ?? Date.now();
  const staleMs = opts.staleMs ?? 10 * 60 * 1000;
  const claimedMs = Date.parse(existing.claimedAt);
  if (!Number.isFinite(claimedMs) || now - claimedMs >= staleMs)
    return { action: 'process', reason: 'stale processing claim reclaimed' };
  return { action: 'in_progress', reason: 'another delivery is processing' };
}

export function isValidWebhookEventId(eventId: unknown): boolean {
  return /^[A-Za-z0-9_-]{1,200}$/.test(String(eventId || ''));
}
