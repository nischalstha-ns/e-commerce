/** Pure appearance logic: themes (themes collection + settings/theme doc),
 * menus (settings/menus doc), modules (settings/modules doc). */

export interface ThemeColors {
  primary: string; secondary: string; accent: string;
  background: string; surface: string; text: string; border: string;
}
export interface ShopTheme {
  id?: string;
  name: string;
  colors: ThemeColors;
  fontFamily: string;
  borderRadius: number;
}

export const DEFAULT_THEME: ShopTheme = {
  name: "Default",
  colors: {
    primary: "#2563eb", secondary: "#64748b", accent: "#16a34a",
    background: "#ffffff", surface: "#f8fafc", text: "#1e293b", border: "#e2e8f0",
  },
  fontFamily: "Inter",
  borderRadius: 8,
};

const HEX = /^#[0-9a-fA-F]{6}$/;
export const isHexColor = (v: unknown): boolean => typeof v === "string" && HEX.test(v.trim());

export function normalizeTheme(raw: unknown, fallbackName = "Theme"): ShopTheme {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const colors = (r.colors && typeof r.colors === "object" ? r.colors : {}) as Record<string, unknown>;
  const pick = (k: keyof ThemeColors) =>
    isHexColor(colors[k]) ? String(colors[k]).toLowerCase() : DEFAULT_THEME.colors[k];
  return {
    ...(typeof r.id === "string" ? { id: r.id } : {}),
    name: String(r.name || fallbackName).trim() || fallbackName,
    colors: {
      primary: pick("primary"), secondary: pick("secondary"), accent: pick("accent"),
      background: pick("background"), surface: pick("surface"), text: pick("text"), border: pick("border"),
    },
    fontFamily: String(r.fontFamily || DEFAULT_THEME.fontFamily),
    borderRadius: Math.min(32, Math.max(0, Math.round(Number(r.borderRadius ?? DEFAULT_THEME.borderRadius) || 0))),
  };
}

export function duplicateTheme(theme: ShopTheme): ShopTheme {
  const t = normalizeTheme(theme);
  const { id: _id, ...rest } = t;
  return { ...rest, name: `${t.name} copy`, colors: { ...t.colors } };
}

/**
 * settings/theme doc shape: { activeThemeId, active: ShopTheme,
 * previous: ShopTheme|null, updatedAt }. Rollback swaps active<->previous
 * so rolling back twice returns to where you started.
 */
export function activateTheme(current: any, theme: ShopTheme) {
  const prev = current?.active ? normalizeTheme(current.active) : null;
  const active = normalizeTheme(theme);
  return {
    activeThemeId: theme.id || null,
    active,
    previous: prev && JSON.stringify(prev.colors) !== JSON.stringify(active.colors) ? prev : (current?.previous ? normalizeTheme(current.previous) : null),
  };
}

export function rollbackTheme(current: any) {
  if (!current?.previous) return null;
  const previous = normalizeTheme(current.previous);
  return {
    activeThemeId: previous.id || null,
    active: previous,
    previous: current.active ? normalizeTheme(current.active) : null,
  };
}

/* ---------------- Menus ---------------- */

export interface MenuLink { id: string; label: string; url: string; visible: boolean }
export interface Menus { header: MenuLink[]; footer: MenuLink[] }

// Fallback when settings/menus is missing: the storefront's real routes
// (mirrors the previous hard-coded header/footer, so no nav regression).
export const DEFAULT_MENUS: Menus = {
  header: [
    { id: "h-shop", label: "Shop", url: "/shop", visible: true },
    { id: "h-new", label: "New Arrivals", url: "/shop?sort=newest", visible: true },
    { id: "h-sale", label: "Sale", url: "/shop?sale=1", visible: true },
    { id: "h-wishlist", label: "Wishlist", url: "/wishlist", visible: true },
    { id: "h-track", label: "Track Order", url: "/track-order", visible: true },
    { id: "h-about", label: "About", url: "/about", visible: true },
    { id: "h-contact", label: "Contact", url: "/contact", visible: true },
  ],
  footer: [
    { id: "f-shop", label: "Shop", url: "/shop", visible: true },
    { id: "f-sale", label: "Sale", url: "/shop?sale=1", visible: true },
    { id: "f-wishlist", label: "Wishlist", url: "/wishlist", visible: true },
    { id: "f-track", label: "Track Order", url: "/track-order", visible: true },
    { id: "f-about", label: "About Us", url: "/about", visible: true },
    { id: "f-contact", label: "Contact", url: "/contact", visible: true },
    { id: "f-help", label: "Help Center", url: "/help", visible: true },
    { id: "f-shipping", label: "Shipping & Delivery", url: "/shipping", visible: true },
    { id: "f-returns", label: "Returns & Exchange", url: "/returns", visible: true },
  ],
};

