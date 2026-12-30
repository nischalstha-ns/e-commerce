import { NextRequest, NextResponse } from "next/server";
import { createOrderCheckoutSession } from "@/lib/saas/stripe-real";
import { getAdminDb, verifyRequestToken } from "@/lib/saas/firebase-admin";
import { priceItems, normalizeNepalPhone, round2 } from "@/lib/saas/pricing";
import { getShopSettings, deliveryQuote } from "@/lib/shop/settings";
import { sanitizeCartSessionId } from "@/lib/shop/abandonedCart";
import { validateCoupon, normalizeCouponCode } from "@/lib/shop/coupons";
import {
  deductLoyaltyInTransaction, evaluateRedemption,
  refundLoyaltyForCancelledOrder,
} from "@/lib/shop/loyalty";
import { clientIp, rateLimitAsync, readCappedJson } from "@/lib/security/rateLimit";
import {
  createReservation, deriveIdempotencyKey, releaseReservation,
  sanitizeIdempotencyKey,
} from "@/lib/commerce";

// Stripe card checkout. Guest or signed-in: a pending order is always
// created server-side and bound to the session; the webhook verifies
// amount + owner before marking paid and decrementing stock.
// Client `metadata` is IGNORED entirely (orderId spoofing fix, kept).
export async function POST(request: NextRequest) {
  try {
    if (!(await rateLimitAsync(`checkout:${clientIp(request.headers)}`, 10)))
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    const body: any = await readCappedJson(request, 32768);
    if (!body || typeof body !== "object")
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const { items, customerInfo } = body;
    const customerEmail = String(body.customerEmail || customerInfo?.email || "").trim();
    if (!customerEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(customerEmail))
      return NextResponse.json({ error: "A valid customer email is required" }, { status: 400 });
    const phone = customerInfo?.phone ? normalizeNepalPhone(customerInfo.phone) : null;
    if (customerInfo?.phone && !phone)
      return NextResponse.json({ error: "Enter a valid Nepal mobile number (98XXXXXXXX)" }, { status: 400 });

    const uid = await verifyRequestToken(request).catch(() => null); // optional
    const db = await getAdminDb();
    const settings = await getShopSettings(db);
    if (!settings.enabledPaymentMethods.includes("stripe"))
      return NextResponse.json({ error: "Card payment is not available" }, { status: 400 });

    // Idempotency: a retried submit returns the original Stripe session
    // instead of creating a second order/charge.
    const clientKey = sanitizeIdempotencyKey(
      request.headers.get("idempotency-key") || body.idempotencyKey);
    const idempotencyKey = clientKey
      ? deriveIdempotencyKey({ scope: "checkout", actor: uid || customerEmail, clientKey })
      : null;
    if (idempotencyKey) {
      const existing = await db.collection("orders")
        .where("idempotencyKey", "==", idempotencyKey).limit(1).get()
        .catch(() => null);
      if (existing && !existing.empty) {
        const doc = existing.docs[0];
        const data = doc.data();
        if (data.checkoutUrl && data.status === "pending")
          return NextResponse.json({
            url: data.checkoutUrl, duplicate: true,
            orderId: doc.id, id: doc.id, total: data.total,
            paymentMethod: "stripe",
          });
        return NextResponse.json(
          { error: "This checkout was already submitted", orderId: doc.id },
          { status: 409 });
      }
    }

    const { pricedItems, subtotal } = await priceItems(db, items); // incl. stock check
    let discount = 0;
    const couponCode = normalizeCouponCode(body.couponCode || body.coupon);
    if (couponCode) {
      const coupon = await validateCoupon(db, couponCode, subtotal);
      if (!coupon.valid)
        return NextResponse.json({ error: coupon.reason || "Coupon not valid" }, { status: 400 });
      discount = coupon.discount;
    }
    // Loyalty redemption (signed-in only, server-validated; deducted in a
    // transaction right after the order doc exists, refunded if the
    // Stripe session fails or the reservation sweep cancels the order).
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
    const quote = deliveryQuote(subtotal - discount, settings, {
      district: customerInfo?.district, city: customerInfo?.city,
    });
    const deliveryFee = quote.fee;
    const total = round2(subtotal - discount + deliveryFee);

    const now = new Date().toISOString();
    const reservation = createReservation({
      id: `res_${idempotencyKey || customerEmail}_${Date.now()}`,
      lines: pricedItems.map((i: any) => ({
        productId: i.productId, variantId: i.variantId, quantity: i.quantity,
      })),
      now,
    });
    const ref = await db.collection("orders").add({
      userId: uid || null, guest: !uid, items: pricedItems,
      subtotal, discount, deliveryFee,
      ...(quote.zone ? { shippingZone: { id: quote.zone.id, name: quote.zone.name, etaDays: quote.zone.etaDays } } : {}),
      ...(couponCode ? { couponCode, couponDiscount: round2(discount - loyaltyDiscount) } : {}),
      ...(loyaltyRedeemed ? { loyaltyRedeemed, loyaltyDiscount } : {}),
      total, totalAmount: total,
      customerInfo: {
        name: String(customerInfo?.name || "").slice(0, 120),
        email: customerEmail.slice(0, 160),
        phone: phone || "",
        address: String(customerInfo?.address || "").slice(0, 400),
        district: String(customerInfo?.district || "").slice(0, 80),
        city: String(customerInfo?.city || "").slice(0, 80),
        landmark: String(customerInfo?.landmark || "").slice(0, 200),
      },
      customerEmail, customerPhone: phone || "",
      paymentMethod: "stripe", paymentStatus: "pending", status: "pending",
      statusHistory: [{ from: null, to: "pending", at: now, actor: uid || "guest" }],
      // Stock is held (not decremented) until the webhook verifies payment;
      // the reservation expires after 30 min and the staff sweep in
      // GET /api/orders cancels abandoned checkouts.
      stockReservation: { ...reservation, orderId: null },
      reservationExpiresAt: reservation.expiresAt,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      stockDecremented: false,
      timestampCreate: now, updatedAt: now,
    });

    if (loyaltyRedeemed && uid) {
      try {
        await db.runTransaction(async (tx: any) => {
          const userSnap = await tx.get(db.collection("users").doc(uid));
          deductLoyaltyInTransaction(tx, db, {
            uid, points: loyaltyRedeemed,
            balance: Math.floor(Number(userSnap.data()?.loyaltyPoints) || 0),
            orderRef: ref, now: new Date().toISOString(),
          });
        });
      } catch (e: any) {
        await ref.update({ status: "cancelled", paymentStatus: "failed",
          loyaltyRedeemed: 0, updatedAt: new Date().toISOString() }).catch(() => {});
        return NextResponse.json(
          { error: e?.message || "Not enough loyalty points" }, { status: 400 });
      }
    }

    // Charge exactly the server total: discount/delivery as line items.
    // Stripe rejects negative line items, so a discounted order is charged
    // as one exact-total line; otherwise items + delivery are itemised.
    const lineItems = discount > 0
      ? [{ productId: "order-total", name: `Order total (${pricedItems.length} items, coupon ${couponCode})`, price: total, quantity: 1 }]
      : [...pricedItems,
         ...(deliveryFee > 0 ? [{ productId: "delivery", name: "Delivery", price: deliveryFee, quantity: 1 }] : [])];
    let url: string;
    try {
      url = await createOrderCheckoutSession(lineItems, customerEmail, {
        ...(uid ? { userId: uid } : {}),
        orderId: ref.id,
        expectedAmount: String(Math.round(total * 100)),
        itemCount: String(pricedItems.length),
      });
    } catch (e) {
      await ref.update({
        status: "cancelled", paymentStatus: "failed",
        stockReservation: releaseReservation(reservation, "checkout session failed"),
        updatedAt: new Date().toISOString(),
      }).catch(() => {});
      await refundLoyaltyForCancelledOrder(db, ref.id, uid || "guest").catch(() => {});
      throw e;
    }
    // Remember the session URL so an idempotent retry can return it.
    await ref.update({ checkoutUrl: url }).catch(() => {});
    const cartSessionId = sanitizeCartSessionId(body.abandonedCartId);
    if (cartSessionId) {
      await db.collection("abandonedCarts").doc(cartSessionId)
        .update({ status: "converted", convertedOrderId: ref.id, updatedAt: new Date().toISOString() })
        .catch(() => {});
    }
    return NextResponse.json({
      url, orderId: ref.id, id: ref.id,
      subtotal, discount, deliveryFee, total, paymentMethod: "stripe",
      ...(loyaltyRedeemed ? { loyaltyRedeemed, loyaltyDiscount } : {}),
    });
  } catch (error: any) {
    const client = /items|cart|available|price|stock|left of|coupon|option|loyalty/i.test(error?.message || "");
    if (!client) console.error("Stripe checkout error:", error?.message || error);
    return NextResponse.json(
      { error: client ? error.message : error?.message === "STRIPE_SECRET_KEY is not configured" ? "Payment is not configured" : "Failed to create checkout session" },
      { status: client ? 400 : 500 });
  }
}
