// Stock reservations + auditable stock movements (Phase 3). Pure logic.
//
// Model: a reservation holds units for a pending (unpaid) order until it is
// consumed (payment verified -> stock decremented), released (cancelled),
// or expired (TTL passed -> sweep cancels/releases). Every physical stock
// change is described by a movement record so inventory is reconstructable
// from the stockMovements ledger alone.

export interface ReservationLine {
  productId: string;
  variantId?: string;
  quantity: number;
}

export type ReservationStatus = 'active' | 'consumed' | 'released' | 'expired';

export interface StockReservation {
  id: string;
  orderId: string | null;
  lines: ReservationLine[];
  status: ReservationStatus;
  createdAt: string;
  expiresAt: string;
  closedAt?: string;
  closeReason?: string;
}

export const DEFAULT_RESERVATION_TTL_MS = 30 * 60 * 1000; // 30 min to pay

function iso(now?: Date | string | number): string {
  if (now instanceof Date) return now.toISOString();
  if (typeof now === 'number') return new Date(now).toISOString();
  return now || new Date().toISOString();
}

export function createReservation(input: {
  id: string;
  orderId?: string | null;
  lines: ReservationLine[];
  ttlMs?: number;
  now?: Date | string | number;
}): StockReservation {
  if (!input.id) throw new Error('Reservation id is required');
  const lines = (input.lines || []).map((l) => {
    const quantity = Math.floor(Number(l.quantity));
    if (!l.productId || !Number.isFinite(quantity) || quantity < 1)
      throw new Error('Invalid reservation line');
    return {
      productId: String(l.productId),
      ...(l.variantId ? { variantId: String(l.variantId) } : {}),
      quantity,
    };
  });
  if (!lines.length) throw new Error('Reservation needs at least one line');
  const createdMs = Date.parse(iso(input.now));
  const ttl = input.ttlMs ?? DEFAULT_RESERVATION_TTL_MS;
  if (!Number.isFinite(ttl) || ttl <= 0) throw new Error('Invalid reservation TTL');
  return {
    id: String(input.id),
    orderId: input.orderId ?? null,
    lines,
    status: 'active',
    createdAt: new Date(createdMs).toISOString(),
    expiresAt: new Date(createdMs + ttl).toISOString(),
  };
}

export function isReservationExpired(
  reservation: Pick<StockReservation, 'status' | 'expiresAt'>,
  now: Date | string | number = Date.now(),
): boolean {
  if (reservation.status !== 'active') return false;
  const nowMs = now instanceof Date ? now.getTime()
    : typeof now === 'number' ? now : Date.parse(now);
  return Date.parse(reservation.expiresAt) <= nowMs;
}

function closeReservation(
  reservation: StockReservation,
  status: Exclude<ReservationStatus, 'active'>,
  reason: string | undefined,
  now?: Date | string | number,
): StockReservation {
  if (reservation.status !== 'active') return reservation; // idempotent
  return {
    ...reservation,
    status,
    closedAt: iso(now),
    ...(reason ? { closeReason: String(reason).slice(0, 300) } : {}),
  };
}

export const releaseReservation = (
  r: StockReservation, reason?: string, now?: Date | string | number,
) => closeReservation(r, 'released', reason, now);

export const consumeReservation = (
  r: StockReservation, now?: Date | string | number,
) => closeReservation(r, 'consumed', 'payment verified', now);

/** Expire only when actually past TTL; otherwise returns it unchanged. */
export function expireReservation(
  r: StockReservation, now: Date | string | number = Date.now(),
): StockReservation {
  return isReservationExpired(r, now)
    ? closeReservation(r, 'expired', 'reservation TTL elapsed', now)
    : r;
}

/** Units of one product held by active, unexpired reservations. */
export function reservedQuantity(
  reservations: StockReservation[],
  productId: string,
  variantId?: string,
  now: Date | string | number = Date.now(),
): number {
  let total = 0;
  for (const r of reservations || []) {
    if (r.status !== 'active' || isReservationExpired(r, now)) continue;
    for (const line of r.lines)
      if (line.productId === productId &&
          (variantId === undefined || (line.variantId || '') === variantId))
        total += line.quantity;
  }
  return total;
}

/** Stock that can still be promised to a new order. */
export function availableToPromise(
  onHand: number,
  reservations: StockReservation[],
  productId: string,
  variantId?: string,
  now: Date | string | number = Date.now(),
): number {
  return Math.max(0, Math.floor(onHand) - reservedQuantity(reservations, productId, variantId, now));
}

// --- Stock movements (append-only audit ledger) ------------------------------

export type StockMovementType =
  | 'sale' | 'purchase' | 'return' | 'damage' | 'count_adjustment'
  | 'reservation' | 'reservation_release' | 'manual_adjustment' | 'exchange'
  | 'transfer_out' | 'transfer_in';

export interface StockMovement {
  productId: string;
  variantId?: string;
  type: StockMovementType;
  /** Signed change to on-hand stock (0 for reservation bookkeeping). */
  delta: number;
  quantityBefore: number | null;
  quantityAfter: number | null;
  reason: string;
  actor: string;
  orderId?: string;
  purchaseId?: string;
  /** Branch allocation movements (transfer_out/in). */
  branchId?: string;
  transferId?: string;
  unitCost?: number;
  createdAt: string;
}

/**
 * Build one auditable movement record. When quantityBefore is known the
 * after-quantity is derived and must stay >= 0 (no silent negative stock);
 * pass allowNegative only for a deliberate correction.
 */
export function buildStockMovement(input: {
  productId: string;
  variantId?: string;
  type: StockMovementType;
  delta: number;
  quantityBefore?: number | null;
  reason?: string;
  actor?: string;
  orderId?: string;
  purchaseId?: string;
  unitCost?: number;
  allowNegative?: boolean;
  now?: Date | string | number;
}): StockMovement {
  if (!input.productId) throw new Error('Movement productId is required');
  const delta = Math.trunc(Number(input.delta));
  if (!Number.isFinite(delta)) throw new Error('Movement delta must be a number');
  const before = input.quantityBefore == null ? null : Math.trunc(Number(input.quantityBefore));
  const after = before == null ? null : before + delta;
  if (after != null && after < 0 && !input.allowNegative)
    throw new Error(`Stock movement would go negative for ${input.productId}`);
  return {
    productId: String(input.productId),
    ...(input.variantId ? { variantId: String(input.variantId) } : {}),
    type: input.type,
    delta,
    quantityBefore: before,
    quantityAfter: after,
    reason: String(input.reason || input.type).slice(0, 300),
    actor: String(input.actor || 'system'),
    ...(input.orderId ? { orderId: String(input.orderId) } : {}),
    ...(input.purchaseId ? { purchaseId: String(input.purchaseId) } : {}),
    ...(input.unitCost != null && Number.isFinite(Number(input.unitCost))
      ? { unitCost: Math.round(Number(input.unitCost) * 100) / 100 } : {}),
    createdAt: iso(input.now),
  };
}

/** Movements for every line of an order sale (delta = -quantity). */
export function saleMovements(
  orderId: string,
  lines: Array<{ productId: string; variantId?: string; quantity: number }>,
  actor = 'system',
  now?: Date | string | number,
): StockMovement[] {
  return (lines || [])
    .filter((l) => l.productId && Number(l.quantity) > 0)
    .map((l) => buildStockMovement({
      productId: l.productId,
      variantId: l.variantId,
      type: 'sale',
      delta: -Math.floor(Number(l.quantity)),
      reason: `Order ${orderId} sale`,
      actor,
      orderId,
      now,
    }));
}
