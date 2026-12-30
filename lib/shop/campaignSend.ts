// Server-only campaign delivery. Email via SMTP (nodemailer) when
// SMTP_HOST/USER/PASS/FROM are set; WhatsApp via a generic provider HTTP
// API (WHATSAPP_API_URL + WHATSAPP_API_TOKEN, POST {to, message} with a
// Bearer token — e.g. a WhatsApp Business API gateway). Without env the
// caller keeps the campaign queued; nothing here pretends to have sent.
import { campaignProviderStatus } from "./campaigns";

export { campaignProviderStatus };

export async function sendCampaignMessage(input: {
  channel: "email" | "whatsapp"; to: string;
  subject?: string; message: string; name?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const env = process.env;
  const status = campaignProviderStatus(env);
  const text = input.message.split("{{name}}").join(input.name || "customer");
  try {
    if (input.channel === "email") {
      if (!status.email) return { ok: false, error: "provider_not_configured" };
      const nodemailer: any = (await import("nodemailer" as any)).default;
      const transport = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: Number(env.SMTP_PORT) || 587,
        secure: String(env.SMTP_SECURE || "").toLowerCase() === "true",
        auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      });
      await transport.sendMail({
        from: env.SMTP_FROM, to: input.to,
        subject: input.subject || "News from our shop", text,
      });
      return { ok: true };
    }
    if (!status.whatsapp) return { ok: false, error: "provider_not_configured" };
    const res = await fetch(env.WHATSAPP_API_URL as string, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.WHATSAPP_API_TOKEN}`,
      },
      body: JSON.stringify({
        to: input.to.startsWith("977") ? input.to : `977${input.to}`,
        message: text,
        ...(env.WHATSAPP_FROM ? { from: env.WHATSAPP_FROM } : {}),
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return { ok: false, error: `WhatsApp provider HTTP ${res.status}` };
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: String(e?.message || e).slice(0, 300) };
  }
}
