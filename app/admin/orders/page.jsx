"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ShoppingBag, Search, CheckCircle, XCircle, Truck, Eye, X, Phone,
  MessageCircle, Printer, Banknote, Download,
} from "lucide-react";
import toast from "react-hot-toast";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firestore/firebase";
import { useOrders } from "@/lib/firestore/orders/read";
import { updateOrderStatus, updateShippingInfo } from "@/lib/firestore/orders/write";
import { markCODPaid, markCODFailed } from "@/lib/firestore/orders/cod";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { fmtRs, fmtDate, telLink, waLink, escHtml, downloadText, toCsv, inputCls } from "../products/components/shared";

// Canonical status vocabulary (matches lib/firestore/orders/write.js).
// Legacy "processing" orders are displayed/handled as "accepted".
export const ORDER_STATUSES = ["pending", "accepted", "shipped", "delivered", "rejected", "cancelled"];
const STATUS_LABEL = {
  pending: "Pending",
  accepted: "Accepted / Processing",
  shipped: "Shipped",
  delivered: "Delivered",
  rejected: "Rejected",
  cancelled: "Cancelled",
};
const normStatus = (o) => (o.status === "processing" ? "accepted" : o.status || "pending");
const cust = (o) => ({
  name: o.customerInfo?.name || o.customerName || "",
  phone: o.customerInfo?.phone || o.customerPhone || "",
  email: o.customerInfo?.email || o.customerEmail || "",
  address: o.customerInfo?.address || o.customerAddress || "",
});
const orderTotal = (o) => Number(o.total ?? o.totalAmount) || 0;
const isCod = (o) => ["cash", "cod"].includes(String(o.paymentMethod || "cash").toLowerCase());
const codDue = (o) => isCod(o) && o.paymentStatus !== "paid" && !["rejected", "cancelled"].includes(normStatus(o));

function printInvoice(order, shop) {
  const c = cust(order);
  const items = (order.items || [])
    .map((it) => {
      const variant = [it.size, it.color, it.variant?.size, it.variant?.color].filter(Boolean).join(" / ");
      const qty = Number(it.quantity) || 1;
      const price = Number(it.price) || 0;
      return `<tr><td>${escHtml(it.name)}${variant ? ` <small>(${escHtml(variant)})</small>` : ""}${it.sku ? `<br><small>${escHtml(it.sku)}</small>` : ""}</td>
        <td style="text-align:center">${qty}</td><td style="text-align:right">Rs. ${price.toLocaleString()}</td>
        <td style="text-align:right">Rs. ${(price * qty).toLocaleString()}</td></tr>`;
    })
    .join("");
  const delivery = Number(order.deliveryFee) || 0;
  const discount = Number(order.discount) || 0;
  const html = `<!doctype html><html><head><title>Invoice ${escHtml(order.id?.slice(0, 8))}</title>
    <style>body{font-family:Arial,sans-serif;padding:32px;color:#111}table{width:100%;border-collapse:collapse;margin-top:16px}
    th,td{border-bottom:1px solid #ddd;padding:8px;text-align:left}.total{font-size:18px;font-weight:bold;text-align:right;margin-top:12px}
    .muted{color:#555;font-size:13px}</style></head><body>
    <h1>${escHtml(shop?.shopName || "Invoice")}</h1>
    ${shop?.address ? `<p class="muted">${escHtml(shop.address)}</p>` : ""}
    ${shop?.phone ? `<p class="muted">Phone: ${escHtml(shop.phone)}${shop?.whatsapp ? ` · WhatsApp: ${escHtml(shop.whatsapp)}` : ""}</p>` : ""}
    ${shop?.pan ? `<p class="muted">PAN: ${escHtml(shop.pan)}</p>` : ""}
    <hr><p><strong>Invoice / Order #${escHtml(order.id?.slice(0, 8))}</strong> · ${escHtml(fmtDate(order.timestampCreate))}<br>
    Status: ${escHtml(STATUS_LABEL[normStatus(order)] || order.status)} · Payment: ${escHtml(order.paymentMethod || "cash")} (${escHtml(order.paymentStatus || "pending")})</p>
    <p><strong>${escHtml(c.name)}</strong><br>${escHtml(c.phone)}${c.email ? `<br>${escHtml(c.email)}` : ""}<br>${escHtml(c.address)}</p>
    <table><thead><tr><th>Item</th><th style="text-align:center">Qty</th><th style="text-align:right">Price</th><th style="text-align:right">Amount</th></tr></thead>
    <tbody>${items}</tbody></table>
    ${delivery ? `<p style="text-align:right">Delivery: Rs. ${delivery.toLocaleString()}</p>` : ""}
    ${discount ? `<p style="text-align:right">Discount: − Rs. ${discount.toLocaleString()}</p>` : ""}
    <p class="total">Total: Rs. ${orderTotal(order).toLocaleString()}</p>
    ${codDue(order) ? `<p style="text-align:right"><strong>Cash to collect on delivery: Rs. ${orderTotal(order).toLocaleString()}</strong></p>` : ""}
    <p class="muted" style="margin-top:32px">Thank you for shopping with us!</p>
    <script>window.onload=()=>window.print()</script></body></html>`;
  const win = window.open("", "_blank", "width=800,height=900");
  if (!win) return toast.error("Allow popups to print the invoice");
  win.document.write(html);
  win.document.close();
}

