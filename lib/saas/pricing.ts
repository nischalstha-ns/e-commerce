// Server-side pricing: client price/name ignored, re-read from Firestore.
// Also: Nepal phone validation, variant resolution, stock check +
// transactional decrement (variant-aware), coupon usage counting.
import { evaluateCoupon, normalizeCouponCode } from "@/lib/shop/coupons";
import { isPublishedAt } from "@/lib/shop/discovery";
import { deductLoyaltyInTransaction } from "@/lib/shop/loyalty";

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** "98XXXXXXXX" from +977 / 977 / spaces / dashes input, else null. */
export function normalizeNepalPhone(raw: any): string | null {
  let d = String(raw || "").replace(/[^\d]/g, "");
  if (d.startsWith("977") && d.length === 13) d = d.slice(3);
  return /^9[678]\d{8}$/.test(d) ? d : null;
}
export const isValidNepalPhone = (raw: any) => normalizeNepalPhone(raw) !== null;

/** Sale price wins only when it is a real discount (0 < sale < price). Pure. */
export function unitPrice(product: any, variant?: any): number {
  const price = Number(variant?.price ?? product?.price);
  // Product salePrice applies to the base price; a variant with its own
  // different price keeps it unless the variant itself has a salePrice.
  const sale = Number(
    variant?.salePrice ??
    (variant?.price != null && Number(variant.price) !== Number(product?.price)
      ? NaN : product?.salePrice));
  const unit = Number.isFinite(sale) && sale > 0 && sale < price ? sale : price;
  return Number.isFinite(unit) ? unit : NaN;
}

/**
 * Resolve the ordered variant from product.variants[] by variantId/id/sku,
 * or by size+color match. Null when no variant requested; throws when a
 * requested variant doesn't exist.
 * Variant shape: { id?, sku?, size?, color?/colour?, stock?, price?, salePrice? }
 */
export function resolveVariant(product: any, item: any): any | null {
  const variants = Array.isArray(product?.variants) ? product.variants : [];
  const wantId = String(item?.variantId || item?.variantSku || item?.variant?.id || item?.variant?.sku || "").trim();
  const wantSize = String(item?.size || item?.variant?.size || "").trim().toLowerCase();
  const wantColor = String(item?.color || item?.colour || item?.variant?.color || item?.variant?.colour || "").trim().toLowerCase();
  if (!wantId && !wantSize && !wantColor) return null;
  if (!variants.length) {
    const sizes = (product?.sizes || []).map((s: any) => String(s).toLowerCase());
    const colors = (product?.colors || product?.colours || []).map((c: any) => String(c).toLowerCase());
    if ((wantSize && sizes.length && !sizes.includes(wantSize)) ||
        (wantColor && colors.length && !colors.includes(wantColor)))
      throw new Error(`Selected option for "${product?.name || "product"}" is not available`);
    return { size: item?.size || undefined, color: item?.color || item?.colour || undefined, untracked: true };
  }
  const found = variants.find((v: any) =>
    wantId
      ? String(v.id || v.sku || "") === wantId
      : (!wantSize || String(v.size || "").toLowerCase() === wantSize) &&
        (!wantColor || String(v.color || v.colour || "").toLowerCase() === wantColor));
  if (!found) throw new Error(`Selected option for "${product?.name || "product"}" is not available`);
  return found;
}

