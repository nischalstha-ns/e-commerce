import {
  createBlock, normalizeSections, moveBlock, updateBlock, removeBlock,
  duplicateBlock, slugify, validatePage, sectionsToText, makeRevision,
  pushRevision, restoreRevision, parseProductRefs, MAX_REVISIONS,
} from "@/lib/cms/blocks";
import {
  normalizeTheme, duplicateTheme, activateTheme, rollbackTheme, isHexColor,
  normalizeMenus, validateMenuLink, moveMenuLink, normalizeModules, toggleModule,
} from "@/lib/cms/appearance";
import {
  resolveDateRange, inRange, aggregateOrders, codOutstandingFor, codOutstandingOrders,
} from "@/lib/admin/analytics";
import { summarizeFinance, cashbookWithBalance, validateExpense, validateCashbookEntry } from "@/lib/admin/finance";
import { rowsToCsv, objectsToCsv, exportFilename, toggleSelection, selectionState, chunk, escHtml } from "@/lib/admin/bulk";
import { searchAdmin, matchScore } from "@/lib/admin/search";
import { normalizeWidgets, toggleWidget, moveWidget } from "@/lib/admin/dashboard";
import { parseTags, collectTags, filterMedia } from "@/lib/admin/media";

describe("cms blocks", () => {
  test("create + normalize drops junk, clamps columns, dedupes ids", () => {
    const hero = createBlock("hero", "a");
    expect(hero.ctaLabel).toBeTruthy();
    const out = normalizeSections([hero, null, "x", { id: "a", type: "product-grid", columns: 99 }, { type: "nope" }]);
    expect(out).toHaveLength(3);
    expect(out[1].columns).toBe(6);
    expect(new Set(out.map((b) => b.id)).size).toBe(3);
    expect(out[2].type).toBe("text");
    expect(normalizeSections("nope")).toEqual([]);
  });
  test("move/update/remove/duplicate are immutable and bounds-safe", () => {
    const s = [createBlock("hero", "1"), createBlock("text", "2"), createBlock("banner", "3")];
    expect(moveBlock(s, 0, 2).map((b) => b.id)).toEqual(["2", "3", "1"]);
    expect(moveBlock(s, 0, 9)).toBe(s);
    expect(updateBlock(s, "2", { heading: "Hi", id: "hack" } as any)[1]).toMatchObject({ id: "2", heading: "Hi" });
    expect(removeBlock(s, "2").map((b) => b.id)).toEqual(["1", "3"]);
    const dup = duplicateBlock(s, "1", "1b");
    expect(dup.map((b) => b.id)).toEqual(["1", "1b", "2", "3"]);
    expect(s).toHaveLength(3);
  });
  test("slugify/validate/text rendering", () => {
    expect(slugify(" About Us! ")).toBe("about-us");
    expect(validatePage({ title: "", slug: "" }).length).toBeGreaterThan(0);
    expect(validatePage({ title: "About", sections: [{ ...createBlock("hero", "x"), ctaUrl: "javascript:alert(1)" }] }))
      .toEqual([expect.stringContaining("button URL")]);
    const text = sectionsToText([
      { ...createBlock("hero", "h"), heading: "Sale", body: "Big", ctaLabel: "Shop", ctaUrl: "/" },
      { ...createBlock("text", "t"), visible: false, body: "hidden" },
    ]);
    expect(text).toContain("## Sale");
    expect(text).not.toContain("hidden");
    expect(parseProductRefs("a, b  c,,d")).toEqual(["a", "b", "c", "d"]);
  });
  test("revisions snapshot, cap and restore", () => {
    const page = { title: "About", slug: "about", status: "draft", sections: [createBlock("text", "1")] };
    let revs: any[] = [];
    for (let i = 0; i < MAX_REVISIONS + 5; i++)
      revs = pushRevision(revs, makeRevision(page, `r${i}`, `2026-01-01T00:00:${String(i).padStart(2, "0")}Z`, `rev-${i}`));
    expect(revs).toHaveLength(MAX_REVISIONS);
    expect(revs[0].id).toBe(`rev-${MAX_REVISIONS + 4}`);
    const restored = restoreRevision(revs, revs[0].id);
    expect(restored?.title).toBe("About");
    expect(restored?.sections[0].id).toBe("1");
    expect(restoreRevision(revs, "missing")).toBeNull();
  });
});

