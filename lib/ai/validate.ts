// Input validation + sanitisation for the AI API routes.
// Pure functions: unknown JSON in, typed/capped value or an error out.
// Unknown fields are dropped; strings/arrays are truncated to caps so a
// public caller cannot make the server rank/echo unbounded data.
import type {
  AiProduct,
  DescriptionInput,
  RecommendationInput,
  RestockItemInput,
} from "./types";

export type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

const ok = <T>(value: T): Validated<T> => ({ ok: true, value });
const fail = (error: string): Validated<never> => ({ ok: false, error });

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function str(v: unknown, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.trim().slice(0, max);
  return s || undefined;
}

function num(v: unknown, min: number, max: number): number | undefined {
  const n = typeof v === "string" && v.trim() ? Number(v) : (v as number);
  if (typeof n !== "number" || !Number.isFinite(n)) return undefined;
  return Math.min(max, Math.max(min, n));
}

function strArray(v: unknown, maxItems: number, maxLen: number): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v
    .slice(0, maxItems)
    .map((x) => str(x, maxLen))
    .filter((x): x is string => Boolean(x));
  return out.length ? out : undefined;
}

export const AI_CAPS = {
  products: 300,
  orders: 200,
  orderItems: 50,
  seriesPoints: 366,
  restockItems: 500,
} as const;

export function sanitizeProduct(v: unknown): AiProduct | null {
  if (!isObject(v)) return null;
  const id = str(v.id, 100);
  const name = str(v.name, 200);
  if (!id || !name) return null;
  return {
    id,
    name,
    sku: str(v.sku, 60),
    category:
      str(v.categoryName, 100) || str(v.category, 100) || str(v.categoryId, 100),
    brand: str(v.brandName, 100) || str(v.brand, 100) || str(v.brandId, 100),
    price: num(v.price, 0, 10_000_000),
    salePrice: num(v.salePrice, 0, 10_000_000),
    stock: num(v.stock, 0, 1_000_000),
    status: str(v.status, 30),
    featured: v.featured === true,
    tags: strArray(v.tags, 20, 60),
    description: str(v.description, 500),
    sizes: strArray(v.sizes, 20, 30),
    colors: strArray(v.colors, 20, 30),
  };
}

function sanitizeProducts(v: unknown): AiProduct[] | null {
  if (!Array.isArray(v) || v.length > AI_CAPS.products) return null;
  const out: AiProduct[] = [];
  for (const item of v) {
    const p = sanitizeProduct(item);
    if (p) out.push(p);
  }
  return out;
}

export function validateDescriptionInput(body: unknown): Validated<DescriptionInput> {
  if (!isObject(body)) return fail("Body must be a JSON object");
  const name = str(body.name, 200);
  if (!name) return fail("name is required");
  const tone = ["short", "standard", "salesy"].includes(String(body.tone))
    ? (body.tone as DescriptionInput["tone"])
    : undefined;
  let attributes: Record<string, string> | undefined;
  if (isObject(body.attributes)) {
    attributes = {};
    for (const [k, val] of Object.entries(body.attributes).slice(0, 12)) {
      const key = str(k, 40);
      const value = str(val, 120);
      if (key && value) attributes[key] = value;
    }
    if (!Object.keys(attributes).length) attributes = undefined;
  }
  return ok({
    name,
    category: str(body.category, 100) || str(body.categoryName, 100),
    brand: str(body.brand, 100) || str(body.brandName, 100),
    price: num(body.price, 0, 10_000_000),
    salePrice: num(body.salePrice, 0, 10_000_000),
    sizes: strArray(body.sizes, 20, 30),
    colors: strArray(body.colors, 20, 30),
    tags:
      strArray(body.tags, 20, 60) ||
      (typeof body.tags === "string"
        ? body.tags.split(",").map((t) => t.trim().slice(0, 60)).filter(Boolean).slice(0, 20)
        : undefined),
    attributes,
    tone,
  });
}

