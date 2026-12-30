"use client";

import { useEffect, useMemo, useState } from "react";
import {
  collection, onSnapshot, addDoc, updateDoc, deleteDoc, doc, serverTimestamp,
  query, orderBy, limit,
} from "firebase/firestore";
import {
  Wallet, Plus, Edit, Trash2, Download, Printer, TrendingUp, TrendingDown,
  Banknote, Receipt, BookOpen, History,
} from "lucide-react";
import toast from "react-hot-toast";
import AdminOnly from "../components/AdminOnly";
import { db } from "@/lib/firestore/firebase";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { fmtRs, fmtDate, downloadText, inputCls, labelCls, cardCls } from "../products/components/shared";
import { resolveDateRange, inRange } from "@/lib/admin/analytics";
import {
  EXPENSE_CATEGORIES, validateExpense, validateCashbookEntry,
  summarizeFinance, cashbookWithBalance, codOutstandingOrders,
} from "@/lib/admin/finance";
import { rowsToCsv, objectsToCsv, exportFilename, escHtml } from "@/lib/admin/bulk";

/**
 * Finance: expenses (financeExpenses), cashbook (cashbook), COD outstanding
 * (from orders), P&L summary (delivered online + POS revenue − expenses).
 * CSV export + print-window PDF (browser "Save as PDF"). auditLogs read-only.
 * NOTE: financeExpenses/cashbook/auditLogs need Firestore rules (separate).
 */
const RANGES = [["today", "Today"], ["7d", "7 days"], ["30d", "30 days"], ["90d", "90 days"], ["all", "All time"], ["custom", "Custom"]];
const todayStr = () => new Date().toISOString().slice(0, 10);
const emptyExpense = { title: "", category: "Other", amount: "", date: todayStr(), paymentMethod: "cash", note: "" };
const emptyCash = { type: "in", amount: "", date: todayStr(), category: "Sale", note: "", ref: "" };

function useCollection(name, onError) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    if (!db) { setRows([]); return undefined; }
    return onSnapshot(
      collection(db, name),
      (snap) => setRows(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => { setRows([]); onError?.(name, err); }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);
  return rows;
}

