/**
 * Advanced e-commerce gaps: branches/transfers, loyalty, campaigns,
 * comparison, size chart, recently viewed, back-in-stock, scheduled
 * publishing, Nepali/English strings. Pure logic only.
 */
import {
  validateBranch, planBranchAllocation, planTransfer, allocatedTotal,
} from "@/lib/commerce/branches";
import {
  pointsForOrder, evaluateRedemption, loyaltyLedgerEntry,
} from "@/lib/shop/loyalty";
import {
  validateCampaign, segmentRecipients, campaignProviderStatus,
  campaignStatusAfterSend,
} from "@/lib/shop/campaigns";
import {
  isPublishedAt, isLiveProduct, isLivePage, normalizePublishAt,
  parseSizeChart, normalizeSizeChart, sizeChartToText,
  toggleCompare, pushRecentlyViewed, comparisonRows,
  validateStockAlert, alertsToNotify,
} from "@/lib/shop/discovery";
import { hasPermission } from "@/lib/auth/permissions";

const { translations } = require("../../lib/i18n/shopTranslations");

describe("branches + stock transfer", () => {
  const product = { name: "Kurti", stock: 20, branchStock: { ktm: 12, pkr: 3 } };
  const ktm = { name: "Kathmandu", code: "KTM", active: true };
  const pkr = { name: "Pokhara", code: "PKR", active: true };

  it("validates branch shape", () => {
    expect(validateBranch({ name: " KTM WH ", code: "ktm-01!" }))
      .toMatchObject({ name: "KTM WH", code: "KTM-01", active: true });
    expect(() => validateBranch({ code: "X" })).toThrow(/name/);
    expect(() => validateBranch({ name: "X" })).toThrow(/code/);
  });

  it("allocation cannot exceed total stock", () => {
    expect(planBranchAllocation(product, "pkr", 8)).toEqual({ ktm: 12, pkr: 8 });
    expect(() => planBranchAllocation(product, "pkr", 9)).toThrow(/exceed total/);
    expect(allocatedTotal(product)).toBe(15);
  });

  it("transfer moves allocation, keeps total, creates both movements", () => {
    const plan = planTransfer({
      product, productId: "p1", fromBranch: ktm, toBranch: pkr,
      fromBranchId: "ktm", toBranchId: "pkr", quantity: 5,
      actor: "admin1", transferId: "t1", now: "2026-12-30T00:00:00.000Z",
    });
    expect(plan.branchStock).toEqual({ ktm: 7, pkr: 8 });
    expect(Object.values(plan.branchStock).reduce((a, b) => a + b, 0)).toBe(15);
    expect(plan.movements.map((m) => [m.type, m.delta, m.branchId])).toEqual([
      ["transfer_out", -5, "ktm"], ["transfer_in", 5, "pkr"],
    ]);
    expect(plan.movements[0]).toMatchObject({ quantityBefore: 12, quantityAfter: 7, transferId: "t1" });
    expect(plan.transfer).toMatchObject({ status: "completed", quantity: 5 });
  });

  it("transfer rejects over-allocation, same branch, inactive, bad qty", () => {
    const base = { product, productId: "p1", fromBranch: ktm, toBranch: pkr,
      fromBranchId: "ktm", toBranchId: "pkr", transferId: "t" };
    expect(() => planTransfer({ ...base, quantity: 13 })).toThrow(/Only 12/);
    expect(() => planTransfer({ ...base, toBranchId: "ktm", quantity: 1 })).toThrow(/differ/);
    expect(() => planTransfer({ ...base, quantity: 0 })).toThrow(/at least 1/);
    expect(() => planTransfer({ ...base, quantity: 1, toBranch: { ...pkr, active: false } }))
      .toThrow(/inactive/);
    expect(() => planTransfer({ ...base, quantity: 1, fromBranch: null })).toThrow(/not found/);
  });
});

describe("loyalty points", () => {
  it("earns 1 point per full Rs.100 delivered", () => {
    expect(pointsForOrder(0)).toBe(0);
    expect(pointsForOrder(99)).toBe(0);
    expect(pointsForOrder(2500)).toBe(25);
    expect(pointsForOrder(-5)).toBe(0);
  });

  it("redeem: min 20, balance-bound, capped at 20% of payable", () => {
    expect(evaluateRedemption(100, 0, 1000)).toEqual({ valid: true, points: 0, discount: 0 });
    expect(evaluateRedemption(100, 10, 1000).valid).toBe(false);
    expect(evaluateRedemption(30, 50, 1000).reason).toMatch(/only 30/);
    // 20% of 1000 = 200 cap, request 100 within it
    expect(evaluateRedemption(500, 100, 1000)).toEqual({ valid: true, points: 100, discount: 100 });
    // request above cap clamps to cap
    expect(evaluateRedemption(500, 400, 1000)).toEqual({ valid: true, points: 200, discount: 200 });
    // payable too small for min redemption under cap
    expect(evaluateRedemption(500, 50, 80).valid).toBe(false);
  });

  it("ledger entries are signed and floored", () => {
    expect(loyaltyLedgerEntry({ uid: "u1", type: "redeem", points: -40, orderId: "o1", balanceAfter: 60 }))
      .toMatchObject({ userId: "u1", points: -40, balanceAfter: 60, orderId: "o1" });
  });

  it("marketing permission is manager/shop-admin, not inventory/order staff", () => {
    expect(hasPermission("manager", "marketing:create")).toBe(true);
    expect(hasPermission("shop_admin", "marketing:update")).toBe(true);
    expect(hasPermission("inventory_staff", "marketing:create")).toBe(false);
    expect(hasPermission("customer", "marketing:read")).toBe(false);
  });
});

