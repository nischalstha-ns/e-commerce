// Field-split for private product data (cost price / supplier).
//
// `products/{id}` is world-readable so the storefront works for guests —
// anything stored there is public. Cost price and supplier therefore live
// in `productPrivate/{id}` (staff-only in firestore.rules) and are merged
// back only in admin screens. These helpers are pure and unit-tested;
// lib/firestore/products/write.js applies the split on every save and
// read.js strips the fields defensively for legacy docs that still carry
// them until the migration endpoint scrubs them.

export const PRIVATE_PRODUCT_FIELDS = ["costPrice", "supplier"] as const;

export interface PrivateProductData {
  costPrice: number | null;
  supplier: string;
}

const toCost = (v: any): number | null => {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const toSupplier = (v: any): string =>
  typeof v === "string" ? v.trim().slice(0, 200) : "";

/** Split a product payload into its public doc + private doc halves. */
export function splitProductPrivate<T extends Record<string, any>>(
  data: T
): { publicData: Record<string, any>; privateData: PrivateProductData } {
  const publicData: Record<string, any> = { ...(data || {}) };
  const privateData: PrivateProductData = {
    costPrice: toCost(publicData.costPrice),
    supplier: toSupplier(publicData.supplier),
  };
  for (const field of PRIVATE_PRODUCT_FIELDS) delete publicData[field];
  return { publicData, privateData };
}

/** Remove private fields from a product object (storefront-safe copy). */
export function stripPrivateProductFields<T extends Record<string, any>>(product: T): T {
  if (!product || typeof product !== "object") return product;
  if (!PRIVATE_PRODUCT_FIELDS.some((f) => f in product)) return product;
  const copy: Record<string, any> = { ...product };
  for (const field of PRIVATE_PRODUCT_FIELDS) delete copy[field];
  return copy as T;
}

/**
 * Merge a private doc into a public product for admin display. Private
 * values win; a legacy public value is kept only when the private doc
 * has nothing (pre-migration docs), so admin never loses the number.
 */
export function mergePrivateProductData(
  product: Record<string, any>,
  privateData: Record<string, any> | null | undefined
): Record<string, any> {
  if (!product) return product;
  const cost = toCost(privateData?.costPrice);
  const supplier = toSupplier(privateData?.supplier);
  return {
    ...product,
    costPrice: cost !== null ? cost : toCost(product.costPrice),
    supplier: supplier || toSupplier(product.supplier),
  };
}

/** True when a stored public doc still carries private fields (legacy). */
export function hasLegacyPrivateFields(product: Record<string, any>): boolean {
  return Boolean(
    product &&
      PRIVATE_PRODUCT_FIELDS.some(
        (f) => product[f] !== undefined && product[f] !== null && product[f] !== ""
      )
  );
}
