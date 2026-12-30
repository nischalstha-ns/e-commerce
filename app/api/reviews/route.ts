import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifyRequestToken } from "@/lib/saas/firebase-admin";
import { normalizeNepalPhone } from "@/lib/saas/pricing";
import { rateLimit, clientIp, readCappedJson } from "@/lib/security/rateLimit";

// Create a product review (guest or signed-in). Always starts "pending"
// for admin moderation; client Firestore writes to reviews are denied.
export async function POST(request: NextRequest) {
  try {
    if (!rateLimit(`reviews:${clientIp(request.headers)}`, 10))
      return NextResponse.json({ error: "Too many reviews. Please wait a minute." }, { status: 429 });
    const body: any = await readCappedJson(request, 16384);
    const productId = String(body?.productId || "").trim();
    const rating = Math.round(Number(body?.rating));
    const comment = String(body?.comment || body?.text || "").trim();
    const name = String(body?.name || body?.customerName || "").trim();
    if (!productId) return NextResponse.json({ error: "Product is required" }, { status: 400 });
    if (!Number.isFinite(rating) || rating < 1 || rating > 5)
      return NextResponse.json({ error: "Rating must be between 1 and 5" }, { status: 400 });
    if (!name) return NextResponse.json({ error: "Your name is required" }, { status: 400 });
    if (comment.length > 2000)
      return NextResponse.json({ error: "Review is too long" }, { status: 400 });

    const uid = await verifyRequestToken(request).catch(() => null); // optional
    const db = await getAdminDb();
    const product = await db.collection("products").doc(productId).get();
    if (!product.exists)
      return NextResponse.json({ error: "Product not found" }, { status: 404 });

    // Optional verified-purchase flag: order id + matching phone.
    let verifiedPurchase = false;
    const orderId = String(body?.orderId || "").trim();
    const phone = normalizeNepalPhone(body?.phone);
    if (orderId && phone) {
      const orderSnap = await db.collection("orders").doc(orderId).get();
      const order = orderSnap.exists ? orderSnap.data() : null;
      verifiedPurchase = Boolean(order &&
        normalizeNepalPhone(order.customerInfo?.phone || order.customerPhone) === phone &&
        (order.items || []).some((i: any) => i.productId === productId));
    }
    const now = new Date().toISOString();
    const ref = await db.collection("reviews").add({
      productId,
      productName: String(product.data()?.name || "").slice(0, 160),
      rating, comment: comment.slice(0, 2000),
      name: name.slice(0, 120), customerName: name.slice(0, 120),
      userId: uid || null, guest: !uid,
      ...(orderId ? { orderId } : {}),
      verifiedPurchase,
      status: "pending",
      timestampCreate: now, createdAt: now, updatedAt: now,
    });
    return NextResponse.json({ success: true, id: ref.id, reviewId: ref.id, status: "pending" });
  } catch (e: any) {
    console.error("Review error:", e?.message || e);
    return NextResponse.json({ error: "Failed to submit review" }, { status: 500 });
  }
}
