// Order lifecycle state machine (Phase 3). Pure logic — the server is the
// only place allowed to move an order; clients/admin UI request a target
// status and this module decides whether the transition is legal.

export type OrderStatus =
  | 'pending' | 'accepted' | 'processing' | 'shipped'
  | 'delivered' | 'cancelled' | 'returned' | 'refunded';

export const ORDER_STATUSES: OrderStatus[] = [
  'pending', 'accepted', 'processing', 'shipped',
  'delivered', 'cancelled', 'returned', 'refunded',
];

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['accepted', 'cancelled'],
  accepted: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered', 'returned'],
  delivered: ['returned', 'refunded'],
  returned: ['refunded'],
  cancelled: [], // terminal
  refunded: [], // terminal
};

export type PaymentStatus =
  | 'pending' | 'pending_verification' | 'paid'
  | 'partially_refunded' | 'refunded' | 'failed';

export const PAYMENT_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  pending: ['pending_verification', 'paid', 'failed'],
  pending_verification: ['paid', 'failed', 'pending'],
  paid: ['partially_refunded', 'refunded'],
  partially_refunded: ['refunded'],
  refunded: [],
  failed: ['pending'], // retry payment
};

export function isOrderStatus(value: unknown): value is OrderStatus {
  return (ORDER_STATUSES as string[]).includes(String(value));
}

export function allowedNextStatuses(from: unknown): OrderStatus[] {
  return isOrderStatus(from) ? [...ORDER_TRANSITIONS[from]] : [];
}

export function isTerminalOrderStatus(status: unknown): boolean {
  return status === 'cancelled' || status === 'refunded';
}

/** Same-status is a no-op (idempotent retry), not an error. */
export function canTransition(from: unknown, to: unknown): boolean {
  if (!isOrderStatus(from) || !isOrderStatus(to)) return false;
  if (from === to) return true;
  return ORDER_TRANSITIONS[from].includes(to);
}

export function canPaymentTransition(from: unknown, to: unknown): boolean {
  const map = PAYMENT_TRANSITIONS as Record<string, string[]>;
  if (!map[String(from)] || !map[String(to)]) return false;
  if (from === to) return true;
  return map[String(from)].includes(String(to));
}

export class OrderTransitionError extends Error {
  status = 409;
  constructor(from: unknown, to: unknown) {
    super(`Invalid order transition: ${String(from)} -> ${String(to)}`);
    this.name = 'OrderTransitionError';
  }
}

export function assertTransition(from: unknown, to: unknown): void {
  if (!canTransition(from, to)) throw new OrderTransitionError(from, to);
}

export interface StatusHistoryEntry {
  from: string | null;
  to: string;
  at: string; // ISO
  actor: string; // uid, "system", "webhook:stripe", ...
  reason?: string;
}

/**
 * Apply a validated transition, returning a NEW order object with
 * statusHistory appended (auditable) and updatedAt stamped.
 * Throws OrderTransitionError on an illegal move.
 */
export function transitionOrder<T extends Record<string, any>>(
  order: T,
  to: OrderStatus,
  opts: { actor?: string; reason?: string; now?: Date | string } = {},
): T & { status: OrderStatus; statusHistory: StatusHistoryEntry[]; updatedAt: string } {
  const from = order?.status;
  assertTransition(from, to);
  const at = opts.now instanceof Date
    ? opts.now.toISOString()
    : opts.now || new Date().toISOString();
  const history: StatusHistoryEntry[] = Array.isArray(order.statusHistory)
    ? [...order.statusHistory] : [];
  if (from !== to) {
    history.push({
      from: from ? String(from) : null,
      to,
      at,
      actor: opts.actor || 'system',
      ...(opts.reason ? { reason: String(opts.reason).slice(0, 300) } : {}),
    });
  }
  return { ...order, status: to, statusHistory: history, updatedAt: at };
}
