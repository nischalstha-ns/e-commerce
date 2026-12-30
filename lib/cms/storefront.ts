/** Pure storefront consumption of CMS data: published pages/sections,
 * header/footer menus (settings/menus), module gates (settings/modules)
 * and guest-review validation. No React/Firebase here so it is unit-testable
 * and reusable from the reviews API route.
 *
 * Conventions:
 * - Homepage CMS: a *published* page with slug "home" (aliases
 *   "homepage"/"index") replaces the legacy homepage sections.
 * - Info pages: a published page whose slug matches the info slug/aliases
 *   (see INFO_PAGE_SLUGS) replaces the static fallback copy.
 * - Any other published page renders at /pages/[slug].
 * - Menus/modules fall back to DEFAULT_MENUS / MODULE_DEFS defaults when
 *   the settings doc is missing; a saved-but-all-hidden menu stays empty
 *   (admin intent), it does not resurrect the defaults.
 */
import { normalizeSections, slugify, parseProductRefs, type CmsBlock } from "./blocks";
import { isPublishedAt } from "../shop/discovery";
import {
  DEFAULT_MENUS, MODULE_DEFS, normalizeMenuLinks, normalizeModules,
  type MenuLink, type Menus, type ModuleState,
} from "./appearance";

/* ---------------- URL / text safety ---------------- */

const CONTROL_OR_SPACE = /[\u0000-\u0020\u007f\\]/;

/**
 * Allow only site-relative paths, in-page anchors, http(s), tel: and
 * mailto: links. Rejects javascript:/data:/vbscript:, protocol-relative
 * //host URLs (open-redirect/phishing), backslashes and whitespace tricks.
 * Returns the trimmed URL or null.
 */
export function safeUrl(raw: unknown): string | null {
  const url = String(raw ?? "").trim();
  if (!url || CONTROL_OR_SPACE.test(url)) return null;
  if (url.startsWith("//")) return null;
  if (url.startsWith("/") || url.startsWith("#")) return url;
  if (/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(url)) return url;
  if (/^tel:\+?[0-9][0-9-]*$/i.test(url)) return url;
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(url)) return url;
  return null;
}

/** Images: http(s) or site-relative only (no data:/blob:/protocol-relative). */
export function safeImageUrl(raw: unknown): string | null {
  const url = String(raw ?? "").trim();
  if (!url || CONTROL_OR_SPACE.test(url) || url.startsWith("//")) return null;
  if (url.startsWith("/")) return url;
  if (/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(url)) return url;
  return null;
}

export const isExternalUrl = (url: string | null | undefined): boolean =>
  !!url && /^https?:\/\//i.test(url);

/** Escape for any non-React rendering; React text nodes are already safe. */
export function escapeHtml(raw: unknown): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const clip = (v: string, max: number) => (v.length > max ? v.slice(0, max) : v);

/** Visible sections with unsafe CTA/image URLs stripped (never rendered). */
export function sanitizeSections(raw: unknown): CmsBlock[] {
  return normalizeSections(raw)
    .filter((b) => b.visible)
    .map((b) => ({
      ...b,
      heading: clip(b.heading.trim(), 300),
      body: clip(b.body, 8000),
      author: clip(b.author.trim(), 160),
      ctaLabel: clip(b.ctaLabel.trim(), 120),
      ctaUrl: safeUrl(b.ctaUrl) ?? "",
      imageUrl: safeImageUrl(b.imageUrl) ?? "",
    }))
    .filter((b) =>
      Boolean(b.heading || b.body || b.imageUrl || (b.ctaLabel && b.ctaUrl) ||
        (b.type === "product-grid" && b.productRefs.trim())));
}

/* ---------------- CMS pages ---------------- */

export interface CmsPage {
  id: string;
  title: string;
  slug: string;
  status: string;
  publishAt?: unknown;
  sections: CmsBlock[];
  content: string;
  seoTitle: string;
  seoDescription: string;
}

