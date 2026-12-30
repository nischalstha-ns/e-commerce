"use client";

import { useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import toast from "react-hot-toast";
import { auth } from "@/lib/firestore/firebase";
import { postAi, aiSourceLabel } from "@/lib/ai/client";
import { fmtRs, cardCls } from "../products/components/shared";

const URGENCY_CLS = {
  critical: "bg-red-100 text-red-800",
  high: "bg-amber-100 text-amber-800",
  medium: "bg-yellow-100 text-yellow-800",
  low: "bg-gray-100 text-gray-700",
};

/**
 * AI insights panel for /admin/analytics: sales forecast + restock
 * suggestions from the data already loaded on the page (delivered
 * orders + POS sales + products). Fetches only when the admin clicks.
 * Numbers are rule-based; the summary text source (provider vs
 * fallback) is shown honestly. Suggestions only — nothing is ordered
 * or changed automatically.
 *
 * Props: days [[yyyy-mm-dd, amount]], products, orders, sales, periodDays
 */
export default function AiInsights({ days = [], products = [], orders = [], sales = [], periodDays = 30 }) {
  const [loading, setLoading] = useState(false);
  const [forecast, setForecast] = useState(null);
  const [restock, setRestock] = useState(null);

  const restockItems = useMemo(() => {
    const sold = new Map();
    const addItems = (items) => {
      for (const it of items || []) {
        const id = it.productId || it.id;
        if (id) sold.set(id, (sold.get(id) || 0) + (Number(it.quantity) || 0));
      }
    };
    orders
      .filter((o) => (o.status === "processing" ? "accepted" : o.status) === "delivered")
      .forEach((o) => addItems(o.items));
    sales.forEach((s) => addItems(s.items));
    return products
      .filter((p) => (p.status || "active") === "active")
      .slice(0, 500)
      .map((p) => ({
        id: p.id,
        name: p.name,
        stock: Number(p.stock) || 0,
        soldInPeriod: sold.get(p.id) || 0,
        periodDays,
      }));
  }, [products, orders, sales, periodDays]);

  // stats.days only contains days WITH sales; fill gaps with 0 so the
  // moving average/trend are not inflated by missing zero-sale days.
  const series = useMemo(() => {
    if (!days.length) return [];
    const byDay = new Map(days.map(([d, v]) => [d, Number(v) || 0]));
    const out = [];
    const cursor = new Date(`${days[0][0]}T00:00:00Z`);
    const last = new Date(`${days[days.length - 1][0]}T00:00:00Z`);
    while (cursor <= last && out.length < 366) {
      out.push(byDay.get(cursor.toISOString().slice(0, 10)) || 0);
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return out;
  }, [days]);

  const run = async () => {
    setLoading(true);
    try {
      const getToken = () => auth?.currentUser?.getIdToken();
      const [f, r] = await Promise.all([
        postAi("/api/ai/forecast", { series, horizonDays: 7 }, getToken),
        postAi("/api/ai/restock", { items: restockItems }, getToken),
      ]);
      setForecast(f);
      setRestock(r);
    } catch (err) {
      toast.error(err.message || "Could not load AI insights (admin sign-in required)");
    } finally {
      setLoading(false);
    }
  };

  const badge = (text) => (
    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-purple-200 dark:bg-purple-800 text-purple-900 dark:text-purple-100">
      {text}
    </span>
  );

  return (
    <section className={cardCls}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-purple-600" /> AI insights
        </h3>
        <button
          type="button"
          onClick={run}
          disabled={loading}
          className="px-4 py-2 rounded-lg bg-purple-600 text-white font-medium disabled:opacity-60"
        >
          {loading ? "Analysing…" : forecast ? "Refresh insights" : "Get forecast & restock suggestions"}
        </button>
      </div>
      <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
        Forecast and restock numbers are calculated from your sales/stock data on the
        server. If an AI key is configured it only writes the summary text; otherwise a
        rule-based summary is used. Suggestions only — nothing is ordered or changed for you.
      </p>

      {forecast && (
        <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-semibold text-gray-900 dark:text-white">Sales forecast</h4>
              {badge("Numbers: rule-based")}
              {badge(aiSourceLabel(forecast.narrativeSource, forecast.narrativeReason, forecast.model))}
            </div>
            {forecast.basedOnPoints === 0 ? (
              <p className="text-sm text-gray-500 mt-2">
                No delivered/POS sales in this range yet, so there is nothing to forecast from.
              </p>
            ) : (
              <>
                <p className="mt-2 text-gray-900 dark:text-white">
                  Next {forecast.horizonDays} days:{" "}
                  <span className="font-bold">{fmtRs(forecast.total)}</span>{" "}
                  <span className="text-sm text-gray-500">
                    (daily average {fmtRs(forecast.movingAverage)}, trend {forecast.trendDirection},{" "}
                    {forecast.confidence} confidence, from {forecast.basedOnPoints} day(s))
                  </span>
                </p>
                <p className="text-sm text-gray-600 dark:text-gray-300 mt-2">{forecast.narrative}</p>
              </>
            )}
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-semibold text-gray-900 dark:text-white">Restock suggestions</h4>
              {badge("Numbers: rule-based")}
              {restock && badge(aiSourceLabel(restock.narrativeSource, restock.narrativeReason, restock.model))}
            </div>
            {restock && (
              <>
                <p className="text-sm text-gray-600 dark:text-gray-300 mt-2">{restock.narrative}</p>
                {restock.suggestions.length === 0 ? (
                  <p className="text-sm text-gray-500 mt-2">Nothing needs restocking right now.</p>
                ) : (
                  <ul className="mt-3 space-y-2 max-h-80 overflow-auto">
                    {restock.suggestions.slice(0, 15).map((s) => (
                      <li key={s.id} className="flex items-start gap-2 text-sm">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold shrink-0 ${URGENCY_CLS[s.urgency] || URGENCY_CLS.low}`}>
                          {s.urgency}
                        </span>
                        <span className="text-gray-800 dark:text-gray-100">
                          <span className="font-medium">{s.name}</span> — {s.stock} in stock, ~
                          {s.dailySales}/day, order about{" "}
                          <span className="font-semibold">{s.suggestedQty}</span>
                          <span className="block text-xs text-gray-500">{s.reason}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
