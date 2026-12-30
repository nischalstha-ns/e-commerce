"use client";

import { useEffect, useMemo, useState } from "react";
import {
  collection, onSnapshot, setDoc, updateDoc, deleteDoc, doc, serverTimestamp,
} from "firebase/firestore";
import { TicketPercent, Plus, Edit, Trash2, Copy, X, Search } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "@/lib/firestore/firebase";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { fmtRs, fmtDate, inputCls, labelCls } from "../products/components/shared";

/**
 * Coupons CRUD on the `coupons` collection, doc id = CODE (canonical shape
 * read by lib/shop/coupons.ts; checkout re-validates server-side):
 * { code, type: percent|fixed, value, minOrder, maxDiscount, usageLimit,
 *   usedCount, startsAt, expiresAt, active, description }
 * Checkout must validate + increment usedCount server-side (never trust the
 * browser for the discount amount).
 */
const empty = {
  code: "", type: "percent", value: "", minOrder: "", maxDiscount: "",
  usageLimit: "", startsAt: "", expiresAt: "", active: true, description: "",
};

function couponState(c) {
  const now = Date.now();
  if (!c.active) return ["Disabled", "bg-gray-200 text-gray-700"];
  if (c.startsAt && new Date(c.startsAt).getTime() > now) return ["Scheduled", "bg-blue-100 text-blue-800"];
  if (c.expiresAt && new Date(c.expiresAt).getTime() < now) return ["Expired", "bg-red-100 text-red-800"];
  if (c.usageLimit && Number(c.usedCount || 0) >= Number(c.usageLimit)) return ["Used up", "bg-red-100 text-red-800"];
  return ["Live", "bg-green-100 text-green-800"];
}

