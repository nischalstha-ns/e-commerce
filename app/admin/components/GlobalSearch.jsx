"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { collection, getDocs, limit, query } from "firebase/firestore";
import { Search, Package, ShoppingCart, Users, FileText, Loader2, X } from "lucide-react";
import { db } from "@/lib/firestore/firebase";
import { searchAdmin, SEARCH_KIND_LABEL } from "@/lib/admin/search";

const KIND_ICON = { product: Package, order: ShoppingCart, customer: Users, page: FileText };
const SOURCES = [
  ["products", "products"], ["orders", "orders"], ["customers", "users"], ["pages", "pages"],
];

/**
 * Admin global search (Ctrl/Cmd+K or "/"). Firestore has no substring search,
 * so the first open fetches bounded snapshots (300 docs per collection) via
 * real Firestore queries and ranks locally with lib/admin/search.
 */
export default function GlobalSearch({ variant = "header" }) {
  const router = useRouter();
  const [open, setOpen] = useState(variant === "page");
  const [term, setTerm] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);

  const load = useCallback(async () => {
    if (data || loading) return;
    if (!db) { setError("Firestore is not configured"); setData({}); return; }
    setLoading(true);
    const next = {};
    const failures = [];
    await Promise.all(SOURCES.map(async ([key, coll]) => {
      try {
        const snap = await getDocs(query(collection(db, coll), limit(300)));
        next[key] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      } catch (err) {
        next[key] = [];
        failures.push(coll);
      }
    }));
    setData(next);
    setLoading(false);
    if (failures.length) setError(`Could not read: ${failures.join(", ")} (check Firestore rules)`);
  }, [data, loading]);

  useEffect(() => {
    if (variant === "page") load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant]);

  useEffect(() => {
    if (variant !== "header") return undefined;
    const onKey = (e) => {
      const tag = document.activeElement?.tagName;
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(tag) || document.activeElement?.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === "/" && !typing) {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [variant]);

  useEffect(() => {
    if (open) {
      load();
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open, load]);

  const results = useMemo(() => (data ? searchAdmin(term, data) : []), [data, term]);
  useEffect(() => setActive(0), [term]);

  const go = (r) => {
    if (!r) return;
    if (variant === "header") setOpen(false);
    router.push(r.href);
  };

  const onInputKey = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); go(results[active]); }
    else if (e.key === "Escape" && variant === "header") setOpen(false);
  };

  const panel = (
    <div className="w-full max-w-xl mx-auto bg-white dark:bg-gray-800 rounded-xl shadow-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 border-b dark:border-gray-700">
        <Search className="w-5 h-5 text-gray-400 shrink-0" />
        <input
          ref={inputRef}
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={onInputKey}
          placeholder="Search products, orders, customers, pages…"
          aria-label="Admin global search"
          className="flex-1 bg-transparent outline-none text-gray-900 dark:text-white placeholder:text-gray-400"
        />
        {loading && <Loader2 className="w-5 h-5 animate-spin text-gray-400" />}
        {variant === "header" && (
          <button onClick={() => setOpen(false)} aria-label="Close search" className="text-gray-400 hover:text-gray-600">
            <X className="w-5 h-5" />
          </button>
        )}
      </div>
      {error && <p className="px-4 py-2 text-sm text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/20">{error}</p>}
      <div className="max-h-[60vh] overflow-y-auto py-2">
        {term.trim().length < 2 ? (
          <p className="px-4 py-6 text-sm text-gray-500 text-center">
            Type at least 2 characters — product name/SKU, customer name/phone, order id, page title.
            {data && ` Searching ${Object.values(data).reduce((n, v) => n + v.length, 0)} records.`}
          </p>
        ) : results.length === 0 ? (
          <p className="px-4 py-6 text-sm text-gray-500 text-center">{loading ? "Loading records…" : `No matches for “${term}”`}</p>
        ) : (
          results.map((r, i) => {
            const Icon = KIND_ICON[r.kind];
            const showLabel = i === 0 || results[i - 1].kind !== r.kind;
            return (
              <div key={`${r.kind}-${r.id}`}>
                {showLabel && (
                  <p className="px-4 pt-3 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-400">
                    {SEARCH_KIND_LABEL[r.kind]}
                  </p>
                )}
                <button
                  onClick={() => go(r)}
                  onMouseEnter={() => setActive(i)}
                  className={`w-full flex items-center gap-3 px-4 py-2 text-left ${i === active ? "bg-blue-50 dark:bg-blue-900/30" : ""}`}
                >
                  <Icon className="w-5 h-5 text-gray-400 shrink-0" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-gray-900 dark:text-white">{r.title}</span>
                    <span className="block truncate text-sm text-gray-500">{r.subtitle}</span>
                  </span>
                </button>
              </div>
            );
          })
        )}
      </div>
      <p className="px-4 py-2 text-xs text-gray-400 border-t dark:border-gray-700">↑↓ navigate · Enter open · Esc close · Ctrl+K or / anywhere in admin</p>
    </div>
  );

  if (variant === "page") return panel;

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="Open admin search (Ctrl+K)"
        className="hidden md:flex items-center gap-2 px-3 py-2 text-sm text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-[#242424] border border-gray-300 dark:border-[#3a3a3a] rounded-lg hover:bg-gray-100 dark:hover:bg-[#2a2a2a] min-w-52"
      >
        <Search size={16} />
        <span className="flex-1 text-left">Search…</span>
        <kbd className="text-xs border border-gray-300 dark:border-gray-600 rounded px-1">Ctrl K</kbd>
      </button>
      <button
        onClick={() => setOpen(true)}
        aria-label="Open admin search"
        className="md:hidden p-2 text-gray-600 dark:text-gray-300"
      >
        <Search size={18} />
      </button>
      {open && (
        <div className="fixed inset-0 z-[70] bg-black/60 p-3 pt-[8vh]" onClick={() => setOpen(false)}>
          <div onClick={(e) => e.stopPropagation()}>{panel}</div>
        </div>
      )}
    </>
  );
}
