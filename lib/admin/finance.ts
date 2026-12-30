/** Pure finance logic. Collections: financeExpenses {title, category, amount,
 * date, note, paymentMethod}, cashbook {type: in|out, amount, date, note,
 * category, ref}. Orders/sales feed revenue via lib/admin/analytics. */
import { aggregateOrders, codOutstandingOrders, inRange, toDateSafe, type DateRange } from "./analytics";

export const EXPENSE_CATEGORIES = [
  "Rent", "Salary", "Stock purchase", "Delivery", "Marketing",
  "Utilities", "Packaging", "Transport", "Fees & tax", "Other",
] as const;

export function validateExpense(input: { title?: string; amount?: unknown; date?: string }): string[] {
  const errors: string[] = [];
  if (!String(input.title || "").trim()) errors.push("Expense title is required");
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) errors.push("Amount must be greater than 0");
  if (input.date && Number.isNaN(new Date(input.date).getTime())) errors.push("Date is invalid");
  return errors;
}

export function validateCashbookEntry(input: { type?: string; amount?: unknown; note?: string }): string[] {
  const errors: string[] = [];
  if (!["in", "out"].includes(String(input.type || ""))) errors.push("Type must be cash in or cash out");
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) errors.push("Amount must be greater than 0");
  if (!String(input.note || "").trim()) errors.push("Note is required so the entry is traceable");
  return errors;
}

const entryDate = (e: any) => e?.date || e?.timestampCreate || e?.createdAt;

export interface FinanceSummary {
  onlineRevenue: number; posRevenue: number; grossRevenue: number;
  expensesTotal: number; expensesByCategory: [string, number][];
  cashIn: number; cashOut: number; cashBalance: number;
  codDue: number; codCollected: number; netProfit: number; marginPct: number;
  expenseCount: number; cashbookCount: number;
}

export function summarizeFinance(input: {
  orders?: any[]; sales?: any[]; expenses?: any[]; cashbook?: any[];
  range?: DateRange;
}): FinanceSummary {
  const range = input.range || { start: null, end: null };
  const agg = aggregateOrders(input.orders || [], input.sales || [], range);
  const expenses = (input.expenses || []).filter((e) => inRange(entryDate(e), range));
  const cashbook = (input.cashbook || []).filter((e) => inRange(entryDate(e), range));

  const byCat = new Map<string, number>();
  let expensesTotal = 0;
  for (const e of expenses) {
    const amt = Number(e?.amount) || 0;
    expensesTotal += amt;
    const cat = String(e?.category || "Other");
    byCat.set(cat, (byCat.get(cat) || 0) + amt);
  }
  let cashIn = 0, cashOut = 0;
  for (const e of cashbook) {
    const amt = Math.abs(Number(e?.amount) || 0);
    if (e?.type === "in") cashIn += amt; else if (e?.type === "out") cashOut += amt;
  }
  const grossRevenue = agg.revenue + agg.posRevenue;
  const netProfit = grossRevenue - expensesTotal;
  return {
    onlineRevenue: agg.revenue, posRevenue: agg.posRevenue, grossRevenue,
    expensesTotal,
    expensesByCategory: [...byCat.entries()].sort((a, b) => b[1] - a[1]),
    cashIn, cashOut, cashBalance: cashIn - cashOut,
    codDue: agg.codDue, codCollected: agg.codCollected,
    netProfit,
    marginPct: grossRevenue > 0 ? (netProfit / grossRevenue) * 100 : 0,
    expenseCount: expenses.length, cashbookCount: cashbook.length,
  };
}

/** Running cashbook balance (oldest -> newest), for the ledger view. */
export function cashbookWithBalance(entries: any[]): { entry: any; balance: number }[] {
  const sorted = [...(entries || [])].sort(
    (a, b) => (toDateSafe(entryDate(a))?.getTime() || 0) - (toDateSafe(entryDate(b))?.getTime() || 0)
  );
  let balance = 0;
  return sorted.map((entry) => {
    const amt = Math.abs(Number(entry?.amount) || 0);
    balance += entry?.type === "in" ? amt : entry?.type === "out" ? -amt : 0;
    return { entry, balance };
  });
}

export { codOutstandingOrders };
