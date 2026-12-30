// Cross-sell / up-sell selection (pure, unit-tested).
//
// Related products on the product page answer "more like this"; the
// cart cross-sell answers "complete the look": in-stock products from
// categories NOT already in the cart first (a kurti pairs with a shawl,
// not another kurti), featured first, then same-category fillers.

export interface CrossSellProduct {
  id: string;
  categoryId?: string | null;
  featured?: boolean;
  stock?: number | null;
  status?: string;
  price?: number;
  [key: string]: any;
}

export function crossSellProducts(
  catalogue: CrossSellProduct[],
  cartItems: Array<{ id: string; categoryId?: string | null }>,
  max = 4
): CrossSellProduct[] {
  const inCart = new Set((cartItems || []).map((i) => i.id));
  const cartCategories = new Set(
    (cartItems || []).map((i) => i.categoryId).filter(Boolean)
  );
  const candidates = (catalogue || []).filter(
    (p) =>
      p &&
      p.id &&
      !inCart.has(p.id) &&
      (!p.status || p.status === "active") &&
      (p.stock === undefined || p.stock === null || Number(p.stock) > 0) &&
      Number(p.price) > 0
  );
  const score = (p: CrossSellProduct) =>
    (p.categoryId && cartCategories.has(p.categoryId) ? 0 : 2) +
    (p.featured ? 1 : 0);
  return candidates
    .map((p, i) => ({ p, i }))
    .sort((a, b) => score(b.p) - score(a.p) || a.i - b.i)
    .slice(0, Math.max(0, max))
    .map(({ p }) => p);
}
