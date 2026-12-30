"use client";

import { useMemo, useRef, useState } from "react";
import { X, Upload, Download, Plus, Trash2, ImagePlus, CheckCircle2, AlertTriangle } from "lucide-react";
import toast from "react-hot-toast";
import { createManyProducts, updateProduct, uploadAdminImage } from "@/lib/firestore/products/write";
import { parseCsv, downloadText, toCsv, inputCls } from "./shared";

function Modal({ title, onClose, children, wide }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2" onClick={onClose}>
      <div
        className={`relative w-full ${wide ? "max-w-5xl" : "max-w-3xl"} bg-white dark:bg-gray-800 rounded-xl shadow-2xl max-h-[94vh] overflow-y-auto`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between p-4 border-b dark:border-gray-700 bg-white dark:bg-gray-800">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600"><X className="w-6 h-6" /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

const matchByName = (list, name) =>
  list.find((x) => x.name?.trim().toLowerCase() === String(name || "").trim().toLowerCase());

function rowToProduct(raw, categories, brands) {
  const errors = [];
  const warnings = [];
  const name = (raw.name || "").trim();
  if (!name) errors.push("Name missing");
  const price = Number(raw.price);
  if (!(price > 0)) errors.push("Price must be > 0");
  const salePrice = raw.saleprice ? Number(raw.saleprice) : null;
  if (salePrice !== null && (!(salePrice > 0) || salePrice >= price)) errors.push("Sale price must be < price");
  const stock = raw.stock === "" || raw.stock == null ? 0 : Number(raw.stock);
  if (!Number.isFinite(stock) || stock < 0) errors.push("Stock invalid");
  const cat = raw.category ? matchByName(categories, raw.category) : null;
  if (raw.category && !cat) warnings.push(`Category "${raw.category}" not found — left uncategorised`);
  const brand = raw.brand ? matchByName(brands, raw.brand) : null;
  if (raw.brand && !brand) warnings.push(`Brand "${raw.brand}" not found — left blank`);
  const sizes = (raw.sizes || "").split("|").map((s) => s.trim()).filter(Boolean);
  const colors = (raw.colors || "").split("|").map((s) => s.trim()).filter(Boolean);
  const status = ["active", "draft", "archived"].includes((raw.status || "").toLowerCase())
    ? raw.status.toLowerCase()
    : "active";
  return {
    errors,
    warnings,
    data: {
      name,
      sku: (raw.sku || "").trim().toUpperCase(),
      price, salePrice, stock: Math.floor(stock) || 0,
      costPrice: raw.costprice ? Number(raw.costprice) : null,
      supplier: raw.supplier || "",
      categoryId: cat?.id || null, categoryName: cat?.name || "",
      brandId: brand?.id || null, brandName: brand?.name || "",
      sizes, colors,
      variants:
        sizes.length || colors.length
          ? (sizes.length ? sizes : [""]).flatMap((size) =>
              (colors.length ? colors : [""]).map((color) => ({ size, color, sku: "", stock: 0, price }))
            )
          : [],
      tags: (raw.tags || "").split("|").map((s) => s.trim()).filter(Boolean),
      imageURLs: (raw.imageurls || raw.imageurl || "").split("|").map((s) => s.trim()).filter((u) => /^https?:\/\//i.test(u)),
      description: raw.description || "",
      status,
    },
  };
}

export const CSV_TEMPLATE_HEADERS = [
  "name", "sku", "price", "salePrice", "stock", "category", "brand",
  "sizes", "colors", "tags", "imageURLs", "costPrice", "supplier", "status", "description",
];

export function CsvImportModal({ categories, brands, existingSkus, onClose, onDone }) {
  const [rows, setRows] = useState(null);
  const [fileName, setFileName] = useState("");
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState("");
  const [results, setResults] = useState(null);
  const fileRef = useRef(null);

  const downloadTemplate = () =>
    downloadText(
      "product-import-template.csv",
      toCsv([
        CSV_TEMPLATE_HEADERS,
        ["Cotton Kurti Set", "", 1850, 1499, 24, "Women", "", "M|L|XL", "Red|Blue", "kurti|cotton", "", 950, "Supplier name", "active", "Soft cotton kurti"],
        ["Men Formal Shirt", "SHIRT-001", 1299, "", 40, "Men", "", "M|L|XL|2XL", "White|Black", "shirt|formal", "https://example.com/shirt.jpg", 650, "", "active", ""],
      ])
    );

  const onFile = async (file) => {
    if (!file) return;
    setFileName(file.name);
    setResults(null);
    const text = await file.text();
    const parsed = parseCsv(text);
    if (parsed.length < 2) return toast.error("CSV needs a header row + at least one product row");
    const headers = parsed[0].map((h) => h.trim().toLowerCase().replace(/[\s_-]/g, ""));
    const existing = new Set(existingSkus.map((s) => s.sku?.toUpperCase()).filter(Boolean));
    const seenInFile = new Set();
    const preview = parsed.slice(1).map((cells, i) => {
      const raw = {};
      headers.forEach((h, idx) => { raw[h] = (cells[idx] ?? "").trim(); });
      const { data, errors, warnings } = rowToProduct(raw, categories, brands);
      if (data.sku) {
        if (existing.has(data.sku)) errors.push(`SKU ${data.sku} already exists`);
        if (seenInFile.has(data.sku)) errors.push(`SKU ${data.sku} duplicated in file`);
        seenInFile.add(data.sku);
      }
      if (data.variants.length) warnings.push("Variant stock starts at 0 — fill per size/color after import");
      return { line: i + 2, data, errors, warnings };
    });
    setRows(preview);
  };

  const valid = rows?.filter((r) => r.errors.length === 0) || [];

  const runImport = async () => {
    setImporting(true);
    const res = await createManyProducts(
      valid.map((r) => r.data),
      (done, total) => setProgress(`Importing ${done}/${total}…`)
    );
    setResults(res);
    setImporting(false);
    setProgress("");
    const ok = res.filter((r) => r.ok).length;
    toast.success(`Imported ${ok} of ${res.length} products`);
    onDone?.();
  };

  return (
    <Modal title="Import products from CSV" onClose={onClose} wide>
      <div className="space-y-4">
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Columns: <code>{CSV_TEMPLATE_HEADERS.join(", ")}</code>. Blank SKU = auto-generated.
          Sizes/colors/tags/images separated by <code>|</code>. Category/brand matched by name.
        </p>
        <div className="flex flex-wrap gap-3">
          <button onClick={downloadTemplate} className="flex items-center gap-2 px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium text-gray-800 dark:text-gray-100">
            <Download className="w-4 h-4" /> Download template
          </button>
          <button onClick={() => fileRef.current?.click()} className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg font-medium">
            <Upload className="w-4 h-4" /> Choose CSV file
          </button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => onFile(e.target.files[0])} />
          {fileName && <span className="self-center text-sm text-gray-500">{fileName}</span>}
        </div>

        {rows && !results && (
          <>
            <p className="text-sm">
              <strong>{valid.length}</strong> of {rows.length} rows ready
              {rows.length - valid.length > 0 && (
                <span className="text-red-600"> · {rows.length - valid.length} with errors (skipped)</span>
              )}
            </p>
            <div className="overflow-auto max-h-80 border dark:border-gray-700 rounded-lg">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-700 text-left sticky top-0">
                  <tr><th className="px-3 py-2">Line</th><th className="px-3 py-2">Name</th><th className="px-3 py-2">SKU</th><th className="px-3 py-2">Price</th><th className="px-3 py-2">Stock</th><th className="px-3 py-2">Check</th></tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.line} className={`border-t dark:border-gray-700 ${r.errors.length ? "bg-red-50 dark:bg-red-900/10" : ""}`}>
                      <td className="px-3 py-1.5">{r.line}</td>
                      <td className="px-3 py-1.5">{r.data.name || "—"}</td>
                      <td className="px-3 py-1.5">{r.data.sku || "(auto)"}</td>
                      <td className="px-3 py-1.5">{r.data.price || "—"}</td>
                      <td className="px-3 py-1.5">{r.data.stock}</td>
                      <td className="px-3 py-1.5">
                        {r.errors.map((e) => <div key={e} className="text-red-600 flex gap-1"><AlertTriangle className="w-4 h-4 shrink-0" />{e}</div>)}
                        {r.warnings.map((w) => <div key={w} className="text-amber-600">{w}</div>)}
                        {!r.errors.length && !r.warnings.length && <span className="text-green-600 flex gap-1"><CheckCircle2 className="w-4 h-4" />OK</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-3">
              <button onClick={onClose} className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium">Cancel</button>
              <button disabled={!valid.length || importing} onClick={runImport} className="px-4 py-2 bg-green-600 text-white rounded-lg font-medium disabled:opacity-50">
                {importing ? progress || "Importing…" : `Import ${valid.length} products`}
              </button>
            </div>
          </>
        )}

        {results && (
          <div className="space-y-2">
            <p className="font-medium text-gray-900 dark:text-white">
              Done: {results.filter((r) => r.ok).length} imported, {results.filter((r) => !r.ok).length} failed.
            </p>
            {results.filter((r) => !r.ok).map((r) => (
              <p key={r.index} className="text-sm text-red-600">{r.name}: {r.error}</p>
            ))}
            <div className="flex justify-end"><button onClick={onClose} className="px-4 py-2 bg-blue-600 text-white rounded-lg font-medium">Close</button></div>
          </div>
        )}
      </div>
    </Modal>
  );
}

const blankRow = () => ({
  name: "", sku: "", price: "", salePrice: "", stock: "", categoryId: "",
  sizes: "", colors: "", costPrice: "", supplier: "",
});

export function BulkGridModal({ categories, onClose, onDone }) {
  const [rows, setRows] = useState(() => Array.from({ length: 8 }, blankRow));
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState("");
  const [results, setResults] = useState(null);
  const setCell = (i, k, v) => setRows((l) => l.map((r, x) => (x === i ? { ...r, [k]: v } : r)));

  // Paste tab-separated rows copied from Excel/Sheets into the first cell.
  const onPaste = (e) => {
    const text = e.clipboardData.getData("text");
    if (!text.includes("\t") && !text.includes("\n")) return;
    e.preventDefault();
    const lines = text.trim().split(/\r?\n/).map((l) => l.split("\t"));
    setRows((prev) => {
      const next = [...prev];
      lines.forEach((cells, i) => {
        const [name = "", price = "", stock = "", sizes = "", colors = ""] = cells;
        next[i] = { ...(next[i] || blankRow()), name: name.trim(), price: price.trim(), stock: stock.trim(), sizes: sizes.trim(), colors: colors.trim() };
      });
      while (next.length < lines.length + 3) next.push(blankRow());
      return next;
    });
    toast.success(`Pasted ${lines.length} rows (Name, Price, Stock, Sizes, Colors)`);
  };

  const filled = rows.filter((r) => r.name.trim());
  const saveAll = async () => {
    const bad = filled.filter((r) => !(Number(r.price) > 0));
    if (bad.length) return toast.error(`${bad.length} row(s) need a price > 0`);
    setSaving(true);
    const payload = filled.map((r) => {
      const cat = categories.find((c) => c.id === r.categoryId);
      const sizes = r.sizes.split(/[|,]/).map((s) => s.trim()).filter(Boolean);
      const colors = r.colors.split(/[|,]/).map((s) => s.trim()).filter(Boolean);
      return {
        name: r.name.trim(), sku: r.sku.trim().toUpperCase(),
        price: Number(r.price), salePrice: r.salePrice ? Number(r.salePrice) : null,
        stock: Number(r.stock) || 0, costPrice: r.costPrice ? Number(r.costPrice) : null,
        supplier: r.supplier, categoryId: cat?.id || null, categoryName: cat?.name || "",
        sizes, colors,
        variants:
          sizes.length || colors.length
            ? (sizes.length ? sizes : [""]).flatMap((size) =>
                (colors.length ? colors : [""]).map((color) => ({
                  size, color, sku: "", price: Number(r.price),
                  stock: Math.floor((Number(r.stock) || 0) / ((sizes.length || 1) * (colors.length || 1))),
                }))
              )
            : [],
        status: "active",
      };
    });
    const res = await createManyProducts(payload, (d, t) => setProgress(`Saving ${d}/${t}…`));
    setResults(res);
    setSaving(false);
    setProgress("");
    toast.success(`Added ${res.filter((r) => r.ok).length} of ${res.length} products`);
    onDone?.();
  };

  const cols = [
    ["name", "Name *", "min-w-44"], ["sku", "SKU (auto)", "w-28"], ["price", "Price *", "w-24"],
    ["salePrice", "Sale", "w-24"], ["stock", "Stock", "w-20"],
  ];
  return (
    <Modal title="Bulk add products (grid)" onClose={onClose} wide>
      <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">
        Type many products at once, or paste rows from Excel (Name ⇥ Price ⇥ Stock ⇥ Sizes ⇥ Colors) into the first cell.
        Sizes/colors separated by <code>|</code>; stock is split across variants.
      </p>
      {!results ? (
        <>
          <div className="overflow-auto max-h-[55vh] border dark:border-gray-700 rounded-lg">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-gray-700 text-left sticky top-0">
                <tr>
                  {cols.map(([k, label]) => <th key={k} className="px-2 py-2">{label}</th>)}
                  <th className="px-2 py-2">Category</th><th className="px-2 py-2">Sizes</th>
                  <th className="px-2 py-2">Colors</th><th className="px-2 py-2">Cost</th>
                  <th className="px-2 py-2">Supplier</th><th className="px-2 py-2"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-t dark:border-gray-700">
                    {cols.map(([k, , w]) => (
                      <td key={k} className="px-1 py-1">
                        <input
                          className={`${inputCls} !py-1.5 ${w}`}
                          value={r[k]}
                          onChange={(e) => setCell(i, k, e.target.value)}
                          onPaste={i === 0 && k === "name" ? onPaste : undefined}
                          type={["price", "salePrice", "stock"].includes(k) ? "number" : "text"}
                          min="0"
                        />
                      </td>
                    ))}
                    <td className="px-1 py-1">
                      <select className={`${inputCls} !py-1.5 w-36`} value={r.categoryId} onChange={(e) => setCell(i, "categoryId", e.target.value)}>
                        <option value="">—</option>
                        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </td>
                    {["sizes", "colors", "costPrice", "supplier"].map((k) => (
                      <td key={k} className="px-1 py-1">
                        <input className={`${inputCls} !py-1.5 w-28`} value={r[k]} onChange={(e) => setCell(i, k, e.target.value)} placeholder={k === "sizes" ? "M|L|XL" : k === "colors" ? "Red|Blue" : ""} />
                      </td>
                    ))}
                    <td className="px-1 py-1">
                      <button aria-label="Remove row" className="text-red-500" onClick={() => setRows((l) => l.filter((_, x) => x !== i))}><Trash2 className="w-4 h-4" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap justify-between gap-3 mt-4">
            <button onClick={() => setRows((l) => [...l, ...Array.from({ length: 5 }, blankRow)])}
              className="flex items-center gap-2 px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium">
              <Plus className="w-4 h-4" /> Add 5 rows
            </button>
            <div className="flex gap-3">
              <button onClick={onClose} className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium">Cancel</button>
              <button disabled={!filled.length || saving} onClick={saveAll} className="px-4 py-2 bg-green-600 text-white rounded-lg font-medium disabled:opacity-50">
                {saving ? progress || "Saving…" : `Save ${filled.length} products`}
              </button>
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-2">
          <p className="font-medium">Done: {results.filter((r) => r.ok).length} added, {results.filter((r) => !r.ok).length} failed.</p>
          {results.filter((r) => !r.ok).map((r) => <p key={r.index} className="text-sm text-red-600">{r.name}: {r.error}</p>)}
          <div className="flex justify-end gap-3">
            <button onClick={() => { setResults(null); setRows(Array.from({ length: 8 }, blankRow)); }} className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium">Add more</button>
            <button onClick={onClose} className="px-4 py-2 bg-blue-600 text-white rounded-lg font-medium">Close</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function BulkImagesModal({ products, onClose, onDone }) {
  const [matches, setMatches] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState("");
  const fileRef = useRef(null);

  const bySku = useMemo(() => {
    const map = new Map();
    products.forEach((p) => { if (p.sku) map.set(p.sku.toUpperCase(), p); });
    return map;
  }, [products]);

  const onFiles = (files) => {
    const list = [...files].filter((f) => f.type.startsWith("image/")).map((file) => {
      const stem = file.name.replace(/\.[^.]+$/, "").toUpperCase();
      // Accept SKU.jpg, SKU-2.jpg, SKU_3.jpg for extra photos of one product.
      const product = bySku.get(stem) || bySku.get(stem.replace(/[-_]\d+$/, ""));
      return { file, stem, product: product || null, preview: URL.createObjectURL(file) };
    });
    setMatches(list);
  };

  const matched = matches.filter((m) => m.product);
  const run = async () => {
    setUploading(true);
    const grouped = new Map();
    matched.forEach((m) => {
      if (!grouped.has(m.product.id)) grouped.set(m.product.id, { product: m.product, files: [] });
      grouped.get(m.product.id).files.push(m.file);
    });
    let done = 0;
    let failed = 0;
    for (const { product, files } of grouped.values()) {
      try {
        const urls = [];
        for (const f of files) urls.push((await uploadAdminImage(f, "products")).url);
        const existing = product.imageURLs?.length ? product.imageURLs : product.imageURL ? [product.imageURL] : [];
        await updateProduct({ id: product.id, data: { imageURLs: [...existing, ...urls] } });
      } catch {
        failed++;
      }
      done++;
      setProgress(`Updating ${done}/${grouped.size} products…`);
    }
    setUploading(false);
    setProgress("");
    toast.success(`Photos added to ${grouped.size - failed} products${failed ? `, ${failed} failed` : ""}`);
    onDone?.();
    onClose();
  };

  return (
    <Modal title="Bulk photos by SKU filename" onClose={onClose} wide>
      <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">
        Name each photo file with the product SKU — <code>SHIRT-001.jpg</code>, extra photos
        <code> SHIRT-001-2.jpg</code> — then drop them all here. Photos are added to the matching product.
      </p>
      <div
        className="border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-xl p-6 text-center cursor-pointer hover:border-blue-400"
        onClick={() => fileRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); onFiles(e.dataTransfer.files); }}
      >
        <ImagePlus className="w-10 h-10 mx-auto text-gray-400" />
        <p className="text-sm text-gray-500 mt-1">Click or drop many photos</p>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => onFiles(e.target.files)} />
      </div>
      {matches.length > 0 && (
        <>
          <p className="text-sm mt-4">
            <strong>{matched.length}</strong> matched ·{" "}
            <span className={matches.length - matched.length ? "text-red-600" : ""}>
              {matches.length - matched.length} no product with that SKU
            </span>
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3 max-h-72 overflow-auto">
            {matches.map((m, i) => (
              <div key={i} className={`rounded-lg border p-2 ${m.product ? "border-green-300" : "border-red-300 opacity-70"}`}>
                <img src={m.preview} alt={m.file.name} className="w-full h-20 object-cover rounded" />
                <p className="text-xs mt-1 truncate">{m.file.name}</p>
                <p className={`text-xs ${m.product ? "text-green-600" : "text-red-600"}`}>
                  {m.product ? `→ ${m.product.name}` : "No matching SKU"}
                </p>
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-3 mt-4">
            <button onClick={onClose} className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium">Cancel</button>
            <button disabled={!matched.length || uploading} onClick={run} className="px-4 py-2 bg-green-600 text-white rounded-lg font-medium disabled:opacity-50">
              {uploading ? progress || "Uploading…" : `Upload ${matched.length} photos`}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
