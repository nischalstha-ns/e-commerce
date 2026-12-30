/** Pure ranking/filtering for admin global search (Firestore has no
 * substring search, so bounded collections are fetched and ranked here). */

export type SearchKind = "product" | "order" | "customer" | "page";
export interface SearchResult {
  kind: SearchKind; id: string; title: string; subtitle: string; href: string; score: number;
}

const norm = (v: unknown) => String(v ?? "").toLowerCase().trim();

/** Score: exact id > starts-with > word-start > substring. 0 = no match. */
export function matchScore(term: string, fields: unknown[]): number {
  const t = norm(term);
  if (!t) return 0;
  let best = 0;
  for (const f of fields) {
    const s = norm(f);
    if (!s) continue;
    if (s === t) best = Math.max(best, 100);
    else if (s.startsWith(t)) best = Math.max(best, 80);
    else if (s.split(/[\s\-_/]+/).some((w) => w.startsWith(t))) best = Math.max(best, 60);
    else if (s.includes(t)) best = Math.max(best, 40);
    // multi-word query: every word must appear somewhere in this field set
  }
  if (best === 0 && t.includes(" ")) {
    const hay = fields.map(norm).join(" ");
    if (t.split(/\s+/).every((w) => hay.includes(w))) best = 30;
  }
  return best;
}

export function searchAdmin(
  term: string,
  data: { products?: any[]; orders?: any[]; customers?: any[]; pages?: any[] },
  limitPerKind = 6
): SearchResult[] {
  const t = norm(term);
  if (t.length < 2) return [];
  const out: SearchResult[] = [];
  const push = (kind: SearchKind, rows: SearchResult[]) =>
    out.push(...rows.filter((r) => r.score > 0).sort((a, b) => b.score - a.score).slice(0, limitPerKind));

  push("product", (data.products || []).map((p) => ({
    kind: "product" as const, id: String(p.id),
    title: p.name || "(unnamed product)",
    subtitle: [p.sku && `SKU ${p.sku}`, p.price != null && `Rs. ${p.price}`, p.stock != null && `Stock ${p.stock}`].filter(Boolean).join(" · "),
    href: `/admin/products?search=${encodeURIComponent(p.name || p.sku || "")}`,
    score: matchScore(t, [p.id, p.name, p.sku, p.categoryName, p.brandName]),
  })));

  push("order", (data.orders || []).map((o) => {
    const c = o.customerInfo || {};
    const name = c.name || o.customerName || "";
    const phone = c.phone || o.customerPhone || "";
    return {
      kind: "order" as const, id: String(o.id),
      title: `Order ${String(o.id).slice(0, 8)}… ${name ? `· ${name}` : ""}`,
      subtitle: [phone, o.status, (o.total ?? o.totalAmount) != null && `Rs. ${o.total ?? o.totalAmount}`].filter(Boolean).join(" · "),
      href: `/admin/orders?search=${encodeURIComponent(phone || o.id)}`,
      score: matchScore(t, [o.id, name, phone, c.email || o.customerEmail]),
    };
  }));

  push("customer", (data.customers || []).map((u) => ({
    kind: "customer" as const, id: String(u.id),
    title: u.displayName || u.name || u.email || "(customer)",
    subtitle: [u.email, u.phone || u.phoneNumber].filter(Boolean).join(" · "),
    href: `/admin/customers?search=${encodeURIComponent(u.email || u.phone || u.displayName || "")}`,
    score: matchScore(t, [u.id, u.displayName, u.name, u.email, u.phone, u.phoneNumber]),
  })));

  push("page", (data.pages || []).map((p) => ({
    kind: "page" as const, id: String(p.id),
    title: p.title || "(untitled page)",
    subtitle: `/${p.slug || ""} · ${p.status || "draft"}`,
    href: `/admin/cms/page-builder?page=${encodeURIComponent(p.id)}`,
    score: matchScore(t, [p.id, p.title, p.slug]),
  })));

  return out;
}

export const SEARCH_KIND_LABEL: Record<SearchKind, string> = {
  product: "Products", order: "Orders", customer: "Customers", page: "Pages",
};
