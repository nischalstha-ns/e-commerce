"use client";

import { normalizeSizeChart } from "@/lib/shop/discovery";

/** Renders product.sizeChart ({unit, columns, rows, note}) as a table. */
export default function SizeChart({ chart, title = "Size Chart" }) {
  const c = normalizeSizeChart(chart);
  if (!c) return null;
  return (
    <div className="pt-4">
      <h3 className="font-semibold text-gray-900 dark:text-gray-100 mb-2">
        {title} <span className="text-sm font-normal text-gray-500">({c.unit})</span>
      </h3>
      <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-gray-50 dark:bg-gray-800 text-left">
              {c.columns.map((col) => (
                <th key={col} className="px-3 py-2 font-semibold text-gray-900 dark:text-gray-100">
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {c.rows.map((row, i) => (
              <tr key={i} className="border-t border-gray-100 dark:border-gray-700">
                {row.map((cell, j) => (
                  <td
                    key={j}
                    className={`px-3 py-2 ${j === 0 ? "font-medium text-gray-900 dark:text-gray-100" : "text-gray-600 dark:text-gray-300"}`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {c.note && <p className="text-xs text-gray-500 mt-2">{c.note}</p>}
    </div>
  );
}
