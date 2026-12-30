"use client";

import AdminOnly from "../components/AdminOnly";
import GlobalSearch from "../components/GlobalSearch";

export default function AdminSearchPage() {
  return (
    <AdminOnly>
      <main className="p-6 space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Search</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-1">
            Products, orders, customers and pages. Tip: press Ctrl+K (or /) anywhere in admin.
          </p>
        </div>
        <GlobalSearch variant="page" />
      </main>
    </AdminOnly>
  );
}