export function normalizeCmsPage(raw: unknown, id = ""): CmsPage | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const slug = slugify(r.slug || r.title);
  if (!slug) return null;
  return {
    id: String(r.id || id || ""),
    title: clip(String(r.title || "").trim(), 300),
    slug,
    status: String(r.status || "draft"),
    publishAt: r.publishAt ?? null,
    sections: sanitizeSections(r.sections),
    content: clip(String(r.content || ""), 20000),
    seoTitle: clip(String(r.seoTitle || "").trim(), 300),
    seoDescription: clip(String(r.seoDescription || "").trim(), 500),
  };
}

export const isPublishedPage = (page: CmsPage | null | undefined): boolean =>
  // Scheduled publishing: a future publishAt hides the page until then.
  !!page && page.status === "published" && isPublishedAt(page);

/** First published page matching any of `slugs` (in alias order), else null. */
export function pickPublishedPage(rawPages: unknown, slugs: string | string[]): CmsPage | null {
  const wanted = (Array.isArray(slugs) ? slugs : [slugs]).map(slugify).filter(Boolean);
  if (!wanted.length || !Array.isArray(rawPages)) return null;
  const pages = rawPages
    .map((p: any) => normalizeCmsPage(p, p?.id))
    .filter((p): p is CmsPage => isPublishedPage(p));
  for (const slug of wanted) {
    const hit = pages.find((p) => p.slug === slug);
    if (hit) return hit;
  }
  return null;
}

/** Sections to render: builder sections, else legacy plain-text content. */
export function pageSections(page: CmsPage | null | undefined): CmsBlock[] {
  if (!page) return [];
  if (page.sections.length) return page.sections;
  const body = page.content.trim();
  if (!body) return [];
  return sanitizeSections([{ id: "legacy-content", type: "text", heading: "", body, visible: true }]);
}

export const HOME_PAGE_SLUGS = ["home", "homepage", "index"];

/** Info-page route -> CMS slugs that may override its static copy. */
export const INFO_PAGE_SLUGS: Record<string, string[]> = {
  about: ["about", "about-us"],
  help: ["help", "help-center", "faq"],
  returns: ["returns", "returns-exchange", "exchange", "refund-policy"],
  shipping: ["shipping", "shipping-delivery", "delivery"],
  contact: ["contact", "contact-us"],
  privacy: ["privacy", "privacy-policy"],
  terms: ["terms", "terms-conditions", "terms-of-service"],
};

/* ---------------- Menus ---------------- */

function resolveLinks(raw: unknown, fallback: MenuLink[]): MenuLink[] {
  // Missing/empty saved list -> defaults. A non-empty saved list is admin
  // intent: keep only visible, safe links even if that yields none.
  if (!Array.isArray(raw) || raw.length === 0) return sanitizeLinks(fallback);
  return sanitizeLinks(normalizeMenuLinks(raw));
}

