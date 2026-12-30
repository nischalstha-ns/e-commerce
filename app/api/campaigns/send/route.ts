import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/saas/firebase-admin";
import { requirePermission } from "@/lib/security/serverGuard";
import { readCappedJson } from "@/lib/security/rateLimit";
import { campaignStatusAfterSend } from "@/lib/shop/campaigns";
import { campaignProviderStatus, sendCampaignMessage } from "@/lib/shop/campaignSend";

// Attempt delivery of a queued campaign through the configured provider.
// No provider env => campaign stays "queued" with the reason recorded and
// sentCount 0 (honest status, never fake-sent). Bounded to 100 recipients
// per call; call again to continue a larger queue.
const MAX_PER_CALL = 100;

export async function POST(request: NextRequest) {
  const guard = await requirePermission(request, "marketing:update");
  if (guard.response) return guard.response;
  try {
    const body: any = await readCappedJson(request, 4096);
    const campaignId = String(body?.campaignId || "").trim();
    if (!campaignId)
      return NextResponse.json({ error: "campaignId is required" }, { status: 400 });
    const db = await getAdminDb();
    const ref = db.collection("campaigns").doc(campaignId);
    const snap = await ref.get();
    if (!snap.exists)
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    const campaign = snap.data()!;
    if (campaign.status === "draft")
      return NextResponse.json(
        { error: "Campaign is a draft — queue it before sending" }, { status: 400 });

    const providers = campaignProviderStatus();
    const configured = campaign.channel === "whatsapp" ? providers.whatsapp : providers.email;
    const now = new Date().toISOString();
    if (!configured) {
      const outcome = campaignStatusAfterSend([], false);
      await ref.update({
        status: "queued", lastSendAttemptAt: now, sendNote: outcome.reason,
        providers, updatedAt: now,
      });
      return NextResponse.json({
        success: true, campaignId, status: "queued",
        sent: 0, failed: 0, reason: outcome.reason, providers,
      });
    }

    const queueSnap = await db.collection("campaignQueue")
      .where("campaignId", "==", campaignId)
      .where("status", "==", "queued").limit(MAX_PER_CALL).get();
    const results: Array<{ status: string }> = [];
    for (const doc of queueSnap.docs) {
      const item = doc.data();
      const res = await sendCampaignMessage({
        channel: campaign.channel, to: item.to, name: item.name,
        subject: campaign.subject, message: campaign.message,
      });
      const status = res.ok ? "sent" : "failed";
      results.push({ status });
      await doc.ref.update({
        status, attempts: (Number(item.attempts) || 0) + 1,
        ...(res.ok ? { sentAt: new Date().toISOString() } : { error: res.error || "send failed" }),
      });
    }
    const remainingSnap = await db.collection("campaignQueue")
      .where("campaignId", "==", campaignId)
      .where("status", "==", "queued").limit(1).get();
    const outcome = campaignStatusAfterSend(results, true);
    const sentCount = (Number(campaign.sentCount) || 0) + outcome.sent;
    const failedCount = (Number(campaign.failedCount) || 0) + outcome.failed;
    const status = !remainingSnap.empty ? "queued"
      : sentCount > 0 && failedCount === 0 ? "sent"
      : sentCount > 0 ? "partially_sent" : outcome.status;
    await ref.update({
      status, sentCount, failedCount, providers,
      lastSendAttemptAt: now, sendNote: outcome.reason || null, updatedAt: now,
    });
    return NextResponse.json({
      success: true, campaignId, status,
      sent: outcome.sent, failed: outcome.failed,
      remainingQueued: !remainingSnap.empty, providers,
    });
  } catch (e: any) {
    console.error("Campaign send error:", e?.message || e);
    return NextResponse.json({ error: "Campaign send failed" }, { status: 500 });
  }
}
