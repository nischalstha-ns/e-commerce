import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/saas/firebase-admin";
import { priceItems, round2 } from "@/lib/saas/pricing";
import { getShopSettings, computeDeliveryFee } from "@/lib/shop/settings";
import { validateCoupon } from "@/lib/shop/coupons";
import { rateLimit, clientIp, readCappedJson } from "@/lib/security/rateLimit";

// Preview a coupon. Send { code, items } for exact server pricing
// (preferred) or { code, subtotal } for a display-only estimate.
// The order endpoint always re-validates.
export async function POST(request: NextRequest) {
  try {
    if (!rateLimit(`coupon:${clientIp(request.headers)}`, 30))
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    const body: any = await readCappedJson(request, 32768);
    const db = await getAdminDb();
    let subtotal = Number(body?.subtotal);
    if (Array.isArray(body?.items) && body.items.length)
      subtotal = (await priceItems(db, body.items)).subtotal;
    if (!Number.isFinite(subtotal) || subtotal <= 0)
      return NextResponse.json({ valid: false, error: "Cart is empty" }, { status: 400 });
    const result = await validateCoupon(db, body?.code || body?.couponCode, subtotal);
    if (!result.valid)
      return NextResponse.json({ valid: false, code: result.code, discount: 0, error: result.reason }, { status: 400 });
    const settings = await getShopSettings(db);
    const deliveryFee = computeDeliveryFee(subtotal - result.discount, settings);
    return NextResponse.json({
      valid: true, code: result.code, discount: result.discount,
      subtotal, deliveryFee, total: round2(subtotal - result.discount + deliveryFee),
    });
  } catch (e: any) {
    const client = /items|cart|available|price|stock|left of|option/i.test(e?.message || "");
    return NextResponse.json(
      { valid: false, error: client ? e.message : "Failed to validate coupon" },
      { status: client ? 400 : 500 });
  }
}
