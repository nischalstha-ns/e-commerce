import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifyRequestToken } from "@/lib/saas/firebase-admin";
import { priceItems, placeOrderTransaction, normalizeNepalPhone, round2 } from "@/lib/saas/pricing";
import { getShopSettings, deliveryQuote, QR_PAYMENT_METHODS, PAYMENT_METHODS, PaymentMethod } from "@/lib/shop/settings";
import { sanitizeCartSessionId } from "@/lib/shop/abandonedCart";
import { validateCoupon, normalizeCouponCode } from "@/lib/shop/coupons";
import {
  awardLoyaltyForDeliveredOrder, evaluateRedemption,
  refundLoyaltyForCancelledOrder,
} from "@/lib/shop/loyalty";
import { normalizeModules } from "@/lib/cms/appearance";
import { clientIp, rateLimitAsync, readCappedJson } from "@/lib/security/rateLimit";
import { requirePermission } from "@/lib/security/serverGuard";
import { hasPermission } from "@/lib/auth/permissions";
import {
  buildLedgerEntry, canPaymentTransition, canTransition, createReservation,
  deriveIdempotencyKey, expireReservation, isOrderStatus, isReservationExpired,
  releaseReservation, saleMovements, sanitizeIdempotencyKey, transitionOrder,
} from "@/lib/commerce";

// Guest checkout: no auth required for COD / QR (eSewa/FonePay/Khalti).
// Price, delivery fee, discount, stock and status are all decided here.
// Stripe card orders go through /api/checkout (webhook marks them paid).
// Staff order transitions: PATCH (state-machine validated, RBAC-guarded).
// Reservation expiry sweep: GET (staff only).
const LEGACY: Record<string, PaymentMethod> = { cash: "cod", card: "stripe", paypal: "cod" };

