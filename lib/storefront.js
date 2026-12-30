"use client";

// Shared storefront helpers (Part A). Settings are read defensively because
// the admin/backend layer may store them in shop/settings, settings/shop, or
// the legacy shops/{uid} profile doc. First non-empty doc wins per field,
// in that priority order; missing fields fall back to safe defaults.

import { useEffect, useState } from "react";
import { db } from "./firestore/firebase";
import { collection, doc, limit, onSnapshot, query } from "firebase/firestore";
import { normalizeShippingZones, quoteDelivery } from "./shop/shippingZones";

export const PLACEHOLDER_IMAGE = "/placeholder.svg";
export const LOGO_IMAGE = "/logo.svg";

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : "");

export function formatRs(value) {
  const n = Number(value) || 0;
  return `Rs. ${n.toLocaleString("en-IN", { maximumFractionDigits: n % 1 ? 2 : 0 })}`;
}

/** Effective unit price: salePrice only counts when it is a real discount. */
export function effectivePrice(item) {
  const price = Number(item?.price) || 0;
  const sale = Number(item?.salePrice);
  return sale > 0 && sale < price ? sale : price;
}

export function hasSale(item) {
  const price = Number(item?.price) || 0;
  const sale = Number(item?.salePrice);
  return sale > 0 && sale < price;
}

export function productImage(product) {
  if (!product) return PLACEHOLDER_IMAGE;
  if (Array.isArray(product.imageURLs) && product.imageURLs[0]) return product.imageURLs[0];
  return product.imageURL || product.image || PLACEHOLDER_IMAGE;
}

function optionList(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const v of value) {
    const label =
      typeof v === "string" ? v.trim() : str(v?.name || v?.label || v?.value || v?.size || v?.color);
    if (label && !out.includes(label)) out.push(label);
  }
  return out;
}

/** Normalise size/colour options + variant rows from any product shape. */
export function variantOptions(product) {
  if (!product) return { sizes: [], colors: [], variants: [] };
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const sizes = optionList(product.sizes || product.sizeOptions);
  const colors = optionList(product.colors || product.colours || product.colorOptions);
  for (const v of variants) {
    if (v?.size && !sizes.includes(String(v.size))) sizes.push(String(v.size));
    const c = v?.color || v?.colour;
    if (c && !colors.includes(String(c))) colors.push(String(c));
  }
  return { sizes, colors, variants };
}

export function findVariant(product, size, color) {
  const { variants } = variantOptions(product);
  return (
    variants.find(
      (v) =>
        (!size || String(v.size || "") === String(size)) &&
        (!color || String(v.color || v.colour || "") === String(color))
    ) || null
  );
}

export function variantSkuFor(product, size, color) {
  const variant = findVariant(product, size, color);
  if (variant?.variantSku || variant?.sku || variant?.id)
    return String(variant.variantSku || variant.sku || variant.id);
  // Tracked variants without a sku: let the server match by size+colour.
  // An invented sku would fail its exact id/sku variant lookup.
  if (Array.isArray(product?.variants) && product.variants.length > 0) return null;
  const base = str(product?.sku) || String(product?.id || "");
  const parts = [base, size, color].filter(Boolean).map((p) =>
    String(p).trim().toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "")
  );
  return parts.join("-");
}

/** Nepal mobile: 10 digits starting 96/97/98, optional +977 country code. */
export function normalizeNepalPhone(value) {
  let digits = String(value || "").replace(/[^\d]/g, "");
  if (digits.startsWith("977") && digits.length === 13) digits = digits.slice(3);
  return digits;
}
export function isValidNepalPhone(value) {
  return /^9[678]\d{8}$/.test(normalizeNepalPhone(value));
}

export function whatsappNumber(settings) {
  const raw =
    settings?.whatsapp || settings?.whatsappNumber || settings?.phone || settings?.contactPhone || "";
  let digits = String(raw).replace(/[^\d]/g, "");
  if (/^9[678]\d{8}$/.test(digits)) digits = `977${digits}`;
  return digits.length >= 11 ? digits : "";
}

