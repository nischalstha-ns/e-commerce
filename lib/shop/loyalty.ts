// Loyalty points: pure earn/redeem maths + server ledger helpers.
// Earn: 1 point per full Rs. 100 of a DELIVERED order total.
// Redeem: 1 point = Rs. 1, min 20 points, capped at 20% of the amount
// after any coupon discount. Balance lives on users/{uid}.loyaltyPoints
// and is only ever written server-side (Admin SDK); every change appends
// a loyaltyLedger entry with a deterministic id so retries can't double-post.

export const EARN_RUPEES_PER_POINT = 100;
export const REDEEM_RUPEES_PER_POINT = 1;
export const MIN_REDEEM_POINTS = 20;
export const MAX_REDEEM_FRACTION = 0.2;

export function pointsForOrder(total: number): number {
  const t = Number(total);
  if (!Number.isFinite(t) || t <= 0) return 0;
  return Math.floor(t / EARN_RUPEES_PER_POINT);
}

export interface Redemption {
  valid: boolean; points: number; discount: number; reason?: string;
}

/** Validate a redemption request against balance + payable amount. Pure. */
export function evaluateRedemption(
  balance: number, requested: number, payable: number,
): Redemption {
  const fail = (reason: string): Redemption => ({ valid: false, points: 0, discount: 0, reason });
  const bal = Math.floor(Number(balance) || 0);
  const req = Math.floor(Number(requested) || 0);
  const pay = Number(payable);
  if (req <= 0) return { valid: true, points: 0, discount: 0 };
  if (!Number.isFinite(pay) || pay <= 0) return fail("Cart is empty");
  if (req < MIN_REDEEM_POINTS)
    return fail(`Redeem at least ${MIN_REDEEM_POINTS} loyalty points`);
  if (req > bal) return fail(`You have only ${bal} loyalty points`);
  const cap = Math.floor(pay * MAX_REDEEM_FRACTION);
  const points = Math.min(req, cap);
  if (points < MIN_REDEEM_POINTS)
    return fail(`Loyalty points can cover at most 20% of this order (Rs. ${cap})`);
  return { valid: true, points, discount: points * REDEEM_RUPEES_PER_POINT };
}

export function loyaltyLedgerEntry(input: {
  uid: string; type: "earn" | "redeem" | "refund" | "adjust";
  points: number; orderId?: string; balanceAfter: number; actor?: string;
  now?: string;
}) {
  return {
    userId: String(input.uid),
    type: input.type,
    points: Math.trunc(input.points), // signed: earn/refund +, redeem -
    ...(input.orderId ? { orderId: String(input.orderId) } : {}),
    balanceAfter: Math.max(0, Math.floor(input.balanceAfter)),
    actor: String(input.actor || "system"),
    createdAt: input.now || new Date().toISOString(),
  };
}

/**
 * Award points for a delivered order exactly once (deterministic ledger
 * doc id earn_{orderId}; the order flag is set in the same transaction).
 * Returns points awarded (0 when already awarded / guest / too small).
 */
export async function awardLoyaltyForDeliveredOrder(
  db: any, orderId: string, actor = "system",
): Promise<number> {
  let awarded = 0;
  await db.runTransaction(async (tx: any) => {
    const orderRef = db.collection("orders").doc(orderId);
    const snap = await tx.get(orderRef);
    if (!snap.exists) return;
    const order = snap.data();
    if (order.status !== "delivered" || order.loyaltyEarned || !order.userId) return;
    const points = pointsForOrder(Number(order.total ?? order.totalAmount));
    const now = new Date().toISOString();
    if (points <= 0) { tx.update(orderRef, { loyaltyEarned: true, loyaltyPointsEarned: 0 }); return; }
    const userRef = db.collection("users").doc(order.userId);
    const userSnap = await tx.get(userRef);
    const balance = Math.floor(Number(userSnap.data()?.loyaltyPoints) || 0) + points;
    tx.set(db.collection("loyaltyLedger").doc(`earn_${orderId}`),
      loyaltyLedgerEntry({ uid: order.userId, type: "earn", points, orderId, balanceAfter: balance, actor, now }));
    tx.set(userRef, { loyaltyPoints: balance, loyaltyUpdatedAt: now }, { merge: true });
    tx.update(orderRef, { loyaltyEarned: true, loyaltyPointsEarned: points });
    awarded = points;
  });
  return awarded;
}

/**
 * Refund redeemed points when an order is cancelled, exactly once.
 * Returns points refunded.
 */
export async function refundLoyaltyForCancelledOrder(
  db: any, orderId: string, actor = "system",
): Promise<number> {
  let refunded = 0;
  await db.runTransaction(async (tx: any) => {
    const orderRef = db.collection("orders").doc(orderId);
    const snap = await tx.get(orderRef);
    if (!snap.exists) return;
    const order = snap.data();
    const points = Math.floor(Number(order.loyaltyRedeemed) || 0);
    if (order.status !== "cancelled" || order.loyaltyRefunded || !order.userId || points <= 0) return;
    const now = new Date().toISOString();
    const userRef = db.collection("users").doc(order.userId);
    const userSnap = await tx.get(userRef);
    const balance = Math.floor(Number(userSnap.data()?.loyaltyPoints) || 0) + points;
    tx.set(db.collection("loyaltyLedger").doc(`refund_${orderId}`),
      loyaltyLedgerEntry({ uid: order.userId, type: "refund", points, orderId, balanceAfter: balance, actor, now }));
    tx.set(userRef, { loyaltyPoints: balance, loyaltyUpdatedAt: now }, { merge: true });
    tx.update(orderRef, { loyaltyRefunded: true });
    refunded = points;
  });
  return refunded;
}

/**
 * Deduct redeemed points inside an existing transaction. Caller must have
 * already read the user doc in that transaction (Firestore read-before-write).
 * Throws a customer-safe error when the balance no longer covers it.
 */
export function deductLoyaltyInTransaction(
  tx: any, db: any,
  input: { uid: string; points: number; balance: number; orderRef: any; now: string },
): void {
  const points = Math.floor(input.points);
  if (points <= 0) return;
  if (points > Math.floor(input.balance))
    throw new Error("Not enough loyalty points for this redemption");
  const balanceAfter = Math.floor(input.balance) - points;
  tx.set(db.collection("users").doc(input.uid),
    { loyaltyPoints: balanceAfter, loyaltyUpdatedAt: input.now }, { merge: true });
  // Ledger keyed by the order id: a retried transaction cannot double-deduct.
  tx.set(db.collection("loyaltyLedger").doc(`redeem_${input.orderRef.id}`),
    loyaltyLedgerEntry({
      uid: input.uid, type: "redeem", points: -points,
      orderId: input.orderRef.id, balanceAfter, now: input.now,
    }));
}
