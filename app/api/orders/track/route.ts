import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/saas/firebase-admin";
import { normalizeNepalPhone } from "@/lib/saas/pricing";
import { rateLimit, clientIp, readCappedJson } from "@/lib/security/rateLimit";

// Public order tracking: order id + the phone used at checkout.
// POST preferred (phone not in URL/logs); GET supported for links.
async function lookup(orderId: string, rawPhone: any) {
  const phone = normalizeNepalPhone(rawPhone);
  if (!orderId || !phone) return { error: "Order ID and a valid Nepal mobile number are required", status: 400 };
  const db = await getAdminDb();
  const snap = await db.collection("orders").doc(orderId).get();
  const o = snap.exists ? snap.data() : null;
  const orderPhone = normalizeNepalPhone(o?.customerInfo?.phone || o?.customerPhone);
  // Same response for missing order and wrong phone (no enumeration).
  if (!o || orderPhone !== phone) return { error: "Order not found. Check the order ID and phone number.", status: 404 };
  return {
    order: {
      id: snap.id,
      status: o.status || "pending",
      paymentMethod: o.paymentMethod || "cod",
      paymentStatus: o.paymentStatus || "pending",
      items: (o.items || []).map((i: any) => ({
        productId: i.productId, name: i.name, price: i.price, quantity: i.quantity,
        ...(i.size ? { size: i.size } : {}), ...(i.color ? { color: i.color } : {}),
        ...(i.imageURL ? { imageURL: i.imageURL } : {}),
      })),
      subtotal: o.subtotal ?? o.total, discount: o.discount || 0,
      deliveryFee: o.deliveryFee || 0, total: o.total,
      customerName: o.customerInfo?.name || "",
      trackingNumber: o.trackingNumber || null,
      carrier: o.carrier || null,
      estimatedDelivery: o.estimatedDelivery || null,
      createdAt: o.timestampCreate || o.createdAt || null,
      updatedAt: o.updatedAt || null,
    },
  };
}

export async function POST(request: NextRequest) {
  if (!rateLimit(`track:${clientIp(request.headers)}`, 20))
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const body: any = await readCappedJson(request);
  const result: any = await lookup(String(body?.orderId || body?.id || "").trim(), body?.phone)
    .catch(() => ({ error: "Failed to look up order", status: 500 }));
  return result.error
    ? NextResponse.json({ error: result.error }, { status: result.status })
    : NextResponse.json({ success: true, order: result.order });
}

export async function GET(request: NextRequest) {
  if (!rateLimit(`track:${clientIp(request.headers)}`, 20))
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const q = request.nextUrl.searchParams;
  const result: any = await lookup(String(q.get("orderId") || q.get("id") || "").trim(), q.get("phone"))
    .catch(() => ({ error: "Failed to look up order", status: 500 }));
  return result.error
    ? NextResponse.json({ error: result.error }, { status: result.status })
    : NextResponse.json({ success: true, order: result.order });
}
