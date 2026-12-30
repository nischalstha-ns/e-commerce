/** Pure analytics aggregates shared by /admin/analytics and /admin/finance.
 * Revenue counts DELIVERED orders only; COD outstanding excludes
 * cancelled/rejected and already-paid orders. */

export type RangeKey = "today" | "7d" | "30d" | "90d" | "all" | "custom";
export interface DateRange { start: Date | null; end: Date | null }

export function toDateSafe(v: unknown): Date | null {
  if (!v) return null;
  if (typeof (v as any)?.toDate === "function") {
    const d = (v as any).toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
  }
  if (typeof (v as any)?.seconds === "number") return new Date((v as any).seconds * 1000);
  const d = new Date(v as any);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function resolveDateRange(range: RangeKey, from = "", to = "", now = new Date()): DateRange {
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (range) {
    case "today": return { start: startOfToday, end: endOfToday };
    case "7d": return { start: new Date(startOfToday.getTime() - 6 * 864e5), end: endOfToday };
    case "30d": return { start: new Date(startOfToday.getTime() - 29 * 864e5), end: endOfToday };
    case "90d": return { start: new Date(startOfToday.getTime() - 89 * 864e5), end: endOfToday };
    case "custom": {
      let start = from ? new Date(`${from}T00:00:00`) : null;
      let end = to ? new Date(`${to}T23:59:59.999`) : null;
      if (start && Number.isNaN(start.getTime())) start = null;
      if (end && Number.isNaN(end.getTime())) end = null;
      if (start && end && start > end) [start, end] = [new Date(end.getFullYear(), end.getMonth(), end.getDate()), new Date(start.getFullYear(), start.getMonth(), start.getDate(), 23, 59, 59, 999)];
      return { start, end };
    }
    default: return { start: null, end: null };
  }
}

export function inRange(v: unknown, range: DateRange): boolean {
  const d = toDateSafe(v);
  if (!d) return !range.start && !range.end;
  if (range.start && d < range.start) return false;
  if (range.end && d > range.end) return false;
  return true;
}

export const normStatus = (o: any): string =>
  o?.status === "processing" ? "accepted" : String(o?.status || "pending").toLowerCase();

export const orderTotal = (o: any): number => Number(o?.total ?? o?.totalAmount) || 0;

export const isCodOrder = (o: any): boolean =>
  ["cash", "cod", "cash_on_delivery", "cash on delivery"].includes(
    String(o?.paymentMethod || "cash").toLowerCase().trim()
  );

export const isDeadOrder = (o: any): boolean => ["cancelled", "canceled", "rejected"].includes(normStatus(o));

/** Amount still to collect on a COD order (0 when paid/dead/not COD). */
export function codOutstandingFor(o: any): number {
  if (!isCodOrder(o) || isDeadOrder(o) || o?.paymentStatus === "paid") return 0;
  const due = orderTotal(o) - (Number(o?.paidAmount) || 0);
  return Math.max(0, due);
}

export interface OrderAggregates {
  orderCount: number; deliveredCount: number; revenue: number; pipeline: number;
  codDue: number; codCollected: number; avgOrder: number;
  byStatus: Record<string, number>; cancelled: number; cancelRate: number;
  topSellers: { name: string; units: number; revenue: number }[];
  days: [string, number][];
}

export function aggregateOrders(orders: any[], sales: any[] = [], range: DateRange = { start: null, end: null }): OrderAggregates & { posRevenue: number; posCount: number } {
  const ranged = (orders || []).filter((o) => inRange(o?.timestampCreate ?? o?.createdAt, range));
  const rangedSales = (sales || []).filter((s) => inRange(s?.timestampCreate ?? s?.createdAt, range));
  const delivered = ranged.filter((o) => normStatus(o) === "delivered");
  const revenue = delivered.reduce((s, o) => s + orderTotal(o), 0);
  const pipeline = ranged
    .filter((o) => ["pending", "accepted", "shipped"].includes(normStatus(o)))
    .reduce((s, o) => s + orderTotal(o), 0);
  const codDue = ranged.reduce((s, o) => s + codOutstandingFor(o), 0);
  const codCollected = ranged
    .filter((o) => o?.paymentStatus === "paid")
    .reduce((s, o) => s + (Number(o?.paidAmount) || orderTotal(o)), 0);
  const posRevenue = rangedSales.reduce((s, x) => s + (Number(x?.total) || 0), 0);

  const byItem = new Map<string, { name: string; units: number; revenue: number }>();
  const addItems = (items: any[]) => {
    for (const it of items || []) {
      const key = it?.productId || it?.id || it?.sku || it?.name;
      if (!key) continue;
      const qty = Number(it?.quantity) || 0;
      const cur = byItem.get(String(key)) || { name: it?.name || String(key), units: 0, revenue: 0 };
      cur.units += qty;
      cur.revenue += qty * (Number(it?.price) || 0);
      byItem.set(String(key), cur);
    }
  };
  delivered.forEach((o) => addItems(o.items));
  rangedSales.forEach((s) => addItems(s.items));

  const byDay = new Map<string, number>();
  const addDay = (v: unknown, amount: number) => {
    const d = toDateSafe(v);
    if (!d) return;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    byDay.set(key, (byDay.get(key) || 0) + amount);
  };
  delivered.forEach((o) => addDay(o.timestampCreate ?? o.createdAt, orderTotal(o)));
  rangedSales.forEach((s) => addDay(s.timestampCreate ?? s.createdAt, Number(s.total) || 0));

  const byStatus: Record<string, number> = {};
  ranged.forEach((o) => { const s = normStatus(o); byStatus[s] = (byStatus[s] || 0) + 1; });
  const cancelled = (byStatus.cancelled || 0) + (byStatus.canceled || 0) + (byStatus.rejected || 0);

  return {
    orderCount: ranged.length, deliveredCount: delivered.length, revenue, pipeline,
    codDue, codCollected, posRevenue, posCount: rangedSales.length,
    avgOrder: delivered.length ? revenue / delivered.length : 0,
    topSellers: [...byItem.values()].sort((a, b) => b.units - a.units || b.revenue - a.revenue).slice(0, 10),
    days: [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-31),
    byStatus, cancelled,
    cancelRate: ranged.length ? (cancelled / ranged.length) * 100 : 0,
  };
}

/** COD orders still owing money, oldest first. */
export function codOutstandingOrders(orders: any[], range: DateRange = { start: null, end: null }) {
  return (orders || [])
    .filter((o) => inRange(o?.timestampCreate ?? o?.createdAt, range) && codOutstandingFor(o) > 0)
    .map((o) => ({ order: o, due: codOutstandingFor(o) }))
    .sort((a, b) => (toDateSafe(a.order.timestampCreate)?.getTime() || 0) - (toDateSafe(b.order.timestampCreate)?.getTime() || 0));
}