export function whatsappLink(settings, message) {
  const number = whatsappNumber(settings);
  if (!number) return null;
  return `https://wa.me/${number}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
}

export function normalizeSettings(raw = {}) {
  const qr = raw.paymentQrs || raw.qrCodes || {};
  return {
    shopName: str(raw.shopName || raw.storeName || raw.name) || "Nischal Fancy Store",
    description: str(raw.description || raw.about),
    email: str(raw.email || raw.contactEmail),
    phone: str(raw.phone || raw.contactPhone),
    whatsapp: str(raw.whatsapp || raw.whatsappNumber),
    address: str(raw.address || raw.shopAddress),
    paymentDetails: str(raw.paymentDetails),
    deliveryFee: num(raw.deliveryFee ?? raw.deliveryCharge ?? raw.shippingFee ?? raw.shippingCharge),
    freeDeliveryThreshold: num(
      raw.freeDeliveryThreshold ?? raw.freeShippingThreshold ?? raw.freeDeliveryAbove
    ),
    esewaQrUrl: str(raw.esewaQrUrl || raw.esewaQrURL || raw.esewaQR || raw.esewaQr || qr.esewa),
    fonepayQrUrl: str(raw.fonepayQrUrl || raw.fonepayQrURL || raw.fonePayQrUrl || raw.fonepayQR || qr.fonepay || qr.fonePay),
    khaltiQrUrl: str(raw.khaltiQrUrl || raw.khaltiQrURL || raw.khaltiQR || qr.khalti),
    bankQrUrl: str(raw.bankQrUrl || raw.bankQrURL || raw.bankQR || qr.bank),
    esewaId: str(raw.esewaId || raw.esewaNumber),
    fonepayId: str(raw.fonepayId || raw.fonepayNumber),
    khaltiId: str(raw.khaltiId || raw.khaltiNumber),
    logoUrl: str(raw.logoUrl || raw.logoURL || raw.logo),
    shippingZones: normalizeShippingZones(raw.shippingZones),
    enabledPaymentMethods: Array.isArray(raw.enabledPaymentMethods)
      ? raw.enabledPaymentMethods
      : raw.codEnabled === false
        ? ["esewa", "fonepay", "khalti"]
        : null,
  };
}

/**
 * Delivery charge for a subtotal under the shop settings. Pass the
 * customer {district, city} to get the shipping-zone quote (zone fee
 * replaces the flat fee); without a location the flat settings apply.
 * Returns the matched `zone` (or null) alongside fee/threshold.
 */
export function deliveryFor(subtotal, settings, location) {
  return quoteDelivery(
    subtotal,
    { deliveryFee: num(settings?.deliveryFee), freeDeliveryThreshold: num(settings?.freeDeliveryThreshold) },
    settings?.shippingZones,
    location
  );
}

/**
 * Live shop settings, read defensively from (in priority order):
 * shop/settings, settings/shop, settings/general, then legacy shops/* profile.
 * Unreadable/missing docs are ignored so guests always get safe defaults.
 */
export function useShopSettings() {
  const [docs, setDocs] = useState({});
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!db) {
      setIsLoading(false);
      return undefined;
    }
    const sources = [
      ["shopSettings", doc(db, "shop", "settings")],
      ["settingsShop", doc(db, "settings", "shop")],
      ["settingsStore", doc(db, "settings", "store")],
      ["settingsGeneral", doc(db, "settings", "general")],
      ["settingsMain", doc(db, "settings", "main")],
    ];
    const unsubs = sources.map(([key, ref]) =>
      onSnapshot(
        ref,
        (snap) => {
          setDocs((prev) => ({ ...prev, [key]: snap.exists() ? snap.data() : null }));
          setIsLoading(false);
        },
        () => setIsLoading(false)
      )
    );
    // Legacy admin settings live on shops/{uid}; readable only when signed in.
    unsubs.push(
      onSnapshot(
        query(collection(db, "shops"), limit(1)),
        (snap) => {
          setDocs((prev) => ({
            ...prev,
            legacyShop: snap.empty ? null : snap.docs[0].data(),
          }));
          setIsLoading(false);
        },
        () => {}
      )
    );
    const timer = setTimeout(() => setIsLoading(false), 2500);
    return () => {
      clearTimeout(timer);
      unsubs.forEach((u) => u && u());
    };
  }, []);

  const merged = {};
  // Lowest priority first so higher-priority docs overwrite field by field.
  for (const key of ["legacyShop", "settingsGeneral", "settingsMain", "shopSettings", "settingsStore", "settingsShop"]) {
    const data = docs[key];
    if (!data) continue;
    for (const [field, value] of Object.entries(data)) {
      if (value !== undefined && value !== null && value !== "") merged[field] = value;
    }
  }
  return { settings: normalizeSettings(merged), raw: merged, isLoading };
}

/** Real rating only: from actual reviews, or a denormalised count > 0. */
export function ratingSummary(reviews, product) {
  const rated = (reviews || []).filter((r) => Number(r.rating) >= 1 && Number(r.rating) <= 5);
  if (rated.length > 0) {
    return {
      average: rated.reduce((s, r) => s + Number(r.rating), 0) / rated.length,
      count: rated.length,
    };
  }
  const count = Number(product?.reviewCount) || 0;
  const average = Number(product?.rating) || 0;
  if (count > 0 && average > 0) return { average, count };
  return null;
}
