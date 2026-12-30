// Pure storefront discovery logic: scheduled publishing, size charts,
// product comparison, recently viewed, back-in-stock signups.
// Safe on client and server (no Firebase imports).

export function toTimeMs(v: any): number | null {
  if (v == null || v === "") return null;
  if (typeof v === "object" && typeof v.toDate === "function") return v.toDate().getTime();
  if (typeof v === "object" && Number.isFinite(v.seconds)) return v.seconds * 1000;
  const t = typeof v === "number" ? v : Date.parse(String(v));
  return Number.isFinite(t) ? t : null;
}

/** True when publishAt is absent/past. Invalid publishAt fails closed. */
export function isPublishedAt(doc: any, now: number = Date.now()): boolean {
  if (!doc || doc.publishAt == null || doc.publishAt === "") return true;
  const t = toTimeMs(doc.publishAt);
  return t != null && t <= now;
}

/** Storefront-visible product: active (or legacy unset) and not scheduled. */
export function isLiveProduct(p: any, now: number = Date.now()): boolean {
  return Boolean(p) && (!p.status || p.status === "active") && isPublishedAt(p, now);
}

/** Storefront-visible CMS page: published and not scheduled for later. */
export function isLivePage(p: any, now: number = Date.now()): boolean {
  return Boolean(p) && p.status === "published" && isPublishedAt(p, now);
}

/** Normalise an admin datetime-local / ISO value to ISO string or null. */
export function normalizePublishAt(raw: any): string | null {
  if (raw == null || String(raw).trim() === "") return null;
  const t = toTimeMs(raw);
  if (t == null) throw new Error("Invalid publish date/time");
  return new Date(t).toISOString();
}

// --- Size chart -------------------------------------------------------------
export interface SizeChart { unit: string; columns: string[]; rows: string[][]; note?: string }

/**
 * Parse admin text: first line = header, cells separated by | or tab or
 * 2+ spaces. e.g. "Size | Chest (in) | Length (in)\nM | 38 | 27".
 * Returns null for empty input; throws on a header with no data rows.
 */
export function parseSizeChart(text: any, unit = "in", note?: string): SizeChart | null {
  const lines = String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return null;
  const split = (l: string) =>
    l.split(/\||\t|\s{2,}/).map((c) => c.trim()).filter(Boolean).slice(0, 8);
  const columns = split(lines[0]);
  if (columns.length < 2) throw new Error("Size chart needs at least two columns (use | between cells)");
  const rows = lines.slice(1, 31).map((l) => {
    const cells = split(l);
    while (cells.length < columns.length) cells.push("—");
    return cells.slice(0, columns.length).map((c) => c.slice(0, 40));
  });
  if (!rows.length) throw new Error("Size chart needs at least one size row under the header");
  return {
    unit: String(unit || "in").slice(0, 10),
    columns: columns.map((c) => c.slice(0, 40)),
    rows,
    ...(note?.trim() ? { note: note.trim().slice(0, 300) } : {}),
  };
}

/** Validate/normalise a stored sizeChart object (defensive read). */
export function normalizeSizeChart(raw: any): SizeChart | null {
  if (!raw || typeof raw !== "object") return null;
  const columns = (Array.isArray(raw.columns) ? raw.columns : [])
    .map((c: any) => String(c).slice(0, 40)).filter(Boolean).slice(0, 8);
  if (columns.length < 2) return null;
  const rows = (Array.isArray(raw.rows) ? raw.rows : []).slice(0, 30)
    .map((r: any) => (Array.isArray(r) ? r : []).slice(0, columns.length)
      .map((c: any) => String(c).slice(0, 40)))
    .filter((r: string[]) => r.some(Boolean));
  if (!rows.length) return null;
  return { unit: String(raw.unit || "in").slice(0, 10), columns, rows,
    ...(raw.note ? { note: String(raw.note).slice(0, 300) } : {}) };
}