export async function POST(request: NextRequest) {
  try {
    if (!(await rateLimitAsync(`orders:${clientIp(request.headers)}`, 10)))
      return NextResponse.json({ error: "Too many orders. Please wait a minute and try again." }, { status: 429 });
    const body: any = await readCappedJson(request, 32768);
    if (!body || typeof body !== "object")
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });

    const { items, customerInfo } = body;
    const rawMethod = String(body.paymentMethod || "cod").toLowerCase();
    const paymentMethod = (PAYMENT_METHODS.includes(rawMethod as PaymentMethod)
      ? rawMethod : LEGACY[rawMethod]) as PaymentMethod | undefined;
    if (!paymentMethod)
      return NextResponse.json({ error: "Invalid payment method" }, { status: 400 });
    if (paymentMethod === "stripe")
      return NextResponse.json({ error: "Use card checkout for Stripe payment", checkoutUrl: "/api/checkout" }, { status: 400 });

    const name = String(customerInfo?.name || "").trim();
    const address = String(customerInfo?.address || "").trim();
    const phone = normalizeNepalPhone(customerInfo?.phone);
    if (!name || !address)
      return NextResponse.json({ error: "Name and delivery address are required" }, { status: 400 });
    if (!phone)
      return NextResponse.json({ error: "Enter a valid Nepal mobile number (98XXXXXXXX)" }, { status: 400 });
    if (!(await rateLimitAsync(`orders-phone:${phone}`, 5)))
      return NextResponse.json({ error: "Too many orders for this number. Please wait a minute." }, { status: 429 });

    const uid = await verifyRequestToken(request).catch(() => null); // optional
    const db = await getAdminDb();

    // Idempotency: a retried submit with the same key returns the original
    // order instead of creating (and stock-decrementing) a second one.
    const clientKey = sanitizeIdempotencyKey(
      request.headers.get("idempotency-key") || body.idempotencyKey);
    const idempotencyKey = clientKey
      ? deriveIdempotencyKey({ scope: "order", actor: uid || phone, clientKey })
      : null;
    if (idempotencyKey) {
      const existing = await db.collection("orders")
        .where("idempotencyKey", "==", idempotencyKey).limit(1).get()
        .catch(() => null);
      if (existing && !existing.empty) {
        const doc = existing.docs[0];
        const data = doc.data();
        return NextResponse.json({
          success: true, duplicate: true, id: doc.id, orderId: doc.id,
          subtotal: data.subtotal, discount: data.discount,
          deliveryFee: data.deliveryFee, total: data.total,
          paymentMethod: data.paymentMethod, paymentStatus: data.paymentStatus,
          status: data.status, trackUrl: `/track-order?orderId=${doc.id}`,
        });
      }
    }

    const settings = await getShopSettings(db);
    // Module toggles enforced server-side too (client gates are UX only).
    const modulesSnap = await db.collection("settings").doc("modules").get().catch(() => null);
    const modules = normalizeModules(modulesSnap?.exists ? modulesSnap.data() : null);
    if (!uid && !modules.guestCheckout)
      return NextResponse.json({ error: "Please sign in to place an order" }, { status: 401 });
    if (paymentMethod === "cod" && !modules.cod)
      return NextResponse.json({ error: "Cash on delivery is not available" }, { status: 400 });
    if ((body.couponCode || body.coupon) && !modules.coupons)
      return NextResponse.json({ error: "Coupons are not available" }, { status: 400 });
    if (Number(body.loyaltyPoints) > 0 && !modules.loyalty)
      return NextResponse.json({ error: "Loyalty points are not available" }, { status: 400 });
    if (!settings.enabledPaymentMethods.includes(paymentMethod))
      return NextResponse.json({ error: "That payment method is not available" }, { status: 400 });

    const { pricedItems, subtotal } = await priceItems(db, items);

    let discount = 0;
    const couponCode = normalizeCouponCode(body.couponCode || body.coupon);
    if (couponCode) {
      const coupon = await validateCoupon(db, couponCode, subtotal);
      if (!coupon.valid)
        return NextResponse.json({ error: coupon.reason || "Coupon not valid" }, { status: 400 });
      discount = coupon.discount;
    }
    // Loyalty redemption (signed-in only, server-validated against the
    // stored balance; deducted atomically in placeOrderTransaction).
    const loyaltyRequested = Math.floor(Number(body.loyaltyPoints) || 0);
    let loyaltyDiscount = 0;
    let loyaltyRedeemed = 0;
    if (loyaltyRequested > 0) {
      if (!uid)
        return NextResponse.json(
          { error: "Sign in to redeem loyalty points" }, { status: 400 });
      const userSnap = await db.collection("users").doc(uid).get();
      const balance = Math.floor(Number(userSnap.data()?.loyaltyPoints) || 0);
      const redemption = evaluateRedemption(balance, loyaltyRequested, subtotal - discount);
      if (!redemption.valid)
        return NextResponse.json({ error: redemption.reason }, { status: 400 });
      loyaltyRedeemed = redemption.points;
      loyaltyDiscount = redemption.discount;
      discount = round2(discount + loyaltyDiscount);
    }
    // Shipping zone matched server-side from district/city; the client
    // fee is a hint only. No zone match -> flat settings fee.
    const quote = deliveryQuote(subtotal - discount, settings, {
      district: customerInfo.district, city: customerInfo.city,
    });
    const deliveryFee = quote.fee;
    const total = round2(subtotal - discount + deliveryFee);
    const isQr = QR_PAYMENT_METHODS.includes(paymentMethod);
    const now = new Date().toISOString();

    // COD/QR stock is decremented in the order transaction, so the
    // reservation is recorded as already consumed (audit trail).
    const reservation = {
      ...createReservation({
        id: `res_${idempotencyKey || phone}_${Date.now()}`,
        lines: pricedItems.map((i: any) => ({
          productId: i.productId, variantId: i.variantId, quantity: i.quantity,
        })),
        now,
      }),
      status: "consumed" as const,
      closedAt: now,
      closeReason: "stock decremented at order placement",
    };

    const order = {
      userId: uid || null,
      guest: !uid,
      items: pricedItems,
      subtotal, discount, deliveryFee,
      ...(quote.zone ? { shippingZone: { id: quote.zone.id, name: quote.zone.name, etaDays: quote.zone.etaDays } } : {}),
      ...(couponCode ? { couponCode, couponDiscount: round2(discount - loyaltyDiscount) } : {}),
      ...(loyaltyRedeemed ? { loyaltyRedeemed, loyaltyDiscount } : {}),
      total, totalAmount: total,
      customerInfo: {
        name: name.slice(0, 120),
        email: String(customerInfo.email || "").slice(0, 160),
        phone,
        address: address.slice(0, 400),
        district: String(customerInfo.district || "").slice(0, 80),
        city: String(customerInfo.city || "").slice(0, 80),
        landmark: String(customerInfo.landmark || "").slice(0, 200),
      },
      customerEmail: String(customerInfo.email || "").slice(0, 160),
      customerPhone: phone,
      paymentMethod,
      // QR: customer pays the shop's static QR; admin verifies manually.
      paymentStatus: isQr ? "pending_verification" : "pending",
      ...(isQr && body.paymentReference
        ? { paymentReference: String(body.paymentReference).slice(0, 120) } : {}),
      status: "pending",
      statusHistory: [{ from: null, to: "pending", at: now, actor: uid || "guest" }],
      stockReservation: reservation,
      reservationExpiresAt: reservation.expiresAt,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      notes: String(customerInfo.notes || body.notes || "").slice(0, 500),
      timestampCreate: now, updatedAt: now,
    };
    const id = await placeOrderTransaction(db, {
      order, pricedItems, couponCode, expectedDiscount: discount,
      ...(loyaltyRedeemed && uid ? { loyalty: { uid, points: loyaltyRedeemed } } : {}),
    });

    // Auditable stock movements (best-effort: the order is already
    // committed; a ledger write failure is logged, not fatal to checkout).
    try {
      const batch = db.batch();
      for (const movement of saleMovements(id, pricedItems, uid || "guest", now))
        batch.set(db.collection("stockMovements").doc(), movement);
      await batch.commit();
    } catch (e: any) {
      console.error("stockMovements write failed for order", id, e?.message || e);
    }

    // Close the captured abandoned cart, if any (best-effort).
    const cartSessionId = sanitizeCartSessionId(body.abandonedCartId);
    if (cartSessionId) {
      await db.collection("abandonedCarts").doc(cartSessionId)
        .update({ status: "converted", convertedOrderId: id, updatedAt: new Date().toISOString() })
        .catch(() => {});
    }

    return NextResponse.json({
      success: true, id, orderId: id,
      subtotal, discount, deliveryFee, total,
      ...(loyaltyRedeemed ? { loyaltyRedeemed, loyaltyDiscount } : {}),
      couponCode: couponCode || undefined,
      paymentMethod, paymentStatus: order.paymentStatus, status: "pending",
      trackUrl: `/track-order?orderId=${id}`,
    });
  } catch (e: any) {
    const msg = e?.message || "Failed to place order";
    const client = /items|cart|available|price|stock|left of|coupon|option|loyalty/i.test(msg);
    if (!client) console.error("Order error:", msg);
    return NextResponse.json(
      { error: client ? msg : "Failed to place order" },
      { status: client ? 400 : 500 });
  }
}

