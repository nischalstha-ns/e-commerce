"use client";

import { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { BellRing, Megaphone, Send } from "lucide-react";
import toast from "react-hot-toast";
import { auth, db } from "@/lib/firestore/firebase";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { inputCls, labelCls } from "../products/components/shared";

/**
 * Marketing campaigns (email / WhatsApp) + back-in-stock alert list.
 * Drafts and queues are created server-side (POST /api/campaigns resolves
 * the recipient segment). Sending goes through POST /api/campaigns/send:
 * with no SMTP / WHATSAPP_API provider in server env the campaign stays
 * honestly "queued" — it is never marked sent without provider acceptance.
 */
const SEGMENTS = [
  ["all_customers", "All customers"],
  ["opted_in", "Customers who opted in to marketing"],
  ["newsletter", "Newsletter subscribers"],
  ["recent_buyers", "Recent buyers (90 days)"],
];
const empty = { name: "", channel: "email", segment: "all_customers", subject: "", message: "" };

async function apiPost(path, body) {
  const token = auth?.currentUser ? await auth.currentUser.getIdToken() : null;
  const res = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

const statusBadge = (s) =>
  ({
    draft: "bg-gray-200 text-gray-700",
    queued: "bg-amber-100 text-amber-800",
    sent: "bg-green-100 text-green-800",
    partially_sent: "bg-blue-100 text-blue-800",
    failed: "bg-red-100 text-red-800",
    pending: "bg-amber-100 text-amber-800",
    notified: "bg-green-100 text-green-800",
  })[s] || "bg-gray-200 text-gray-700";

export default function CampaignsPage() {
  const [campaigns, setCampaigns] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!db) { setCampaigns([]); return undefined; }
    const unsubCampaigns = onSnapshot(
      collection(db, "campaigns"),
      (snap) => setCampaigns(
        snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))),
      (err) => { setCampaigns([]); toast.error(`Could not load campaigns: ${err.message}`); },
    );
    const unsubAlerts = onSnapshot(
      collection(db, "stockAlerts"),
      (snap) => setAlerts(
        snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
          .slice(0, 100)),
      () => {},
    );
    return () => { unsubCampaigns(); unsubAlerts(); };
  }, []);

  const create = async (queue) => {
    setBusy(true);
    try {
      const data = await apiPost("/api/campaigns", { ...form, queue });
      toast.success(queue
        ? `Campaign queued for ${data.recipientCount} recipient(s)`
        : "Draft saved");
      setForm(empty);
    } catch (err) {
      toast.error(err.message || "Could not create campaign");
    } finally { setBusy(false); }
  };

  const send = async (campaign) => {
    setBusy(true);
    try {
      const data = await apiPost("/api/campaigns/send", { campaignId: campaign.id });
      if (data.status === "queued" && data.sent === 0)
        toast(data.reason || "Still queued — no provider configured", { icon: "⏳" });
      else
        toast.success(`Sent ${data.sent}, failed ${data.failed}${data.remainingQueued ? " — more still queued, send again to continue" : ""}`);
    } catch (err) {
      toast.error(err.message || "Send failed");
    } finally { setBusy(false); }
  };

  const triggerAlerts = async (productId) => {
    setBusy(true);
    try {
      const data = await apiPost("/api/stock-alerts/trigger", { productId });
      toast.success(`Back-in-stock: notified ${data.notified}, queued ${data.queued} (provider not configured or send failed)`);
    } catch (err) {
      toast.error(err.message || "Trigger failed");
    } finally { setBusy(false); }
  };

  if (campaigns === null) return <LoadingSpinner size="lg" label="Loading campaigns…" />;

  const pendingByProduct = {};
  for (const a of alerts)
    if (a.status === "pending" || a.status === "queued")
      pendingByProduct[a.productId] = (pendingByProduct[a.productId] || 0) + 1;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-3xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
          <Megaphone className="w-7 h-7" /> Marketing Campaigns
        </h2>
        <p className="text-gray-600 dark:text-gray-400 mt-1">
          Email / WhatsApp campaigns to customer segments. Sending needs a
          provider in server env (SMTP_* for email, WHATSAPP_API_URL/TOKEN
          for WhatsApp); without one, campaigns stay queued — never fake-sent.
          Use {"{{name}}"} in the message for the customer name.
        </p>
      </div>

      <section className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5 space-y-4">
        <h3 className="font-semibold text-gray-900 dark:text-white">New campaign</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Campaign name *</label>
            <input className={inputCls} value={form.name} placeholder="Dashain Sale 2083"
              onChange={(e) => set("name", e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Channel</label>
              <select className={inputCls} value={form.channel}
                onChange={(e) => set("channel", e.target.value)}>
                <option value="email">Email</option>
                <option value="whatsapp">WhatsApp</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Recipients</label>
              <select className={inputCls} value={form.segment}
                onChange={(e) => set("segment", e.target.value)}>
                {SEGMENTS.map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
          </div>
          {form.channel === "email" && (
            <div className="sm:col-span-2">
              <label className={labelCls}>Email subject *</label>
              <input className={inputCls} value={form.subject}
                onChange={(e) => set("subject", e.target.value)} />
            </div>
          )}
          <div className="sm:col-span-2">
            <label className={labelCls}>Message *</label>
            <textarea rows={4} className={inputCls} value={form.message}
              placeholder={"Namaste {{name}}, Dashain sale is live — up to 40% off!"}
              onChange={(e) => set("message", e.target.value)} />
          </div>
        </div>
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={() => create(false)}
            className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium disabled:opacity-50">
            Save draft
          </button>
          <button type="button" disabled={busy} onClick={() => create(true)}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50">
            Queue campaign
          </button>
        </div>
      </section>

      <section className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5">
        <h3 className="font-semibold text-gray-900 dark:text-white mb-3">
          Campaigns ({campaigns.length})
        </h3>
        {campaigns.length === 0 ? (
          <p className="text-sm text-gray-500">No campaigns yet.</p>
        ) : (
          <ul className="divide-y dark:divide-gray-700">
            {campaigns.map((c) => (
              <li key={c.id} className="py-3 flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-52">
                  <p className="font-medium text-gray-900 dark:text-white">
                    {c.name}{" "}
                    <span className={`text-xs px-2 py-0.5 rounded-full ${statusBadge(c.status)}`}>
                      {c.status}
                    </span>
                  </p>
                  <p className="text-sm text-gray-500">
                    {c.channel} · {c.segment} · {c.recipientCount || 0} recipient(s)
                    {" · "}sent {c.sentCount || 0} · failed {c.failedCount || 0}
                  </p>
                  {c.sendNote && <p className="text-xs text-amber-700 dark:text-amber-400">{c.sendNote}</p>}
                </div>
                {c.status !== "draft" && c.status !== "sent" && (
                  <button type="button" disabled={busy} onClick={() => send(c)}
                    className="flex items-center gap-2 px-3 py-2 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 disabled:opacity-50">
                    <Send className="w-4 h-4" /> Send now
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5">
        <h3 className="font-semibold text-gray-900 dark:text-white mb-1 flex items-center gap-2">
          <BellRing className="w-5 h-5" /> Back-in-stock alerts ({alerts.length})
        </h3>
        <p className="text-sm text-gray-500 mb-3">
          Customers waiting for a restock. After restocking a product, use
          Notify — alerts are only marked notified when a provider accepts.
        </p>
        {alerts.length === 0 ? (
          <p className="text-sm text-gray-500">No signups yet.</p>
        ) : (
          <ul className="divide-y dark:divide-gray-700 text-sm">
            {alerts.map((a) => (
              <li key={a.id} className="py-2.5 flex flex-wrap items-center gap-3">
                <span className="font-medium text-gray-900 dark:text-white">
                  {a.productName || a.productId}
                </span>
                <span className="text-gray-600 dark:text-gray-300">
                  {[a.name, a.email, a.phone].filter(Boolean).join(" · ")}
                </span>
                <span className={`text-xs px-2 py-0.5 rounded-full ${statusBadge(a.status)}`}>
                  {a.status}
                </span>
                {a.queueReason && <span className="text-xs text-amber-700 dark:text-amber-400">{a.queueReason}</span>}
                {(a.status === "pending" || a.status === "queued") && (
                  <button type="button" disabled={busy}
                    onClick={() => triggerAlerts(a.productId)}
                    className="ml-auto px-3 py-1.5 bg-amber-600 text-white rounded-lg text-xs font-medium hover:bg-amber-700 disabled:opacity-50">
                    Notify waiting ({pendingByProduct[a.productId] || 1})
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
