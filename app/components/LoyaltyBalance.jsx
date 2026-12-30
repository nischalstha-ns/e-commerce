"use client";

import { useEffect, useState } from "react";
import { Award } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

/**
 * Customer loyalty balance (+ recent ledger when showHistory).
 * Earn: 1 point per Rs. 100 on delivered orders. Redeem at checkout:
 * 1 point = Rs. 1, min 20, up to 20% of the order.
 */
export function useLoyaltyBalance() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!user) { setData(null); return undefined; }
    let cancelled = false;
    (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch("/api/loyalty", {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json().catch(() => null);
        if (!cancelled && res.ok) setData(json);
      } catch { /* balance stays hidden */ }
    })();
    return () => { cancelled = true; };
  }, [user]);
  return data;
}

export default function LoyaltyBalance({ showHistory = false }) {
  const data = useLoyaltyBalance();
  if (!data) return null;
  return (
    <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl p-4">
      <p className="flex items-center gap-2 font-semibold text-gray-900 dark:text-gray-100">
        <Award className="w-5 h-5 text-amber-600" />
        Loyalty Points: {data.balance}
        <span className="text-sm font-normal text-gray-500">
          (= Rs. {data.balance} at checkout)
        </span>
      </p>
      <p className="text-xs text-gray-500 mt-1">
        Earn 1 point per Rs. {data.earnRupeesPerPoint} on delivered orders.
        Redeem from {data.minRedeemPoints} points, up to{" "}
        {Math.round(data.maxRedeemFraction * 100)}% of an order.
      </p>
      {showHistory && data.entries?.length > 0 && (
        <ul className="mt-3 text-sm divide-y divide-amber-100 dark:divide-amber-900/40">
          {data.entries.map((e) => (
            <li key={e.id} className="py-1.5 flex justify-between text-gray-700 dark:text-gray-300">
              <span className="capitalize">
                {e.type}{e.orderId ? ` · order ${String(e.orderId).slice(0, 8)}…` : ""}
              </span>
              <span className={e.points >= 0 ? "text-green-600 font-medium" : "text-red-600 font-medium"}>
                {e.points >= 0 ? "+" : ""}{e.points} pts
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