export default function OrdersPage() {
  const { data: orders = [], isLoading } = useOrders();
  const [search, setSearch] = useState("");
  // Deep link from admin global search: /admin/...?search=term
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("search");
    if (q) setSearch(q);
  }, []);
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [bulkStatus, setBulkStatus] = useState("accepted");
  const [busy, setBusy] = useState(false);
  const [shop, setShop] = useState(null);

  useEffect(() => {
    if (!db) return;
    getDoc(doc(db, "settings", "shop"))
      .then(async (snap) => {
        if (snap.exists()) return setShop(snap.data());
        const legacy = await getDoc(doc(db, "settings", "store")).catch(() => null);
        if (legacy?.exists()) setShop(legacy.data());
      })
      .catch(() => {});
  }, []);

  const counts = useMemo(() => {
    const c = { all: orders.length };
    ORDER_STATUSES.forEach((s) => { c[s] = 0; });
    orders.forEach((o) => { const s = normStatus(o); if (s in c) c[s]++; });
    return c;
  }, [orders]);

  const filtered = useMemo(() => {
    let list = orders;
    if (statusFilter !== "all") list = list.filter((o) => normStatus(o) === statusFilter);
    if (search.trim()) {
      const term = search.trim().toLowerCase();
      const digits = term.replace(/\D/g, "");
      list = list.filter((o) => {
        const c = cust(o);
        return (
          o.id?.toLowerCase().includes(term) ||
          c.name.toLowerCase().includes(term) ||
          c.email.toLowerCase().includes(term) ||
          c.address.toLowerCase().includes(term) ||
          (digits && c.phone.replace(/\D/g, "").includes(digits))
        );
      });
    }
    return list;
  }, [orders, statusFilter, search]);

  const setStatus = async (order, status) => {
    try {
      await updateOrderStatus({ id: order.id, status });
      toast.success(`Order ${order.id.slice(0, 8)} → ${STATUS_LABEL[status]}`);
    } catch (err) {
      toast.error(err.message || "Failed to update status");
    }
  };

  const bulkApply = async () => {
    if (!selected.size) return;
    if (!confirm(`Set ${selected.size} orders to ${STATUS_LABEL[bulkStatus]}?`)) return;
    setBusy(true);
    let ok = 0;
    for (const id of selected) {
      try {
        await updateOrderStatus({ id, status: bulkStatus });
        ok++;
      } catch {}
    }
    setBusy(false);
    setSelected(new Set());
    toast.success(`${ok} orders updated to ${STATUS_LABEL[bulkStatus]}`);
  };

  const collectCod = async (order) => {
    const amount = prompt(
      `Cash collected from ${cust(order).name || "customer"} (Rs.)?\nThis marks the order Paid + Delivered.`,
      String(orderTotal(order))
    );
    if (amount === null) return;
    try {
      await markCODPaid({ id: order.id, paidAmount: Number(amount) || orderTotal(order) });
      toast.success("COD collected — order paid & delivered");
      setSelectedOrder(null);
    } catch (err) {
      toast.error(err.message || "Failed to record COD payment");
    }
  };

  const failCod = async (order) => {
    const reason = prompt("Why did COD fail? (customer refused / unreachable / wrong address…)");
    if (reason === null) return;
    try {
      await markCODFailed({ id: order.id, reason });
      toast.success("COD marked failed, order cancelled");
      setSelectedOrder(null);
    } catch (err) {
      toast.error(err.message || "Failed");
    }
  };

  const exportCsv = () =>
    downloadText(
      `orders-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv([
        ["Order", "Date", "Customer", "Phone", "Email", "Address", "Items", "Total", "Payment", "PaymentStatus", "Status"],
        ...filtered.map((o) => {
          const c = cust(o);
          return [o.id, fmtDate(o.timestampCreate), c.name, c.phone, c.email, c.address,
            (o.items || []).map((i) => `${i.name} x${i.quantity}`).join(" | "),
            orderTotal(o), o.paymentMethod || "", o.paymentStatus || "", normStatus(o)];
        }),
      ])
    );

  if (isLoading) return <LoadingSpinner size="lg" label="Loading orders…" />;

  const badge = (s) =>
    ({
      pending: "bg-yellow-100 text-yellow-800",
      accepted: "bg-blue-100 text-blue-800",
      shipped: "bg-purple-100 text-purple-800",
      delivered: "bg-green-100 text-green-800",
      rejected: "bg-red-100 text-red-800",
      cancelled: "bg-gray-200 text-gray-700",
    })[s] || "bg-gray-100 text-gray-700";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-3xl font-bold text-gray-900 dark:text-white">Orders</h2>
          <p className="text-gray-600 dark:text-gray-400 mt-1">
            {filtered.length} shown · {counts.pending} pending ·{" "}
            {fmtRs(orders.filter(codDue).reduce((s, o) => s + orderTotal(o), 0))} COD to collect
          </p>
        </div>
        <button onClick={exportCsv} className="flex items-center gap-2 px-3 py-2.5 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium text-gray-800 dark:text-gray-100">
          <Download className="w-4 h-4" /> Export CSV
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {["all", ...ORDER_STATUSES].map((s) => (
          <button
            key={s}
            onClick={() => setStatusFilter(s)}
            className={`px-3 py-1.5 rounded-full text-sm font-medium border ${
              statusFilter === s
                ? "bg-blue-600 text-white border-blue-600"
                : "bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600"
            }`}
          >
            {s === "all" ? "All" : STATUS_LABEL[s]} ({counts[s] || 0})
          </button>
        ))}
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
        <input
          className={`${inputCls} !pl-10 !py-2.5 bg-white dark:bg-gray-800`}
          placeholder="Search by customer name, phone, email, address or order id…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 px-4 py-3">
          <span className="font-medium">{selected.size} selected</span>
          <select className={`${inputCls} !w-auto !py-1.5`} value={bulkStatus} onChange={(e) => setBulkStatus(e.target.value)}>
            {ORDER_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
          <button disabled={busy} onClick={bulkApply} className="px-4 py-1.5 bg-blue-600 text-white rounded-lg font-medium disabled:opacity-50">
            {busy ? "Updating…" : "Apply status"}
          </button>
          <button onClick={() => setSelected(new Set())} className="text-sm font-medium text-gray-600 dark:text-gray-300">Clear</button>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="text-center py-16 bg-white dark:bg-gray-800 rounded-xl">
          <ShoppingBag className="mx-auto h-12 w-12 text-gray-400" />
          <h3 className="mt-4 text-xl font-semibold text-gray-900 dark:text-white">No orders found</h3>
        </div>
      ) : (
        <div className="grid gap-4">
          {filtered.map((order) => {
            const c = cust(order);
            const s = normStatus(order);
            return (
              <div key={order.id} className="bg-white dark:bg-gray-800 rounded-xl shadow p-5 border border-gray-200 dark:border-gray-700">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex gap-3 flex-1 min-w-0">
                    <input
                      type="checkbox"
                      aria-label={`Select order ${order.id.slice(0, 8)}`}
                      className="mt-1.5 h-4 w-4 shrink-0"
                      checked={selected.has(order.id)}
                      onChange={() =>
                        setSelected((prev) => {
                          const next = new Set(prev);
                          if (next.has(order.id)) next.delete(order.id);
                          else next.add(order.id);
                          return next;
                        })
                      }
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-gray-900 dark:text-white">#{order.id.slice(0, 8)}</h3>
                        <span className={`px-2.5 py-0.5 text-xs font-medium rounded-full ${badge(s)}`}>{STATUS_LABEL[s] || s}</span>
                        <span className="px-2.5 py-0.5 text-xs font-medium rounded-full bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 uppercase">
                          {order.paymentMethod || "cash"} · {order.paymentStatus || "pending"}
                        </span>
                        {codDue(order) && <span className="text-xs font-medium text-amber-600">Collect {fmtRs(orderTotal(order))}</span>}
                      </div>
                      <p className="text-sm text-gray-800 dark:text-gray-200 mt-1">
                        {c.name || "—"}{c.phone ? ` · ${c.phone}` : ""}{c.address ? ` · ${c.address}` : ""}
                      </p>
                      <p className="text-sm text-gray-500">
                        {(order.items || []).reduce((n, i) => n + (Number(i.quantity) || 0), 0)} items ·{" "}
                        <strong className="text-gray-800 dark:text-gray-100">{fmtRs(orderTotal(order))}</strong> · {fmtDate(order.timestampCreate)}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {c.phone && (
                      <>
                        <a href={telLink(c.phone)} title="Call customer" className="p-2.5 bg-green-100 text-green-700 rounded-lg hover:bg-green-200"><Phone className="w-4 h-4" /></a>
                        <a
                          href={waLink(c.phone, `Namaste ${c.name}, your order #${order.id.slice(0, 8)} (${fmtRs(orderTotal(order))}) is ${STATUS_LABEL[s]}.`)}
                          target="_blank" rel="noreferrer" title="WhatsApp customer"
                          className="p-2.5 bg-emerald-100 text-emerald-700 rounded-lg hover:bg-emerald-200"
                        >
                          <MessageCircle className="w-4 h-4" />
                        </a>
                      </>
                    )}
                    <button title="Print invoice" onClick={() => printInvoice(order, shop)} className="p-2.5 bg-gray-100 dark:bg-gray-700 rounded-lg"><Printer className="w-4 h-4" /></button>
                    <button title="View details" onClick={() => setSelectedOrder(order)} className="p-2.5 bg-gray-100 dark:bg-gray-700 rounded-lg"><Eye className="w-4 h-4" /></button>
                    {s === "pending" && (
                      <>
                        <button onClick={() => setStatus(order, "accepted")} className="flex items-center gap-1.5 px-3 py-2 bg-green-600 text-white rounded-lg font-medium"><CheckCircle className="w-4 h-4" />Accept</button>
                        <button onClick={() => setStatus(order, "rejected")} className="flex items-center gap-1.5 px-3 py-2 bg-red-600 text-white rounded-lg font-medium"><XCircle className="w-4 h-4" />Reject</button>
                      </>
                    )}
                    {s === "accepted" && (
                      <button onClick={() => setStatus(order, "shipped")} className="flex items-center gap-1.5 px-3 py-2 bg-blue-600 text-white rounded-lg font-medium"><Truck className="w-4 h-4" />Ship</button>
                    )}
                    {s === "shipped" && !codDue(order) && (
                      <button onClick={() => setStatus(order, "delivered")} className="flex items-center gap-1.5 px-3 py-2 bg-green-600 text-white rounded-lg font-medium"><CheckCircle className="w-4 h-4" />Delivered</button>
                    )}
                    {codDue(order) && ["accepted", "shipped", "delivered"].includes(s) && (
                      <button onClick={() => collectCod(order)} className="flex items-center gap-1.5 px-3 py-2 bg-amber-500 text-white rounded-lg font-medium"><Banknote className="w-4 h-4" />Collect COD</button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selectedOrder && (
        <OrderDetail
          order={orders.find((o) => o.id === selectedOrder.id) || selectedOrder}
          shop={shop}
          onClose={() => setSelectedOrder(null)}
          onStatus={setStatus}
          onCollect={collectCod}
          onFailCod={failCod}
          badge={badge}
        />
      )}
    </div>
  );
}

