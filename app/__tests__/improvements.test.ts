import {
  priceItems, unitPrice, normalizeNepalPhone, resolveVariant,
  availableStock, planStockDecrement, mergeItems, placeOrderTransaction,
} from "@/lib/saas/pricing";
import { normalizeShopSettings, computeDeliveryFee } from "@/lib/shop/settings";
import { evaluateCoupon, normalizeCouponCode } from "@/lib/shop/coupons";

describe("Nepal phone", () => {
  test.each([
    ["9812345678", "9812345678"],
    ["+977 981-234-5678", "9812345678"],
    ["9779712345678", "9712345678"],
    ["9612345678", "9612345678"],
    ["01-4421234", null],       // landline
    ["981234567", null],        // too short
    ["1234567890", null],
    ["", null],
  ])("%s -> %s", (input, expected) => {
    expect(normalizeNepalPhone(input)).toBe(expected);
  });
});

describe("server pricing / sale price", () => {
  test("sale price wins only when a real discount", () => {
    expect(unitPrice({ price: 1000, salePrice: 800 })).toBe(800);
    expect(unitPrice({ price: 1000, salePrice: 1200 })).toBe(1000);
    expect(unitPrice({ price: 1000, salePrice: 0 })).toBe(1000);
    expect(unitPrice({ price: 1000 })).toBe(1000);
  });
  test("variant price overrides product price", () => {
    expect(unitPrice({ price: 1000, salePrice: 900 }, { price: 1200, salePrice: 1100 })).toBe(1100);
    // Variant priced differently keeps its price (product sale is base-only);
    // variant at base price still gets the sale price.
    expect(unitPrice({ price: 1000, salePrice: 800 }, { price: 1200 })).toBe(1200);
    expect(unitPrice({ price: 1000, salePrice: 800 }, { price: 1000 })).toBe(800);
  });
  test("duplicate lines merge before stock check", () => {
    expect(mergeItems([
      { productId: "p1", quantity: 2 }, { productId: "p1", quantity: 3 },
      { productId: "p1", quantity: 1, size: "M" },
    ])).toHaveLength(2);
  });
});

const shirt = {
  name: "Shirt", price: 1000, salePrice: 800, stock: 10, status: "active",
  variants: [
    { id: "m-red", size: "M", color: "Red", stock: 2 },
    { id: "l-red", size: "L", color: "Red", stock: 5 },
  ],
};

describe("variant stock logic", () => {
  test("resolve by id and by size+color", () => {
    expect(resolveVariant(shirt, { variantId: "l-red" }).stock).toBe(5);
    expect(resolveVariant(shirt, { size: "m", color: "red" }).id).toBe("m-red");
    expect(() => resolveVariant(shirt, { size: "XL" })).toThrow(/not available/);
  });
  test("available stock prefers variant, untracked when absent", () => {
    expect(availableStock(shirt, shirt.variants[0])).toBe(2);
    expect(availableStock({ name: "X" }, null)).toBeNull();
  });
  test("decrement plan updates variant + product stock", () => {
    const plan = planStockDecrement(shirt, { productId: "p1", variantId: "m-red", quantity: 2 })!;
    expect(plan.stock).toBe(8);
    expect(plan.variants[0].stock).toBe(0);
    expect(plan.variants[1].stock).toBe(5);
  });
  test("oversell rejected, untracked never blocks", () => {
    expect(() => planStockDecrement(shirt, { variantId: "m-red", quantity: 3 })).toThrow(/Only 2 left/);
    expect(planStockDecrement({ name: "X", price: 5 }, { quantity: 99 })).toBeNull();
  });
  test("priceItems enforces stock and carries variant", async () => {
    const db = { collection: () => ({ doc: () => ({ get: async () => ({ exists: true, data: () => shirt }) }) }) };
    const { pricedItems, subtotal } = await priceItems(db, [{ productId: "p1", quantity: 2, size: "M", color: "Red", price: 1 }]);
    expect(subtotal).toBe(1600);
    expect(pricedItems[0]).toMatchObject({ variantId: "m-red", size: "M", color: "Red", price: 800 });
    await expect(priceItems(db, [{ productId: "p1", quantity: 3, variantId: "m-red" }]))
      .rejects.toThrow(/Only 2 left/);
  });
});

