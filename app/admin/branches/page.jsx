"use client";

import { useEffect, useMemo, useState } from "react";
import {
  collection, onSnapshot, addDoc, updateDoc, deleteDoc, doc, serverTimestamp,
} from "firebase/firestore";
import { ArrowRightLeft, Plus, Trash2, Warehouse } from "lucide-react";
import toast from "react-hot-toast";
import { auth, db } from "@/lib/firestore/firebase";
import { useProducts } from "@/lib/firestore/products/read";
import { validateBranch, branchStockOf, allocatedTotal } from "@/lib/commerce/branches";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { inputCls, labelCls } from "../products/components/shared";

/**
 * Branches / warehouses: CRUD on `branches`, per-product allocation
 * (product.branchStock) and stock transfers. Allocation + transfer go
 * through POST /api/branches/transfer (server-validated transaction;
 * transfer writes stockTransfers + transfer_out/in stockMovements).
 * Total product.stock never changes on a transfer.
 */
const empty = { name: "", code: "", address: "", phone: "", active: true };

async function apiPost(body) {
  const token = auth?.currentUser ? await auth.currentUser.getIdToken() : null;
  const res = await fetch("/api/branches/transfer", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

export default function BranchesPage() {
  const [branches, setBranches] = useState(null);
  const [transfers, setTransfers] = useState([]);
  const [form, setForm] = useState(empty);
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);
  const { data: products = [] } = useProducts();
  const [productId, setProductId] = useState("");
  const [alloc, setAlloc] = useState({ branchId: "", quantity: "" });
  const [transfer, setTransfer] = useState({ fromBranchId: "", toBranchId: "", quantity: "", note: "" });
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!db) { setBranches([]); return undefined; }
    const unsubBranches = onSnapshot(
      collection(db, "branches"),
      (snap) => setBranches(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => { setBranches([]); toast.error(`Could not load branches: ${err.message}`); },
    );
    const unsubTransfers = onSnapshot(
      collection(db, "stockTransfers"),
      (snap) => setTransfers(
        snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
          .slice(0, 20)),
      () => {},
    );
    return () => { unsubBranches(); unsubTransfers(); };
  }, []);

  const product = useMemo(
    () => products.find((p) => p.id === productId) || null, [products, productId]);
  const branchName = (id) => branches?.find((b) => b.id === id)?.name || id;

  const saveBranch = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const data = validateBranch(form);
      if ((branches || []).some((b) => b.code === data.code && b.id !== editingId))
        throw new Error(`Branch code ${data.code} is already used`);
      if (editingId) {
        await updateDoc(doc(db, "branches", editingId),
          { ...data, updatedAt: serverTimestamp() });
        toast.success("Branch updated");
      } else {
        await addDoc(collection(db, "branches"),
          { ...data, timestampCreate: serverTimestamp(), updatedAt: serverTimestamp() });
        toast.success("Branch added");
      }
      setForm(empty); setEditingId(null);
    } catch (err) {
      toast.error(err.message || "Could not save branch");
    } finally { setBusy(false); }
  };

  const run = async (body, okMessage) => {
    setBusy(true);
    try {
      await apiPost(body);
      toast.success(okMessage);
    } catch (err) {
      toast.error(err.message || "Request failed");
    } finally { setBusy(false); }
  };

  if (branches === null) return <LoadingSpinner size="lg" label="Loading branches…" />;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-3xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
          <Warehouse className="w-7 h-7" /> Branches &amp; Warehouses
        </h2>
        <p className="text-gray-600 dark:text-gray-400 mt-1">
          Allocate product stock to branches and transfer between them. Total
          stock stays the same; every transfer is recorded in stock movements.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5 space-y-4">
          <h3 className="font-semibold text-gray-900 dark:text-white">
            {editingId ? "Edit branch" : "Add branch"}
          </h3>
          <form onSubmit={saveBranch} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Name *</label>
              <input className={inputCls} value={form.name} required
                placeholder="Kathmandu Warehouse"
                onChange={(e) => set("name", e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Code *</label>
              <input className={inputCls} value={form.code} required placeholder="KTM-01"
                onChange={(e) => set("code", e.target.value.toUpperCase())} />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Address</label>
              <input className={inputCls} value={form.address}
                onChange={(e) => set("address", e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Phone</label>
              <input className={inputCls} value={form.phone}
                onChange={(e) => set("phone", e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 pt-6">
              <input type="checkbox" checked={form.active}
                onChange={(e) => set("active", e.target.checked)} /> Active
            </label>
            <div className="sm:col-span-2 flex gap-2">
              <button type="submit" disabled={busy}
                className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50">
                <Plus className="w-4 h-4" /> {editingId ? "Save branch" : "Add branch"}
              </button>
              {editingId && (
                <button type="button" onClick={() => { setForm(empty); setEditingId(null); }}
                  className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium">
                  Cancel
                </button>
              )}
            </div>
          </form>

          {branches.length === 0 ? (
            <p className="text-sm text-gray-500">No branches yet — add your first warehouse above.</p>
          ) : (
            <ul className="divide-y dark:divide-gray-700">
              {branches.map((b) => (
                <li key={b.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-gray-900 dark:text-white">
                      {b.name}{" "}
                      <span className="text-xs font-mono text-gray-500">{b.code}</span>
                      {b.active === false && (
                        <span className="ml-2 text-xs bg-gray-200 dark:bg-gray-700 rounded-full px-2 py-0.5">inactive</span>
                      )}
                    </p>
                    <p className="text-sm text-gray-500">
                      {[b.address, b.phone].filter(Boolean).join(" · ") || "—"}
                    </p>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <button type="button" className="px-2 py-1 text-sm bg-gray-100 dark:bg-gray-700 rounded-lg"
                      onClick={() => { setForm({ ...empty, ...b }); setEditingId(b.id); }}>
                      Edit
                    </button>
                    <button type="button" aria-label={`Delete ${b.name}`}
                      className="p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                      onClick={() => confirm(`Delete branch "${b.name}"? Allocations pointing here stay on products.`) &&
                        deleteDoc(doc(db, "branches", b.id))
                          .then(() => toast.success("Branch deleted"))
                          .catch((err) => toast.error(err.message))}>
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5 space-y-4">
          <h3 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
            <ArrowRightLeft className="w-5 h-5" /> Branch stock &amp; transfer
          </h3>
          <div>
            <label className={labelCls}>Product</label>
            <select className={inputCls} value={productId}
              onChange={(e) => setProductId(e.target.value)}>
              <option value="">Select a product…</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (total stock {Number(p.stock) || 0})
                </option>
              ))}
            </select>
          </div>
          {product && (
            <div className="text-sm bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3 space-y-1">
              <p>Total stock: <strong>{Number(product.stock) || 0}</strong>
                {" · "}Allocated: <strong>{allocatedTotal(product)}</strong>
                {" · "}Unallocated: <strong>{Math.max(0, (Number(product.stock) || 0) - allocatedTotal(product))}</strong>
              </p>
              {Object.entries(branchStockOf(product)).map(([id, qty]) => (
                <p key={id} className="text-gray-600 dark:text-gray-300">
                  {branchName(id)}: {qty}
                </p>
              ))}
              {!Object.keys(branchStockOf(product)).length && (
                <p className="text-gray-500">No branch allocation yet — allocate below, then transfer.</p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelCls}>Allocate to</label>
              <select className={inputCls} value={alloc.branchId}
                onChange={(e) => setAlloc((a) => ({ ...a, branchId: e.target.value }))}>
                <option value="">Branch…</option>
                {branches.filter((b) => b.active !== false).map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Quantity there</label>
              <input type="number" min="0" className={inputCls} value={alloc.quantity}
                onChange={(e) => setAlloc((a) => ({ ...a, quantity: e.target.value }))} />
            </div>
            <div className="flex items-end">
              <button type="button" disabled={busy || !product}
                className="w-full px-4 py-2 bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 rounded-lg font-medium disabled:opacity-50"
                onClick={() => run(
                  { action: "allocate", productId, branchId: alloc.branchId, quantity: Number(alloc.quantity) },
                  "Branch allocation saved")}>
                Save allocation
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t dark:border-gray-700 pt-4">
            <div>
              <label className={labelCls}>Transfer from</label>
              <select className={inputCls} value={transfer.fromBranchId}
                onChange={(e) => setTransfer((t) => ({ ...t, fromBranchId: e.target.value }))}>
                <option value="">Branch…</option>
                {branches.filter((b) => b.active !== false).map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>To</label>
              <select className={inputCls} value={transfer.toBranchId}
                onChange={(e) => setTransfer((t) => ({ ...t, toBranchId: e.target.value }))}>
                <option value="">Branch…</option>
                {branches.filter((b) => b.active !== false).map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Quantity</label>
              <input type="number" min="1" className={inputCls} value={transfer.quantity}
                onChange={(e) => setTransfer((t) => ({ ...t, quantity: e.target.value }))} />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Note (optional)</label>
              <input className={inputCls} value={transfer.note}
                onChange={(e) => setTransfer((t) => ({ ...t, note: e.target.value }))} />
            </div>
            <div className="flex items-end">
              <button type="button" disabled={busy || !product}
                className="w-full px-4 py-2 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50"
                onClick={() => run(
                  { action: "transfer", productId, ...transfer, quantity: Number(transfer.quantity) },
                  "Stock transferred")}>
                Transfer stock
              </button>
            </div>
          </div>
        </section>
      </div>

      {transfers.length > 0 && (
        <section className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5">
          <h3 className="font-semibold text-gray-900 dark:text-white mb-3">Recent transfers</h3>
          <ul className="text-sm divide-y dark:divide-gray-700">
            {transfers.map((t) => (
              <li key={t.id} className="py-2 flex flex-wrap gap-x-3 text-gray-700 dark:text-gray-300">
                <span className="font-medium text-gray-900 dark:text-white">{t.productName || t.productId}</span>
                <span>{t.quantity} × {t.fromBranchName} → {t.toBranchName}</span>
                <span className="text-gray-500">{String(t.createdAt || "").slice(0, 16).replace("T", " ")}</span>
                {t.note && <span className="text-gray-500">({t.note})</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
