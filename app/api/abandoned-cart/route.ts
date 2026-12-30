import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifyRequestToken } from "@/lib/saas/firebase-admin";
import { requirePermission } from "@/lib/security/serverGuard";
import { clientIp, rateLimitAsync, readCappedJson } from "@/lib/security/rateLimit";
import {
  canAbandonedTransition, isAbandoned, normalizeAbandonedCart,
} from "@/lib/shop/abandonedCart";

// Abandoned carts: checkout captures the cart once a valid phone/email
// is typed (POST, guest-friendly, rate-limited, upsert by session id).
// Staff list + follow-up status via GET/PATCH (orders:read /
// orders:update). Placing an order marks the cart converted in
// /api/orders + /api/checkout. Prices here are hints only.
export async function POST(request: NextRequest) {
  try {
    if (!(await rateLimitAsync(`abandoned-cart:${clientIp(request.headers)}`, 30)))
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    const body: any = await readCappedJson(request, 32768);
    if (!body || typeof body !== "object")
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const uid = await verifyRequestToken(request).catch(() => null);
    let cart;
    try {
      cart = normalizeAbandonedCart(body, uid);
    } catch (e: any) {
      return NextResponse.json({ error: e?.message || "Invalid cart" }, { status: 400 });
    }
    const db = await getAdminDb();
    const ref = db.collection("abandonedCarts").doc(cart.sessionId);
    const existing = await ref.get().catch(() => null);
    const prev = existing?.exists ? existing.data() : null;
    // A converted/recovered cart is closed; a fresh capture with the
    // same session starts a new active cart only after conversion.
    const now = new Date().toISOString();
    await ref.set(
      {
        ...cart,
        status:
          prev?.status === "contacted" ? "contacted" : "active",
        createdAt: prev?.status === "converted" || !prev?.createdAt ? now : prev.createdAt,
        updatedAt: now,
        ...(prev?.status === "converted" ? { convertedOrderId: null } : {}),
      },
      { merge: true }
    );
    return NextResponse.json({ success: true, sessionId: cart.sessionId });
  } catch (e: any) {
    console.error("Abandoned cart capture error:", e?.message || e);
    return NextResponse.json({ error: "Could not save cart" }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  const guard = await requirePermission(request, "orders:read");
  if (guard.response) return guard.response;
  try {
    const db = await getAdminDb();
    const snap = await db.collection("abandonedCarts").limit(500).get();
    const now = Date.now();
    const carts = snap.docs
      .map((d: any) => ({ id: d.id, ...d.data() }))
      .map((c: any) => ({ ...c, abandoned: isAbandoned(c, now) }))
      .sort((a: any, b: any) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    return NextResponse.json({ carts });
  } catch (e: any) {
    console.error("Abandoned cart list error:", e?.message || e);
    return NextResponse.json({ error: "Could not load abandoned carts" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const guard = await requirePermission(request, "orders:update");
  if (guard.response) return guard.response;
  try {
    const body: any = await readCappedJson(request, 4096);
    const id = String(body?.id || "").trim();
    const status = String(body?.status || "").trim();
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(id))
      return NextResponse.json({ error: "Invalid cart id" }, { status: 400 });
    const db = await getAdminDb();
    const ref = db.collection("abandonedCarts").doc(id);
    const snap = await ref.get();
    if (!snap.exists)
      return NextResponse.json({ error: "Cart not found" }, { status: 404 });
    const from = String(snap.data()?.status || "active");
    if (!canAbandonedTransition(from, status))
      return NextResponse.json(
        { error: `Cannot move a ${from} cart to ${status}` },
        { status: 400 }
      );
    await ref.update({
      status,
      updatedAt: new Date().toISOString(),
      ...(status === "contacted" ? { contactedAt: new Date().toISOString() } : {}),
    });
    return NextResponse.json({ success: true, id, status });
  } catch (e: any) {
    console.error("Abandoned cart update error:", e?.message || e);
    return NextResponse.json({ error: "Could not update cart" }, { status: 500 });
  }
}
