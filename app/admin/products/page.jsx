"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { collection, onSnapshot, query, orderBy } from "firebase/firestore";
import {
  Package, Plus, Search, Edit, Trash2, Copy, Archive, Download, Upload,
  LayoutGrid, Table2, FileSpreadsheet, ImagePlus, ChevronLeft, ChevronRight, Eye, X,
} from "lucide-react";
import toast from "react-hot-toast";
import { db } from "@/lib/firestore/firebase";
import { useCategories } from "@/lib/firestore/categories/read";
import { useBrands } from "@/lib/firestore/brands/read";
import {
  updateProduct, deleteProduct, duplicateProduct,
  updateManyProducts, deleteManyProducts,
} from "@/lib/firestore/products/write";
import { useAuth } from "@/contexts/AuthContext";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import ProductForm from "./components/ProductForm";
import { CsvImportModal, BulkGridModal, BulkImagesModal, CSV_TEMPLATE_HEADERS } from "./components/BulkTools";
import { fmtRs, downloadText, toCsv, inputCls } from "./components/shared";
import { mergePrivateProductData } from "@/lib/shop/productPrivacy";

const PAGE_SIZES = [12, 24, 48, 96];

function InlineNumber({ value, onSave, prefix }) {
  const [draft, setDraft] = useState(null);
  const commit = async () => {
    if (draft === null) return;
    const n = Number(draft);
    setDraft(null);
    if (!Number.isFinite(n) || n === Number(value)) return;
    try {
      await onSave(n);
      toast.success("Saved");
    } catch (err) {
      toast.error(err.message || "Save failed");
    }
  };
  return (
    <span className="inline-flex items-center gap-1">
      {prefix}
      <input
        type="number"
        min="0"
        step="any"
        aria-label="Inline edit"
        className="w-24 px-2 py-1 rounded border border-transparent hover:border-gray-300 focus:border-blue-500 bg-transparent text-gray-900 dark:text-white"
        value={draft ?? value ?? 0}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setDraft(null);
        }}
      />
    </span>
  );
}