export default function FinancePage() {
  const [rangeKey, setRangeKey] = useState("30d");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [tab, setTab] = useState("expenses");
  const [expenseForm, setExpenseForm] = useState(emptyExpense);
  const [editingExpense, setEditingExpense] = useState(null);
  const [cashForm, setCashForm] = useState(emptyCash);
  const [editingCash, setEditingCash] = useState(null);
  const [audit, setAudit] = useState([]);
  const [saving, setSaving] = useState(false);

  const warn = (name, err) =>
    toast.error(`Could not load ${name}: ${err.message} (Firestore rules for "${name}" may be missing)`, { id: `fin-${name}` });
  const expenses = useCollection("financeExpenses", warn);
  const cashbook = useCollection("cashbook", warn);
  const orders = useCollection("orders");
  const sales = useCollection("sales");

  useEffect(() => {
    if (!db) return undefined;
    return onSnapshot(
      query(collection(db, "auditLogs"), orderBy("timestampCreate", "desc"), limit(10)),
      (snap) => setAudit(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setAudit([]) // read-only panel; rules may not expose auditLogs yet
    );
  }, []);

  const range = useMemo(() => resolveDateRange(rangeKey, from, to), [rangeKey, from, to]);
  const summary = useMemo(
    () => summarizeFinance({ orders: orders || [], sales: sales || [], expenses: expenses || [], cashbook: cashbook || [], range }),
    [orders, sales, expenses, cashbook, range]
  );
  const codDue = useMemo(() => codOutstandingOrders(orders || [], range), [orders, range]);
  const rangedExpenses = useMemo(
    () => (expenses || []).filter((e) => inRange(e.date || e.timestampCreate, range))
      .sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))),
    [expenses, range]
  );
  const rangedCash = useMemo(
    () => cashbookWithBalance((cashbook || []).filter((e) => inRange(e.date || e.timestampCreate, range))).reverse(),
    [cashbook, range]
  );

  const saveExpense = async (e) => {
    e.preventDefault();
    const errors = validateExpense(expenseForm);
    if (errors.length) return toast.error(errors[0]);
    const data = {
      title: expenseForm.title.trim(), category: expenseForm.category,
      amount: Number(expenseForm.amount), date: expenseForm.date || todayStr(),
      paymentMethod: expenseForm.paymentMethod, note: expenseForm.note.trim(),
      updatedAt: serverTimestamp(),
    };
    setSaving(true);
    try {
      if (editingExpense) await updateDoc(doc(db, "financeExpenses", editingExpense), data);
      else await addDoc(collection(db, "financeExpenses"), { ...data, timestampCreate: serverTimestamp() });
      toast.success(editingExpense ? "Expense updated" : "Expense added");
      setExpenseForm(emptyExpense); setEditingExpense(null);
    } catch (err) { toast.error(err.message); } finally { setSaving(false); }
  };

  const saveCash = async (e) => {
    e.preventDefault();
    const errors = validateCashbookEntry(cashForm);
    if (errors.length) return toast.error(errors[0]);
    const data = {
      type: cashForm.type, amount: Number(cashForm.amount), date: cashForm.date || todayStr(),
      category: cashForm.category.trim() || "Other", note: cashForm.note.trim(), ref: cashForm.ref.trim(),
      updatedAt: serverTimestamp(),
    };
    setSaving(true);
    try {
      if (editingCash) await updateDoc(doc(db, "cashbook", editingCash), data);
      else await addDoc(collection(db, "cashbook"), { ...data, timestampCreate: serverTimestamp() });
      toast.success(editingCash ? "Cashbook entry updated" : "Cashbook entry added");
      setCashForm(emptyCash); setEditingCash(null);
    } catch (err) { toast.error(err.message); } finally { setSaving(false); }
  };

  const remove = (coll, id, label) => {
    if (!confirm(`Delete this ${label}?`)) return;
    deleteDoc(doc(db, coll, id)).then(() => toast.success("Deleted")).catch((err) => toast.error(err.message));
  };

  const exportCsv = () => {
    downloadText(exportFilename("finance"), rowsToCsv([
      ["Finance report", rangeKey, from, to],
      ["Online revenue (delivered)", summary.onlineRevenue],
      ["POS revenue", summary.posRevenue],
      ["Gross revenue", summary.grossRevenue],
      ["Expenses", summary.expensesTotal],
      ["Net profit", summary.netProfit],
      ["COD outstanding", summary.codDue],
      ["Cash in", summary.cashIn], ["Cash out", summary.cashOut], ["Cash balance", summary.cashBalance],
      [],
      ["Expenses by category", "Amount"],
      ...summary.expensesByCategory,
      [],
    ]) + "\r\n" + objectsToCsv(
      rangedExpenses.map((e) => ({ date: e.date, title: e.title, category: e.category, amount: e.amount, method: e.paymentMethod, note: e.note })),
      [{ key: "date", label: "Date" }, { key: "title", label: "Expense" }, { key: "category", label: "Category" },
       { key: "amount", label: "Amount" }, { key: "method", label: "Method" }, { key: "note", label: "Note" }]
    ));
    toast.success("Finance CSV downloaded");
  };

  const exportPdf = () => {
    const w = window.open("", "_blank");
    if (!w) return toast.error("Allow popups to print / save the PDF report");
    const row = (a, b) => `<tr><td>${escHtml(a)}</td><td style="text-align:right">${escHtml(b)}</td></tr>`;
    w.document.write(`<!doctype html><html><head><title>Finance report</title>
      <style>body{font-family:system-ui,sans-serif;padding:32px;color:#111}table{width:100%;border-collapse:collapse;margin:12px 0}
      td,th{border-bottom:1px solid #ddd;padding:6px 4px;text-align:left}h1{font-size:20px}h2{font-size:15px;margin-top:24px}</style></head><body>
      <h1>Finance report (${escHtml(rangeKey)}${from ? ` ${escHtml(from)} → ${escHtml(to)}` : ""})</h1>
      <p>Generated ${escHtml(new Date().toLocaleString())}</p>
      <table>${row("Online revenue (delivered)", fmtRs(summary.onlineRevenue))}
      ${row("POS revenue", fmtRs(summary.posRevenue))}${row("Gross revenue", fmtRs(summary.grossRevenue))}
      ${row("Expenses", fmtRs(summary.expensesTotal))}${row("Net profit", fmtRs(summary.netProfit))}
      ${row("COD outstanding", fmtRs(summary.codDue))}${row("Cash balance (in − out)", fmtRs(summary.cashBalance))}</table>
      <h2>Expenses</h2><table><tr><th>Date</th><th>Title</th><th>Category</th><th style="text-align:right">Amount</th></tr>
      ${rangedExpenses.map((e) => `<tr><td>${escHtml(e.date)}</td><td>${escHtml(e.title)}</td><td>${escHtml(e.category)}</td><td style="text-align:right">${escHtml(fmtRs(e.amount))}</td></tr>`).join("")}
      </table><h2>COD outstanding (${codDue.length} orders)</h2>
      <table><tr><th>Order</th><th>Customer</th><th style="text-align:right">Due</th></tr>
      ${codDue.map(({ order, due }) => `<tr><td>${escHtml(String(order.id).slice(0, 8))}</td><td>${escHtml(order.customerInfo?.name || order.customerName || "")} ${escHtml(order.customerInfo?.phone || order.customerPhone || "")}</td><td style="text-align:right">${escHtml(fmtRs(due))}</td></tr>`).join("")}
      </table><script>window.onload=()=>window.print()<\/script></body></html>`);
    w.document.close();
  };

  if (expenses === null || cashbook === null || orders === null) {
    return <LoadingSpinner size="lg" label="Loading finance…" />;
  }

  const cards = [
    ["Gross revenue", fmtRs(summary.grossRevenue), `Online ${fmtRs(summary.onlineRevenue)} · POS ${fmtRs(summary.posRevenue)}`, TrendingUp, "text-green-600 bg-green-100"],
    ["Expenses", fmtRs(summary.expensesTotal), `${summary.expenseCount} entries in range`, Receipt, "text-red-600 bg-red-100"],
    ["Net profit", fmtRs(summary.netProfit), `${summary.marginPct.toFixed(1)}% margin`, summary.netProfit >= 0 ? TrendingUp : TrendingDown, summary.netProfit >= 0 ? "text-green-600 bg-green-100" : "text-red-600 bg-red-100"],
    ["COD outstanding", fmtRs(summary.codDue), `${codDue.length} orders to collect · collected ${fmtRs(summary.codCollected)}`, Banknote, "text-amber-600 bg-amber-100"],
    ["Cash balance", fmtRs(summary.cashBalance), `In ${fmtRs(summary.cashIn)} · Out ${fmtRs(summary.cashOut)}`, Wallet, "text-blue-600 bg-blue-100"],
  ];

  return (
    <AdminOnly>
      <main className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Finance</h1>
            <p className="text-gray-600 dark:text-gray-400 mt-1">Expenses, cashbook, COD collection and profit &amp; loss.</p>
          </div>
          <div className="flex gap-2">
            <button onClick={exportCsv} className="flex items-center gap-2 px-3 py-2.5 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium text-gray-800 dark:text-gray-100">
              <Download className="w-4 h-4" /> CSV
            </button>
            <button onClick={exportPdf} className="flex items-center gap-2 px-3 py-2.5 bg-blue-600 text-white rounded-lg font-medium">
              <Printer className="w-4 h-4" /> PDF / Print
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {RANGES.map(([key, label]) => (
            <button key={key} onClick={() => setRangeKey(key)}
              className={`px-3 py-1.5 rounded-full text-sm font-medium border ${rangeKey === key
                ? "bg-blue-600 text-white border-blue-600"
                : "bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600"}`}>
              {label}
            </button>
          ))}
          {rangeKey === "custom" && (
            <>
              <input type="date" aria-label="From date" className={`${inputCls} !w-auto !py-1.5`} value={from} onChange={(e) => setFrom(e.target.value)} />
              <span className="text-gray-500">to</span>
              <input type="date" aria-label="To date" className={`${inputCls} !w-auto !py-1.5`} value={to} onChange={(e) => setTo(e.target.value)} />
            </>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
          {cards.map(([label, value, sub, Icon, cls]) => (
            <div key={label} className={cardCls}>
              <div className="flex items-center justify-between">
                <p className="text-sm text-gray-500">{label}</p>
                <span className={`p-2 rounded-full ${cls}`}><Icon className="w-5 h-5" /></span>
              </div>
              <p className="text-xl font-bold text-gray-900 dark:text-white mt-1">{value}</p>
              <p className="text-xs text-gray-500 mt-1">{sub}</p>
            </div>
          ))}
        </div>

        {summary.expensesByCategory.length > 0 && (
          <section className={cardCls}>
            <h3 className="font-semibold text-gray-900 dark:text-white mb-2">Expenses by category</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {summary.expensesByCategory.map(([cat, amt]) => (
                <div key={cat} className="rounded-lg bg-gray-50 dark:bg-gray-700/50 p-3">
                  <p className="text-xs text-gray-500">{cat}</p>
                  <p className="font-semibold text-gray-900 dark:text-white">{fmtRs(amt)}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        <div className="flex gap-2">
          {[["expenses", "Expenses", Receipt], ["cashbook", "Cashbook", BookOpen], ["cod", `COD outstanding (${codDue.length})`, Banknote]].map(([key, label, Icon]) => (
            <button key={key} onClick={() => setTab(key)}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg font-medium border ${tab === key
                ? "bg-blue-600 text-white border-blue-600"
                : "bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600"}`}>
              <Icon className="w-4 h-4" /> {label}
            </button>
          ))}
        </div>

        {tab === "expenses" && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <form onSubmit={saveExpense} className={`${cardCls} space-y-3`}>
              <h3 className="font-semibold text-gray-900 dark:text-white">{editingExpense ? "Edit expense" : "Add expense"}</h3>
              <div><label className={labelCls}>Title *</label>
                <input className={inputCls} value={expenseForm.title} required onChange={(e) => setExpenseForm({ ...expenseForm, title: e.target.value })} placeholder="Shop rent" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls}>Amount (Rs.) *</label>
                  <input type="number" min="0" step="0.01" className={inputCls} value={expenseForm.amount} required onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })} /></div>
                <div><label className={labelCls}>Date</label>
                  <input type="date" className={inputCls} value={expenseForm.date} onChange={(e) => setExpenseForm({ ...expenseForm, date: e.target.value })} /></div>
                <div><label className={labelCls}>Category</label>
                  <select className={inputCls} value={expenseForm.category} onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })}>
                    {EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                  </select></div>
                <div><label className={labelCls}>Paid by</label>
                  <select className={inputCls} value={expenseForm.paymentMethod} onChange={(e) => setExpenseForm({ ...expenseForm, paymentMethod: e.target.value })}>
                    {["cash", "esewa", "fonepay", "khalti", "bank", "card"].map((m) => <option key={m}>{m}</option>)}
                  </select></div>
              </div>
              <div><label className={labelCls}>Note</label>
                <input className={inputCls} value={expenseForm.note} onChange={(e) => setExpenseForm({ ...expenseForm, note: e.target.value })} /></div>
              <div className="flex gap-2">
                <button disabled={saving} className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg font-medium disabled:opacity-50">
                  <Plus className="w-4 h-4" /> {saving ? "Saving…" : editingExpense ? "Save changes" : "Add expense"}
                </button>
                {editingExpense && (
                  <button type="button" onClick={() => { setEditingExpense(null); setExpenseForm(emptyExpense); }}
                    className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium">Cancel</button>
                )}
              </div>
            </form>
            <section className="lg:col-span-2 overflow-x-auto bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-700/60 text-left"><tr>
                  <th className="px-4 py-3">Date</th><th className="px-4 py-3">Expense</th>
                  <th className="px-4 py-3">Category</th><th className="px-4 py-3 text-right">Amount</th><th className="px-4 py-3">Actions</th>
                </tr></thead>
                <tbody>
                  {rangedExpenses.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-500">No expenses in this range.</td></tr>}
                  {rangedExpenses.map((e) => (
                    <tr key={e.id} className="border-t dark:border-gray-700">
                      <td className="px-4 py-3">{e.date || fmtDate(e.timestampCreate).split(",")[0]}</td>
                      <td className="px-4 py-3 font-medium text-gray-900 dark:text-white">{e.title}{e.note ? <span className="block text-xs text-gray-500 font-normal">{e.note}</span> : null}</td>
                      <td className="px-4 py-3">{e.category} · {e.paymentMethod || "cash"}</td>
                      <td className="px-4 py-3 text-right font-semibold">{fmtRs(e.amount)}</td>
                      <td className="px-4 py-3"><div className="flex gap-1">
                        <button aria-label="Edit expense" className="p-2 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg"
                          onClick={() => { setEditingExpense(e.id); setExpenseForm({ ...emptyExpense, ...e, amount: String(e.amount ?? "") }); }}><Edit className="w-4 h-4" /></button>
                        <button aria-label="Delete expense" className="p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                          onClick={() => remove("financeExpenses", e.id, "expense")}><Trash2 className="w-4 h-4" /></button>
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        )}

        {tab === "cashbook" && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <form onSubmit={saveCash} className={`${cardCls} space-y-3`}>
              <h3 className="font-semibold text-gray-900 dark:text-white">{editingCash ? "Edit entry" : "Add cashbook entry"}</h3>
              <div className="grid grid-cols-2 gap-2">
                {[["in", "Cash in"], ["out", "Cash out"]].map(([v, label]) => (
                  <button type="button" key={v} onClick={() => setCashForm({ ...cashForm, type: v })}
                    className={`px-3 py-2 rounded-lg font-medium border ${cashForm.type === v
                      ? v === "in" ? "bg-green-600 text-white border-green-600" : "bg-red-600 text-white border-red-600"
                      : "bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600"}`}>{label}</button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls}>Amount (Rs.) *</label>
                  <input type="number" min="0" step="0.01" className={inputCls} value={cashForm.amount} required onChange={(e) => setCashForm({ ...cashForm, amount: e.target.value })} /></div>
                <div><label className={labelCls}>Date</label>
                  <input type="date" className={inputCls} value={cashForm.date} onChange={(e) => setCashForm({ ...cashForm, date: e.target.value })} /></div>
              </div>
              <div><label className={labelCls}>Note *</label>
                <input className={inputCls} value={cashForm.note} required onChange={(e) => setCashForm({ ...cashForm, note: e.target.value })} placeholder="COD collected from rider" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls}>Category</label>
                  <input className={inputCls} value={cashForm.category} onChange={(e) => setCashForm({ ...cashForm, category: e.target.value })} /></div>
                <div><label className={labelCls}>Ref (order/bill)</label>
                  <input className={inputCls} value={cashForm.ref} onChange={(e) => setCashForm({ ...cashForm, ref: e.target.value })} /></div>
              </div>
              <div className="flex gap-2">
                <button disabled={saving} className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg font-medium disabled:opacity-50">
                  <Plus className="w-4 h-4" /> {saving ? "Saving…" : editingCash ? "Save changes" : "Add entry"}
                </button>
                {editingCash && (
                  <button type="button" onClick={() => { setEditingCash(null); setCashForm(emptyCash); }}
                    className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg font-medium">Cancel</button>
                )}
              </div>
            </form>
            <section className="lg:col-span-2 overflow-x-auto bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-700/60 text-left"><tr>
                  <th className="px-4 py-3">Date</th><th className="px-4 py-3">Note</th>
                  <th className="px-4 py-3 text-right">In</th><th className="px-4 py-3 text-right">Out</th>
                  <th className="px-4 py-3 text-right">Balance</th><th className="px-4 py-3">Actions</th>
                </tr></thead>
                <tbody>
                  {rangedCash.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-500">No cashbook entries in this range.</td></tr>}
                  {rangedCash.map(({ entry: e, balance }) => (
                    <tr key={e.id} className="border-t dark:border-gray-700">
                      <td className="px-4 py-3">{e.date || fmtDate(e.timestampCreate).split(",")[0]}</td>
                      <td className="px-4 py-3 font-medium text-gray-900 dark:text-white">{e.note}
                        <span className="block text-xs text-gray-500 font-normal">{e.category}{e.ref ? ` · ${e.ref}` : ""}</span></td>
                      <td className="px-4 py-3 text-right text-green-600">{e.type === "in" ? fmtRs(e.amount) : "—"}</td>
                      <td className="px-4 py-3 text-right text-red-600">{e.type === "out" ? fmtRs(e.amount) : "—"}</td>
                      <td className="px-4 py-3 text-right font-semibold">{fmtRs(balance)}</td>
                      <td className="px-4 py-3"><div className="flex gap-1">
                        <button aria-label="Edit entry" className="p-2 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg"
                          onClick={() => { setEditingCash(e.id); setCashForm({ ...emptyCash, ...e, amount: String(e.amount ?? "") }); }}><Edit className="w-4 h-4" /></button>
                        <button aria-label="Delete entry" className="p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                          onClick={() => remove("cashbook", e.id, "cashbook entry")}><Trash2 className="w-4 h-4" /></button>
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        )}

        {tab === "cod" && (
          <section className="overflow-x-auto bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-gray-700/60 text-left"><tr>
                <th className="px-4 py-3">Order</th><th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Status</th><th className="px-4 py-3">Placed</th>
                <th className="px-4 py-3 text-right">Due</th><th className="px-4 py-3">Open</th>
              </tr></thead>
              <tbody>
                {codDue.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-500">No COD money outstanding in this range. 🎉</td></tr>}
                {codDue.map(({ order, due }) => (
                  <tr key={order.id} className="border-t dark:border-gray-700">
                    <td className="px-4 py-3 font-mono text-xs">{String(order.id).slice(0, 8)}…</td>
                    <td className="px-4 py-3 font-medium text-gray-900 dark:text-white">
                      {order.customerInfo?.name || order.customerName || "—"}
                      <span className="block text-xs text-gray-500 font-normal">{order.customerInfo?.phone || order.customerPhone || ""}</span>
                    </td>
                    <td className="px-4 py-3 capitalize">{order.status || "pending"}</td>
                    <td className="px-4 py-3">{fmtDate(order.timestampCreate)}</td>
                    <td className="px-4 py-3 text-right font-semibold text-amber-600">{fmtRs(due)}</td>
                    <td className="px-4 py-3">
                      <a className="text-blue-600 font-medium" href={`/admin/orders?search=${encodeURIComponent(order.customerInfo?.phone || order.customerPhone || order.id)}`}>
                        Orders →
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {audit.length > 0 && (
          <section className={cardCls}>
            <h3 className="font-semibold text-gray-900 dark:text-white mb-2 flex items-center gap-2">
              <History className="w-4 h-4" /> Recent audit log (read-only)
            </h3>
            <ul className="text-sm space-y-1">
              {audit.map((a) => (
                <li key={a.id} className="flex flex-wrap gap-x-3 text-gray-600 dark:text-gray-300">
                  <span>{fmtDate(a.timestampCreate)}</span>
                  <span className="font-medium text-gray-900 dark:text-white">{a.action || a.type || "event"}</span>
                  <span>{a.actorEmail || a.actor || ""}</span>
                  <span className="truncate">{a.details || a.message || ""}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </AdminOnly>
  );
}