/**
 * Staff order transition. Body: { orderId, status, reason?, paymentStatus? }
 * Validated by the order/payment state machines; cancelling additionally
 * requires orders:cancel. Marking paid writes a payment-ledger entry.
 */
export async function PATCH(request: NextRequest) {
  const guard = await requirePermission(request, "orders:update");
  if (guard.response) return guard.response;
  const { actor } = guard;
  try {
    const body: any = await readCappedJson(request, 8192);
    const orderId = String(body?.orderId || "").trim();
    const to = body?.status;
    if (!orderId || (to !== undefined && !isOrderStatus(to)))
      return NextResponse.json({ error: "orderId and a valid status are required" }, { status: 400 });
    if (to === "cancelled" && !hasPermission(actor.role, "orders:cancel"))
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const db = await getAdminDb();
    const ref = db.collection("orders").doc(orderId);
    let updated: any = null;
    await db.runTransaction(async (tx: any) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw Object.assign(new Error("Order not found"), { status: 404 });
      const order = snap.data();
      let next = { ...order };
      if (to !== undefined) {
        if (!canTransition(order.status, to))
          throw Object.assign(
            new Error(`Invalid order transition: ${order.status} -> ${to}`), { status: 409 });
        next = transitionOrder(next, to, {
          actor: actor.uid, reason: body.reason,
        });
        if (to === "cancelled") {
          if (next.stockReservation?.status === "active")
            next.stockReservation = releaseReservation(next.stockReservation, "order cancelled");
          // Stock was already decremented for COD/QR orders: flag the
          // restock instead of silently pretending it happened.
          if (order.stockDecremented) next.restockRequired = true;
        }
      }
      if (body.paymentStatus !== undefined) {
        if (!canPaymentTransition(order.paymentStatus, body.paymentStatus))
          throw Object.assign(
            new Error(`Invalid payment transition: ${order.paymentStatus} -> ${body.paymentStatus}`),
            { status: 409 });
        next.paymentStatus = body.paymentStatus;
        next.updatedAt = new Date().toISOString();
      }
      tx.update(ref, next);
      updated = next;
    });

    // Loyalty: earn on delivery, refund redemption on cancellation.
    // Both are idempotent (deterministic ledger ids + order flags).
    let loyaltyPointsEarned = 0;
    let loyaltyRefunded = 0;
    try {
      if (to === "delivered")
        loyaltyPointsEarned = await awardLoyaltyForDeliveredOrder(db, orderId, actor.uid);
      if (to === "cancelled")
        loyaltyRefunded = await refundLoyaltyForCancelledOrder(db, orderId, actor.uid);
    } catch (e: any) {
      console.error("Loyalty update failed for order", orderId, e?.message || e);
    }
    if (body.paymentStatus === "paid" && updated) {
      // Ledger entry keyed by order+method: re-marking paid cannot double-post.
      const entry = buildLedgerEntry({
        type: QR_PAYMENT_METHODS.includes(updated.paymentMethod) ? "qr_payment" : "cod_collection",
        orderId,
        amount: Number(updated.total ?? updated.totalAmount),
        method: String(updated.paymentMethod || "cod"),
        actor: actor.uid,
        idempotencyKey: deriveIdempotencyKey({
          scope: "ledger", fallbackParts: ["paid", orderId],
        }),
      });
      await db.collection("paymentLedger").doc(entry.idempotencyKey)
        .create(entry).catch(() => {}); // already exists = already posted
    }

    return NextResponse.json({
      success: true, orderId,
      status: updated?.status, paymentStatus: updated?.paymentStatus,
      ...(updated?.restockRequired ? { restockRequired: true } : {}),
      ...(loyaltyPointsEarned ? { loyaltyPointsEarned } : {}),
      ...(loyaltyRefunded ? { loyaltyRefunded } : {}),
    });
  } catch (e: any) {
    const status = Number(e?.status) || 500;
    if (status === 500) console.error("Order transition error:", e?.message || e);
    return NextResponse.json(
      { error: status === 500 ? "Failed to update order" : e.message }, { status });
  }
}

