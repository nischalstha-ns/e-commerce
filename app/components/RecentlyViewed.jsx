"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRecentlyViewedStore } from "@/lib/store/recentlyViewedStore";
import { PLACEHOLDER_IMAGE, effectivePrice, formatRs } from "@/lib/storefront";

/** Recently viewed strip (localStorage). Excludes `excludeId` (current product). */
export default function RecentlyViewed({ excludeId = null, title = "Recently Viewed" }) {
  const items = useRecentlyViewedStore((s) => s.items);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const visible = (items || []).filter((i) => i.id !== excludeId).slice(0, 8);
  if (!mounted || !visible.length) return null;
  return (
    <section className="mt-14" aria-label={title}>
      <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-5">{title}</h2>
      <div className="flex gap-4 overflow-x-auto pb-2">
        {visible.map((item) => (
          <Link
            key={item.id}
            href={`/product/${item.id}`}
            className="shrink-0 w-40 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-3 hover:shadow-md transition-shadow"
          >
            <img
              src={item.imageURL || PLACEHOLDER_IMAGE}
              alt={item.name}
              loading="lazy"
              className="w-full h-28 object-contain rounded-lg bg-[#F7F8FA] dark:bg-gray-700"
              onError={(e) => { e.currentTarget.src = PLACEHOLDER_IMAGE; }}
            />
            <p className="mt-2 text-sm font-medium text-gray-900 dark:text-gray-100 line-clamp-2">
              {item.name}
            </p>
            <p className="text-sm font-bold text-gray-900 dark:text-gray-100">
              {formatRs(effectivePrice(item))}
            </p>
            {Number(item.stock) <= 0 && (
              <p className="text-xs text-red-600 font-medium">Out of stock</p>
            )}
          </Link>
        ))}
      </div>
    </section>
  );
}
