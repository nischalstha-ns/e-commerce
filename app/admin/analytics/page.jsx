"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { TrendingUp, DollarSign, ShoppingCart, Package, Banknote, Store, Download } from "lucide-react";
import AdminOnly from "../components/AdminOnly";
import { db } from "@/lib/firestore/firebase";
import { useOrders } from "@/lib/firestore/orders/read";
import { useProducts } from "@/lib/firestore/products/read";
import { useReviewStats } from "@/lib/firestore/reviews/read";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { fmtRs, toDate, downloadText, toCsv, inputCls, cardCls } from "../products/components/shared";
import { resolveDateRange, aggregateOrders } from "@/lib/admin/analytics";
import AiInsights from "../components/AiInsights";

/**
 * True analytics: revenue counts DELIVERED orders only (cancelled/rejected/
 * unpaid-pending never inflate it), top sellers are ranked by units actually
 * sold (online orders + POS sales), with a date range filter.
 */
const RANGES = [
  ["today", "Today"], ["7d", "Last 7 days"], ["30d", "Last 30 days"], ["90d", "Last 90 days"],
  ["all", "All time"], ["custom", "Custom"],
];
const normStatus = (o) => (o.status === "processing" ? "accepted" : o.status || "pending");

export default function AnalyticsPage() {
  const { data: orders = [], isLoading: ordersLoading } = useOrders();
  const { data: products = [] } = useProducts();
  const { data: reviewStats } = useReviewStats();
  const [sales, setSales] = useState([]);
  const [range, setRange] = useState("30d");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  useEffect(() => {
    if (!db) return undefined;
    return onSnapshot(
      collection(db, "sales"),
      (snap) => setSales(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setSales([])
    );
  }, []);

  const { start, end } = useMemo(() => resolveDateRange(range, from, to), [range, from, to]);

  const inRange = (v) => {
    const d = toDate(v);
    if (!d) return !start && !end;
    if (start && d < start) return false;
    if (end && d > end) return false;
    return true;
  };

  const stats = useMemo(() => {
    const ranged = orders.filter((o) => inRange(o.timestampCreate));
    const rangedSales = sales.filter((s) => inRange(s.timestampCreate));
    const delivered = ranged.filter((o) => normStatus(o) === "delivered");
    const revenue = delivered.reduce((s, o) => s + (Number(o.total ?? o.totalAmount) || 0), 0);
    const pipeline = ranged
      .filter((o) => ["pending", "accepted", "shipped"].includes(normStatus(o)))
      .reduce((s, o) => s + (Number(o.total ?? o.totalAmount) || 0), 0);
    const codDue = ranged
      .filter((o) => ["cash", "cod"].includes(String(o.paymentMethod || "cash").toLowerCase())
        && o.paymentStatus !== "paid"
        && !["rejected", "cancelled"].includes(normStatus(o)))
      .reduce((s, o) => s + (Number(o.total ?? o.totalAmount) || 0), 0);
    const codCollected = ranged
      .filter((o) => o.paymentStatus === "paid")
      .reduce((s, o) => s + (Number(o.paidAmount) || Number(o.total ?? o.totalAmount) || 0), 0);
    const posRevenue = rangedSales.reduce((s, x) => s + (Number(x.total) || 0), 0);

    // Top sellers by units + revenue from delivered/paid online orders and POS.
    const byItem = new Map();
    const addItems = (items) => {
      for (const it of items || []) {
        const key = it.productId || it.id || it.sku || it.name;
        if (!key) continue;
        const qty = Number(it.quantity) || 0;
        const cur = byItem.get(key) || { name: it.name || key, units: 0, revenue: 0 };
        cur.units += qty;
        cur.revenue += qty * (Number(it.price) || 0);
        byItem.set(key, cur);
      }
    };
    delivered.forEach((o) => addItems(o.items));
    rangedSales.forEach((s) => addItems(s.items));
    const topSellers = [...byItem.values()].sort((a, b) => b.units - a.units || b.revenue - a.revenue).slice(0, 10);

    // Sales by day (delivered online + POS).
    const byDay = new Map();
    const addDay = (v, amount) => {
      const d = toDate(v);
      if (!d) return;
      const key = d.toISOString().slice(0, 10);
      byDay.set(key, (byDay.get(key) || 0) + amount);
    };
    delivered.forEach((o) => addDay(o.timestampCreate, Number(o.total ?? o.totalAmount) || 0));
    rangedSales.forEach((s) => addDay(s.timestampCreate, Number(s.total) || 0));
    const days = [...byDay.entries()].sort().slice(-31);

    // Category revenue via product lookup.
    const productById = new Map(products.map((p) => [p.id, p]));
    const byCategory = new Map();
    delivered.forEach((o) =>
      (o.items || []).forEach((it) => {
        const cat = productById.get(it.productId || it.id)?.categoryName || "Uncategorised";
        byCategory.set(cat, (byCategory.get(cat) || 0) + (Number(it.quantity) || 0) * (Number(it.price) || 0));
      })
    );

    const byStatus = {};
    ranged.forEach((o) => { const s = normStatus(o); byStatus[s] = (byStatus[s] || 0) + 1; });
    const cancelled = (byStatus.cancelled || 0) + (byStatus.rejected || 0);

    return {
      orderCount: ranged.length, deliveredCount: delivered.length, revenue, pipeline,
      codDue, codCollected, posRevenue, posCount: rangedSales.length,
      avgOrder: delivered.length ? revenue / delivered.length : 0,
      topSellers, days, maxDay: Math.max(1, ...days.map(([, v]) => v)),
      categories: [...byCategory.entries()].sort((a, b) => b[1] - a[1]),
      byStatus, cancelled,
      cancelRate: ranged.length ? (cancelled / ranged.length) * 100 : 0,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, sales, products, start, end]);

  const sharedAgg = useMemo(
    () => aggregateOrders(orders, sales, { start, end }),
    [orders, sales, start, end]
  );
  const lowStock = products.filter((p) => Number(p.stock) <= 5 && (p.status || "active") === "active");
  // AI insights must see the same date range as the stats above, otherwise
  // sales velocity (sold / periodDays) would be inflated by older sales.
  const rangedOrders = orders.filter((o) => inRange(o.timestampCreate));
  const rangedSales = sales.filter((s) => inRange(s.timestampCreate));

  const exportCsv = () =>
    downloadText(
      `analytics-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv([
        ["Metric", "Value"],
        ["Range", range], ["Orders", stats.orderCount], ["Delivered orders", stats.deliveredCount],
        ["Online revenue (delivered)", stats.revenue], ["POS revenue", stats.posRevenue],
        ["Pipeline (pending/accepted/shipped)", stats.pipeline],
        ["COD collected", stats.codCollected], ["COD due", stats.codDue],
        ["Average delivered order", Math.round(stats.avgOrder)],
        [], ["Top sellers", "Units", "Revenue"],
        ...stats.topSellers.map((t) => [t.name, t.units, t.revenue]),
        [], ["Day", "Sales"],
        ...stats.days,
      ])
    );

  if (ordersLoading) return <LoadingSpinner size="lg" label="Loading analytics…" />;

  const cards = [
    ["Online revenue (delivered)", fmtRs(stats.revenue), DollarSign, "text-green-600 bg-green-100"],
    ["POS sales", `${fmtRs(stats.posRevenue)} · ${stats.posCount} sales`, Store, "text-teal-600 bg-teal-100"],
    ["Orders", `${stats.orderCount} (${stats.deliveredCount} delivered)`, ShoppingCart, "text-blue-600 bg-blue-100"],
    ["Avg delivered order", fmtRs(stats.avgOrder), TrendingUp, "text-purple-600 bg-purple-100"],
    ["Pipeline value", fmtRs(stats.pipeline), Package, "text-amber-600 bg-amber-100"],
    ["COD collected / due", `${fmtRs(stats.codCollected)} / ${fmtRs(stats.codDue)}`, Banknote, "text-orange-600 bg-orange-100"],
  ];

  return (
    <AdminOnly>
      <main className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Analytics &amp; Reports</h1>
            <p className="text-gray-600 dark:text-gray-400 mt-1">
              Revenue counts delivered orders only — cancelled/unpaid never inflate it.
            </p>
          </div>
          <button onClick={exportCsv} className="flex items-center gap-2 px-3 py-2.5 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium text-gray-800 dark:text-gray-100">
            <Download className="w-4 h-4" /> Export report
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {RANGES.map(([key, label]) => (
            <button key={key} onClick={() => setRange(key)}
              className={`px-3 py-1.5 rounded-full text-sm font-medium border ${range === key
                ? "bg-blue-600 text-white border-blue-600"
                : "bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600"}`}>
              {label}
            </button>
          ))}
          {range === "custom" && (
            <>
              <input type="date" className={`${inputCls} !w-auto !py-1.5`} value={from} onChange={(e) => setFrom(e.target.value)} />
              <span className="text-gray-500">to</span>
              <input type="date" className={`${inputCls} !w-auto !py-1.5`} value={to} onChange={(e) => setTo(e.target.value)} />
            </>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {cards.map(([label, value, Icon, cls]) => (
            <div key={label} className={`${cardCls} flex items-center justify-between`}>
              <div>
                <p className="text-sm text-gray-500">{label}</p>
                <p className="text-xl font-bold text-gray-900 dark:text-white mt-1">{value}</p>
              </div>
              <span className={`p-3 rounded-full ${cls}`}><Icon className="w-6 h-6" /></span>
            </div>
          ))}
        </div>

        <AiInsights
          days={stats.days}
          products={products}
          orders={rangedOrders}
          sales={rangedSales}
          periodDays={{ today: 1, "7d": 7, "30d": 30, "90d": 90 }[range] || Math.max(30, stats.days.length)}
        />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className={cardCls}>
            <h3 className="font-semibold text-gray-900 dark:text-white mb-3">Sales by day (delivered + POS)</h3>
            {stats.days.length === 0 ? (
              <p className="text-gray-500 text-sm">No delivered sales in this range yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-80 overflow-auto">
                {stats.days.map(([day, value]) => (
                  <div key={day} className="flex items-center gap-3 text-sm">
                    <span className="w-24 shrink-0 text-gray-500">{day}</span>
                    <div className="flex-1 h-4 bg-gray-100 dark:bg-gray-700 rounded">
                      <div className="h-4 bg-blue-600 rounded" style={{ width: `${Math.max(2, (value / stats.maxDay) * 100)}%` }} />
                    </div>
                    <span className="w-28 text-right font-medium">{fmtRs(value)}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className={cardCls}>
            <h3 className="font-semibold text-gray-900 dark:text-white mb-3">Top sellers (by units sold)</h3>
            {stats.topSellers.length === 0 ? (
              <p className="text-gray-500 text-sm">Nothing sold in this range yet.</p>
            ) : (
              <ol className="space-y-2">
                {stats.topSellers.map((t, i) => (
                  <li key={t.name + i} className="flex items-center gap-3 text-sm">
                    <span className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-bold shrink-0">{i + 1}</span>
                    <span className="flex-1 truncate text-gray-900 dark:text-white">{t.name}</span>
                    <span className="text-gray-500">{t.units} sold</span>
                    <span className="font-semibold w-28 text-right">{fmtRs(t.revenue)}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className={cardCls}>
            <h3 className="font-semibold text-gray-900 dark:text-white mb-3">Order status</h3>
            <div className="grid grid-cols-3 gap-3 text-center">
              {["pending", "accepted", "shipped", "delivered", "rejected", "cancelled"].map((s) => (
                <div key={s} className="rounded-lg bg-gray-50 dark:bg-gray-700/50 p-3">
                  <p className="text-xl font-bold text-gray-900 dark:text-white">{stats.byStatus[s] || 0}</p>
                  <p className="text-xs text-gray-500 capitalize">{s === "accepted" ? "Accepted/Processing" : s}</p>
                </div>
              ))}
            </div>
            <p className="text-sm text-gray-500 mt-3">
              Shared aggregates check: {sharedAgg.orderCount} orders · {sharedAgg.deliveredCount} delivered · COD due {fmtRs(sharedAgg.codDue)}.
            </p>
            <p className="text-sm text-gray-500 mt-1">
              Cancelled/rejected rate: {stats.cancelRate.toFixed(1)}% · Average rating:{" "}
              {reviewStats?.averageRating ? Number(reviewStats.averageRating).toFixed(1) : "—"} ({reviewStats?.total || 0} reviews)
            </p>
            {stats.categories.length > 0 && (
              <div className="mt-4">
                <h4 className="text-sm font-semibold text-gray-900 dark:text-white mb-2">Revenue by category</h4>
                {stats.categories.map(([cat, value]) => (
                  <div key={cat} className="flex justify-between text-sm py-1 border-b dark:border-gray-700 last:border-0">
                    <span>{cat}</span><span className="font-medium">{fmtRs(value)}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className={cardCls}>
            <h3 className="font-semibold text-gray-900 dark:text-white mb-3">
              Low stock ({lowStock.length}){" "}
              <a href="/admin/products?stock=low" className="text-sm text-blue-600 font-medium">Restock →</a>
            </h3>
            {lowStock.length === 0 ? (
              <p className="text-gray-500 text-sm">All active products are well stocked.</p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-auto">
                {lowStock.slice(0, 20).map((p) => (
                  <div key={p.id} className="flex justify-between text-sm">
                    <span className="truncate">{p.name} <span className="text-gray-400">{p.sku}</span></span>
                    <span className={Number(p.stock) <= 0 ? "text-red-600 font-semibold" : "text-amber-600 font-semibold"}>
                      {Number(p.stock) <= 0 ? "Out of stock" : `${p.stock} left`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </AdminOnly>
  );
}