describe("delivery fee from settings", () => {
  const settings = normalizeShopSettings({ deliveryFee: 100, freeDeliveryThreshold: 2000 });
  test("charged below threshold, free at/above", () => {
    expect(computeDeliveryFee(1500, settings)).toBe(100);
    expect(computeDeliveryFee(2000, settings)).toBe(0);
    expect(computeDeliveryFee(5000, settings)).toBe(0);
  });
  test("defaults: no fee configured = free, bad values sanitised", () => {
    expect(computeDeliveryFee(500, normalizeShopSettings(null))).toBe(0);
    expect(normalizeShopSettings({ deliveryFee: -5 }).deliveryFee).toBe(0);
    expect(normalizeShopSettings({ enabledPaymentMethods: ["bogus"] }).enabledPaymentMethods).toEqual(["cod"]);
  });
});

describe("coupons", () => {
  test("code normalisation", () => {
    expect(normalizeCouponCode(" dashain10 ")).toBe("DASHAIN10");
    expect(normalizeCouponCode("a b!c")).toBe("ABC");
  });
  test("percent with cap, fixed, min order", () => {
    expect(evaluateCoupon({ code: "A", type: "percent", value: 10 }, 1000).discount).toBe(100);
    expect(evaluateCoupon({ code: "A", type: "percent", value: 50, maxDiscount: 300 }, 1000).discount).toBe(300);
    expect(evaluateCoupon({ code: "A", type: "fixed", value: 250 }, 1000).discount).toBe(250);
    expect(evaluateCoupon({ code: "A", type: "fixed", value: 250, minSubtotal: 2000 }, 1000).valid).toBe(false);
    // Discount never exceeds subtotal.
    expect(evaluateCoupon({ code: "A", type: "fixed", value: 5000 }, 1000).discount).toBe(1000);
  });
  test("expired / inactive / used-up rejected", () => {
    const now = Date.parse("2026-12-29T00:00:00Z");
    expect(evaluateCoupon({ code: "A", type: "percent", value: 10, expiresAt: "2026-01-01" }, 1000, now).valid).toBe(false);
    expect(evaluateCoupon({ code: "A", type: "percent", value: 10, active: false }, 1000, now).valid).toBe(false);
    expect(evaluateCoupon({ code: "A", type: "percent", value: 10, usageLimit: 5, usedCount: 5 }, 1000, now).valid).toBe(false);
    expect(evaluateCoupon(null, 1000, now).valid).toBe(false);
  });
});

describe("placeOrderTransaction", () => {
  function fakeDb(products: Record<string, any>, coupons: Record<string, any> = {}) {
    const writes: any[] = [];
    const ref = (coll: string, id: string) => ({ coll, id });
    return {
      writes,
      collection: (coll: string) => ({
        doc: (id = "order1") => ref(coll, id),
      }),
      runTransaction: async (fn: any) => fn({
        get: async (r: any) => {
          const data = r.coll === "products" ? products[r.id] : coupons[r.id];
          return { exists: Boolean(data), data: () => data, ref: r };
        },
        update: (r: any, data: any) => writes.push(["update", r, data]),
        set: (r: any, data: any) => writes.push(["set", r, data]),
      }),
    };
  }
  test("decrements stock, counts coupon, creates order atomically", async () => {
    const db = fakeDb({ p1: { ...shirt } }, { DASHAIN10: { type: "percent", value: 10, usedCount: 3 } });
    const id = await placeOrderTransaction(db, {
      order: { subtotal: 1600, total: 1540 },
      pricedItems: [{ productId: "p1", variantId: "m-red", quantity: 2 }],
      couponCode: "dashain10", expectedDiscount: 160,
    });
    expect(id).toBe("order1");
    const productUpdate = db.writes.find(([k, r]: any) => k === "update" && r.coll === "products");
    expect(productUpdate[2].stock).toBe(8);
    expect(productUpdate[2].variants[0].stock).toBe(0);
    const couponUpdate = db.writes.find(([k, r]: any) => k === "update" && r.coll === "coupons");
    expect(couponUpdate[2].usedCount).toBe(4);
    expect(db.writes.find(([k]: any) => k === "set")[2].stockDecremented).toBe(true);
  });
  test("stock race: throws and writes nothing", async () => {
    const db = fakeDb({ p1: { ...shirt, variants: [{ id: "m-red", size: "M", color: "Red", stock: 1 }] } });
    await expect(placeOrderTransaction(db, {
      order: { subtotal: 1600, total: 1600 },
      pricedItems: [{ productId: "p1", variantId: "m-red", quantity: 2 }],
    })).rejects.toThrow(/Only 1 left/);
    expect(db.writes).toHaveLength(0);
  });
});
