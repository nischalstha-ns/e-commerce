import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifyRequestToken } from "@/lib/saas/firebase-admin";
import { priceItems, placeOrderTransaction, normalizeNepalPhone, round2 } from "@/lib/saas/pricing";
import { getShopSettings, computeDeliveryFee, QR_PAYMENT_METHODS, PAYMENT_METHODS, PaymentMethod } from "@/lib/shop/settings";
import { validateCoupon, normalizeCouponCode } from "@/lib/shop/coupons";
import { rateLimit, clientIp, readCappedJson } from "@/lib/security/rateLimit";

// Guest checkout: no auth required for COD / QR (eSewa/FonePay/Khalti).
// Price, delivery fee, discount, stock and status are all decided here.
// Stripe card orders go through /api/checkout (webhook marks them paid).
const LEGACY: Record<string, PaymentMethod> = { cash: "cod", card: "stripe", paypal: "cod" };

export async function POST(request: NextRequest) {
  try {
    if (!rateLimit(`orders:${clientIp(request.headers)}`, 10))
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
    if (!rateLimit(`orders-phone:${phone}`, 5))
      return NextResponse.json({ error: "Too many orders for this number. Please wait a minute." }, { status: 429 });

    const uid = await verifyRequestToken(request).catch(() => null); // optional
    const db = await getAdminDb();
    const settings = await getShopSettings(db);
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
    const deliveryFee = computeDeliveryFee(subtotal - discount, settings);
    const total = round2(subtotal - discount + deliveryFee);
    const isQr = QR_PAYMENT_METHODS.includes(paymentMethod);
    const now = new Date().toISOString();

    const order = {
      userId: uid || null,
      guest: !uid,
      items: pricedItems,
      subtotal, discount, deliveryFee,
      ...(couponCode ? { couponCode } : {}),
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
      notes: String(customerInfo.notes || body.notes || "").slice(0, 500),
      timestampCreate: now, updatedAt: now,
    };
    const id = await placeOrderTransaction(db, {
      order, pricedItems, couponCode, expectedDiscount: discount,
    });
    return NextResponse.json({
      success: true, id, orderId: id,
      subtotal, discount, deliveryFee, total,
      couponCode: couponCode || undefined,
      paymentMethod, paymentStatus: order.paymentStatus, status: "pending",
      trackUrl: `/track-order?orderId=${id}`,
    });
  } catch (e: any) {
    const msg = e?.message || "Failed to place order";
    const client = /items|cart|available|price|stock|left of|coupon|option/i.test(msg);
    if (!client) console.error("Order error:", msg);
    return NextResponse.json(
      { error: client ? msg : "Failed to place order" },
      { status: client ? 400 : 500 });
  }
}
