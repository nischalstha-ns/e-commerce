"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { Users, Search, Phone, MessageCircle, ChevronDown, ChevronRight, Download } from "lucide-react";
import AdminOnly from "../components/AdminOnly";
import UserManagement from "./components/UserManagement";
import { useOrders } from "@/lib/firestore/orders/read";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { fmtRs, fmtDate, toDate, telLink, waLink, downloadText, toCsv, inputCls, cardCls } from "../products/components/shared";

/**
 * Customers = CRM built from real orders (grouped by phone, then email/user):
 * order count, total spent, paid vs COD-due, last order, address, call/WhatsApp.
 * Account/role management stays below for admins.
 */
export default function CustomersPage() {
  const { data: orders = [], isLoading } = useOrders();
  const [search, setSearch] = useState("");
  // Deep link from admin global search: /admin/...?search=term
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("search");
    if (q) setSearch(q);
  }, []);
  const [sort, setSort] = useState("spent");
  const [openKey, setOpenKey] = useState(null);

  const customers = useMemo(() => {
    const map = new Map();
    for (const o of orders) {
      const c = o.customerInfo || {};
      const phone = c.phone || o.customerPhone || "";
      const email = c.email || o.customerEmail || "";
      const key = phone.replace(/\D/g, "") || email.toLowerCase() || o.userId || o.id;
      const total = Number(o.total ?? o.totalAmount) || 0;
      const status = o.status === "processing" ? "accepted" : o.status || "pending";
      const dead = ["rejected", "cancelled"].includes(status);
      if (!map.has(key)) {
        map.set(key, {
          key, name: c.name || o.customerName || "—", phone, email,
          address: c.address || "", orders: [], orderCount: 0,
          totalSpent: 0, totalPaid: 0, codDue: 0, delivered: 0, lastOrder: null,
        });
      }
      const cust = map.get(key);
      cust.orders.push(o);
      if (c.name) cust.name = c.name;
      if (phone) cust.phone = phone;
      if (email) cust.email = email;
      if (c.address) cust.address = c.address;
      if (!dead) {
        cust.orderCount++;
        cust.totalSpent += total;
        if (o.paymentStatus === "paid") cust.totalPaid += Number(o.paidAmount) || total;
        else if (["cash", "cod"].includes(String(o.paymentMethod || "cash").toLowerCase())) cust.codDue += total;
        if (status === "delivered") cust.delivered++;
      }
      const d = toDate(o.timestampCreate);
      if (d && (!cust.lastOrder || d > cust.lastOrder)) cust.lastOrder = d;
    }
    let list = [...map.values()];
    if (search.trim()) {
      const term = search.trim().toLowerCase();
      const digits = term.replace(/\D/g, "");
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(term) ||
          c.email.toLowerCase().includes(term) ||
          c.address.toLowerCase().includes(term) ||
          (digits && c.phone.replace(/\D/g, "").includes(digits))
      );
    }
    if (sort === "spent") list.sort((a, b) => b.totalSpent - a.totalSpent);
    else if (sort === "orders") list.sort((a, b) => b.orderCount - a.orderCount);
    else if (sort === "recent") list.sort((a, b) => (b.lastOrder || 0) - (a.lastOrder || 0));
    else if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [orders, search, sort]);

  const totals = useMemo(
    () => ({
      customers: customers.length,
      spent: customers.reduce((s, c) => s + c.totalSpent, 0),
      repeat: customers.filter((c) => c.orderCount > 1).length,
      codDue: customers.reduce((s, c) => s + c.codDue, 0),
    }),
    [customers]
  );

  const exportCsv = () =>
    downloadText(
      `customers-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv([
        ["Name", "Phone", "Email", "Address", "Orders", "Delivered", "TotalSpent", "TotalPaid", "CodDue", "LastOrder"],
        ...customers.map((c) => [c.name, c.phone, c.email, c.address, c.orderCount, c.delivered,
          c.totalSpent, c.totalPaid, c.codDue, c.lastOrder ? c.lastOrder.toLocaleString() : ""]),
      ])
    );

  return (
    <main className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Customers</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-1">Real buyers from orders — who orders, how much, who still owes COD.</p>
        </div>
        <button onClick={exportCsv} className="flex items-center gap-2 px-3 py-2.5 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium text-gray-800 dark:text-gray-100">
          <Download className="w-4 h-4" /> Export CSV
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          ["Customers", totals.customers],
          ["Total ordered", fmtRs(totals.spent)],
          ["Repeat customers", totals.repeat],
          ["COD still due", fmtRs(totals.codDue)],
        ].map(([label, value]) => (
          <div key={label} className={cardCls}>
            <p className="text-sm text-gray-500">{label}</p>
            <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1">{value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-56">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
          <input className={`${inputCls} !pl-10 !py-2.5 bg-white dark:bg-gray-800`} placeholder="Search name, phone, email, address…"
            value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className={`${inputCls} !w-auto !py-2.5 bg-white dark:bg-gray-800`} value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="spent">Top spenders</option><option value="orders">Most orders</option>
          <option value="recent">Recently ordered</option><option value="name">Name A–Z</option>
        </select>
      </div>

      {isLoading ? (
        <LoadingSpinner size="lg" label="Loading customers…" />
      ) : customers.length === 0 ? (
        <div className="text-center py-16 bg-white dark:bg-gray-800 rounded-xl">
          <Users className="mx-auto h-12 w-12 text-gray-400" />
          <h3 className="mt-4 text-xl font-semibold text-gray-900 dark:text-white">No customers yet</h3>
          <p className="text-gray-500 mt-1">Customers appear here automatically when orders come in.</p>
        </div>
      ) : (
        <div className="overflow-x-auto bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-700/60 text-left">
              <tr>
                <th className="px-4 py-3 w-10"></th><th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Orders</th><th className="px-4 py-3">Total spent</th>
                <th className="px-4 py-3">Paid</th><th className="px-4 py-3">COD due</th>
                <th className="px-4 py-3">Last order</th><th className="px-4 py-3">Contact</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <Fragment key={c.key}>
                  <tr className="border-t dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/40">
                    <td className="px-4 py-3">
                      <button aria-label="Toggle order history" onClick={() => setOpenKey(openKey === c.key ? null : c.key)} className="text-gray-500">
                        {openKey === c.key ? <ChevronDown className="w-5 h-5" /> : <ChevronRight className="w-5 h-5" />}
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-gray-900 dark:text-white">{c.name}</p>
                      <p className="text-xs text-gray-500">{[c.phone, c.email].filter(Boolean).join(" · ")}</p>
                      {c.address && <p className="text-xs text-gray-500 line-clamp-1">{c.address}</p>}
                    </td>
                    <td className="px-4 py-3">{c.orderCount} <span className="text-gray-500">({c.delivered} delivered)</span></td>
                    <td className="px-4 py-3 font-semibold">{fmtRs(c.totalSpent)}</td>
                    <td className="px-4 py-3 text-green-600">{fmtRs(c.totalPaid)}</td>
                    <td className="px-4 py-3">{c.codDue > 0 ? <span className="text-amber-600 font-medium">{fmtRs(c.codDue)}</span> : "—"}</td>
                    <td className="px-4 py-3 text-gray-600 dark:text-gray-300">{c.lastOrder ? c.lastOrder.toLocaleDateString() : "—"}</td>
                    <td className="px-4 py-3">
                      {c.phone && (
                        <div className="flex gap-1.5">
                          <a href={telLink(c.phone)} title="Call" className="p-2 bg-green-100 text-green-700 rounded-lg"><Phone className="w-4 h-4" /></a>
                          <a href={waLink(c.phone, `Namaste ${c.name},`)} target="_blank" rel="noreferrer" title="WhatsApp" className="p-2 bg-emerald-100 text-emerald-700 rounded-lg"><MessageCircle className="w-4 h-4" /></a>
                        </div>
                      )}
                    </td>
                  </tr>
                  {openKey === c.key && (
                    <tr key={`${c.key}-orders`} className="border-t dark:border-gray-700 bg-gray-50 dark:bg-gray-700/30">
                      <td colSpan={8} className="px-4 py-3">
                        <div className="space-y-1.5">
                          {[...c.orders]
                            .sort((a, b) => (toDate(b.timestampCreate) || 0) - (toDate(a.timestampCreate) || 0))
                            .map((o) => (
                              <div key={o.id} className="flex flex-wrap justify-between gap-2 text-sm">
                                <span>#{o.id.slice(0, 8)} · {(o.items || []).map((i) => `${i.name} ×${i.quantity}`).join(", ") || "—"}</span>
                                <span className="text-gray-500">
                                  {o.status} · {o.paymentMethod || "cash"}/{o.paymentStatus || "pending"} ·{" "}
                                  <strong className="text-gray-800 dark:text-gray-100">{fmtRs(Number(o.total ?? o.totalAmount) || 0)}</strong> · {fmtDate(o.timestampCreate)}
                                </span>
                              </div>
                            ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <AdminOnly>
        <section className="space-y-3 pt-4 border-t dark:border-gray-700">
          <div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">User accounts &amp; roles</h2>
            <p className="text-sm text-gray-500">Login accounts (admin / shop / customer) — separate from order customers above.</p>
          </div>
          <UserManagement />
        </section>
      </AdminOnly>
    </main>
  );
}