describe("appearance: themes/menus/modules", () => {
  test("theme normalize rejects bad colors, duplicate drops id", () => {
    const t = normalizeTheme({ id: "t1", name: " X ", colors: { primary: "#AABBCC", accent: "red" }, borderRadius: 999 });
    expect(t.colors.primary).toBe("#aabbcc");
    expect(t.colors.accent).toBe("#16a34a");
    expect(t.borderRadius).toBe(32);
    expect(isHexColor("#123abc")).toBe(true);
    expect(isHexColor("#123ab")).toBe(false);
    const copy = duplicateTheme(t);
    expect(copy.id).toBeUndefined();
    expect(copy.name).toBe("X copy");
  });
  test("activate keeps previous, rollback swaps both ways", () => {
    const a = normalizeTheme({ name: "A", colors: { primary: "#111111" } });
    const b = normalizeTheme({ name: "B", colors: { primary: "#222222" } });
    const s1 = activateTheme(null, a);
    expect(s1.previous).toBeNull();
    const s2 = activateTheme(s1, b);
    expect(s2.active.name).toBe("B");
    expect(s2.previous?.name).toBe("A");
    const back = rollbackTheme(s2)!;
    expect(back.active.name).toBe("A");
    expect(back.previous?.name).toBe("B");
    expect(rollbackTheme(s1)).toBeNull();
  });
  test("menus normalize/validate/move; modules defaults + toggle", () => {
    expect(normalizeMenus(null).header.length).toBeGreaterThan(0);
    expect(normalizeMenus({ header: [{ label: "Shop", url: "/products" }, { label: "", url: "/x" }], footer: [] }).header)
      .toEqual([{ id: "link-0", label: "Shop", url: "/products", visible: true }]);
    expect(validateMenuLink({ label: "X", url: "javascript:1" })).toHaveLength(1);
    expect(validateMenuLink({ label: "X", url: "/about" })).toEqual([]);
    const links = normalizeMenus(null).header;
    expect(moveMenuLink(links, 0, 1)[0].label).toBe(links[1].label);
    const mods = normalizeModules({ pos: false, bogus: true });
    expect(mods.pos).toBe(false);
    expect(mods.delivery).toBe(true);
    expect(mods.loyalty).toBe(false);
    expect((mods as any).bogus).toBeUndefined();
    expect(toggleModule(mods, "loyalty").loyalty).toBe(true);
    expect(toggleModule(mods, "bogus")).toBe(mods);
  });
});

const order = (over: any = {}) => ({
  id: "o1", status: "delivered", total: 1000, paymentMethod: "cod",
  paymentStatus: "paid", timestampCreate: new Date("2026-06-15T10:00:00"),
  items: [{ productId: "p1", name: "Shirt", quantity: 2, price: 500 }], ...over,
});

describe("analytics + finance", () => {
  test("date ranges", () => {
    const now = new Date("2026-06-15T12:00:00");
    const today = resolveDateRange("today", "", "", now);
    expect(inRange(new Date("2026-06-15T01:00:00"), today)).toBe(true);
    expect(inRange(new Date("2026-06-14T23:00:00"), today)).toBe(false);
    expect(inRange("junk", { start: null, end: null })).toBe(true);
    expect(inRange("junk", today)).toBe(false);
    const swapped = resolveDateRange("custom", "2026-06-20", "2026-06-10", now);
    expect(swapped.start!.getDate()).toBe(10);
    expect(swapped.end!.getDate()).toBe(20);
    expect(resolveDateRange("7d", "", "", now).start!.getDate()).toBe(9);
  });
  test("aggregates count delivered only; COD due excludes paid/dead", () => {
    const orders = [
      order(),
      order({ id: "o2", status: "pending", paymentStatus: "pending", total: 700 }),
      order({ id: "o3", status: "cancelled", paymentStatus: "pending", total: 900 }),
      order({ id: "o4", status: "shipped", paymentStatus: "pending", total: 500, paidAmount: 200 }),
      order({ id: "o5", status: "delivered", paymentMethod: "esewa", total: 300 }),
    ];
    const agg = aggregateOrders(orders, [{ total: 400, timestampCreate: new Date("2026-06-15"), items: [] }]);
    expect(agg.revenue).toBe(1300);
    expect(agg.posRevenue).toBe(400);
    expect(agg.codDue).toBe(700 + 300);
    expect(agg.pipeline).toBe(1200);
    expect(agg.topSellers[0]).toMatchObject({ name: "Shirt", units: 4 });
    expect(codOutstandingFor(order({ paymentStatus: "paid" }))).toBe(0);
    expect(codOutstandingOrders(orders).map((x) => x.order.id)).toEqual(["o2", "o4"]);
  });
  test("finance summary P&L, cashbook balance, validation", () => {
    const s = summarizeFinance({
      orders: [order()], sales: [{ total: 500, timestampCreate: new Date() }],
      expenses: [
        { title: "Rent", category: "Rent", amount: 600, date: "2026-06-01" },
        { title: "Ads", category: "Marketing", amount: 100, date: "2026-06-02" },
      ],
      cashbook: [
        { type: "in", amount: 1000, date: "2026-06-01" },
        { type: "out", amount: 250, date: "2026-06-02" },
      ],
    });
    expect(s.grossRevenue).toBe(1500);
    expect(s.expensesTotal).toBe(700);
    expect(s.netProfit).toBe(800);
    expect(s.cashBalance).toBe(750);
    expect(s.expensesByCategory[0]).toEqual(["Rent", 600]);
    const ranged = summarizeFinance({
      expenses: [{ title: "Old", amount: 5, date: "2020-01-01" }],
      range: resolveDateRange("custom", "2026-01-01", "2026-12-31"),
    });
    expect(ranged.expensesTotal).toBe(0);
    expect(cashbookWithBalance([
      { type: "out", amount: 30, date: "2026-01-02" },
      { type: "in", amount: 100, date: "2026-01-01" },
    ]).map((x) => x.balance)).toEqual([100, 70]);
    expect(validateExpense({ title: "", amount: 0 })).toHaveLength(2);
    expect(validateCashbookEntry({ type: "sideways", amount: -1, note: "" })).toHaveLength(3);
    expect(validateCashbookEntry({ type: "in", amount: 10, note: "sale" })).toEqual([]);
  });
});

