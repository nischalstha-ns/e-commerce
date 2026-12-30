"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ShoppingCart, RefreshCw, MessageCircle, Phone } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/contexts/AuthContext";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { fmtRs, telLink, waLink } from "../products/components/shared";

/**
 * Abandoned carts captured at checkout (valid phone/email typed, order
 * not placed). Follow up on WhatsApp/call, then mark contacted or
 * recovered. Prices are hints from capture time — a recovered order is
 * re-priced server-side at checkout.
 */
const STATUS_CLS = {
  active: "bg-amber-100 text-amber-800",
  contacted: "bg-blue-100 text-blue-800",
  recovered: "bg-green-100 text-green-800",
  converted: "bg-gray-200 text-gray-700",
};

const ageLabel = (iso) => {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "—";
  const mins = Math.max(0, Math.floor((Date.now() - t) / 60000));
  if (mins < 60) return `${mins}m ago`;
  if (mins < 60 * 24) return `${Math.floor(mins / 60)}h ago`;
  return `${Math.floor(mins / 1440)}d ago`;
};

export default function AbandonedCartsPage() {
  const { user } = useAuth();
  const [carts, setCarts] = useState(null);
  const [filter, setFilter] = useState("open"); // open | all
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    try {
      const token = user ? await user.getIdToken().catch(() => null) : null;
      const res = await fetch("/api/abandoned-cart", {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Load failed (${res.status})`);
      setCarts(data.carts || []);
    } catch (err) {
      setCarts([]);
      toast.error(err.message || "Could not load abandoned carts");
    }
  }, [user]);

  useEffect(() => { load(); }, [load]);

  const visible = useMemo(() => {
    const list = carts || [];
    return filter === "open"
      ? list.filter((c) => c.status === "active" || c.status === "contacted")
      : list;
  }, [carts, filter]);

  const openValue = useMemo(
    () => (carts || [])
      .filter((c) => c.status === "active" || c.status === "contacted")
      .reduce((s, c) => s + (Number(c.subtotalHint) || 0), 0),
    [carts]
  );

  const setStatus = async (cart, status) => {
    setBusyId(cart.id);
    try {
      const token = user ? await user.getIdToken().catch(() => null) : null;
      const res = await fetch("/api/abandoned-cart", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ id: cart.id, status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Update failed (${res.status})`);
      toast.success(`Marked ${status}`);
      await load();
    } catch (err) {
      toast.error(err.message || "Update failed");
    } finally {
      setBusyId(null);
    }
  };

  if (carts === null) return <LoadingSpinner size="lg" label="Loading abandoned carts…" />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-3xl font-bold text-gray-900 dark:text-white">Abandoned Carts</h2>
          <p className="text-gray-600 dark:text-gray-400 mt-1">
            Shoppers who typed their number at checkout but did not order.
            Open value: <strong>{fmtRs(openValue)}</strong>
          </p>
        </div>
        <div className="flex gap-2">
          <select value={filter} onChange={(e) => setFilter(e.target.value)}
            className="px-3 py-2.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm">
            <option value="open">Open (active + contacted)</option>
            <option value="all">All carts</option>
          </select>
          <button onClick={load}
            className="flex items-center gap-2 px-3 py-2.5 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium">
            <RefreshCw className="w-4 h-4" /> Refresh
          </button>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="text-center py-16 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
          <ShoppingCart className="mx-auto h-12 w-12 text-gray-400" />
          <h3 className="mt-4 text-xl font-semibold text-gray-900 dark:text-white">No abandoned carts</h3>
          <p className="text-gray-500 mt-1">
            Carts appear here when a shopper enters their phone at checkout without ordering.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((cart) => (
            <div key={cart.id}
              className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-gray-900 dark:text-white">
                    {cart.customerName || "Guest"}
                    {cart.phone ? ` · ${cart.phone}` : ""}
                    {cart.email ? ` · ${cart.email}` : ""}
                  </p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {[cart.city, cart.district].filter(Boolean).join(", ")}
                    {cart.city || cart.district ? " · " : ""}
                    {ageLabel(cart.updatedAt)}
                    {cart.abandoned ? " · abandoned" : " · recently active"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`px-2.5 py-0.5 text-xs font-medium rounded-full ${STATUS_CLS[cart.status] || STATUS_CLS.active}`}>
                    {cart.status}
                  </span>
                  <span className="font-bold text-gray-900 dark:text-white">{fmtRs(cart.subtotalHint)}</span>
                </div>
              </div>
              <ul className="mt-3 text-sm text-gray-700 dark:text-gray-300 space-y-1">
                {(cart.items || []).map((item, i) => (
                  <li key={i}>
                    {item.name}
                    {item.size ? ` (${item.size})` : ""}
                    {item.color ? ` (${item.color})` : ""} × {item.qty}
                    {item.priceHint ? ` — ${fmtRs(item.priceHint * item.qty)}` : ""}
                  </li>
                ))}
              </ul>
              {(cart.status === "active" || cart.status === "contacted") && (
                <div className="flex flex-wrap gap-2 mt-4">
                  {cart.phone && (
                    <>
                      <a href={waLink(cart.phone,
                          `Namaste${cart.customerName ? ` ${cart.customerName}` : ""}, you left some items in your cart at our shop. Shall we help you complete the order?`)}
                        target="_blank" rel="noreferrer"
                        className="flex items-center gap-1.5 px-3 py-2 bg-green-600 text-white rounded-lg text-sm font-medium">
                        <MessageCircle className="w-4 h-4" /> WhatsApp
                      </a>
                      <a href={telLink(cart.phone)}
                        className="flex items-center gap-1.5 px-3 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg text-sm font-medium">
                        <Phone className="w-4 h-4" /> Call
                      </a>
                    </>
                  )}
                  {cart.status === "active" && (
                    <button disabled={busyId === cart.id} onClick={() => setStatus(cart, "contacted")}
                      className="px-3 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium disabled:opacity-50">
                      Mark contacted
                    </button>
                  )}
                  <button disabled={busyId === cart.id} onClick={() => setStatus(cart, "recovered")}
                    className="px-3 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg text-sm font-medium disabled:opacity-50">
                    Mark recovered
                  </button>
                </div>
              )}
              {cart.status === "converted" && cart.convertedOrderId && (
                <p className="text-xs text-gray-500 mt-3">Order: {cart.convertedOrderId}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
