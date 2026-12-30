import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifyRequestToken, getUserRole } from "@/lib/saas/firebase-admin";
import { normalizeNepalPhone } from "@/lib/saas/pricing";
import { rateLimit, clientIp, readCappedJson } from "@/lib/security/rateLimit";

// Customer return/exchange request: verified by order id + checkout phone
// (guest-friendly). Admin/shop lists requests with GET (Bearer token).
const REASONS = ["damaged", "wrong_item", "wrong_size", "quality", "changed_mind", "other"];

export async function POST(request: NextRequest) {
  try {
    if (!rateLimit(`returns:${clientIp(request.headers)}`, 10))
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    const body: any = await readCappedJson(request, 16384);
    const orderId = String(body?.orderId || "").trim();
    const phone = normalizeNepalPhone(body?.phone);
    const reason = REASONS.includes(body?.reason) ? body.reason : "other";
    if (!orderId || !phone)
      return NextResponse.json({ error: "Order ID and a valid Nepal mobile number are required" }, { status: 400 });
    const db = await getAdminDb();
    const snap = await db.collection("orders").doc(orderId).get();
    const order = snap.exists ? snap.data() : null;
    if (!order || normalizeNepalPhone(order.customerInfo?.phone || order.customerPhone) !== phone)
      return NextResponse.json({ error: "Order not found. Check the order ID and phone number." }, { status: 404 });
    if (["cancelled", "rejected"].includes(order.status))
      return NextResponse.json({ error: "This order cannot be returned" }, { status: 400 });
    const items = Array.isArray(body.items)
      ? body.items.slice(0, 20).map((i: any) => ({
          productId: String(i?.productId || "").slice(0, 80),
          name: String(i?.name || "").slice(0, 160),
          quantity: Math.max(1, Math.min(99, Math.floor(Number(i?.quantity)) || 1)),
          ...(i?.size ? { size: String(i.size).slice(0, 40) } : {}),
          ...(i?.color ? { color: String(i.color).slice(0, 40) } : {}),
        }))
      : (order.items || []).map((i: any) => ({ productId: i.productId, name: i.name, quantity: i.quantity }));
    const now = new Date().toISOString();
    const ref = await db.collection("returns").add({
      orderId, phone,
      customerName: String(order.customerInfo?.name || "").slice(0, 120),
      userId: order.userId || null,
      type: body.type === "exchange" ? "exchange" : "return",
      reason,
      note: String(body.note || body.message || "").slice(0, 1000),
      items, status: "pending",
      timestampCreate: now, updatedAt: now,
    });
    return NextResponse.json({ success: true, id: ref.id, returnId: ref.id, status: "pending" });
  } catch (e: any) {
    console.error("Return request error:", e?.message || e);
    return NextResponse.json({ error: "Failed to submit return request" }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  const uid = await verifyRequestToken(request).catch(() => null);
  if (!uid) return NextResponse.json({ error: "Please sign in" }, { status: 401 });
  const role = await getUserRole(uid);
  if (!["admin", "shop"].includes(role))
    return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  const db = await getAdminDb();
  const snap = await db.collection("returns").orderBy("timestampCreate", "desc").limit(100).get();
  return NextResponse.json({
    success: true,
    returns: snap.docs.map((d: any) => ({ id: d.id, ...d.data() })),
  });
}
