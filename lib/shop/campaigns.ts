// Marketing campaigns: draft -> queued -> (provider send attempt).
// Pure validation/segmentation + honest provider status. A campaign is
// only ever marked "sent" for recipients a configured provider actually
// accepted; with no provider configured it stays "queued" with the reason
// recorded — never fake-sent.

export type CampaignChannel = "email" | "whatsapp";
export type CampaignSegment = "all_customers" | "newsletter" | "recent_buyers" | "opted_in";
export const CAMPAIGN_CHANNELS: CampaignChannel[] = ["email", "whatsapp"];
export const CAMPAIGN_SEGMENTS: CampaignSegment[] =
  ["all_customers", "newsletter", "recent_buyers", "opted_in"];
export const MAX_CAMPAIGN_RECIPIENTS = 500;

export interface CampaignDraft {
  name: string; channel: CampaignChannel; segment: CampaignSegment;
  subject: string; message: string;
}

export function validateCampaign(raw: any): CampaignDraft {
  const name = String(raw?.name || "").trim().slice(0, 120);
  const channel = String(raw?.channel || "email").toLowerCase() as CampaignChannel;
  const segment = String(raw?.segment || "all_customers") as CampaignSegment;
  const subject = String(raw?.subject || "").trim().slice(0, 200);
  const message = String(raw?.message || "").trim().slice(0, 4000);
  if (!name) throw new Error("Campaign name is required");
  if (!CAMPAIGN_CHANNELS.includes(channel)) throw new Error("Channel must be email or whatsapp");
  if (!CAMPAIGN_SEGMENTS.includes(segment)) throw new Error("Unknown recipient segment");
  if (!message) throw new Error("Campaign message is required");
  if (channel === "email" && !subject) throw new Error("Email campaigns need a subject");
  return { name, channel, segment, subject, message };
}

export interface Recipient { name: string; email: string; phone: string; source: string }

function normEmail(v: any): string {
  const e = String(v || "").trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : "";
}
function normPhone(v: any): string {
  let d = String(v || "").replace(/[^\d]/g, "");
  if (d.startsWith("977") && d.length === 13) d = d.slice(3);
  return /^9[678]\d{8}$/.test(d) ? d : "";
}

/**
 * Build the recipient list for a segment from already-loaded collections.
 * Pure + deduped by the channel address; people who opted out of marketing
 * (preferences.marketingEmails === false / marketingOptOut) are excluded
 * from every segment except an explicit newsletter signup list.
 */
export function segmentRecipients(input: {
  segment: CampaignSegment; channel: CampaignChannel;
  users?: any[]; newsletter?: any[]; orders?: any[];
  recentDays?: number; now?: number;
}): Recipient[] {
  const { segment, channel } = input;
  const now = input.now ?? Date.now();
  const recentMs = (input.recentDays ?? 90) * 24 * 3600 * 1000;
  const out = new Map<string, Recipient>();
  const add = (r: Recipient) => {
    const key = channel === "email" ? r.email : r.phone;
    if (!key || out.has(key) || out.size >= MAX_CAMPAIGN_RECIPIENTS) return;
    out.set(key, r);
  };
  const optedOut = (u: any) =>
    u?.marketingOptOut === true || u?.preferences?.marketingEmails === false;

  if (segment === "newsletter") {
    for (const n of input.newsletter || [])
      add({ name: String(n?.name || ""), email: normEmail(n?.email),
            phone: normPhone(n?.phone), source: "newsletter" });
  } else if (segment === "recent_buyers") {
    for (const o of input.orders || []) {
      const t = typeof o?.timestampCreate === "string"
        ? Date.parse(o.timestampCreate)
        : o?.timestampCreate?.seconds ? o.timestampCreate.seconds * 1000 : NaN;
      if (!Number.isFinite(t) || now - t > recentMs) continue;
      if (o?.status === "cancelled") continue;
      add({ name: String(o?.customerInfo?.name || ""),
            email: normEmail(o?.customerEmail || o?.customerInfo?.email),
            phone: normPhone(o?.customerPhone || o?.customerInfo?.phone),
            source: "recent_buyers" });
    }
  } else {
    for (const u of input.users || []) {
      if (optedOut(u)) continue;
      if (segment === "opted_in" && u?.preferences?.marketingEmails !== true) continue;
      if (u?.role && !["customer"].includes(String(u.role))) continue;
      add({ name: String(u?.displayName || u?.name || ""),
            email: normEmail(u?.email), phone: normPhone(u?.phone),
            source: segment });
    }
  }
  return [...out.values()];
}

/** Which providers are configured via env (names only, never values). */
export function campaignProviderStatus(env: Record<string, string | undefined> = process.env) {
  return {
    email: Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && env.SMTP_FROM),
    whatsapp: Boolean(env.WHATSAPP_API_URL && env.WHATSAPP_API_TOKEN),
  };
}

/** Campaign status after a send attempt, from real per-recipient results. */
export function campaignStatusAfterSend(
  results: Array<{ status: string }>, providerConfigured: boolean,
): { status: string; sent: number; failed: number; reason?: string } {
  const sent = results.filter((r) => r.status === "sent").length;
  const failed = results.filter((r) => r.status === "failed").length;
  if (!providerConfigured)
    return { status: "queued", sent: 0, failed: 0,
             reason: "No provider configured — set SMTP_* (email) or WHATSAPP_API_URL/TOKEN (WhatsApp) in server env, then send again" };
  if (sent > 0 && failed === 0) return { status: "sent", sent, failed };
  if (sent > 0) return { status: "partially_sent", sent, failed };
  return { status: "failed", sent, failed, reason: "Provider rejected every recipient" };
}
