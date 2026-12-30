// Abandoned-cart capture (pure helpers, unit-tested).
//
// A cart is captured server-side (POST /api/abandoned-cart) only once the
// shopper has typed a valid Nepal mobile at checkout — that is the point
// where the shop can actually follow up. Prices stored here are display
// hints only; a recovered order is always re-priced server-side by
// /api/orders. Status lifecycle: active -> contacted -> recovered, or
// active -> converted (order placed, set by the order/checkout APIs).

export const ABANDONED_CART_STATUSES = [
  "active",
  "contacted",
  "recovered",
  "converted",
] as const;
export type AbandonedCartStatus = (typeof ABANDONED_CART_STATUSES)[number];

/** Minutes without checkout activity before a cart counts as abandoned. */
export const ABANDONED_AFTER_MINUTES = 60;

export interface AbandonedCartItem {
  productId: string;
  name: string;
  qty: number;
  priceHint: number;
  size: string | null;
  color: string | null;
  variantSku: string | null;
  imageURL: string | null;
}

export interface AbandonedCart {
  sessionId: string;
  items: AbandonedCartItem[];
  itemCount: number;
  subtotalHint: number;
  customerName: string;
  phone: string;
  email: string;
  district: string;
  city: string;
  userId: string | null;
  status: AbandonedCartStatus;
}

const str = (v: any, max: number) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

/** Client-generated session id, safe to use as a Firestore doc id. */
export function sanitizeCartSessionId(raw: any): string | null {
  const id = String(raw || "").trim();
  return /^[A-Za-z0-9_-]{8,80}$/.test(id) ? id : null;
}

export function normalizeNepalPhoneLocal(raw: any): string | null {
  let d = String(raw || "").replace(/[^\d]/g, "");
  if (d.startsWith("977") && d.length === 13) d = d.slice(3);
  return /^9[678]\d{8}$/.test(d) ? d : null;
}

/**
 * Validate a capture payload. Throws a customer-safe Error when the cart
 * is empty or no reachable contact (valid phone or email) is present.
 */
export function normalizeAbandonedCart(raw: any, userId?: string | null): AbandonedCart {
  const r = raw && typeof raw === "object" ? raw : {};
  const sessionId = sanitizeCartSessionId(r.sessionId);
  if (!sessionId) throw new Error("Invalid cart session");
  const rawItems = Array.isArray(r.items) ? r.items.slice(0, 50) : [];
  const items: AbandonedCartItem[] = [];
  for (const item of rawItems) {
    const productId = str(item?.productId || item?.id, 120);
    const qty = Math.min(99, Math.max(1, Math.floor(Number(item?.qty ?? item?.quantity)) || 0));
    if (!productId || !qty) continue;
    const price = Number(item?.salePrice) > 0 && Number(item?.salePrice) < Number(item?.price)
      ? Number(item.salePrice)
      : Number(item?.price);
    items.push({
      productId,
      name: str(item?.name, 200) || "Product",
      qty,
      priceHint: Number.isFinite(price) && price > 0 ? Math.round(price * 100) / 100 : 0,
      size: str(item?.size, 60) || null,
      color: str(item?.color, 60) || null,
      variantSku: str(item?.variantSku, 80) || null,
      imageURL: /^https?:\/\//i.test(str(item?.imageURL || item?.image, 1000))
        ? str(item?.imageURL || item?.image, 1000)
        : null,
    });
  }
  if (!items.length) throw new Error("Cart is empty");
  const phone = normalizeNepalPhoneLocal(r.phone) || "";
  const emailRaw = str(r.email, 160).toLowerCase();
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw) ? emailRaw : "";
  if (!phone && !email) throw new Error("A valid phone or email is required");
  return {
    sessionId,
    items,
    itemCount: items.reduce((s, i) => s + i.qty, 0),
    subtotalHint:
      Math.round(items.reduce((s, i) => s + i.priceHint * i.qty, 0) * 100) / 100,
    customerName: str(r.customerName || r.name, 120),
    phone,
    email,
    district: str(r.district, 80),
    city: str(r.city, 80),
    userId: userId || null,
    status: "active",
  };
}

/** Staff may move active -> contacted/recovered; converted is terminal. */
export function canAbandonedTransition(
  from: string,
  to: string
): boolean {
  if (!(ABANDONED_CART_STATUSES as readonly string[]).includes(to)) return false;
  if (from === "converted" || from === "recovered") return false;
  return to === "contacted" || to === "recovered" || to === "converted";
}

/** True when an active cart has sat untouched past the abandon window. */
export function isAbandoned(
  cart: { status?: string; updatedAt?: any },
  now = Date.now(),
  afterMinutes = ABANDONED_AFTER_MINUTES
): boolean {
  if (!cart || (cart.status && cart.status !== "active" && cart.status !== "contacted"))
    return false;
  const t =
    typeof cart.updatedAt === "object" && cart.updatedAt?.seconds
      ? cart.updatedAt.seconds * 1000
      : new Date(cart.updatedAt).getTime();
  return Number.isFinite(t) && now - t >= afterMinutes * 60_000;
}