function sanitizeLinks(links: MenuLink[]): MenuLink[] {
  const seen = new Set<string>();
  const out: MenuLink[] = [];
  for (const link of links) {
    const url = safeUrl(link.url);
    const label = clip(String(link.label || "").trim(), 80);
    if (!link.visible || !url || !label) continue;
    const key = `${label.toLowerCase()}|${url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: String(link.id || key), label, url, visible: true });
  }
  return out;
}

export function resolveMenus(raw: unknown): Menus {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    header: resolveLinks(r.header, DEFAULT_MENUS.header),
    footer: resolveLinks(r.footer, DEFAULT_MENUS.footer),
  };
}

/* ---------------- Modules ---------------- */

export function moduleEnabled(modules: unknown, key: string): boolean {
  return normalizeModules(modules)[key] === true;
}

/** Drop menu links pointing at a disabled module's storefront surface. */
export function filterMenuForModules(links: MenuLink[], modules: unknown): MenuLink[] {
  const state = normalizeModules(modules);
  return links.filter((link) => {
    const path = link.url.split(/[?#]/)[0];
    if (!state.wishlist && path === "/wishlist") return false;
    return true;
  });
}

export interface CheckoutGates {
  delivery: boolean;
  coupons: boolean;
  cod: boolean;
  guestCheckout: boolean;
  whatsapp: boolean;
  loyalty: boolean;
}

export function checkoutGates(modules: unknown): CheckoutGates {
  const s = normalizeModules(modules);
  return {
    delivery: !!s.delivery, coupons: !!s.coupons, cod: !!s.cod,
    guestCheckout: !!s.guestCheckout, whatsapp: !!s.whatsapp, loyalty: !!s.loyalty,
  };
}

export { MODULE_DEFS, normalizeModules };
export type { MenuLink, Menus, ModuleState };

/* ---------------- Product grid ---------------- */

export interface GridProduct { id: string; [key: string]: unknown }

/**
 * Resolve a product-grid block against the catalogue. Refs match product
 * id/SKU first (in ref order), then category name/id. Inactive products
 * are excluded; empty refs render nothing (never invent products).
 * Capped at columns*2 like the admin preview.
 */
export function matchGridProducts<T extends GridProduct>(
  products: T[] | null | undefined,
  productRefs: string,
  columns = 4
): T[] {
  const refs = parseProductRefs(productRefs || "");
  if (!refs.length || !Array.isArray(products)) return [];
  const active = products.filter((p) => !p.status || p.status === "active");
  const cap = Math.min(6, Math.max(1, Math.round(Number(columns) || 4))) * 2;
  const out: T[] = [];
  const seen = new Set<string>();
  const push = (p: T) => {
    if (p && !seen.has(String(p.id)) && out.length < cap) {
      seen.add(String(p.id));
      out.push(p);
    }
  };
  for (const ref of refs) {
    const exact = active.find((p) => String(p.id) === ref || String(p.sku || "") === ref);
    if (exact) { push(exact); continue; }
    const lower = ref.toLowerCase();
    for (const p of active) {
      const cats = [p.categoryName, p.category, p.categoryId]
        .map((c) => String(c || "").toLowerCase());
      if (cats.includes(lower)) push(p);
    }
  }
  return out;
}

/* ---------------- Guest reviews ---------------- */

export interface GuestReviewInput {
  productId?: unknown; name?: unknown; customerName?: unknown; userName?: unknown;
  rating?: unknown; comment?: unknown; text?: unknown;
  orderId?: unknown; phone?: unknown;
}

export interface ValidGuestReview {
  productId: string; name: string; rating: number; comment: string;
  orderId: string; phone: string;
}

/** Shared client/API validation. Reviews always start pending moderation. */
export function validateGuestReview(input: GuestReviewInput):
  | { ok: true; value: ValidGuestReview }
  | { ok: false; error: string } {
  const productId = String(input?.productId || "").trim();
  const name = String(input?.name || input?.customerName || input?.userName || "").trim();
  const rating = Math.round(Number(input?.rating));
  const comment = String(input?.comment || input?.text || "").trim();
  const orderId = String(input?.orderId || "").trim();
  const phone = String(input?.phone || "").trim();
  if (!productId) return { ok: false, error: "Product is required" };
  if (!name) return { ok: false, error: "Your name is required" };
  if (name.length > 120) return { ok: false, error: "Name is too long" };
  if (!Number.isFinite(rating) || rating < 1 || rating > 5)
    return { ok: false, error: "Rating must be between 1 and 5" };
  if (comment.length < 3) return { ok: false, error: "Please write a short review" };
  if (comment.length > 2000) return { ok: false, error: "Review is too long" };
  if (orderId.length > 120) return { ok: false, error: "Order number is too long" };
  if ((orderId && !phone) || (!orderId && phone))
    return { ok: false, error: "Add both order number and mobile number to verify your purchase, or leave both blank" };
  return {
    ok: true,
    value: { productId, name: clip(name, 120), rating, comment, orderId, phone },
  };
}

/** Display helpers tolerating legacy + API review field names. */
export function reviewDisplayName(review: any): string {
  return String(review?.userName || review?.name || review?.customerName || "Customer").trim() || "Customer";
}
export function reviewIsVerified(review: any): boolean {
  return review?.verifiedPurchase === true || review?.verified === true;
}
