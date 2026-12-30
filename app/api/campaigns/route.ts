import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/saas/firebase-admin";
import { requirePermission } from "@/lib/security/serverGuard";
import { readCappedJson } from "@/lib/security/rateLimit";
import {
  segmentRecipients, validateCampaign,
} from "@/lib/shop/campaigns";
import { campaignProviderStatus } from "@/lib/shop/campaignSend";

// Marketing campaigns. POST creates a draft (queue:false) or queues it
// (queue:true): recipients are resolved server-side from the chosen
// segment into campaignQueue docs with status "queued". Sending is a
// separate POST /api/campaigns/send and only marks sent when a configured
// provider accepts — see lib/shop/campaigns.ts.
export async function GET(request: NextRequest) {
  const guard = await requirePermission(request, "marketing:read");
  if (guard.response) return guard.response;
  try {
    const db = await getAdminDb();
    const snap = await db.collection("campaigns").limit(100).get();
    const campaigns = snap.docs
      .map((d: any) => ({ id: d.id, ...d.data() }))
      .sort((a: any, b: any) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return NextResponse.json({ campaigns, providers: campaignProviderStatus() });
  } catch (e: any) {
    console.error("Campaigns list error:", e?.message || e);
    return NextResponse.json({ error: "Could not load campaigns" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const guard = await requirePermission(request, "marketing:create");
  if (guard.response) return guard.response;
  try {
    const body: any = await readCappedJson(request, 16384);
    const draft = validateCampaign(body);
    const queue = body?.queue === true;
    const db = await getAdminDb();
    const now = new Date().toISOString();

    let recipients: ReturnType<typeof segmentRecipients> = [];
    if (queue) {
      const load = async (name: string, limit: number) =>
        (await db.collection(name).limit(limit).get().catch(() => null))
          ?.docs.map((d: any) => ({ id: d.id, ...d.data() })) || [];
      const [users, newsletter, orders] = await Promise.all([
        draft.segment === "all_customers" || draft.segment === "opted_in" ? load("users", 1000) : [],
        draft.segment === "newsletter" ? load("newsletter", 1000) : [],
        draft.segment === "recent_buyers" ? load("orders", 1000) : [],
      ]);
      recipients = segmentRecipients({
        segment: draft.segment, channel: draft.channel, users, newsletter, orders,
      });
      if (!recipients.length)
        return NextResponse.json(
          { error: `No ${draft.channel === "email" ? "email addresses" : "phone numbers"} in segment "${draft.segment}" — saved nothing` },
          { status: 400 });
    }

    const ref = db.collection("campaigns").doc();
    const campaign = {
      ...draft,
      status: queue ? "queued" : "draft",
      recipientCount: recipients.length,
      sentCount: 0, failedCount: 0,
      providers: campaignProviderStatus(),
      createdBy: guard.actor.uid, createdAt: now, updatedAt: now,
    };
    const batch = db.batch();
    batch.set(ref, campaign);
    for (const r of recipients)
      batch.set(db.collection("campaignQueue").doc(), {
        campaignId: ref.id, channel: draft.channel,
        to: draft.channel === "email" ? r.email : r.phone,
        name: r.name, source: r.source,
        status: "queued", attempts: 0, createdAt: now,
      });
    await batch.commit();
    return NextResponse.json(
      { success: true, id: ref.id, ...campaign }, { status: 201 });
  } catch (e: any) {
    const client = /campaign|channel|segment|message|subject|name/i.test(e?.message || "");
    if (!client) console.error("Campaign create error:", e?.message || e);
    return NextResponse.json(
      { error: client ? e.message : "Could not create campaign" },
      { status: client ? 400 : 500 });
  }
}
