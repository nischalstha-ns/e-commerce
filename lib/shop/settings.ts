// Shop settings: canonical doc is Firestore `settings/shop`
// (public read, admin write — see firestore.rules). Legacy fallback:
// first doc in `shops` (where the old admin Settings page saved).
// Pure helpers here are unit-tested; getShopSettings is server-only
// in practice (pass the Admin SDK db), but has no server imports.

import {
  normalizeShippingZones, quoteDelivery,
  type ShippingLocation, type ShippingZone,
} from "./shippingZones";

export type { ShippingLocation, ShippingZone };
export type PaymentMethod = "cod" | "esewa" | "fonepay" | "khalti" | "stripe";
export const PAYMENT_METHODS: PaymentMethod[] = ["cod", "esewa", "fonepay", "khalti", "stripe"];
/** QR/wallet methods the customer pays up-front and admin verifies manually. */
export const QR_PAYMENT_METHODS: PaymentMethod[] = ["esewa", "fonepay", "khalti"];

export interface ShopSettings {
  shopName: string;
  description: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  deliveryFee: number;
  /** Subtotal (after discount) at/above which delivery is free. 0 = never free. */
  freeDeliveryThreshold: number;
  /** Static QR image URLs uploaded by admin in Settings. */
  esewaQrUrl: string;
  fonepayQrUrl: string;
  khaltiQrUrl: string;
  /** Wallet numbers shown next to the QR (optional). */
  esewaNumber: string;
  fonepayNumber: string;
  khaltiNumber: string;
  paymentDetails: string;
  enabledPaymentMethods: PaymentMethod[];
  /** Delivery zones; empty = flat deliveryFee/freeDeliveryThreshold. */
  shippingZones: ShippingZone[];
}

export const DEFAULT_SHOP_SETTINGS: ShopSettings = {
  shopName: "Nischal Fancy Store",
  description: "",
  phone: "",
  whatsapp: "",
  email: "",
  address: "",
  deliveryFee: 0,
  freeDeliveryThreshold: 0,
  esewaQrUrl: "",
  fonepayQrUrl: "",
  khaltiQrUrl: "",
  esewaNumber: "",
  fonepayNumber: "",
  khaltiNumber: "",
  paymentDetails: "",
  enabledPaymentMethods: [...PAYMENT_METHODS],
  shippingZones: [],
};

const num = (v: any, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};
const str = (v: any, max = 500) => (typeof v === "string" ? v.slice(0, max) : "");

export function normalizeShopSettings(raw: any): ShopSettings {
  const r = raw && typeof raw === "object" ? raw : {};
  const enabled = Array.isArray(r.enabledPaymentMethods)
    ? PAYMENT_METHODS.filter((m) => r.enabledPaymentMethods.includes(m))
    : [...PAYMENT_METHODS];
  return {
    shopName: str(r.shopName || r.name, 120) || DEFAULT_SHOP_SETTINGS.shopName,
    description: str(r.description, 1000),
    phone: str(r.phone, 40),
    whatsapp: str(r.whatsapp || r.whatsappNumber, 40),
    email: str(r.email, 160),
    address: str(r.address, 400),
    deliveryFee: num(r.deliveryFee ?? r.deliveryCharge ?? r.shippingFee ?? r.shippingCharge),
    freeDeliveryThreshold: num(r.freeDeliveryThreshold ?? r.freeShippingThreshold ?? r.freeDeliveryAbove),
    esewaQrUrl: str(r.esewaQrUrl || r.esewaQR || r.esewaQr || r.paymentQrs?.esewa || r.qrCodes?.esewa, 1000),
    fonepayQrUrl: str(r.fonepayQrUrl || r.fonePayQrUrl || r.fonepayQR || r.fonepayQr || r.paymentQrs?.fonepay || r.paymentQrs?.fonePay, 1000),
    khaltiQrUrl: str(r.khaltiQrUrl || r.khaltiQR || r.khaltiQr || r.paymentQrs?.khalti, 1000),
    esewaNumber: str(r.esewaNumber || r.esewaId, 40),
    fonepayNumber: str(r.fonepayNumber, 40),
    khaltiNumber: str(r.khaltiNumber || r.khaltiId, 40),
    paymentDetails: str(r.paymentDetails, 1000),
    // Never let a bad settings doc disable every way to pay.
    enabledPaymentMethods: enabled.length ? enabled : ["cod"],
    shippingZones: normalizeShippingZones(r.shippingZones),
  };
}

