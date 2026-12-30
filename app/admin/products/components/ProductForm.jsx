"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { X, Plus, Upload, Trash2, ChevronLeft, ChevronRight, Star, Wand2, Save } from "lucide-react";
import toast from "react-hot-toast";
import { collection, addDoc, serverTimestamp } from "firebase/firestore";
import { auth, db } from "@/lib/firestore/firebase";
import {
  normalizePublishAt, parseSizeChart, sizeChartToText,
} from "@/lib/shop/discovery";
import {
  createNewProduct,
  updateProduct,
  generateSkuBase,
  variantSku,
} from "@/lib/firestore/products/write";
import { inputCls, labelCls, fmtRs } from "./shared";
import AiDescriptionButton from "../../components/AiDescriptionButton";

const PRESET_SIZES = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "Free Size", "28", "30", "32", "34", "36", "38", "40"];
const PRESET_COLORS = ["Red", "Blue", "Green", "Yellow", "Black", "White", "Gray", "Pink", "Purple", "Orange", "Brown", "Navy", "Beige", "Maroon", "Cream"];
const DRAFT_KEY = "admin-product-draft-v1";
const LAST_KEY = "admin-product-last-v1";

const emptyForm = (last = {}) => ({
  name: "", nameNe: "", sku: "", price: "", salePrice: "", costPrice: "",
  supplier: last.supplier || "", stock: "", categoryId: last.categoryId || "",
  brandId: last.brandId || "", description: "", tags: "", status: "active",
  featured: false, sizes: [], colors: [],
  publishAt: "", sizeChartText: "", sizeChartUnit: "in", sizeChartNote: "",
});

function fromProduct(p) {
  return {
    name: p.name || "", nameNe: p.nameNe || "", sku: p.sku || "",
    price: p.price ?? "", salePrice: p.salePrice ?? "", costPrice: p.costPrice ?? "",
    supplier: p.supplier || "", stock: p.stock ?? "",
    categoryId: p.categoryId || "", brandId: p.brandId || "",
    description: p.description || "", tags: (p.tags || []).join(", "),
    status: p.status || "active", featured: Boolean(p.featured),
    sizes: p.sizes || [], colors: p.colors || [],
    publishAt: p.publishAt
      ? new Date(typeof p.publishAt === "object" && p.publishAt.seconds
          ? p.publishAt.seconds * 1000 : p.publishAt).toISOString().slice(0, 16)
      : "",
    sizeChartText: sizeChartToText(p.sizeChart),
    sizeChartUnit: p.sizeChart?.unit || "in",
    sizeChartNote: p.sizeChart?.note || "",
  };
}

/**
 * Rich live product form: multi-image upload/URL with reorder + main image,
 * size/color pickers, variant matrix (per-variant stock/price/SKU),
 * auto-SKU with uniqueness hint, cost/supplier/margin, draft autosave
 * (new products), save & add another (remembers category/brand/supplier).
 */
