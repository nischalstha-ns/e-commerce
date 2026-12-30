"use client";

import Link from "next/link";
import Header from "./Header.jsx";

/** Shared shell for storefront info pages (about/help/returns/...). */
export default function StorefrontInfoPage({ title, intro, children }) {
  return (
    <div className="min-h-screen bg-white dark:bg-gray-900">
      <Header />
      <main className="container mx-auto px-4 py-10 max-w-3xl">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 mb-3">{title}</h1>
        {intro && <p className="text-gray-600 dark:text-gray-400 mb-8 leading-relaxed">{intro}</p>}
        <div className="space-y-8 text-gray-700 dark:text-gray-300 leading-relaxed">
          {children}
        </div>
        <nav
          aria-label="Help pages"
          className="mt-12 pt-6 border-t border-gray-200 dark:border-gray-700 flex flex-wrap gap-x-5 gap-y-2 text-sm"
        >
          {[
            ["/help", "Help Center"],
            ["/shipping", "Shipping"],
            ["/returns", "Returns & Exchange"],
            ["/track-order", "Track Order"],
            ["/contact", "Contact"],
            ["/about", "About Us"],
          ].map(([href, label]) => (
            <Link key={href} href={href} className="text-blue-600 dark:text-blue-400 hover:underline">
              {label}
            </Link>
          ))}
        </nav>
      </main>
    </div>
  );
}

export function InfoSection({ title, children }) {
  return (
    <section>
      <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-2">{title}</h2>
      <div className="space-y-2">{children}</div>
    </section>
  );
}
