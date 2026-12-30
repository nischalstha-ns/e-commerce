import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifyRequestToken } from "@/lib/saas/firebase-admin";
import { clientIp, rateLimitAsync, readCappedJson } from "@/lib/security/rateLimit";
import { isLiveProduct, validateStockAlert } from "@/lib/shop/discovery";

// Back-in-stock signup (public, rate-limited, server-validated).
// Only for a live product that is actually out of stock; duplicate pending
// signups for the same contact+product return the existing one.
export async function POST(request: NextRequest) {
  try {
    if (!(await rateLimitAsync(`stock-alert:${clientIp(request.headers)}`, 10)))
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    const body: any = await readCappedJson(request, 4096);
    const input = validateStockAlert(body);
    const db = await getAdminDb();
    const snap = await db.collection("products").doc(input.productId).get();
    if (!snap.exists || !isLiveProduct(snap.data()))
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    const product = snap.data()!;
    if (Number(product.stock) > 0)
      return NextResponse.json(
        { error: "This product is in stock — no need to wait for an alert" },
        { status: 400 });

    const existing = await db.collection("stockAlerts")
      .where("productId", "==", input.productId)
      .where("status", "==", "pending").limit(200).get();
    const dup = existing.docs.find((d: any) => {
      const a = d.data();
      return (input.email && a.email === input.email) ||
             (input.phone && a.phone === input.phone);
    });
    if (dup)
      return NextResponse.json({ success: true, duplicate: true, id: dup.id,
        message: "You are already on the notify list for this product" });

    const uid = await verifyRequestToken(request).catch(() => null);
    const ref = await db.collection("stockAlerts").add({
      ...input,
      productName: String(product.name || ""),
      userId: uid || null,
      status: "pending",
      createdAt: new Date().toISOString(),
    });
    return NextResponse.json(
      { success: true, id: ref.id,
        message: "We will notify you when this product is back in stock" },
      { status: 201 });
  } catch (e: any) {
    const client = /product|email|mobile|notify/i.test(e?.message || "");
    if (!client) console.error("Stock alert signup error:", e?.message || e);
    return NextResponse.json(
      { error: client ? e.message : "Could not save your alert" },
      { status: client ? 400 : 500 });
  }
}
