/**
 * Ecosystem transformation (2026-12-30): costPrice field-split, shipping
 * zones, blog, abandoned carts, cart cross-sell, backup v2/v1 compat.
 */
import {
  splitProductPrivate, stripPrivateProductFields,
  mergePrivateProductData, hasLegacyPrivateFields,
} from "@/lib/shop/productPrivacy";
import {
  normalizeShippingZones, matchShippingZone, quoteDelivery,
} from "@/lib/shop/shippingZones";
import { normalizeShopSettings, computeDeliveryFee, deliveryQuote } from "@/lib/shop/settings";
import { normalizeBlogPost, isLiveBlogPost, deriveExcerpt, slugifyBlog } from "@/lib/shop/blog";
import {
  normalizeAbandonedCart, canAbandonedTransition, isAbandoned,
  sanitizeCartSessionId,
} from "@/lib/shop/abandonedCart";
import { crossSellProducts } from "@/lib/shop/crossSell";
import { buildBackup, verifyBackup, backupChecksum } from "@/lib/backup/export";

describe("product field-split (costPrice/supplier)", () => {
  test("split removes private fields from public doc", () => {
    const { publicData, privateData } = splitProductPrivate({
      name: "Kurti", price: 1500, costPrice: 900, supplier: "  ABC Traders ",
    });
    expect(publicData).toEqual({ name: "Kurti", price: 1500 });
    expect(privateData).toEqual({ costPrice: 900, supplier: "ABC Traders" });
  });

  test("invalid cost becomes null, never NaN/negative", () => {
    expect(splitProductPrivate({ costPrice: "junk" }).privateData.costPrice).toBeNull();
    expect(splitProductPrivate({ costPrice: -5 }).privateData.costPrice).toBeNull();
    expect(splitProductPrivate({}).privateData).toEqual({ costPrice: null, supplier: "" });
  });

  test("strip is a no-op copy only when fields present", () => {
    const clean = { id: "1", name: "Kurti" };
    expect(stripPrivateProductFields(clean)).toBe(clean);
    expect(stripPrivateProductFields({ ...clean, costPrice: 1, supplier: "x" }))
      .toEqual(clean);
  });

  test("merge prefers private doc, falls back to legacy public value", () => {
    expect(mergePrivateProductData(
      { id: "1", costPrice: 800, supplier: "Old" },
      { costPrice: 900, supplier: "New" }
    )).toMatchObject({ costPrice: 900, supplier: "New" });
    expect(mergePrivateProductData(
      { id: "1", costPrice: 800, supplier: "Old" }, null
    )).toMatchObject({ costPrice: 800, supplier: "Old" });
    expect(mergePrivateProductData({ id: "1" }, { costPrice: 500 }))
      .toMatchObject({ costPrice: 500, supplier: "" });
  });

  test("legacy detection ignores empty values", () => {
    expect(hasLegacyPrivateFields({ costPrice: 900 })).toBe(true);
    expect(hasLegacyPrivateFields({ supplier: "ABC" })).toBe(true);
    expect(hasLegacyPrivateFields({ costPrice: null, supplier: "" })).toBe(false);
    expect(hasLegacyPrivateFields({})).toBe(false);
  });
});

describe("shipping zones", () => {
  const zones = normalizeShippingZones([
    { name: "Inside Valley", districts: "Kathmandu, Lalitpur, Bhaktapur", fee: 100, freeThreshold: 2000, etaDays: "1-2 days" },
    { name: "Baneshwor Express", cities: ["Baneshwor"], districts: ["Kathmandu"], fee: 50, freeThreshold: 1000 },
    { name: "Outside Valley", districts: ["*"], fee: 250, freeThreshold: 5000 },
    { name: "", fee: 10 },
    { name: "Off Zone", districts: ["Pokhara"], fee: 1, active: false },
  ]);

  test("normalise drops nameless, keeps ids unique", () => {
    expect(zones.map((z) => z.id)).toEqual([
      "inside-valley", "baneshwor-express", "outside-valley", "off-zone",
    ]);
    expect(normalizeShippingZones("junk")).toEqual([]);
    expect(normalizeShippingZones(null)).toEqual([]);
  });

  test("city match beats district, district beats catch-all, inactive skipped", () => {
    expect(matchShippingZone(zones, { district: "Kathmandu", city: "baneshwor" })?.id)
      .toBe("baneshwor-express");
    expect(matchShippingZone(zones, { district: "lalitpur" })?.id).toBe("inside-valley");
    expect(matchShippingZone(zones, { district: "Pokhara" })?.id).toBe("outside-valley");
    expect(matchShippingZone(zones, {})?.id).toBe("outside-valley");
    expect(matchShippingZone([], { district: "Kathmandu" })).toBeNull();
  });

  test("zone fee/threshold replace flat settings; no zone = flat", () => {
    const settings = normalizeShopSettings({
      deliveryFee: 150, freeDeliveryThreshold: 3000, shippingZones: zones,
    });
    expect(computeDeliveryFee(1000, settings, { district: "Kathmandu" })).toBe(100);
    expect(computeDeliveryFee(2500, settings, { district: "Kathmandu" })).toBe(0);
    expect(computeDeliveryFee(1000, settings, { district: "Pokhara" })).toBe(250);
    // No location: catch-all zone still applies.
    expect(deliveryQuote(1000, settings).zone?.id).toBe("outside-valley");
    const flat = normalizeShopSettings({ deliveryFee: 150, freeDeliveryThreshold: 3000 });
    expect(computeDeliveryFee(1000, flat, { district: "Kathmandu" })).toBe(150);
    expect(computeDeliveryFee(3000, flat)).toBe(0);
    expect(quoteDelivery(0, flat).fee).toBe(0);
  });
});

