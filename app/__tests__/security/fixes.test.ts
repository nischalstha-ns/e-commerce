import { rateLimit } from "@/lib/security/rateLimit";
import { priceItems } from "@/lib/saas/pricing";
const db = { collection: () => ({ doc: (id: string) => ({ get: async () => id === "p1"
  ? { exists: true, data: () => ({ name: "Shoes", price: 1000, salePrice: 800, status: "active" }) }
  : { exists: false, data: () => null } }) }) };
test("server pricing ignores client price, sale price wins", async () => {
  const { pricedItems, total } = await priceItems(db, [{ productId: "p1", quantity: 2, price: 1 }]);
  expect(total).toBe(1600); expect(pricedItems[0].price).toBe(800);
});
test("unknown product rejected", async () => {
  await expect(priceItems(db, [{ productId: "nope", quantity: 1 }])).rejects.toThrow(/no longer available/);
});
test("rate limit blocks after limit", () => {
  const k = "t" + Math.random();
  expect(rateLimit(k, 2)).toBe(true); expect(rateLimit(k, 2)).toBe(true); expect(rateLimit(k, 2)).toBe(false);
});
