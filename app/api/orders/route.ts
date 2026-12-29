import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifyRequestToken } from "@/lib/saas/firebase-admin";
import { priceItems } from "@/lib/saas/pricing";
// Server-side order creation (COD/cash): price+status decided here, never client.
export async function POST(request: NextRequest) {
  try {
    const uid = await verifyRequestToken(request).catch(() => null);
    if (!uid) return NextResponse.json({ error: "Please sign in to place an order" }, { status: 401 });
    const body = await request.json().catch(() => ({}));
    const { items, customerInfo } = body || {};
    const paymentMethod = ["cash", "cod", "card", "paypal"].includes(body?.paymentMethod) ? body.paymentMethod : "cash";
    if (!customerInfo?.name || !customerInfo?.phone || !customerInfo?.address)
      return NextResponse.json({ error: "Name, phone and delivery address are required" }, { status: 400 });
    const db = await getAdminDb();
    const { pricedItems, total } = await priceItems(db, items);
    const now = new Date().toISOString();
    const ref = await db.collection("orders").add({
      userId: uid, items: pricedItems, total, totalAmount: total,
      customerInfo: { name: String(customerInfo.name).slice(0,120), email: String(customerInfo.email||"").slice(0,160),
        phone: String(customerInfo.phone).slice(0,40), address: String(customerInfo.address).slice(0,400) },
      customerEmail: String(customerInfo.email || "").slice(0,160),
      paymentMethod, paymentStatus: "pending", status: "pending",
      notes: String(customerInfo.notes || "").slice(0,500),
      timestampCreate: now, updatedAt: now,
    });
    return NextResponse.json({ success: true, id: ref.id, total });
  } catch (e: any) {
    const msg = e?.message || "Failed to place order";
    const client = /items|cart|available|price/i.test(msg);
    return NextResponse.json({ error: client ? msg : "Failed to place order" }, { status: client ? 400 : 500 });
  }
}