export default function ProductsPage() {
  const { user, userRole } = useAuth();
  const searchParams = useSearchParams();
  const { data: categories = [] } = useCategories();
  const { data: brands = [] } = useBrands();
  // Direct subscription with NO limit — the shared useProducts() hook caps at
  // 100, which hid products 101+ from admin. Search/pagination are client-side
  // over the full catalogue.
  const [products, setProducts] = useState(null);
  const [privateById, setPrivateById] = useState({});
  const [migrating, setMigrating] = useState(false);
  const [search, setSearch] = useState(searchParams.get("search") || "");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [stockFilter, setStockFilter] = useState(searchParams.get("stock") || "all");
  const [sort, setSort] = useState("newest");
  const [view, setView] = useState("table");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(24);
  const [selected, setSelected] = useState(new Set());
  const [editing, setEditing] = useState(undefined); // undefined=closed, null=new, product=edit
  const [detail, setDetail] = useState(null);
  const [tool, setTool] = useState(null); // csv | grid | images
  const [bulkBusy, setBulkBusy] = useState(false);

  useEffect(() => {
    if (!db) {
      setProducts([]);
      return undefined;
    }
    const q = query(collection(db, "products"), orderBy("timestampCreate", "desc"));
    return onSnapshot(
      q,
      (snap) => setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => {
        // Products without timestampCreate / index issues: fall back unordered.
        onSnapshot(collection(db, "products"), (snap) =>
          setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
        );
      }
    );
  }, []);

  // costPrice/supplier live in staff-only productPrivate docs; merge
  // them back for admin margin/supplier views (never on storefront).
  useEffect(() => {
    if (!db) return undefined;
    return onSnapshot(
      collection(db, "productPrivate"),
      (snap) => setPrivateById(Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]))),
      () => setPrivateById({})
    );
  }, []);

  const mergedProducts = useMemo(
    () => (products || []).map((p) => mergePrivateProductData(p, privateById[p.id])),
    [products, privateById]
  );
  const legacyPrivateCount = useMemo(
    () => (products || []).filter((p) =>
      (p.costPrice !== undefined && p.costPrice !== null && p.costPrice !== "") ||
      (p.supplier !== undefined && p.supplier !== null && p.supplier !== "")).length,
    [products]
  );

  const runPrivateMigration = async () => {
    if (!confirm(`Move cost price / supplier of ${legacyPrivateCount} product(s) into staff-only storage and remove them from the public product data?`)) return;
    setMigrating(true);
    try {
      const token = user ? await user.getIdToken().catch(() => null) : null;
      const res = await fetch("/api/products/migrate-private", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: "{}",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Migration failed (${res.status})`);
      toast.success(`Migrated ${data.migrated} product(s); ${data.remaining} still legacy`);
    } catch (err) {
      toast.error(err.message || "Migration failed");
    } finally {
      setMigrating(false);
    }
  };

  useEffect(() => setPage(1), [search, statusFilter, categoryFilter, stockFilter, sort, pageSize]);

  const filtered = useMemo(() => {
    let list = mergedProducts;
    if (statusFilter !== "all") list = list.filter((p) => (p.status || "active") === statusFilter);
    if (categoryFilter !== "all") list = list.filter((p) => p.categoryId === categoryFilter);
    if (stockFilter === "low") list = list.filter((p) => Number(p.stock) > 0 && Number(p.stock) <= 5);
    if (stockFilter === "out") list = list.filter((p) => Number(p.stock) <= 0);
    if (search.trim()) {
      const term = search.trim().toLowerCase();
      list = list.filter((p) =>
        [p.name, p.nameNe, p.sku, p.categoryName, p.brandName, p.supplier, ...(p.tags || []),
         ...(p.variants || []).map((v) => v.sku)]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(term))
      );
    }
    const sorted = [...list];
    if (sort === "price-asc") sorted.sort((a, b) => (a.price || 0) - (b.price || 0));
    else if (sort === "price-desc") sorted.sort((a, b) => (b.price || 0) - (a.price || 0));
    else if (sort === "stock-asc") sorted.sort((a, b) => (a.stock || 0) - (b.stock || 0));
    else if (sort === "name") sorted.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    return sorted;
  }, [mergedProducts, search, statusFilter, categoryFilter, stockFilter, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageItems = filtered.slice((page - 1) * pageSize, page * pageSize);
  const existingSkus = useMemo(
    () => (products || []).map((p) => ({ id: p.id, sku: p.sku })),
    [products]
  );

  const toggleSelect = (id) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const selectPage = () =>
    setSelected((s) => {
      const next = new Set(s);
      pageItems.forEach((p) => next.add(p.id));
      return next;
    });

  const bulk = async (action) => {
    const ids = [...selected];
    if (!ids.length) return;
    if (action === "delete" && !confirm(`Delete ${ids.length} selected products? This cannot be undone.`)) return;
    setBulkBusy(true);
    try {
      if (action === "delete") await deleteManyProducts(ids);
      else await updateManyProducts(ids, { status: action });
      toast.success(
        action === "delete" ? `${ids.length} products deleted` : `${ids.length} products set to ${action}`
      );
      setSelected(new Set());
    } catch (err) {
      toast.error(err.message || "Bulk action failed");
    } finally {
      setBulkBusy(false);
    }
  };

  const handleDelete = async (p) => {
    if (!confirm(`Delete "${p.name}"?`)) return;
    try {
      await deleteProduct({ id: p.id });
      toast.success("Product deleted");
    } catch (err) {
      toast.error(err.message || "Delete failed");
    }
  };
  const handleDuplicate = async (p) => {
    try {
      const copy = await duplicateProduct(p);
      toast.success(`Duplicated as draft (${copy.sku})`);
    } catch (err) {
      toast.error(err.message || "Duplicate failed");
    }
  };

  const exportCsv = () => {
    const rows = [
      CSV_TEMPLATE_HEADERS,
      ...filtered.map((p) => [
        p.name, p.sku, p.price, p.salePrice || "", p.stock,
        p.categoryName || categories.find((c) => c.id === p.categoryId)?.name || "",
        p.brandName || brands.find((b) => b.id === p.brandId)?.name || "",
        (p.sizes || []).join("|"), (p.colors || []).join("|"), (p.tags || []).join("|"),
        (p.imageURLs || []).join("|"), p.costPrice || "", p.supplier || "",
        p.status || "active", p.description || "",
      ]),
    ];
    downloadText(`products-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows));
  };

  if (products === null) return <LoadingSpinner size="lg" label="Loading products…" />;

  const statusBadge = (p) => {
    const s = p.status || "active";
    const cls =
      s === "active" ? "bg-green-100 text-green-800" :
      s === "draft" ? "bg-yellow-100 text-yellow-800" : "bg-gray-200 text-gray-700";
    return <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${cls}`}>{s}</span>;
  };
  const stockBadge = (p) =>
    Number(p.stock) <= 0 ? <span className="text-red-600 font-medium">Out</span>
    : Number(p.stock) <= 5 ? <span className="text-amber-600 font-medium">Low</span>
    : <span className="text-green-600">In stock</span>;

  const rowActions = (p) => (
    <div className="flex items-center gap-1">
      <button title="View" aria-label="View" onClick={() => setDetail(p)} className="p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"><Eye className="w-4 h-4" /></button>
      <button title="Edit" aria-label="Edit" onClick={() => setEditing(p)} className="p-2 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg"><Edit className="w-4 h-4" /></button>
      <button title="Duplicate" aria-label="Duplicate" onClick={() => handleDuplicate(p)} className="p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"><Copy className="w-4 h-4" /></button>
      <button title="Archive" aria-label="Archive" onClick={() => updateProduct({ id: p.id, data: { status: "archived" } }).then(() => toast.success("Archived")).catch((e) => toast.error(e.message))} className="p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"><Archive className="w-4 h-4" /></button>
      {userRole === "admin" && (
        <button title="Delete" aria-label="Delete" onClick={() => handleDelete(p)} className="p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"><Trash2 className="w-4 h-4" /></button>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold text-gray-900 dark:text-white">Products</h2>
          <p className="text-gray-600 dark:text-gray-400 mt-1">
            {filtered.length} of {products.length} products
            {products.filter((p) => Number(p.stock) <= 5 && (p.status || "active") === "active").length > 0 &&
              ` · ${products.filter((p) => Number(p.stock) <= 5 && (p.status || "active") === "active").length} low/out of stock`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setTool("grid")} className="flex items-center gap-2 px-3 py-2.5 bg-purple-600 text-white rounded-lg font-medium hover:bg-purple-700">
            <FileSpreadsheet className="w-4 h-4" /> Bulk add
          </button>
          <button onClick={() => setTool("csv")} className="flex items-center gap-2 px-3 py-2.5 bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 rounded-lg font-medium">
            <Upload className="w-4 h-4" /> Import CSV
          </button>
          <button onClick={() => setTool("images")} className="flex items-center gap-2 px-3 py-2.5 bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 rounded-lg font-medium">
            <ImagePlus className="w-4 h-4" /> Photos by SKU
          </button>
          <button onClick={exportCsv} className="flex items-center gap-2 px-3 py-2.5 bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 rounded-lg font-medium">
            <Download className="w-4 h-4" /> Export
          </button>
          <button onClick={() => setEditing(null)} className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700">
            <Plus className="w-5 h-5" /> Add product
          </button>
        </div>
      </div>

      {legacyPrivateCount > 0 && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 px-4 py-3 flex flex-wrap items-center gap-3">
          <p className="text-sm text-amber-900 dark:text-amber-100 flex-1 min-w-64">
            {legacyPrivateCount} product(s) still store cost price / supplier in the public
            product data. Move them to staff-only storage so customers cannot see your margin.
          </p>
          <button onClick={runPrivateMigration} disabled={migrating}
            className="px-3 py-2 bg-amber-600 text-white rounded-lg text-sm font-medium disabled:opacity-50">
            {migrating ? "Migrating…" : "Move to staff-only storage"}
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-56">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
          <input
            className={`${inputCls} !pl-10 !py-2.5 bg-white dark:bg-gray-800`}
            placeholder="Search name, SKU, category, supplier, tag…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className={`${inputCls} !w-auto !py-2.5 bg-white dark:bg-gray-800`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">All status</option><option value="active">Active</option>
          <option value="draft">Draft</option><option value="archived">Archived</option>
        </select>
        <select className={`${inputCls} !w-auto !py-2.5 bg-white dark:bg-gray-800`} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
          <option value="all">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select className={`${inputCls} !w-auto !py-2.5 bg-white dark:bg-gray-800`} value={stockFilter} onChange={(e) => setStockFilter(e.target.value)}>
          <option value="all">All stock</option><option value="low">Low stock (≤5)</option><option value="out">Out of stock</option>
        </select>
        <select className={`${inputCls} !w-auto !py-2.5 bg-white dark:bg-gray-800`} value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="newest">Newest first</option><option value="name">Name A–Z</option>
          <option value="price-asc">Price low→high</option><option value="price-desc">Price high→low</option>
          <option value="stock-asc">Stock low→high</option>
        </select>
        <div className="flex rounded-lg border dark:border-gray-600 overflow-hidden">
          <button aria-label="Table view" onClick={() => setView("table")} className={`p-2.5 ${view === "table" ? "bg-blue-600 text-white" : "bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300"}`}><Table2 className="w-5 h-5" /></button>
          <button aria-label="Grid view" onClick={() => setView("grid")} className={`p-2.5 ${view === "grid" ? "bg-blue-600 text-white" : "bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300"}`}><LayoutGrid className="w-5 h-5" /></button>
        </div>
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 px-4 py-3">
          <span className="font-medium text-blue-900 dark:text-blue-100">{selected.size} selected</span>
          {["active", "draft", "archived"].map((s) => (
            <button key={s} disabled={bulkBusy} onClick={() => bulk(s)} className="px-3 py-1.5 bg-white dark:bg-gray-700 rounded-lg text-sm font-medium capitalize disabled:opacity-50">
              Set {s}
            </button>
          ))}
          {userRole === "admin" && (
            <button disabled={bulkBusy} onClick={() => bulk("delete")} className="px-3 py-1.5 bg-red-600 text-white rounded-lg text-sm font-medium disabled:opacity-50">Delete</button>
          )}
          <button onClick={() => setSelected(new Set())} className="px-3 py-1.5 text-sm font-medium text-gray-600 dark:text-gray-300">Clear</button>
        </div>
      )}

      {pageItems.length === 0 ? (
        <div className="text-center py-16 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
          <Package className="mx-auto h-12 w-12 text-gray-400" />
          <h3 className="mt-4 text-xl font-semibold text-gray-900 dark:text-white">No products found</h3>
          <p className="mt-2 text-gray-500">Add one, bulk-add a grid, or import a CSV.</p>
        </div>
      ) : view === "table" ? (
        <div className="overflow-x-auto bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-700/60 text-left">
              <tr>
                <th className="px-3 py-3 w-10">
                  <input type="checkbox" aria-label="Select page"
                    checked={pageItems.every((p) => selected.has(p.id))}
                    onChange={(e) => (e.target.checked ? selectPage() : setSelected(new Set()))} />
                </th>
                <th className="px-3 py-3">Product</th><th className="px-3 py-3">SKU</th>
                <th className="px-3 py-3">Category</th><th className="px-3 py-3">Price (edit)</th>
                <th className="px-3 py-3">Stock (edit)</th><th className="px-3 py-3">Variants</th>
                <th className="px-3 py-3">Margin</th><th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map((p) => (
                <tr key={p.id} className="border-t dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/40">
                  <td className="px-3 py-2">
                    <input type="checkbox" aria-label={`Select ${p.name}`} checked={selected.has(p.id)} onChange={() => toggleSelect(p.id)} />
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-3 min-w-52">
                      {p.imageURLs?.[0] || p.imageURL ? (
                        <img src={p.imageURLs?.[0] || p.imageURL} alt="" className="w-11 h-11 rounded-lg object-cover" loading="lazy" />
                      ) : (
                        <span className="w-11 h-11 rounded-lg bg-gray-100 dark:bg-gray-700 flex items-center justify-center"><Package className="w-5 h-5 text-gray-400" /></span>
                      )}
                      <div>
                        <p className="font-medium text-gray-900 dark:text-white line-clamp-1">{p.name}</p>
                        <p className="text-xs text-gray-500">{[p.sizes?.join("/"), p.colors?.join("/")].filter(Boolean).join(" · ") || p.supplier || ""}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-gray-600 dark:text-gray-300">{p.sku || "—"}</td>
                  <td className="px-3 py-2 text-gray-600 dark:text-gray-300">{p.categoryName || categories.find((c) => c.id === p.categoryId)?.name || "—"}</td>
                  <td className="px-3 py-2">
                    <InlineNumber value={p.price} prefix="Rs." onSave={(n) => updateProduct({ id: p.id, data: { price: n } })} />
                    {p.salePrice > 0 && <div className="text-xs text-green-600">Sale {fmtRs(p.salePrice)}</div>}
                  </td>
                  <td className="px-3 py-2">
                    <InlineNumber value={p.stock || 0} onSave={(n) => updateProduct({ id: p.id, data: { stock: n } })} />
                    <div className="text-xs">{stockBadge(p)}</div>
                  </td>
                  <td className="px-3 py-2 text-gray-600 dark:text-gray-300">{p.variants?.length || 0}</td>
                  <td className="px-3 py-2 text-gray-600 dark:text-gray-300">
                    {p.costPrice ? fmtRs((p.salePrice > 0 ? p.salePrice : p.price) - p.costPrice) : "—"}
                  </td>
                  <td className="px-3 py-2">{statusBadge(p)}</td>
                  <td className="px-3 py-2">{rowActions(p)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {pageItems.map((p) => (
            <div key={p.id} className="bg-white dark:bg-gray-800 rounded-xl shadow overflow-hidden border border-gray-200 dark:border-gray-700">
              <div className="relative">
                {p.imageURLs?.[0] || p.imageURL ? (
                  <img src={p.imageURLs?.[0] || p.imageURL} alt={p.name} className="w-full h-44 object-cover" loading="lazy" />
                ) : (
                  <div className="w-full h-44 bg-gray-100 dark:bg-gray-700 flex items-center justify-center"><Package className="w-10 h-10 text-gray-400" /></div>
                )}
                <label className="absolute top-2 left-2 bg-white/90 rounded p-1">
                  <input type="checkbox" aria-label={`Select ${p.name}`} checked={selected.has(p.id)} onChange={() => toggleSelect(p.id)} />
                </label>
                <span className="absolute top-2 right-2">{statusBadge(p)}</span>
              </div>
              <div className="p-4">
                <p className="text-xs text-gray-500">{p.sku} · {p.categoryName || ""}</p>
                <h3 className="font-semibold text-gray-900 dark:text-white line-clamp-2">{p.name}</h3>
                <div className="flex justify-between mt-2">
                  <span className="font-bold text-blue-600">{fmtRs(p.salePrice > 0 ? p.salePrice : p.price)}</span>
                  <span className="text-sm text-gray-600 dark:text-gray-300">Stock {p.stock || 0} · {stockBadge(p)}</span>
                </div>
              </div>
              <div className="px-3 py-2 bg-gray-50 dark:bg-gray-700/40 border-t dark:border-gray-700 flex justify-end">{rowActions(p)}</div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="text-sm text-gray-600 dark:text-gray-300 flex items-center gap-2">
          Per page
          <select className={`${inputCls} !w-auto !py-1.5`} value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
            {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <div className="flex items-center gap-2">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="p-2 bg-white dark:bg-gray-800 border dark:border-gray-600 rounded-lg disabled:opacity-40" aria-label="Previous page"><ChevronLeft className="w-5 h-5" /></button>
          <span className="text-sm text-gray-700 dark:text-gray-200">Page {page} of {pageCount}</span>
          <button disabled={page >= pageCount} onClick={() => setPage(page + 1)} className="p-2 bg-white dark:bg-gray-800 border dark:border-gray-600 rounded-lg disabled:opacity-40" aria-label="Next page"><ChevronRight className="w-5 h-5" /></button>
        </div>
      </div>

      {editing !== undefined && (
        <ProductForm
          product={editing}
          categories={categories}
          brands={brands}
          existingSkus={existingSkus}
          onClose={() => setEditing(undefined)}
        />
      )}
      {tool === "csv" && <CsvImportModal categories={categories} brands={brands} existingSkus={existingSkus} onClose={() => setTool(null)} />}
      {tool === "grid" && <BulkGridModal categories={categories} onClose={() => setTool(null)} />}
      {tool === "images" && <BulkImagesModal products={products} onClose={() => setTool(null)} />}

      {detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2" onClick={() => setDetail(null)}>
          <div className="w-full max-w-2xl bg-white dark:bg-gray-800 rounded-xl shadow-2xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b dark:border-gray-700">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{detail.name}</h3>
              <button onClick={() => setDetail(null)} aria-label="Close" className="text-gray-400"><X className="w-6 h-6" /></button>
            </div>
            <div className="p-5 space-y-4">
              {(detail.imageURLs?.length > 0) && (
                <div className="flex gap-2 overflow-x-auto">
                  {detail.imageURLs.map((u, i) => <img key={i} src={u} alt="" className="w-28 h-28 object-cover rounded-lg shrink-0" />)}
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
                {[
                  ["SKU", detail.sku], ["Price", fmtRs(detail.price)],
                  ["Sale price", detail.salePrice ? fmtRs(detail.salePrice) : "—"],
                  ["Cost", detail.costPrice ? fmtRs(detail.costPrice) : "—"],
                  ["Supplier", detail.supplier || "—"], ["Stock", detail.stock || 0],
                  ["Category", detail.categoryName || "—"], ["Brand", detail.brandName || "—"],
                  ["Status", detail.status || "active"],
                  ["Sizes", (detail.sizes || []).join(", ") || "—"],
                  ["Colors", (detail.colors || []).join(", ") || "—"],
                  ["Tags", (detail.tags || []).join(", ") || "—"],
                ].map(([k, v]) => (
                  <div key={k}><p className="text-gray-500">{k}</p><p className="font-medium text-gray-900 dark:text-white">{v}</p></div>
                ))}
              </div>
              {detail.description && <p className="text-sm text-gray-700 dark:text-gray-300">{detail.description}</p>}
              {detail.variants?.length > 0 && (
                <div className="overflow-x-auto border dark:border-gray-700 rounded-lg">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 dark:bg-gray-700 text-left"><tr>
                      <th className="px-3 py-2">Size</th><th className="px-3 py-2">Color</th>
                      <th className="px-3 py-2">SKU</th><th className="px-3 py-2">Stock</th><th className="px-3 py-2">Price</th>
                    </tr></thead>
                    <tbody>
                      {detail.variants.map((v, i) => (
                        <tr key={i} className="border-t dark:border-gray-700">
                          <td className="px-3 py-1.5">{v.size || "—"}</td><td className="px-3 py-1.5">{v.color || "—"}</td>
                          <td className="px-3 py-1.5">{v.sku}</td><td className="px-3 py-1.5">{v.stock}</td>
                          <td className="px-3 py-1.5">{fmtRs(v.price)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button onClick={() => handleDuplicate(detail)} className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium">Duplicate</button>
                <button onClick={() => { setEditing(detail); setDetail(null); }} className="px-4 py-2 bg-blue-600 text-white rounded-lg font-medium">Edit</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
