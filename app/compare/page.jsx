"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Scale, Trash2 } from "lucide-react";
import Header from "../components/Header";
import { useCompareStore } from "@/lib/store/compareStore";
import { comparisonRows } from "@/lib/shop/discovery";
import { PLACEHOLDER_IMAGE, formatRs, effectivePrice } from "@/lib/storefront";

/** Side-by-side product comparison (up to 4, from the compare tray). */
export default function ComparePage() {
  const items = useCompareStore((s) => s.items);
  const removeItem = useCompareStore((s) => s.removeItem);
  const clearCompare = useCompareStore((s) => s.clearCompare);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900">
      <Header />
      <main className="container mx-auto px-4 py-8">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2 mb-6">
          <Scale className="w-7 h-7" /> Compare Products
        </h1>
        {!mounted ? (
          <p className="text-gray-500">Loading…</p>
        ) : items.length < 2 ? (
          <div className="text-center py-16">
            <p className="text-gray-600 dark:text-gray-400 mb-6">
              Add at least two products with the compare button on a product
              card or product page.
            </p>
            <Link
              href="/shop"
              className="bg-blue-600 text-white font-semibold px-6 py-3 rounded-lg hover:bg-blue-700"
            >
              Browse Products
            </Link>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-700">
              <table className="w-full text-sm min-w-[640px]">
                <thead>
                  <tr className="bg-gray-50 dark:bg-gray-800">
                    <th className="px-4 py-3 text-left w-36" />
                    {items.map((item) => (
                      <th key={item.id} className="px-4 py-3 text-left align-top">
                        <Link href={`/product/${item.id}`} className="block">
                          <img
                            src={item.imageURL || PLACEHOLDER_IMAGE}
                            alt={item.name}
                            className="w-28 h-28 object-contain rounded-lg bg-[#F7F8FA] dark:bg-gray-700 mb-2"
                            onError={(e) => { e.currentTarget.src = PLACEHOLDER_IMAGE; }}
                          />
                          <span className="font-semibold text-gray-900 dark:text-gray-100 hover:text-blue-600">
                            {item.name}
                          </span>
                        </Link>
                        <span className="block font-bold mt-1">
                          {formatRs(effectivePrice(item))}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeItem(item.id)}
                          className="mt-2 inline-flex items-center gap-1 text-xs text-red-600 hover:underline"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Remove
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {comparisonRows(items).map((row) => (
                    <tr key={row.label} className="border-t border-gray-100 dark:border-gray-700">
                      <th className="px-4 py-3 text-left font-medium text-gray-500">
                        {row.label}
                      </th>
                      {row.values.map((value, i) => (
                        <td key={i} className="px-4 py-3 text-gray-800 dark:text-gray-200 align-top">
                          {value}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              type="button"
              onClick={clearCompare}
              className="mt-4 text-sm text-gray-500 hover:text-red-600 underline"
            >
              Clear comparison
            </button>
          </>
        )}
      </main>
    </div>
  );
}