export function normalizeMenuLinks(raw: unknown): MenuLink[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((l) => l && typeof l === "object")
    .map((l: any, i: number) => ({
      id: String(l.id || `link-${i}`),
      label: String(l.label || "").trim(),
      url: String(l.url || "").trim(),
      visible: l.visible !== false,
    }))
    .filter((l) => l.label && l.url);
}

export function normalizeMenus(raw: unknown): Menus {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const header = normalizeMenuLinks(r.header);
  const footer = normalizeMenuLinks(r.footer);
  return {
    header: header.length ? header : DEFAULT_MENUS.header,
    footer: footer.length ? footer : DEFAULT_MENUS.footer,
  };
}

export function validateMenuLink(link: { label?: string; url?: string }): string[] {
  const errors: string[] = [];
  if (!String(link.label || "").trim()) errors.push("Link label is required");
  const url = String(link.url || "").trim();
  if (!url) errors.push("Link URL is required");
  else if (!/^(\/|https?:\/\/|tel:|mailto:|#)/i.test(url)) errors.push("URL must start with /, http(s)://, tel:, mailto: or #");
  return errors;
}

export function moveMenuLink(links: MenuLink[], from: number, to: number): MenuLink[] {
  if (from === to || from < 0 || to < 0 || from >= links.length || to >= links.length) return links;
  const next = [...links];
  const [m] = next.splice(from, 1);
  next.splice(to, 0, m);
  return next;
}

/* ---------------- Modules ---------------- */

export interface ModuleDef { key: string; label: string; hint: string; defaultOn: boolean }
export const MODULE_DEFS: ModuleDef[] = [
  { key: "delivery", label: "Delivery", hint: "Home delivery checkout option and delivery fees", defaultOn: true },
  { key: "pos", label: "POS (in-shop billing)", hint: "Point-of-sale screen at /admin/pos", defaultOn: true },
  { key: "loyalty", label: "Loyalty points", hint: "Points on orders, redeemable at checkout", defaultOn: false },
  { key: "whatsapp", label: "WhatsApp ordering", hint: "WhatsApp order/contact buttons on the storefront", defaultOn: true },
  { key: "analytics", label: "Analytics", hint: "Analytics & reports pages and tracking", defaultOn: true },
  { key: "coupons", label: "Coupons", hint: "Discount codes at checkout", defaultOn: true },
  { key: "reviews", label: "Product reviews", hint: "Customer reviews on product pages", defaultOn: true },
  { key: "wishlist", label: "Wishlist", hint: "Save-for-later hearts on products", defaultOn: true },
  { key: "guestCheckout", label: "Guest checkout", hint: "Order without creating an account", defaultOn: true },
  { key: "cod", label: "Cash on delivery", hint: "COD payment method at checkout", defaultOn: true },
];

export type ModuleState = Record<string, boolean>;

export function normalizeModules(raw: unknown): ModuleState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const nested = (r.modules && typeof r.modules === "object" ? r.modules : r) as Record<string, unknown>;
  const out: ModuleState = {};
  for (const def of MODULE_DEFS) {
    out[def.key] = typeof nested[def.key] === "boolean" ? (nested[def.key] as boolean) : def.defaultOn;
  }
  return out;
}

export function toggleModule(state: ModuleState, key: string): ModuleState {
  if (!MODULE_DEFS.some((d) => d.key === key)) return state;
  return { ...normalizeModules(state), [key]: !normalizeModules(state)[key] };
}