/**
 * Delivery charge for a (post-discount) subtotal. Pure. When the
 * customer location matches a shipping zone, the zone fee/threshold
 * replace the flat settings; otherwise the flat settings apply.
 */
export function computeDeliveryFee(
  subtotalAfterDiscount: number,
  settings: ShopSettings,
  location?: ShippingLocation | null
): number {
  return quoteDelivery(subtotalAfterDiscount, settings, settings.shippingZones, location).fee;
}

/** Full delivery quote incl. matched zone (for order records). Pure. */
export function deliveryQuote(
  subtotalAfterDiscount: number,
  settings: ShopSettings,
  location?: ShippingLocation | null
) {
  return quoteDelivery(subtotalAfterDiscount, settings, settings.shippingZones, location);
}

/** Read settings/shop, falling back to legacy shops/* doc. Never throws. */
export async function getShopSettings(db: any): Promise<ShopSettings> {
  // Merge field-by-field, lowest priority first; canonical doc is
  // settings/shop, other locations are legacy/defensive fallbacks.
  const merged: Record<string, any> = {};
  const absorb = (data: any) => {
    if (!data) return;
    for (const [k, v] of Object.entries(data))
      if (v !== undefined && v !== null && v !== "") merged[k] = v;
  };
  try {
    const legacy = await db.collection("shops").limit(1).get();
    if (!legacy.empty) absorb(legacy.docs[0].data());
    for (const [coll, id] of [["settings", "general"], ["settings", "main"],
                              ["shop", "settings"], ["settings", "store"],
                              ["settings", "shop"]] as const) {
      const snap = await db.collection(coll).doc(id).get();
      if (snap.exists) absorb(snap.data());
    }
  } catch {
    /* settings are optional; defaults keep checkout working */
  }
  return normalizeShopSettings(merged);
}

export function siteBaseUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_BASE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://nischalfancystore.com.np";
  return raw.replace(/\/+$/, "");
}

// ---- JSON-LD helpers (escape `</script>` breakouts when embedding) ----
export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function organizationJsonLd(settings: ShopSettings = DEFAULT_SHOP_SETTINGS) {
  const base = siteBaseUrl();
  return {
    "@context": "https://schema.org",
    "@type": "Store",
    name: settings.shopName,
    url: base,
    logo: `${base}/icon.svg`,
    ...(settings.description ? { description: settings.description } : {}),
    ...(settings.phone ? { telephone: settings.phone } : {}),
    ...(settings.email ? { email: settings.email } : {}),
    ...(settings.address
      ? { address: { "@type": "PostalAddress", streetAddress: settings.address, addressCountry: "NP" } }
      : {}),
    currenciesAccepted: "NPR",
    paymentAccepted: "Cash on Delivery, eSewa, FonePay, Khalti",
  };
}

export function productJsonLd(product: any, settings: ShopSettings = DEFAULT_SHOP_SETTINGS) {
  const base = siteBaseUrl();
  const price = Number(product?.price);
  const sale = Number(product?.salePrice);
  const unit = Number.isFinite(sale) && sale > 0 && sale < price ? sale : price;
  const stock = Number(product?.stock);
  const rating = Number(product?.rating);
  const reviewCount = Number(product?.reviewCount);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: String(product?.name || "Product"),
    ...(product?.description ? { description: String(product.description).slice(0, 500) } : {}),
    ...(product?.sku ? { sku: String(product.sku) } : {}),
    image: [product?.imageURL, ...(Array.isArray(product?.imageURLs) ? product.imageURLs : [])].filter(Boolean),
    brand: { "@type": "Brand", name: settings.shopName },
    ...(Number.isFinite(rating) && rating > 0 && reviewCount > 0
      ? { aggregateRating: { "@type": "AggregateRating", ratingValue: rating, reviewCount } }
      : {}),
    offers: {
      "@type": "Offer",
      url: `${base}/product/${product?.id || ""}`,
      priceCurrency: "NPR",
      price: Number.isFinite(unit) ? unit : 0,
      availability:
        Number.isFinite(stock) && stock <= 0
          ? "https://schema.org/OutOfStock"
          : "https://schema.org/InStock",
    },
  };
}