export default function CouponsPage() {
  const [coupons, setCoupons] = useState(null);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(undefined);
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!db) {
      setCoupons([]);
      return undefined;
    }
    return onSnapshot(
      collection(db, "coupons"),
      (snap) => setCoupons(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => {
        setCoupons([]);
        toast.error(`Could not load coupons: ${err.message} (Firestore rules for "coupons" may be missing)`);
      }
    );
  }, []);

  const filtered = useMemo(() => {
    const list = coupons || [];
    if (!search.trim()) return list;
    const term = search.trim().toLowerCase();
    return list.filter((c) => c.code?.toLowerCase().includes(term) || c.description?.toLowerCase().includes(term));
  }, [coupons, search]);

  const openEdit = (c) => {
    setForm(c ? { ...empty, ...c, startsAt: c.startsAt?.slice(0, 10) || "", expiresAt: c.expiresAt?.slice(0, 10) || "" } : empty);
    setEditing(c || null);
  };

  const save = async (e) => {
    e.preventDefault();
    const code = form.code.trim().toUpperCase().replace(/\s+/g, "");
    if (!code) return toast.error("Coupon code is required");
    const value = Number(form.value);
    if (!(value > 0)) return toast.error("Discount value must be > 0");
    if (form.type === "percent" && value > 100) return toast.error("Percent discount cannot exceed 100");
    if ((coupons || []).some((c) => c.code === code && c.id !== editing?.id)) {
      return toast.error(`Code ${code} already exists`);
    }
    const data = {
      code, type: form.type, value,
      minOrder: Number(form.minOrder) || 0,
      maxDiscount: Number(form.maxDiscount) || 0,
      usageLimit: Number(form.usageLimit) || 0,
      startsAt: form.startsAt ? new Date(`${form.startsAt}T00:00:00`).toISOString() : null,
      expiresAt: form.expiresAt ? new Date(`${form.expiresAt}T23:59:59`).toISOString() : null,
      active: Boolean(form.active),
      description: form.description.trim(),
      updatedAt: serverTimestamp(),
    };
    setSaving(true);
    try {
      await setDoc(doc(db, "coupons", code), {
        ...data,
        usedCount: editing?.usedCount || 0,
        ...(editing ? {} : { timestampCreate: serverTimestamp() }),
      }, { merge: true });
      if (editing?.id && editing.id !== code) await deleteDoc(doc(db, "coupons", editing.id));
      toast.success(editing ? "Coupon updated" : `Coupon ${code} created`);
      setEditing(undefined);
    } catch (err) {
      toast.error(err.message || "Failed to save coupon");
    } finally {
      setSaving(false);
    }
  };

  if (coupons === null) return <LoadingSpinner size="lg" label="Loading coupons…" />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-3xl font-bold text-gray-900 dark:text-white">Coupons</h2>
          <p className="text-gray-600 dark:text-gray-400 mt-1">{coupons.length} promo codes for Dashain/Tihar offers and campaigns.</p>
        </div>
        <button onClick={() => openEdit(null)} className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700">
          <Plus className="w-5 h-5" /> New coupon
        </button>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
        <input className={`${inputCls} !pl-10 !py-2.5 bg-white dark:bg-gray-800`} placeholder="Search code…"
          value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {filtered.length === 0 ? (
        <div className="text-center py-16 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
          <TicketPercent className="mx-auto h-12 w-12 text-gray-400" />
          <h3 className="mt-4 text-xl font-semibold text-gray-900 dark:text-white">No coupons yet</h3>
          <p className="text-gray-500 mt-1">Create one like DASHAIN10 for 10% off.</p>
        </div>
      ) : (
        <div className="overflow-x-auto bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-700/60 text-left">
              <tr>
                <th className="px-4 py-3">Code</th><th className="px-4 py-3">Discount</th>
                <th className="px-4 py-3">Min order</th><th className="px-4 py-3">Used</th>
                <th className="px-4 py-3">Valid</th><th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => {
                const [label, cls] = couponState(c);
                return (
                  <tr key={c.id} className="border-t dark:border-gray-700">
                    <td className="px-4 py-3">
                      <span className="font-mono font-bold text-gray-900 dark:text-white">{c.code}</span>
                      {c.description && <p className="text-xs text-gray-500">{c.description}</p>}
                    </td>
                    <td className="px-4 py-3">{c.type === "percent" ? `${c.value}% off` : `${fmtRs(c.value)} off`}
                      {c.maxDiscount > 0 && <span className="text-gray-500"> (max {fmtRs(c.maxDiscount)})</span>}</td>
                    <td className="px-4 py-3">{c.minOrder > 0 ? fmtRs(c.minOrder) : "—"}</td>
                    <td className="px-4 py-3">{c.usedCount || 0}{c.usageLimit ? ` / ${c.usageLimit}` : ""}</td>
                    <td className="px-4 py-3 text-gray-600 dark:text-gray-300">
                      {c.startsAt ? fmtDate(c.startsAt).split(",")[0] : "now"} → {c.expiresAt ? fmtDate(c.expiresAt).split(",")[0] : "no expiry"}
                    </td>
                    <td className="px-4 py-3"><span className={`px-2.5 py-0.5 text-xs font-medium rounded-full ${cls}`}>{label}</span></td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <button title="Copy code" aria-label="Copy code" className="p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"
                          onClick={() => { navigator.clipboard?.writeText(c.code); toast.success(`Copied ${c.code}`); }}>
                          <Copy className="w-4 h-4" />
                        </button>
                        <button title={c.active ? "Disable" : "Enable"} className="px-2 py-1 text-xs font-medium bg-gray-100 dark:bg-gray-700 rounded-lg"
                          onClick={() => updateDoc(doc(db, "coupons", c.id), { active: !c.active, updatedAt: serverTimestamp() })
                            .then(() => toast.success(c.active ? "Coupon disabled" : "Coupon enabled"))
                            .catch((err) => toast.error(err.message))}>
                          {c.active ? "Disable" : "Enable"}
                        </button>
                        <button title="Edit" aria-label="Edit" className="p-2 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg" onClick={() => openEdit(c)}>
                          <Edit className="w-4 h-4" />
                        </button>
                        <button title="Delete" aria-label="Delete" className="p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                          onClick={() => confirm(`Delete coupon ${c.code}?`) &&
                            deleteDoc(doc(db, "coupons", c.id)).then(() => toast.success("Coupon deleted")).catch((err) => toast.error(err.message))}>
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editing !== undefined && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2" onClick={() => setEditing(undefined)}>
          <div className="w-full max-w-lg bg-white dark:bg-gray-800 rounded-xl shadow-2xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b dark:border-gray-700">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{editing ? "Edit coupon" : "New coupon"}</h3>
              <button onClick={() => setEditing(undefined)} aria-label="Close" className="text-gray-400"><X className="w-6 h-6" /></button>
            </div>
            <form onSubmit={save} className="p-5 grid grid-cols-2 gap-4">
              <div className="col-span-2">
                <label className={labelCls}>Code *</label>
                <input className={`${inputCls} font-mono uppercase`} value={form.code} autoFocus
                  onChange={(e) => set("code", e.target.value.toUpperCase())} placeholder="DASHAIN10" required />
              </div>
              <div>
                <label className={labelCls}>Type</label>
                <select className={inputCls} value={form.type} onChange={(e) => set("type", e.target.value)}>
                  <option value="percent">Percent %</option>
                  <option value="fixed">Fixed Rs.</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Value *</label>
                <input type="number" min="0" step="any" className={inputCls} value={form.value}
                  onChange={(e) => set("value", e.target.value)} required />
              </div>
              <div>
                <label className={labelCls}>Min order (Rs.)</label>
                <input type="number" min="0" className={inputCls} value={form.minOrder} onChange={(e) => set("minOrder", e.target.value)} />
              </div>
              <div>
                <label className={labelCls}>Max discount (Rs., % type)</label>
                <input type="number" min="0" className={inputCls} value={form.maxDiscount} onChange={(e) => set("maxDiscount", e.target.value)} />
              </div>
              <div>
                <label className={labelCls}>Usage limit (0 = unlimited)</label>
                <input type="number" min="0" className={inputCls} value={form.usageLimit} onChange={(e) => set("usageLimit", e.target.value)} />
              </div>
              <div>
                <label className={labelCls}>Starts</label>
                <input type="date" className={inputCls} value={form.startsAt} onChange={(e) => set("startsAt", e.target.value)} />
              </div>
              <div>
                <label className={labelCls}>Expires</label>
                <input type="date" className={inputCls} value={form.expiresAt} onChange={(e) => set("expiresAt", e.target.value)} />
              </div>
              <div className="col-span-2">
                <label className={labelCls}>Description</label>
                <input className={inputCls} value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="Dashain offer" />
              </div>
              <label className="col-span-2 flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
                <input type="checkbox" checked={Boolean(form.active)} onChange={(e) => set("active", e.target.checked)} /> Active
              </label>
              <div className="col-span-2 flex justify-end gap-2">
                <button type="button" onClick={() => setEditing(undefined)} className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium">Cancel</button>
                <button type="submit" disabled={saving} className="px-4 py-2 bg-blue-600 text-white rounded-lg font-medium disabled:opacity-50">
                  {saving ? "Saving…" : "Save coupon"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