describe("bulk/csv, search, dashboard, media", () => {
  test("csv escaping + objects + filename + selection + chunk", () => {
    expect(rowsToCsv([["a", 'b,"c"'], ["x\ny", null]])).toBe('a,"b,""c"""\r\n"x\ny",');
    expect(objectsToCsv([{ a: 1, b: { c: 2 } }], [{ key: "a", label: "A" }, { key: "b", label: "B" }]))
      .toContain('"{""c"":2}"');
    expect(exportFilename("Finance Report!", new Date("2026-06-15T00:00:00Z"))).toBe("finance-report-2026-06-15.csv");
    let sel = toggleSelection([], "1");
    sel = toggleSelection(sel, "2");
    expect(selectionState(sel, ["1", "2"])).toBe("all");
    expect(selectionState(sel, ["1", "3"])).toBe("some");
    expect(selectionState(sel, [])).toBe("none");
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(escHtml('<a href="x">&')).toBe("&lt;a href=&quot;x&quot;&gt;&amp;");
  });
  test("global search ranks and links each kind", () => {
    expect(matchScore("shirt", ["Blue Shirt"])).toBe(60);
    expect(matchScore("blue shirt", ["Shirt blue"])).toBe(30);
    const results = searchAdmin("shirt", {
      products: [{ id: "p1", name: "Blue Shirt", sku: "SH-1", price: 999, stock: 3 }, { id: "p2", name: "Pants" }],
      orders: [{ id: "ordshirt99", customerInfo: { name: "Ram", phone: "9812345678" }, status: "pending", total: 999 }],
      customers: [{ id: "u1", displayName: "Shirt Fan", email: "a@b.com" }],
      pages: [{ id: "pg1", title: "Shirt Guide", slug: "shirt-guide", status: "published" }],
    });
    expect(results.map((r) => r.kind)).toEqual(expect.arrayContaining(["product", "customer", "page"]));
    expect(results.find((r) => r.kind === "page")?.href).toContain("/admin/cms/page-builder?page=pg1");
    expect(searchAdmin("s", { products: [{ id: "p", name: "Shirt" }] })).toEqual([]);
  });
  test("dashboard widgets normalize/toggle/move", () => {
    const w = normalizeWidgets({ widgets: [{ key: "quickActions", visible: false }, { key: "bogus" }, "stats"] });
    expect(w.map((x) => x.key)).toEqual(["quickActions", "stats", "recentActivity", "systemHealth"]);
    expect(w[0].visible).toBe(false);
    expect(toggleWidget(w, "stats").find((x) => x.key === "stats")?.visible).toBe(false);
    expect(moveWidget(w, 0, 2)[2].key).toBe("quickActions");
    expect(normalizeWidgets(null)).toHaveLength(4);
  });
  test("media tags parse/collect/filter", () => {
    expect(parseTags(" Sale, new ,sale,, ")).toEqual(["sale", "new"]);
    const items = [
      { id: "1", name: "Red shoe", tags: ["sale", "shoes"] },
      { id: "2", name: "Blue hat", tags: ["new"] },
    ];
    expect(collectTags(items)[0].count).toBe(1);
    expect(filterMedia(items, "", "sale").map((m) => m.id)).toEqual(["1"]);
    expect(filterMedia(items, "#new").map((m) => m.id)).toEqual(["2"]);
    expect(filterMedia(items, "shoe").map((m) => m.id)).toEqual(["1"]);
  });
});
