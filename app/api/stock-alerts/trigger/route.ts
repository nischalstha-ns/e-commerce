import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/saas/firebase-admin";
import { requirePermission } from "@/lib/security/serverGuard";
import { readCappedJson } from "@/lib/security/rateLimit";
import { alertsToNotify } from "@/lib/shop/discovery";
import { campaignProviderStatus, sendCampaignMessage } from "@/lib/shop/campaignSend";

// Restock trigger (staff): notify pending back-in-stock signups for a
// product that is back in stock. Email signups are sent via SMTP when
// configured; without a provider (or for phone-only signups with no
// WhatsApp provider) alerts move to "queued" with the reason — never
// marked notified unless a provider accepted the message.
export async function POST(request: NextRequest) {
  const guard = await requirePermission(request, "inventory:update");
  if (guard.response) return guard.response;
  try {
    const body: any = await readCappedJson(request, 4096);
    const productId = String(body?.productId || "").trim();
    if (!productId)
      return NextResponse.json({ error: "productId is required" }, { status: 400 });
    const db = await getAdminDb();
    const snap = await db.collection("products").doc(productId).get();
    if (!snap.exists)
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    const product = snap.data()!;
    const stock = Number(product.stock) || 0;
    if (stock <= 0)
      return NextResponse.json(
        { error: "Product is still out of stock — alerts stay pending", notified: 0, queued: 0 },
        { status: 400 });

    const alertsSnap = await db.collection("stockAlerts")
      .where("productId", "==", productId)
      .where("status", "==", "pending").limit(200).get();
    const alerts = alertsToNotify(
      alertsSnap.docs.map((d: any) => ({ id: d.id, ...d.data() })), productId, stock);
    const providers = campaignProviderStatus();
    const now = new Date().toISOString();
    let notified = 0, queued = 0;
    for (const alert of alerts) {
      const channel = alert.email && providers.email ? "email"
        : alert.phone && providers.whatsapp ? "whatsapp" : null;
      if (!channel) {
        queued++;
        await db.collection("stockAlerts").doc(alert.id).update({
          status: "queued", queuedAt: now,
          queueReason: "No notification provider configured (SMTP_* / WHATSAPP_API_*)",
        });
        continue;
      }
      const res = await sendCampaignMessage({
        channel,
        to: channel === "email" ? alert.email : alert.phone,
        name: alert.name,
        subject: `Back in stock: ${product.name || "your product"}`,
        message: `Namaste {{name}}, "${product.name || "The product"}" is back in stock. Order soon before it sells out again!`,
      });
      if (res.ok) {
        notified++;
        await db.collection("stockAlerts").doc(alert.id).update({
          status: "notified", notifiedAt: now, notifiedVia: channel,
        });
      } else {
        queued++;
        await db.collection("stockAlerts").doc(alert.id).update({
          status: "queued", queuedAt: now, queueReason: res.error || "send failed",
        });
      }
    }
    return NextResponse.json({
      success: true, productId, stock, pending: alerts.length,
      notified, queued, providers,
    });
  } catch (e: any) {
    console.error("Stock alert trigger error:", e?.message || e);
    return NextResponse.json({ error: "Could not trigger stock alerts" }, { status: 500 });
  }
}