export function sizeChartToText(chart: any): string {
  const c = normalizeSizeChart(chart);
  if (!c) return "";
  return [c.columns.join(" | "), ...c.rows.map((r) => r.join(" | "))].join("\n");
}

// --- Compare / recently viewed (id lists, newest first) ---------------------
export const MAX_COMPARE = 4;
export const MAX_RECENT = 12;

export function toggleCompare(ids: string[], id: string): { ids: string[]; added: boolean; full: boolean } {
  const list = [...new Set((ids || []).filter(Boolean))];
  if (list.includes(id)) return { ids: list.filter((x) => x !== id), added: false, full: false };
  if (list.length >= MAX_COMPARE) return { ids: list, added: false, full: true };
  return { ids: [...list, id], added: true, full: false };
}

export function pushRecentlyViewed<T extends { id: string }>(
  items: T[], item: T, max = MAX_RECENT,
): T[] {
  if (!item?.id) return items || [];
  return [item, ...(items || []).filter((i) => i.id !== item.id)].slice(0, max);
}

/** Rows for the comparison table, in display order. Pure. */
export function comparisonRows(products: any[]): Array<{ label: string; values: string[] }> {
  const list = (products || []).filter(Boolean);
  const price = (p: any) => {
    const sale = Number(p.salePrice), base = Number(p.price) || 0;
    return sale > 0 && sale < base ? sale : base;
  };
  const join = (v: any) => (Array.isArray(v) && v.length ? v.join(", ") : "—");
  const rows: Array<[string, (p: any) => string]> = [
    ["Price", (p) => `Rs. ${price(p).toLocaleString("en-IN")}`],
    ["Regular price", (p) => `Rs. ${(Number(p.price) || 0).toLocaleString("en-IN")}`],
    ["Availability", (p) => (Number(p.stock) > 0 ? `In stock (${Number(p.stock)})` : "Out of stock")],
    ["Category", (p) => p.categoryName || "—"],
    ["Brand", (p) => p.brandName || p.brand || "—"],
    ["Sizes", (p) => join(p.sizes)],
    ["Colours", (p) => join(p.colors || p.colours)],
    ["Rating", (p) => (Number(p.reviewCount) > 0 ? `${Number(p.rating) || 0} (${p.reviewCount})` : "No reviews yet")],
    ["SKU", (p) => p.sku || "—"],
    ["Description", (p) => String(p.description || "—").slice(0, 300)],
  ];
  return rows.map(([label, fn]) => ({ label, values: list.map(fn) }));
}

// --- Back-in-stock ----------------------------------------------------------
export interface StockAlertInput { productId: string; email: string; phone: string; name: string }

export function validateStockAlert(raw: any): StockAlertInput {
  const productId = String(raw?.productId || "").trim().slice(0, 128);
  const email = String(raw?.email || "").trim().toLowerCase().slice(0, 160);
  let phone = String(raw?.phone || "").replace(/[^\d]/g, "");
  if (phone.startsWith("977") && phone.length === 13) phone = phone.slice(3);
  const name = String(raw?.name || "").trim().slice(0, 120);
  if (!productId) throw new Error("Product is required");
  const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
  const phoneOk = /^9[678]\d{8}$/.test(phone);
  if (email && !emailOk) throw new Error("Enter a valid email address");
  if (phone && !phoneOk) throw new Error("Enter a valid Nepal mobile number (98XXXXXXXX)");
  if (!emailOk && !phoneOk) throw new Error("Enter an email or Nepal mobile number to notify");
  return { productId, email: emailOk ? email : "", phone: phoneOk ? phone : "", name };
}

/** Pending alerts that a restock of `productId` should notify. Pure. */
export function alertsToNotify(alerts: any[], productId: string, currentStock: number): any[] {
  if (!(Number(currentStock) > 0)) return [];
  const seen = new Set<string>();
  return (alerts || []).filter((a) => {
    if (a?.productId !== productId || a?.status !== "pending") return false;
    const key = `${a.email || ""}|${a.phone || ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