describe("marketing campaigns", () => {
  it("validates draft", () => {
    expect(validateCampaign({ name: "Dashain", channel: "email", subject: "Sale", message: "Hi" }))
      .toMatchObject({ segment: "all_customers" });
    expect(() => validateCampaign({ name: "x", channel: "email", message: "m" })).toThrow(/subject/);
    expect(() => validateCampaign({ name: "x", channel: "sms", message: "m" })).toThrow(/Channel/);
    expect(() => validateCampaign({ name: "x", channel: "whatsapp", segment: "nope", message: "m" }))
      .toThrow(/segment/);
  });

  it("segments dedupe, skip opt-outs and staff, respect channel address", () => {
    const users = [
      { email: "A@x.com", phone: "9811111111", role: "customer", displayName: "A" },
      { email: "a@x.com", phone: "9822222222", role: "customer" },
      { email: "b@x.com", phone: "9833333333", role: "customer",
        preferences: { marketingEmails: false } },
      { email: "admin@x.com", phone: "9844444444", role: "admin" },
      { email: "bad", phone: "9855555555", role: "customer" },
    ];
    const email = segmentRecipients({ segment: "all_customers", channel: "email", users });
    expect(email.map((r) => r.email)).toEqual(["a@x.com"]);
    const wa = segmentRecipients({ segment: "all_customers", channel: "whatsapp", users });
    expect(wa.map((r) => r.phone)).toEqual(["9811111111", "9822222222", "9855555555"]);
    const opted = segmentRecipients({ segment: "opted_in", channel: "email", users: [
      { email: "y@x.com", role: "customer", preferences: { marketingEmails: true } },
      { email: "n@x.com", role: "customer" },
    ]});
    expect(opted.map((r) => r.email)).toEqual(["y@x.com"]);
  });

  it("newsletter + recent buyers segments", () => {
    expect(segmentRecipients({ segment: "newsletter", channel: "email",
      newsletter: [{ email: "s@x.com" }, { email: "s@x.com" }] })).toHaveLength(1);
    const now = Date.parse("2026-12-30T00:00:00Z");
    const buyers = segmentRecipients({ segment: "recent_buyers", channel: "whatsapp", now,
      orders: [
        { customerPhone: "+9779811111111", timestampCreate: "2026-12-01T00:00:00Z", status: "delivered" },
        { customerPhone: "9822222222", timestampCreate: "2026-01-01T00:00:00Z", status: "delivered" },
        { customerPhone: "9833333333", timestampCreate: "2026-12-01T00:00:00Z", status: "cancelled" },
      ]});
    expect(buyers.map((r) => r.phone)).toEqual(["9811111111"]);
  });

  it("honest status: no provider = queued, never sent", () => {
    expect(campaignProviderStatus({})).toEqual({ email: false, whatsapp: false });
    expect(campaignProviderStatus({ SMTP_HOST: "h", SMTP_USER: "u", SMTP_PASS: "p", SMTP_FROM: "f" }).email)
      .toBe(true);
    const noProvider = campaignStatusAfterSend([], false);
    expect(noProvider.status).toBe("queued");
    expect(noProvider.sent).toBe(0);
    expect(campaignStatusAfterSend([{ status: "sent" }, { status: "sent" }], true).status).toBe("sent");
    expect(campaignStatusAfterSend([{ status: "sent" }, { status: "failed" }], true).status)
      .toBe("partially_sent");
    expect(campaignStatusAfterSend([{ status: "failed" }], true).status).toBe("failed");
  });
});