describe("blog", () => {
  test("normalise slugifies, derives excerpt, validates", () => {
    const post = normalizeBlogPost({
      title: "Dashain Kurti Guide!", content: "## Picks\n\nBest kurtis for Dashain.",
      tags: "kurti, dashain", status: "published", coverImage: "javascript:alert(1)",
    });
    expect(post.slug).toBe("dashain-kurti-guide");
    expect(post.excerpt).toContain("Best kurtis");
    expect(post.tags).toEqual(["kurti", "dashain"]);
    expect(post.coverImage).toBe("");
    expect(() => normalizeBlogPost({ title: " " })).toThrow(/title/i);
    expect(slugifyBlog("  Hello -- World ")).toBe("hello-world");
    expect(deriveExcerpt("short")).toBe("short");
  });

  test("live = published and not scheduled", () => {
    const now = Date.parse("2026-12-30T00:00:00Z");
    expect(isLiveBlogPost({ status: "published" }, now)).toBe(true);
    expect(isLiveBlogPost({ status: "draft" }, now)).toBe(false);
    expect(isLiveBlogPost({ status: "published", publishAt: "2027-01-01T00:00:00Z" }, now)).toBe(false);
    expect(isLiveBlogPost({ status: "published", publishAt: "2026-12-01T00:00:00Z" }, now)).toBe(true);
  });
});

describe("abandoned carts", () => {
  const payload = {
    sessionId: "cart_abc12345",
    name: "Sita", phone: "+977 9812345678", district: "Kathmandu", city: "Baneshwor",
    items: [
      { productId: "p1", name: "Kurti", price: 1500, salePrice: 1200, qty: 2, size: "M" },
      { id: "p2", name: "Shawl", price: 800, quantity: 1 },
      { name: "no id", qty: 1 },
    ],
  };

  test("normalise validates contact, caps items, hints subtotal", () => {
    const cart = normalizeAbandonedCart(payload, "uid1");
    expect(cart.phone).toBe("9812345678");
    expect(cart.items).toHaveLength(2);
    expect(cart.itemCount).toBe(3);
    expect(cart.subtotalHint).toBe(1200 * 2 + 800);
    expect(cart.status).toBe("active");
    expect(cart.userId).toBe("uid1");
  });

  test("rejects empty cart / no contact / bad session", () => {
    expect(() => normalizeAbandonedCart({ ...payload, items: [] })).toThrow(/empty/i);
    expect(() => normalizeAbandonedCart({ ...payload, phone: "123", email: "junk" }))
      .toThrow(/phone or email/i);
    expect(() => normalizeAbandonedCart({ ...payload, sessionId: "../etc" }))
      .toThrow(/session/i);
    expect(sanitizeCartSessionId("cart_abc12345")).toBe("cart_abc12345");
    expect(sanitizeCartSessionId("a/b")).toBeNull();
  });

  test("transitions + abandon window", () => {
    expect(canAbandonedTransition("active", "contacted")).toBe(true);
    expect(canAbandonedTransition("contacted", "recovered")).toBe(true);
    expect(canAbandonedTransition("converted", "contacted")).toBe(false);
    expect(canAbandonedTransition("active", "active")).toBe(false);
    expect(canAbandonedTransition("active", "junk")).toBe(false);
    const now = Date.parse("2026-12-30T12:00:00Z");
    expect(isAbandoned({ status: "active", updatedAt: "2026-12-30T10:00:00Z" }, now)).toBe(true);
    expect(isAbandoned({ status: "active", updatedAt: "2026-12-30T11:30:00Z" }, now)).toBe(false);
    expect(isAbandoned({ status: "converted", updatedAt: "2026-12-01T00:00:00Z" }, now)).toBe(false);
  });
});

describe("cart cross-sell", () => {
  const catalogue = [
    { id: "k1", categoryId: "kurti", price: 1500, stock: 5 },
    { id: "k2", categoryId: "kurti", price: 1600, stock: 5 },
    { id: "s1", categoryId: "shawl", price: 800, stock: 3, featured: true },
    { id: "s2", categoryId: "shawl", price: 900, stock: 0 },
    { id: "b1", categoryId: "bag", price: 2000, stock: 2 },
    { id: "d1", categoryId: "bag", price: 2000, stock: 2, status: "draft" },
  ];
  test("other categories first, featured first, excludes cart/out/draft", () => {
    const picks = crossSellProducts(catalogue, [{ id: "k1", categoryId: "kurti" }], 4);
    expect(picks.map((p) => p.id)).toEqual(["s1", "b1", "k2"]);
  });
});

describe("backup v2 + v1 compat", () => {
  test("v2 includes productPrivate + blogPosts and verifies", () => {
    const backup = buildBackup({
      products: [{ id: "p1", name: "Kurti" }],
      productPrivate: [{ id: "p1", costPrice: 900 }],
      blogPosts: [{ id: "b1", slug: "hello" }],
    });
    expect(backup.version).toBe(2);
    expect(backup.counts.productPrivate).toBe(1);
    expect(verifyBackup(JSON.parse(JSON.stringify(backup))).ok).toBe(true);
  });

  test("legacy v1 backup still verifies", () => {
    const collections = {
      settings: [{ id: "shop" }],
      products: [{ id: "p1" }],
      orders: [] as never[],
    };
    const counts = { settings: 1, products: 1, orders: 0 };
    const v1 = {
      format: "nfs-ecom-backup", version: 1,
      createdAt: "2026-12-29T00:00:00.000Z", truncated: false,
      counts, collections,
      checksum: backupChecksum(1, counts, collections as never),
    };
    expect(verifyBackup(JSON.parse(JSON.stringify(v1))).ok).toBe(true);
  });
});