/** Variant stock, else product stock. undefined/null = untracked. Pure. */
export function availableStock(product: any, variant?: any): number | null {
  const raw = variant && !variant.untracked && variant.stock !== undefined ? variant.stock : product?.stock;
  if (raw === undefined || raw === null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export function assertStock(product: any, variant: any, quantity: number) {
  const avail = availableStock(product, variant);
  if (avail !== null && quantity > avail)
    throw new Error(avail <= 0
      ? `"${product?.name || "A product"}" is out of stock`
      : `Only ${avail} left of "${product?.name || "a product"}"`);
}

/** Merge duplicate lines (same product+variant) so stock checks are exact. */
export function mergeItems(items: any[]): any[] {
  const map = new Map<string, any>();
  for (const raw of items || []) {
    const productId = String(raw?.productId || raw?.id || "").trim();
    const quantity = Math.floor(Number(raw?.quantity));
    if (!productId || !Number.isFinite(quantity) || quantity < 1 || quantity > 99)
      throw new Error("Invalid item in cart");
    const key = [productId, raw?.variantId || raw?.variantSku || "", raw?.size || "", raw?.color || raw?.colour || ""].join("|");
    const prev = map.get(key);
    if (prev) {
      prev.quantity += quantity;
      if (prev.quantity > 99) throw new Error("Invalid item in cart");
    } else map.set(key, { ...raw, productId, quantity });
  }
  return [...map.values()];
}

export async function priceItems(db: any, items: any[]) {
  if (!Array.isArray(items) || items.length === 0) throw new Error("No items provided");
  if (items.length > 50) throw new Error("Too many items");
  const priced: any[] = [];
  for (const raw of mergeItems(items)) {
    const snap = await db.collection("products").doc(raw.productId).get();
    if (!snap.exists) throw new Error("A product in your cart is no longer available");
    const p = snap.data()!;
    if (p.status && p.status !== "active") throw new Error(`Product "${p.name || raw.productId}" is not available`);
    if (!isPublishedAt(p)) throw new Error(`Product "${p.name || raw.productId}" is not available yet`);
    const variant = resolveVariant(p, raw);
    const unit = unitPrice(p, variant);
    if (!Number.isFinite(unit) || unit <= 0) throw new Error("A product in your cart has an invalid price");
    assertStock(p, variant, raw.quantity);
    priced.push({
      productId: raw.productId, name: String(p.name || "Product"), price: unit, quantity: raw.quantity,
      ...(variant?.id || variant?.sku ? { variantId: String(variant.id || variant.sku) } : {}),
      ...(variant?.size ? { size: String(variant.size) } : {}),
      ...(variant?.color || variant?.colour ? { color: String(variant.color || variant.colour) } : {}),
      ...(p.imageURL || p.imageURLs?.[0] ? { imageURL: String(p.imageURL || p.imageURLs[0]) } : {}),
    });
  }
  const total = round2(priced.reduce((s, i) => s + i.price * i.quantity, 0));
  return { pricedItems: priced, total, subtotal: total };
}

/**
 * Partial product update decrementing stock for one line, or null when
 * untracked. Pure. Decrements variant stock and product stock.
 */
export function planStockDecrement(product: any, line: any): Record<string, any> | null {
  const variant = resolveVariant(product, line);
  if (availableStock(product, variant) === null) return null;
  assertStock(product, variant, line.quantity);
  const update: Record<string, any> = {};
  if (Array.isArray(product?.variants) && variant && !variant.untracked && variant.stock !== undefined) {
    update.variants = product.variants.map((v: any) =>
      v === variant || (variant.id && v.id === variant.id) ||
      (!variant.id && v.size === variant.size && (v.color || v.colour) === (variant.color || variant.colour))
        ? { ...v, stock: Number(v.stock) - line.quantity } : v);
  }
  if (product?.stock !== undefined && product?.stock !== null && Number.isFinite(Number(product.stock)))
    update.stock = Math.max(0, Number(product.stock) - line.quantity);
  return Object.keys(update).length ? update : null;
}

function planAll(products: Map<string, any>, lines: any[]) {
  const working = new Map<string, any>();
  const updates = new Map<string, Record<string, any>>();
  for (const line of lines) {
    const base = products.get(line.productId);
    if (!base) throw new Error("A product in your cart is no longer available");
    const current = working.get(line.productId) || { ...base };
    const plan = planStockDecrement(current, line);
    if (plan) {
      Object.assign(current, plan);
      updates.set(line.productId, { ...(updates.get(line.productId) || {}), ...plan });
    }
    working.set(line.productId, current);
  }
  return updates;
}

interface PlaceOrderArgs {
  order: Record<string, any>;
  pricedItems: any[];
  couponCode?: string;
  expectedDiscount?: number;
  /** Loyalty redemption deducted atomically with order creation. */
  loyalty?: { uid: string; points: number };
}

/**
 * Atomically re-check + decrement stock (variant-aware), count coupon
 * usage, and create the order. Customer-safe Error on stock/coupon race:
 * no order created, no stock moved.
 */
export async function placeOrderTransaction(db: any, { order, pricedItems, couponCode, expectedDiscount, loyalty }: PlaceOrderArgs) {
  const orderRef = db.collection("orders").doc();
  const code = normalizeCouponCode(couponCode);
  await db.runTransaction(async (tx: any) => {
    const products = new Map<string, any>();
    for (const line of pricedItems)
      if (!products.has(line.productId)) {
        const snap = await tx.get(db.collection("products").doc(line.productId));
        if (!snap.exists) throw new Error("A product in your cart is no longer available");
        products.set(line.productId, snap.data());
      }
    let couponRef: any = null;
    let couponData: any = null;
    if (code) {
      const snap = await tx.get(db.collection("coupons").doc(code));
      if (snap.exists) { couponRef = snap.ref; couponData = { code, ...snap.data() }; }
      else if ((expectedDiscount || 0) <= 0) throw new Error("Coupon not found");
      // Auto-id coupon doc: pre-validated by validateCoupon(); usage
      // counting needs the canonical coupons/{CODE} shape.
    }
    // Loyalty: re-read balance inside the transaction (race-safe).
    let loyaltyBalance = 0;
    if (loyalty && loyalty.points > 0) {
      const userSnap = await tx.get(db.collection("users").doc(loyalty.uid));
      loyaltyBalance = Math.floor(Number(userSnap.data()?.loyaltyPoints) || 0);
      if (loyalty.points > loyaltyBalance)
        throw new Error("Not enough loyalty points for this redemption");
    }
    const updates = planAll(products, pricedItems);
    if (couponData) {
      const check = evaluateCoupon(couponData, Number(order.subtotal ?? order.total));
      if (!check.valid) throw new Error(check.reason || "Coupon not valid");
    }
    const now = new Date().toISOString();
    for (const [productId, update] of updates)
      tx.update(db.collection("products").doc(productId), { ...update, timestampUpdate: now });
    if (couponRef) tx.update(couponRef, { usedCount: Number(couponData.usedCount || 0) + 1, updatedAt: now });
    if (loyalty && loyalty.points > 0)
      deductLoyaltyInTransaction(tx, db, {
        uid: loyalty.uid, points: loyalty.points,
        balance: loyaltyBalance, orderRef, now,
      });
    tx.set(orderRef, { ...order, stockDecremented: true, couponCounted: Boolean(couponRef) });
  });
  return orderRef.id;
}

/** Webhook path: decrement stock for an already-created (Stripe) order, once. */
export async function decrementStockForOrder(db: any, orderRef: any, order: any): Promise<boolean> {
  if (order?.stockDecremented) return true;
  let ok = true;
  await db.runTransaction(async (tx: any) => {
    const fresh = await tx.get(orderRef);
    const data = fresh.exists ? fresh.data() : order;
    if (data?.stockDecremented) return;
    const lines = (Array.isArray(data?.items) ? data.items : []).filter((l: any) => l.productId);
    const products = new Map<string, any>();
    for (const line of lines)
      if (!products.has(line.productId)) {
        const snap = await tx.get(db.collection("products").doc(line.productId));
        if (snap.exists) products.set(line.productId, snap.data()); else ok = false;
      }
    let updates = new Map<string, Record<string, any>>();
    try {
      updates = planAll(products, lines.filter((l: any) => products.has(l.productId)));
    } catch {
      ok = false; // already paid: never fail the webhook, flag for admin
    }
    const now = new Date().toISOString();
    for (const [productId, update] of updates)
      tx.update(db.collection("products").doc(productId), { ...update, timestampUpdate: now });
    tx.update(orderRef, { stockDecremented: true, ...(ok ? {} : { stockWarning: "Insufficient stock at payment time" }) });
  });
  return ok;
}