function OrderDetail({ order, shop, onClose, onStatus, onCollect, onFailCod, badge }) {
  const c = cust(order);
  const s = normStatus(order);
  const [tracking, setTracking] = useState(order.trackingNumber || "");
  const [carrier, setCarrier] = useState(order.carrier || "");
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2" onClick={onClose}>
      <div className="w-full max-w-2xl bg-white dark:bg-gray-800 rounded-xl shadow-2xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b dark:border-gray-700">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Order #{order.id.slice(0, 8)}</h3>
          <button onClick={onClose} aria-label="Close" className="text-gray-400"><X className="w-6 h-6" /></button>
        </div>
        <div className="p-5 space-y-5">
          <div className="flex flex-wrap gap-2 items-center">
            <span className={`px-3 py-1 text-sm font-medium rounded-full ${badge(s)}`}>{STATUS_LABEL[s]}</span>
            <span className="text-sm text-gray-500">{fmtDate(order.timestampCreate)}</span>
            <select
              className={`${inputCls} !w-auto !py-1.5 ml-auto`}
              value={s}
              onChange={(e) => onStatus(order, e.target.value)}
              aria-label="Change status"
            >
              {ORDER_STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
            </select>
          </div>

          <div className="rounded-lg bg-gray-50 dark:bg-gray-700/50 p-4 text-sm space-y-1">
            <p className="font-semibold text-gray-900 dark:text-white">{c.name || "—"}</p>
            {c.phone && <p>📞 {c.phone}</p>}
            {c.email && <p>✉️ {c.email}</p>}
            {c.address && <p>📍 {c.address}</p>}
            {order.notes && <p className="text-gray-500">Note: {order.notes}</p>}
            {c.phone && (
              <div className="flex gap-2 pt-2">
                <a href={telLink(c.phone)} className="flex items-center gap-1.5 px-3 py-1.5 bg-green-600 text-white rounded-lg font-medium"><Phone className="w-4 h-4" />Call</a>
                <a href={waLink(c.phone, `Namaste ${c.name}, about your order #${order.id.slice(0, 8)}:`)} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white rounded-lg font-medium"><MessageCircle className="w-4 h-4" />WhatsApp</a>
              </div>
            )}
          </div>

          <div className="space-y-2">
            {(order.items || []).map((item, i) => {
              const variant = [item.size, item.color, item.variant?.size, item.variant?.color].filter(Boolean).join(" / ");
              return (
                <div key={i} className="flex justify-between gap-3 p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
                  <div>
                    <p className="font-medium text-gray-900 dark:text-white">{item.name}</p>
                    <p className="text-sm text-gray-500">
                      Qty {item.quantity}{variant ? ` · ${variant}` : ""}{item.sku ? ` · ${item.sku}` : ""}
                    </p>
                  </div>
                  <p className="font-semibold">{fmtRs((Number(item.price) || 0) * (Number(item.quantity) || 1))}</p>
                </div>
              );
            })}
          </div>

          <div className="space-y-1 text-sm border-t dark:border-gray-700 pt-3">
            {Number(order.deliveryFee) > 0 && <div className="flex justify-between"><span>Delivery</span><span>{fmtRs(order.deliveryFee)}</span></div>}
            {Number(order.discount) > 0 && <div className="flex justify-between"><span>Discount{order.couponCode ? ` (${order.couponCode})` : ""}</span><span>−{fmtRs(order.discount)}</span></div>}
            <div className="flex justify-between text-lg font-bold"><span>Total</span><span className="text-blue-600">{fmtRs(orderTotal(order))}</span></div>
            <p className="text-gray-500">Payment: {order.paymentMethod || "cash"} · {order.paymentStatus || "pending"}
              {order.paidAmount ? ` · collected ${fmtRs(order.paidAmount)}` : ""}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input className={inputCls} placeholder="Tracking number" value={tracking} onChange={(e) => setTracking(e.target.value)} />
            <input className={inputCls} placeholder="Courier / carrier" value={carrier} onChange={(e) => setCarrier(e.target.value)} />
            <button
              className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium"
              onClick={async () => {
                try {
                  await updateShippingInfo({ id: order.id, trackingNumber: tracking, carrier });
                  toast.success("Tracking saved");
                } catch (err) {
                  toast.error(err.message || "Failed to save tracking");
                }
              }}
            >
              Save tracking
            </button>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button onClick={() => printInvoice(order, shop)} className="flex items-center gap-2 px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium"><Printer className="w-4 h-4" />Print invoice</button>
            {codDue(order) && (
              <>
                <button onClick={() => onFailCod(order)} className="px-4 py-2 bg-red-100 text-red-700 rounded-lg font-medium">COD failed</button>
                <button onClick={() => onCollect(order)} className="flex items-center gap-2 px-4 py-2 bg-amber-500 text-white rounded-lg font-medium"><Banknote className="w-4 h-4" />Collect COD {fmtRs(orderTotal(order))}</button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
