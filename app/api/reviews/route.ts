import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifyRequestToken } from "@/lib/saas/firebase-admin";
import { normalizeNepalPhone } from "@/lib/saas/pricing";
import { rateLimit, clientIp, readCappedJson } from "@/lib/security/rateLimit";
import { moduleEnabled, validateGuestReview } from "@/lib/cms/storefront";

// Create a product review (guest or signed-in). Always starts "pending"
// for admin moderation; client Firestore writes to reviews are denied.
// Gated by the reviews module (settings/modules) server-side as well as
// in the UI, so disabling reviews cannot be bypassed via the API.
export async function POST(request: NextRequest) {
  try {
    if (!rateLimit(`reviews:${clientIp(request.headers)}`, 10))
      return NextResponse.json({ error: "Too many reviews. Please wait a minute." }, { status: 429 });
    const body: any = await readCappedJson(request, 16384);
    const checked = validateGuestReview(body || {});
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
    const { productId, rating, comment, name, orderId, phone } = checked.value;

    const uid = await verifyRequestToken(request).catch(() => null); // optional
    const db = await getAdminDb();

    const modulesSnap = await db.collection("settings").doc("modules").get().catch(() => null);
    if (!moduleEnabled(modulesSnap?.exists ? modulesSnap.data() : null, "reviews"))
      return NextResponse.json({ error: "Reviews are currently disabled" }, { status: 403 });

    const product = await db.collection("products").doc(productId).get();
    if (!product.exists)
      return NextResponse.json({ error: "Product not found" }, { status: 404 });

    // Optional verified-purchase flag: order id + matching phone, and the
    // order must contain this product. Phone is checked, never stored.
    let verifiedPurchase = false;
    const normalizedPhone = normalizeNepalPhone(phone);
    if (orderId && normalizedPhone) {
      const orderSnap = await db.collection("orders").doc(orderId).get();
      const order = orderSnap.exists ? orderSnap.data() : null;
      verifiedPurchase = Boolean(order &&
        normalizeNepalPhone(order.customerInfo?.phone || order.customerPhone) === normalizedPhone &&
        (order.items || []).some((i: any) => i.productId === productId || i.id === productId));
    }
    const now = new Date().toISOString();
    const ref = await db.collection("reviews").add({
      productId,
      productName: String(product.data()?.name || "").slice(0, 160),
      rating, comment,
      name, customerName: name, userName: name,
      userId: uid || null, guest: !uid,
      ...(orderId ? { orderId } : {}),
      verifiedPurchase, verified: verifiedPurchase,
      status: "pending",
      timestampCreate: now, createdAt: now, updatedAt: now,
    });
    return NextResponse.json({ success: true, id: ref.id, reviewId: ref.id, status: "pending", verifiedPurchase });
  } catch (e: any) {
    console.error("Review error:", e?.message || e);
    return NextResponse.json({ error: "Failed to submit review" }, { status: 500 });
  }
}