export function validateSmartSearchInput(
  body: unknown
): Validated<{ query: string; products: AiProduct[]; limit: number }> {
  if (!isObject(body)) return fail("Body must be a JSON object");
  const query = str(body.query, 120);
  if (!query) return fail("query is required");
  const products = sanitizeProducts(body.products);
  if (!products) return fail(`products must be an array of at most ${AI_CAPS.products}`);
  return ok({ query, products, limit: Math.floor(num(body.limit, 1, 50) || 20) });
}

export function validateRecommendationsInput(
  body: unknown
): Validated<RecommendationInput> {
  if (!isObject(body)) return fail("Body must be a JSON object");
  const products = sanitizeProducts(body.products);
  if (!products) return fail(`products must be an array of at most ${AI_CAPS.products}`);
  const product = body.product ? sanitizeProduct(body.product) || undefined : undefined;
  const productId = str(body.productId, 100) || product?.id;

  let orders: RecommendationInput["orders"];
  if (body.orders !== undefined) {
    if (!Array.isArray(body.orders) || body.orders.length > AI_CAPS.orders)
      return fail(`orders must be an array of at most ${AI_CAPS.orders}`);
    orders = [];
    for (const order of body.orders) {
      if (!isObject(order) || !Array.isArray(order.items)) continue;
      const items = order.items
        .slice(0, AI_CAPS.orderItems)
        .map((it: unknown) => {
          if (!isObject(it)) return null;
          const pid = str(it.productId, 100) || str(it.id, 100);
          return pid ? { productId: pid, quantity: num(it.quantity, 0, 1000) } : null;
        })
        .filter((x): x is { productId: string; quantity: number | undefined } => Boolean(x));
      if (items.length) orders.push({ items });
    }
  }
  return ok({
    productId,
    product,
    products,
    orders,
    limit: Math.floor(num(body.limit, 1, 24) || 8),
  });
}

export function validateForecastInput(
  body: unknown
): Validated<{ series: number[]; horizonDays: number }> {
  if (!isObject(body)) return fail("Body must be a JSON object");
  if (!Array.isArray(body.series) || body.series.length > AI_CAPS.seriesPoints)
    return fail(`series must be an array of at most ${AI_CAPS.seriesPoints} points`);
  const series: number[] = [];
  for (const point of body.series) {
    // Accept plain numbers or { value | total | amount } day buckets.
    const raw = isObject(point) ? point.value ?? point.total ?? point.amount : point;
    const rawNum = typeof raw === "string" && raw.trim() ? Number(raw) : raw;
    if (typeof rawNum === "number" && rawNum < 0)
      return fail("series points must be non-negative numbers");
    const n = num(raw, 0, 1_000_000_000);
    if (n === undefined) return fail("series points must be non-negative numbers");
    series.push(n);
  }
  return ok({
    series,
    horizonDays: Math.floor(num(body.horizonDays, 1, 30) || 7),
  });
}

export function validateRestockInput(
  body: unknown
): Validated<{ items: RestockItemInput[] }> {
  if (!isObject(body)) return fail("Body must be a JSON object");
  if (!Array.isArray(body.items) || body.items.length > AI_CAPS.restockItems)
    return fail(`items must be an array of at most ${AI_CAPS.restockItems}`);
  const items: RestockItemInput[] = [];
  for (const raw of body.items) {
    if (!isObject(raw)) return fail("each item must be an object");
    const id = str(raw.id, 100);
    const name = str(raw.name, 200);
    const stock = num(raw.stock, 0, 1_000_000);
    if (!id || !name || stock === undefined)
      return fail("each item needs id, name and stock");
    items.push({
      id,
      name,
      stock,
      soldInPeriod: num(raw.soldInPeriod, 0, 1_000_000),
      periodDays: num(raw.periodDays, 1, 366),
      dailySales: num(raw.dailySales, 0, 100_000),
      leadTimeDays: num(raw.leadTimeDays, 1, 90),
      targetCoverDays: num(raw.targetCoverDays, 1, 180),
    });
  }
  return ok({ items });
}