describe("scheduled publishing", () => {
  const now = Date.parse("2026-12-30T00:00:00Z");
  it("future publishAt hides product and page; past/absent shows", () => {
    expect(isPublishedAt({}, now)).toBe(true);
    expect(isPublishedAt({ publishAt: "2026-12-29T00:00:00Z" }, now)).toBe(true);
    expect(isPublishedAt({ publishAt: "2027-01-05T00:00:00Z" }, now)).toBe(false);
    expect(isPublishedAt({ publishAt: "not-a-date" }, now)).toBe(false);
    expect(isPublishedAt({ publishAt: { seconds: now / 1000 + 3600 } }, now)).toBe(false);
    expect(isLiveProduct({ status: "active", publishAt: "2027-01-05T00:00:00Z" }, now)).toBe(false);
    expect(isLiveProduct({ status: "draft" }, now)).toBe(false);
    expect(isLiveProduct({ status: "active" }, now)).toBe(true);
    expect(isLivePage({ status: "published", publishAt: "2027-01-05T00:00:00Z" }, now)).toBe(false);
    expect(isLivePage({ status: "published" }, now)).toBe(true);
    expect(isLivePage({ status: "draft" }, now)).toBe(false);
  });
  it("normalizes admin datetime input", () => {
    expect(normalizePublishAt("")).toBeNull();
    expect(normalizePublishAt("2027-01-05T10:00")).toMatch(/^2027-01-05T/);
    expect(() => normalizePublishAt("junk")).toThrow(/Invalid/);
  });
});

describe("size chart", () => {
  it("parses, normalizes and round-trips", () => {
    const chart = parseSizeChart("Size | Chest | Length\nS | 36 | 26\nM | 38", "in", "flat");
    expect(chart).toEqual({
      unit: "in", columns: ["Size", "Chest", "Length"],
      rows: [["S", "36", "26"], ["M", "38", "—"]], note: "flat",
    });
    expect(sizeChartToText(chart)).toContain("M | 38 | —");
    expect(parseSizeChart("")).toBeNull();
    expect(() => parseSizeChart("Size only")).toThrow(/two columns/);
    expect(() => parseSizeChart("Size | Chest")).toThrow(/one size row/);
    expect(normalizeSizeChart({ columns: ["Size"], rows: [["M"]] })).toBeNull();
    expect(normalizeSizeChart(null)).toBeNull();
  });
});

describe("compare + recently viewed", () => {
  it("compare toggles with max 4", () => {
    expect(toggleCompare([], "a")).toEqual({ ids: ["a"], added: true, full: false });
    expect(toggleCompare(["a"], "a")).toEqual({ ids: [], added: false, full: false });
    expect(toggleCompare(["a", "b", "c", "d"], "e").full).toBe(true);
  });
  it("recently viewed dedupes, newest first, capped", () => {
    let items: any[] = [];
    for (const id of ["a", "b", "c", "a"]) items = pushRecentlyViewed(items, { id }, 3);
    expect(items.map((i) => i.id)).toEqual(["a", "c", "b"]);
  });
  it("comparison rows use sale price and stock", () => {
    const rows = comparisonRows([
      { name: "A", price: 1000, salePrice: 800, stock: 3, sizes: ["M"] },
      { name: "B", price: 1200, stock: 0 },
    ]);
    expect(rows[0]).toEqual({ label: "Price", values: ["Rs. 800", "Rs. 1,200"] });
    expect(rows.find((r) => r.label === "Availability")?.values)
      .toEqual(["In stock (3)", "Out of stock"]);
  });
});

describe("back-in-stock", () => {
  it("validates signup contact", () => {
    expect(validateStockAlert({ productId: "p1", email: "A@X.com" }))
      .toMatchObject({ email: "a@x.com", phone: "" });
    expect(validateStockAlert({ productId: "p1", phone: "+977 981-1111111" }).phone)
      .toBe("9811111111");
    expect(() => validateStockAlert({ productId: "p1" })).toThrow(/email or/);
    expect(() => validateStockAlert({ email: "a@x.com" })).toThrow(/Product/);
    expect(() => validateStockAlert({ productId: "p1", phone: "123" })).toThrow(/mobile/);
  });
  it("trigger selects pending deduped alerts only when restocked", () => {
    const alerts = [
      { productId: "p1", status: "pending", email: "a@x.com" },
      { productId: "p1", status: "pending", email: "a@x.com" },
      { productId: "p1", status: "notified", email: "b@x.com" },
      { productId: "p2", status: "pending", email: "c@x.com" },
    ];
    expect(alertsToNotify(alerts, "p1", 0)).toEqual([]);
    expect(alertsToNotify(alerts, "p1", 5)).toHaveLength(1);
  });
});

describe("Nepali/English storefront strings", () => {
  const keys = ["navShop", "navNewArrivals", "navSale", "navWishlist",
    "navTrackOrder", "searchPlaceholder", "signIn", "signUp", "addToCart",
    "buyNow", "backToShop", "sizeChart", "recentlyViewed", "loyaltyPoints"];
  it("every storefront key exists in both languages and differs", () => {
    for (const k of keys) {
      expect(translations.en[k]).toBeTruthy();
      expect(translations.ne[k]).toBeTruthy();
      expect(translations.ne[k]).not.toBe(translations.en[k]);
    }
  });
});
