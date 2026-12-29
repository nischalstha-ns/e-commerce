import { NextRequest, NextResponse } from "next/server";
import { createOrderCheckoutSession } from "@/lib/saas/stripe-real";
import { getAdminDb, verifyRequestToken } from "@/lib/saas/firebase-admin";
import { priceItems } from "@/lib/saas/pricing";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    // Client `metadata` is IGNORED entirely — it previously let a guest inject
    // another order's orderId so the webhook marked that order paid.
    const { items, customerEmail, customerInfo } = body || {};
    if (!customerEmail || typeof customerEmail !== "string")
      return NextResponse.json({ error: "Customer email is required" }, { status: 400 });
    const uid = await verifyRequestToken(request).catch(() => null);
    const db = await getAdminDb();
    const { pricedItems, total } = await priceItems(db, items);
    // Bind a server-created pending order to this session (signed-in users).
    let orderId = "";
    if (uid) {
      const now = new Date().toISOString();
      const ref = await db.collection("orders").add({
        userId: uid, items: pricedItems, total, totalAmount: total,
        customerInfo: { name: String(customerInfo?.name||"").slice(0,120), email: customerEmail.slice(0,160),
          phone: String(customerInfo?.phone||"").slice(0,40), address: String(customerInfo?.address||"").slice(0,400) },
        customerEmail, paymentMethod: "stripe", paymentStatus: "pending", status: "pending",
        timestampCreate: now, updatedAt: now,
      });
      orderId = ref.id;
    }
    const url = await createOrderCheckoutSession(pricedItems, customerEmail, {
      ...(uid ? { userId: uid } : {}),
      ...(orderId ? { orderId, expectedAmount: String(Math.round(total * 100)) } : {}),
      itemCount: String(pricedItems.length),
    });
    return NextResponse.json({ url, orderId: orderId || undefined });
  } catch (error: any) {
    console.error("Stripe checkout error:", error?.message || error);
    const client = /items|cart|available|price/i.test(error?.message || "");
    return NextResponse.json(
      { error: client ? error.message : error?.message === "STRIPE_SECRET_KEY is not configured" ? "Payment is not configured" : "Failed to create checkout session" },
      { status: client ? 400 : 500 });
  }
}