export default function ProductForm({ product, categories = [], brands = [], existingSkus = [], onClose, onSaved }) {
  const isEdit = Boolean(product?.id);
  const [form, setForm] = useState(() => {
    if (product) return fromProduct(product);
    try {
      return emptyForm(JSON.parse(localStorage.getItem(LAST_KEY) || "{}"));
    } catch {
      return emptyForm();
    }
  });
  const [images, setImages] = useState(() =>
    (product?.imageURLs?.length ? product.imageURLs : product?.imageURL ? [product.imageURL] : [])
      .map((url) => ({ url }))
  );
  const [imageUrl, setImageUrl] = useState("");
  const [variants, setVariants] = useState(() => product?.variants || []);
  const [customSize, setCustomSize] = useState("");
  const [customColor, setCustomColor] = useState("");
  const [quickCat, setQuickCat] = useState("");
  const [quickBrand, setQuickBrand] = useState("");
  const [bulkStock, setBulkStock] = useState("");
  const [bulkPrice, setBulkPrice] = useState("");
  const [saving, setSaving] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);
  const fileRef = useRef(null);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const categoryName = categories.find((c) => c.id === form.categoryId)?.name || product?.categoryName || "";
  const brandName = brands.find((b) => b.id === form.brandId)?.name || product?.brandName || "";
  const autoSku = useMemo(
    () => (form.name ? generateSkuBase(form.name, categoryName) : ""),
    [form.name, categoryName]
  );
  const effectiveSku = (form.sku || autoSku).toUpperCase();
  const skuTaken = useMemo(() => {
    if (!effectiveSku) return false;
    return existingSkus.some(
      (s) => s.sku?.toUpperCase() === effectiveSku && s.id !== product?.id
    );
  }, [existingSkus, effectiveSku, product]);

  const margin = useMemo(() => {
    const price = Number(form.salePrice) > 0 ? Number(form.salePrice) : Number(form.price);
    const cost = Number(form.costPrice);
    if (!price || !cost) return null;
    return { amount: price - cost, pct: ((price - cost) / price) * 100 };
  }, [form.price, form.salePrice, form.costPrice]);

  const variantStockTotal = variants.reduce((s, v) => s + (Number(v.stock) || 0), 0);

  // Draft autosave (new product only) + restore banner.
  useEffect(() => {
    if (isEdit) return;
    try {
      const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
      if (draft?.form?.name) {
        setForm({ ...emptyForm(), ...draft.form });
        setImages(draft.images || []);
        setVariants(draft.variants || []);
        setDraftRestored(true);
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (isEdit) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({ form, images: images.filter((i) => i.url), variants, savedAt: Date.now() })
        );
      } catch {}
    }, 600);
    return () => clearTimeout(t);
  }, [form, images, variants, isEdit]);

  const toggleList = (key, value) =>
    setForm((f) => ({
      ...f,
      [key]: f[key].includes(value) ? f[key].filter((x) => x !== value) : [...f[key], value],
    }));

  // Rebuild variant matrix from sizes x colors, preserving entered values.
  const buildMatrix = () => {
    const sizes = form.sizes.length ? form.sizes : [""];
    const colors = form.colors.length ? form.colors : [""];
    if (!form.sizes.length && !form.colors.length) {
      toast.error("Pick at least one size or color first");
      return;
    }
    const prev = new Map(variants.map((v) => [`${v.size}|${v.color}`, v]));
    const next = [];
    for (const size of sizes)
      for (const color of colors) {
        const old = prev.get(`${size}|${color}`);
        next.push(
          old || {
            size, color,
            sku: variantSku(effectiveSku || "NFS-ITEM", size, color),
            stock: "", price: form.price || "",
          }
        );
      }
    setVariants(next);
  };

  const setVariant = (i, k, v) =>
    setVariants((list) => list.map((row, idx) => (idx === i ? { ...row, [k]: v } : row)));

  const addFiles = (files) => {
    const imgs = [...files].filter((f) => f.type.startsWith("image/"));
    if (!imgs.length) return toast.error("Choose image files");
    setImages((list) => [
      ...list,
      ...imgs.map((file) => ({ file, url: URL.createObjectURL(file), pending: true })),
    ]);
  };

  const moveImage = (i, dir) =>
    setImages((list) => {
      const next = [...list];
      const j = i + dir;
      if (j < 0 || j >= next.length) return list;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const quickAdd = async (kind, name, clear) => {
    if (!name.trim()) return;
    try {
      const ref = await addDoc(collection(db, kind), {
        name: name.trim(),
        imageURL: null,
        timestampCreate: serverTimestamp(),
        timestampUpdate: serverTimestamp(),
      });
      toast.success(`${kind === "categories" ? "Category" : "Brand"} added`);
      set(kind === "categories" ? "categoryId" : "brandId", ref.id);
      clear("");
    } catch (err) {
      toast.error(err.message || "Could not add (admin permission needed)");
    }
  };

  const save = async (addAnother) => {
    if (!form.name.trim()) return toast.error("Product name is required");
    if (!(Number(form.price) > 0)) return toast.error("Valid price is required");
    if (Number(form.salePrice) > 0 && Number(form.salePrice) >= Number(form.price))
      return toast.error("Sale price must be lower than price");
    if (skuTaken) return toast.error(`SKU ${effectiveSku} is already used — change it or clear for auto-SKU`);
    let publishAt = null;
    let sizeChart = null;
    try {
      publishAt = normalizePublishAt(form.publishAt);
      sizeChart = parseSizeChart(form.sizeChartText, form.sizeChartUnit, form.sizeChartNote);
    } catch (err) {
      return toast.error(err.message);
    }
    setSaving(true);
    try {
      const { publishAt: _p, sizeChartText: _t, sizeChartUnit: _u, sizeChartNote: _n, ...restForm } = form;
      const data = {
        ...restForm,
        publishAt,
        sizeChart,
        sku: form.sku.trim(),
        categoryName, brandName,
        tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean),
        variants: variants.map((v) => ({
          size: v.size, color: v.color, sku: v.sku,
          stock: Number(v.stock) || 0,
          price: Number(v.price) > 0 ? Number(v.price) : Number(form.price),
        })),
        imageURLs: images.filter((i) => !i.pending).map((i) => i.url),
      };
      const files = images.filter((i) => i.pending).map((i) => i.file);
      const result = isEdit
        ? await updateProduct({ id: product.id, data: { ...data, sku: effectiveSku }, newImages: files })
        : await createNewProduct({ data, images: files });
      toast.success(isEdit ? "Product updated" : `Product added (${result.sku || effectiveSku})`);
      // Back-in-stock: notify waiting customers when stock returns.
      const newStock = variants.length ? variantStockTotal : Number(form.stock) || 0;
      if (isEdit && Number(product.stock) <= 0 && newStock > 0) {
        try {
          const token = auth?.currentUser ? await auth.currentUser.getIdToken() : null;
          const res = await fetch("/api/stock-alerts/trigger", {
            method: "POST",
            headers: { "Content-Type": "application/json",
              ...(token ? { Authorization: `Bearer ${token}` } : {}) },
            body: JSON.stringify({ productId: product.id }),
          });
          const out = await res.json().catch(() => ({}));
          if (res.ok && (out.notified || out.queued))
            toast.success(`Back-in-stock alerts: notified ${out.notified}, queued ${out.queued}`);
        } catch { /* alerts stay pending; admin can trigger from Campaigns */ }
      }
      try {
        localStorage.setItem(LAST_KEY, JSON.stringify({
          categoryId: form.categoryId, brandId: form.brandId, supplier: form.supplier,
        }));
        localStorage.removeItem(DRAFT_KEY);
      } catch {}
      onSaved?.(result);
      if (addAnother && !isEdit) {
        setForm(emptyForm({ categoryId: form.categoryId, brandId: form.brandId, supplier: form.supplier }));
        setImages([]);
        setVariants([]);
        setDraftRestored(false);
      } else {
        onClose();
      }
    } catch (err) {
      toast.error(err.message || "Failed to save product");
    } finally {
      setSaving(false);
    }
  };

  const chip = (active) =>
    `px-3 py-1.5 rounded-full text-sm border transition-colors ${active
      ? "bg-blue-600 text-white border-blue-600"
      : "bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:border-blue-400"}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2" onClick={onClose}>
      <div
        className="relative w-full max-w-4xl bg-white dark:bg-gray-800 rounded-xl shadow-2xl max-h-[94vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between p-4 border-b dark:border-gray-700 bg-white dark:bg-gray-800">
          <h3 className="text-xl font-semibold text-gray-900 dark:text-white">
            {isEdit ? "Edit product" : "Add product"}
          </h3>
          <button onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600"><X className="w-6 h-6" /></button>
        </div>

        <div className="p-5 space-y-6">
          {draftRestored && (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 px-4 py-2 text-sm text-amber-800 dark:text-amber-200">
              <span>Unsaved draft restored (autosaved in this browser).</span>
              <button
                className="font-medium underline"
                onClick={() => {
                  localStorage.removeItem(DRAFT_KEY);
                  setForm(emptyForm());
                  setImages([]);
                  setVariants([]);
                  setDraftRestored(false);
                }}
              >
                Discard draft
              </button>
            </div>
          )}

          {/* Images */}
          <section>
            <h4 className="font-semibold text-gray-900 dark:text-white mb-2">Photos</h4>
            <div
              className="border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-xl p-4 text-center cursor-pointer hover:border-blue-400"
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files); }}
            >
              <Upload className="w-8 h-8 mx-auto text-gray-400" />
              <p className="text-sm text-gray-500 mt-1">Click or drop photos here (multiple allowed). First photo is the main photo.</p>
              <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => addFiles(e.target.files)} />
            </div>
            <div className="flex gap-2 mt-3">
              <input className={inputCls} placeholder="…or paste image URL" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} />
              <button
                type="button"
                className="shrink-0 px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium text-gray-800 dark:text-gray-100"
                onClick={() => {
                  if (!/^https?:\/\//i.test(imageUrl.trim())) return toast.error("Enter a valid image URL");
                  setImages((l) => [...l, { url: imageUrl.trim() }]);
                  setImageUrl("");
                }}
              >
                Add URL
              </button>
            </div>
            {images.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 mt-3">
                {images.map((img, i) => (
                  <div key={i} className="relative group rounded-lg overflow-hidden border dark:border-gray-600">
                    <img src={img.url} alt={`Product photo ${i + 1}`} className="w-full h-24 object-cover" />
                    {i === 0 && (
                      <span className="absolute top-1 left-1 flex items-center gap-1 text-[11px] bg-blue-600 text-white px-2 py-0.5 rounded-full">
                        <Star className="w-3 h-3" /> Main
                      </span>
                    )}
                    {img.pending && <span className="absolute bottom-1 left-1 text-[11px] bg-black/60 text-white px-2 py-0.5 rounded-full">Will upload</span>}
                    <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/50 text-white p-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button type="button" aria-label="Move left" onClick={() => moveImage(i, -1)}><ChevronLeft className="w-4 h-4" /></button>
                      <button type="button" aria-label="Make main" className="text-[11px]" onClick={() => moveImage(i, -i)}>Main</button>
                      <button type="button" aria-label="Remove photo" onClick={() => setImages((l) => l.filter((_, x) => x !== i))}><Trash2 className="w-4 h-4" /></button>
                      <button type="button" aria-label="Move right" onClick={() => moveImage(i, 1)}><ChevronRight className="w-4 h-4" /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Basics */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className={labelCls}>Product name *</label>
              <input className={inputCls} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Cotton Kurti Set" autoFocus />
            </div>
            <div>
              <label className={labelCls}>Name (Nepali, optional)</label>
              <input className={inputCls} value={form.nameNe} onChange={(e) => set("nameNe", e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>SKU (blank = auto)</label>
              <div className="flex gap-2">
                <input className={inputCls} value={form.sku} onChange={(e) => set("sku", e.target.value.toUpperCase())} placeholder={autoSku || "Auto-generated"} />
                <button type="button" title="Use auto SKU" className="shrink-0 px-3 bg-gray-100 dark:bg-gray-700 rounded-lg" onClick={() => set("sku", autoSku)}>
                  <Wand2 className="w-4 h-4" />
                </button>
              </div>
              <p className={`text-xs mt-1 ${skuTaken ? "text-red-600" : "text-gray-500"}`}>
                {effectiveSku
                  ? skuTaken
                    ? `⚠ ${effectiveSku} is already used by another product`
                    : `Will save as ${effectiveSku}`
                  : "SKU is generated from name + category"}
              </p>
            </div>
            <div>
              <label className={labelCls}>Category</label>
              <select className={inputCls} value={form.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
                <option value="">— No category —</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <div className="flex gap-2 mt-2">
                <input className={inputCls} placeholder="New category name" value={quickCat} onChange={(e) => setQuickCat(e.target.value)} />
                <button type="button" className="shrink-0 px-3 bg-gray-100 dark:bg-gray-700 rounded-lg text-sm font-medium" onClick={() => quickAdd("categories", quickCat, setQuickCat)}>+ Add</button>
              </div>
            </div>
            <div>
              <label className={labelCls}>Brand</label>
              <select className={inputCls} value={form.brandId} onChange={(e) => set("brandId", e.target.value)}>
                <option value="">— No brand —</option>
                {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <div className="flex gap-2 mt-2">
                <input className={inputCls} placeholder="New brand name" value={quickBrand} onChange={(e) => setQuickBrand(e.target.value)} />
                <button type="button" className="shrink-0 px-3 bg-gray-100 dark:bg-gray-700 rounded-lg text-sm font-medium" onClick={() => quickAdd("brands", quickBrand, setQuickBrand)}>+ Add</button>
              </div>
            </div>
            <div>
              <label className={labelCls}>Price (Rs.) *</label>
              <input type="number" min="0" step="0.01" className={inputCls} value={form.price} onChange={(e) => set("price", e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Sale price (Rs., optional)</label>
              <input type="number" min="0" step="0.01" className={inputCls} value={form.salePrice} onChange={(e) => set("salePrice", e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Cost price (Rs., for margin)</label>
              <input type="number" min="0" step="0.01" className={inputCls} value={form.costPrice} onChange={(e) => set("costPrice", e.target.value)} />
              {margin && (
                <p className={`text-xs mt-1 ${margin.amount >= 0 ? "text-green-600" : "text-red-600"}`}>
                  Margin {fmtRs(margin.amount)} ({margin.pct.toFixed(1)}%)
                </p>
              )}
            </div>
            <div>
              <label className={labelCls}>Supplier</label>
              <input className={inputCls} value={form.supplier} onChange={(e) => set("supplier", e.target.value)} placeholder="Supplier name" />
            </div>
            <div>
              <label className={labelCls}>Stock {variants.length > 0 && `(from variants: ${variantStockTotal})`}</label>
              <input type="number" min="0" className={inputCls} value={variants.length ? variantStockTotal : form.stock}
                disabled={variants.length > 0} onChange={(e) => set("stock", e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Status</label>
              <select className={inputCls} value={form.status} onChange={(e) => set("status", e.target.value)}>
                <option value="active">Active (visible in shop)</option>
                <option value="draft">Draft (hidden)</option>
                <option value="archived">Archived</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Publish at (schedule, optional)</label>
              <input type="datetime-local" className={inputCls} value={form.publishAt}
                onChange={(e) => set("publishAt", e.target.value)} />
              <p className="text-xs text-gray-500 mt-1">
                Future date = hidden from shop/search until then. Empty = publish now.
              </p>
            </div>
            <div className="md:col-span-2">
              <label className={labelCls}>Tags / search keywords (comma separated)</label>
              <input className={inputCls} value={form.tags} onChange={(e) => set("tags", e.target.value)} placeholder="kurti, cotton, dashain offer" />
            </div>
            <div className="md:col-span-2">
              <label className={labelCls}>Description</label>
              <textarea rows={3} className={inputCls} value={form.description} onChange={(e) => set("description", e.target.value)} />
              <AiDescriptionButton
                form={form}
                categoryName={categoryName}
                brandName={brandName}
                onApply={(text) => set("description", text)}
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
              <input type="checkbox" checked={form.featured} onChange={(e) => set("featured", e.target.checked)} />
              Featured product
            </label>
            <div className="md:col-span-2">
              <label className={labelCls}>Size chart (optional, one row per line, cells separated by |)</label>
              <textarea rows={4} className={`${inputCls} font-mono text-sm`}
                value={form.sizeChartText}
                placeholder={"Size | Chest | Length\nS | 36 | 26\nM | 38 | 27\nL | 40 | 28"}
                onChange={(e) => set("sizeChartText", e.target.value)} />
              <div className="flex gap-2 mt-2">
                <input className={`${inputCls} max-w-24`} value={form.sizeChartUnit}
                  aria-label="Size chart unit" placeholder="in / cm"
                  onChange={(e) => set("sizeChartUnit", e.target.value)} />
                <input className={inputCls} value={form.sizeChartNote}
                  aria-label="Size chart note" placeholder="Note e.g. Measure flat, allow 1 inch tolerance"
                  onChange={(e) => set("sizeChartNote", e.target.value)} />
              </div>
            </div>
          </section>

          {/* Sizes / colors / variants */}
          <section className="space-y-4">
            <div>
              <h4 className="font-semibold text-gray-900 dark:text-white mb-2">Sizes</h4>
              <div className="flex flex-wrap gap-2">
                {[...new Set([...PRESET_SIZES, ...form.sizes])].map((s) => (
                  <button type="button" key={s} className={chip(form.sizes.includes(s))} onClick={() => toggleList("sizes", s)}>{s}</button>
                ))}
              </div>
              <div className="flex gap-2 mt-2 max-w-xs">
                <input className={inputCls} placeholder="Custom size" value={customSize} onChange={(e) => setCustomSize(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (customSize.trim()) { toggleList("sizes", customSize.trim()); setCustomSize(""); } } }} />
                <button type="button" className="shrink-0 px-3 bg-gray-100 dark:bg-gray-700 rounded-lg" onClick={() => { if (customSize.trim() && !form.sizes.includes(customSize.trim())) toggleList("sizes", customSize.trim()); setCustomSize(""); }}><Plus className="w-4 h-4" /></button>
              </div>
            </div>
            <div>
              <h4 className="font-semibold text-gray-900 dark:text-white mb-2">Colors</h4>
              <div className="flex flex-wrap gap-2">
                {[...new Set([...PRESET_COLORS, ...form.colors])].map((c) => (
                  <button type="button" key={c} className={chip(form.colors.includes(c))} onClick={() => toggleList("colors", c)}>{c}</button>
                ))}
              </div>
              <div className="flex gap-2 mt-2 max-w-xs">
                <input className={inputCls} placeholder="Custom color" value={customColor} onChange={(e) => setCustomColor(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (customColor.trim()) { toggleList("colors", customColor.trim()); setCustomColor(""); } } }} />
                <button type="button" className="shrink-0 px-3 bg-gray-100 dark:bg-gray-700 rounded-lg" onClick={() => { if (customColor.trim() && !form.colors.includes(customColor.trim())) toggleList("colors", customColor.trim()); setCustomColor(""); }}><Plus className="w-4 h-4" /></button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={buildMatrix} className="px-4 py-2 bg-purple-600 text-white rounded-lg font-medium hover:bg-purple-700">
                Build variant matrix ({(form.sizes.length || 1) * (form.colors.length || 1)} rows)
              </button>
              {variants.length > 0 && (
                <>
                  <input type="number" min="0" placeholder="Stock for all" className={`${inputCls} !w-32`} value={bulkStock} onChange={(e) => setBulkStock(e.target.value)} />
                  <button type="button" className="px-3 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg text-sm font-medium"
                    onClick={() => setVariants((l) => l.map((v) => ({ ...v, stock: bulkStock })))}>Fill stock</button>
                  <input type="number" min="0" placeholder="Price for all" className={`${inputCls} !w-32`} value={bulkPrice} onChange={(e) => setBulkPrice(e.target.value)} />
                  <button type="button" className="px-3 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg text-sm font-medium"
                    onClick={() => setVariants((l) => l.map((v) => ({ ...v, price: bulkPrice })))}>Fill price</button>
                  <button type="button" className="px-3 py-2 text-red-600 text-sm font-medium" onClick={() => setVariants([])}>Clear variants</button>
                </>
              )}
            </div>

            {variants.length > 0 && (
              <div className="overflow-x-auto border dark:border-gray-700 rounded-lg">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 dark:bg-gray-700 text-left">
                    <tr>
                      <th className="px-3 py-2">Size</th><th className="px-3 py-2">Color</th>
                      <th className="px-3 py-2">Variant SKU</th><th className="px-3 py-2 w-28">Stock</th>
                      <th className="px-3 py-2 w-32">Price (Rs.)</th><th className="px-3 py-2 w-10"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {variants.map((v, i) => (
                      <tr key={`${v.size}|${v.color}|${i}`} className="border-t dark:border-gray-700">
                        <td className="px-3 py-1.5">{v.size || "—"}</td>
                        <td className="px-3 py-1.5">{v.color || "—"}</td>
                        <td className="px-3 py-1.5"><input className={`${inputCls} !py-1`} value={v.sku} onChange={(e) => setVariant(i, "sku", e.target.value.toUpperCase())} /></td>
                        <td className="px-3 py-1.5"><input type="number" min="0" className={`${inputCls} !py-1`} value={v.stock} onChange={(e) => setVariant(i, "stock", e.target.value)} /></td>
                        <td className="px-3 py-1.5"><input type="number" min="0" step="0.01" className={`${inputCls} !py-1`} value={v.price} onChange={(e) => setVariant(i, "price", e.target.value)} /></td>
                        <td className="px-3 py-1.5">
                          <button type="button" aria-label="Remove variant" className="text-red-500" onClick={() => setVariants((l) => l.filter((_, x) => x !== i))}><Trash2 className="w-4 h-4" /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="px-3 py-2 text-xs text-gray-500">Total variant stock: {variantStockTotal}. Product stock is saved as this total.</p>
              </div>
            )}
          </section>
        </div>

        <div className="sticky bottom-0 flex flex-wrap justify-end gap-3 p-4 border-t dark:border-gray-700 bg-white dark:bg-gray-800">
          <button type="button" onClick={onClose} className="px-5 py-2.5 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium text-gray-800 dark:text-gray-100">Cancel</button>
          {!isEdit && (
            <button type="button" disabled={saving} onClick={() => save(true)}
              className="px-5 py-2.5 bg-green-600 text-white rounded-lg font-medium hover:bg-green-700 disabled:opacity-50">
              Save &amp; add another
            </button>
          )}
          <button type="button" disabled={saving} onClick={() => save(false)}
            className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50">
            <Save className="w-4 h-4" /> {saving ? "Saving…" : isEdit ? "Update product" : "Add product"}
          </button>
        </div>
      </div>
    </div>
  );
}
