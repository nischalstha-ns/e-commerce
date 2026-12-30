"use client";

import Link from "next/link";
import { Scale, X } from "lucide-react";
import { useCompareStore } from "@/lib/store/compareStore";
import { PLACEHOLDER_IMAGE } from "@/lib/storefront";

/** Floating compare tray: appears once a product is added to compare. */
export default function CompareTray() {
  const items = useCompareStore((s) => s.items);
  const removeItem = useCompareStore((s) => s.removeItem);
  const clearCompare = useCompareStore((s) => s.clearCompare);
  if (!items.length) return null;
  return (
    <div className="fixed bottom-20 md:bottom-4 left-1/2 -translate-x-1/2 z-40 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-xl rounded-2xl px-3 py-2 flex items-center gap-3 max-w-[94vw]">
      <span className="flex items-center gap-1 text-sm font-medium text-gray-700 dark:text-gray-200">
        <Scale className="w-4 h-4" /> Compare ({items.length}/4)
      </span>
      <span className="flex gap-1 overflow-x-auto">
        {items.map((item) => (
          <span key={item.id} className="relative shrink-0" title={item.name}>
            <img
              src={item.imageURL || PLACEHOLDER_IMAGE}
              alt={item.name}
              className="w-10 h-10 object-cover rounded-lg border dark:border-gray-700"
              onError={(e) => { e.currentTarget.src = PLACEHOLDER_IMAGE; }}
            />
            <button
              type="button"
              aria-label={`Remove ${item.name} from compare`}
              onClick={() => removeItem(item.id)}
              className="absolute -top-1.5 -right-1.5 bg-gray-900 text-white rounded-full p-0.5"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
      </span>
      {items.length >= 2 ? (
        <Link
          href="/compare"
          className="shrink-0 bg-blue-600 text-white text-sm font-semibold px-3 py-2 rounded-lg hover:bg-blue-700"
        >
          Compare now
        </Link>
      ) : (
        <span className="shrink-0 text-xs text-gray-500">Add one more</span>
      )}
      <button
        type="button"
        onClick={clearCompare}
        className="shrink-0 text-xs text-gray-500 hover:text-red-600 underline"
      >
        Clear
      </button>
    </div>
  );
}