/**
 * Staff sweep: expire active stock reservations past their TTL on unpaid,
 * still-pending orders (Stripe checkouts that were never paid) and cancel
 * those orders through the state machine. Orders whose stock was already
 * decremented are never auto-cancelled here.
 */
export async function GET(request: NextRequest) {
  const guard = await requirePermission(request, "orders:update");
  if (guard.response) return guard.response;
  try {
    const db = await getAdminDb();
    const snap = await db.collection("orders")
      .where("stockReservation.status", "==", "active").limit(100).get();
    const expiredIds: string[] = [];
    for (const doc of snap.docs) {
      const order = doc.data();
      if (order.status !== "pending" || order.stockDecremented) continue;
      if (!order.stockReservation || !isReservationExpired(order.stockReservation)) continue;
      if (order.paymentStatus === "paid") continue;
      const next = transitionOrder(order, "cancelled", {
        actor: "system", reason: "stock reservation expired",
      });
      await doc.ref.update({
        ...next,
        stockReservation: expireReservation(order.stockReservation),
        paymentStatus: order.paymentStatus === "pending_verification"
          ? order.paymentStatus : "failed",
      });
      await refundLoyaltyForCancelledOrder(db, doc.id, "system").catch(() => {});
      expiredIds.push(doc.id);
    }
    return NextResponse.json({ success: true, expired: expiredIds.length, orderIds: expiredIds });
  } catch (e: any) {
    console.error("Reservation sweep error:", e?.message || e);
    return NextResponse.json({ error: "Reservation sweep failed" }, { status: 500 });
  }
}
