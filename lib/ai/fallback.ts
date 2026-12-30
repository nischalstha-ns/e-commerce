// Rule-based ("fallback") implementations for every AI feature.
// Pure functions, no I/O, no env access — they run with no API key and
// are also the safety net when a configured provider fails. They only
// use data passed in and never invent product facts (material, quality,
// discounts) that were not supplied.
import type {
  AiProduct,
  DescriptionInput,
  ForecastResult,
  RecommendationHit,
  RecommendationInput,
  RestockItemInput,
  RestockSuggestion,
  SearchHit,
} from "./types";

const round2 = (n: number) => Math.round(n * 100) / 100;
const fmtRs = (n: number) =>
  `Rs. ${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const cleanList = (xs?: string[]) =>
  (xs || []).map((x) => String(x).trim()).filter(Boolean);

// ---------------------------------------------------------------------------
// Product description (template from attributes)
// ---------------------------------------------------------------------------

export function generateDescriptionFallback(input: DescriptionInput): string {
  const name = input.name.trim();
  const sizes = cleanList(input.sizes);
  const colors = cleanList(input.colors);
  const tags = cleanList(input.tags);
  const attrs = Object.entries(input.attributes || {})
    .map(([k, v]) => [k.trim(), String(v).trim()] as const)
    .filter(([k, v]) => k && v);

  const lead =
    input.tone === "salesy"
      ? `Get the ${name}${input.brand ? ` by ${input.brand}` : ""} — a popular pick${
          input.category ? ` in ${input.category}` : ""
        } at our store.`
      : `${name}${input.brand ? ` by ${input.brand}` : ""}${
          input.category ? `, from our ${input.category} collection` : ""
        }.`;

  const details: string[] = [];
  for (const [k, v] of attrs) details.push(`${k}: ${v}`);
  if (colors.length) details.push(`Available in ${colors.join(", ")}`);
  if (sizes.length) details.push(`Sizes: ${sizes.join(", ")}`);
  if (tags.length) details.push(`Good for ${tags.join(", ")}`);

  const price =
    input.salePrice && input.price && input.salePrice < input.price
      ? `Now ${fmtRs(input.salePrice)} (was ${fmtRs(input.price)}).`
      : input.price
        ? `Priced at ${fmtRs(input.price)}.`
        : "";

  if (input.tone === "short") {
    return [lead, details.slice(0, 2).join(". ") + (details.length ? "." : ""), price]
      .filter(Boolean)
      .join(" ")
      .trim();
  }
  const body = details.length ? `${details.join(". ")}.` : "";
  const closing =
    input.tone === "salesy"
      ? "Order today — cash on delivery available. Message us if you need help choosing a size."
      : "Cash on delivery available. Message us if you need help choosing.";
  return [lead, body, price, closing].filter(Boolean).join(" ").trim();
}

// ---------------------------------------------------------------------------
// Smart search (token / prefix / fuzzy / synonym ranking)
// ---------------------------------------------------------------------------

const SYNONYM_GROUPS: string[][] = [
  ["saree", "sari"],
  ["kurti", "kurta", "kameez"],
  ["shoes", "shoe", "sneakers", "sneaker", "footwear", "chappal", "sandal", "sandals"],
  ["bag", "purse", "handbag", "backpack"],
  ["watch", "ghadi"],
  ["kids", "kid", "children", "child", "baby"],
  ["men", "mens", "man", "gents"],
  ["women", "womens", "woman", "ladies", "female"],
  ["dress", "gown", "frock"],
  ["shirt", "tshirt", "tee", "top"],
  ["pants", "pant", "trousers", "trouser", "jeans", "jean"],
  ["jacket", "coat", "hoodie", "sweater", "winter"],
  ["lehenga", "lehanga", "ghagra"],
  ["blouse", "choli"],
  ["shawl", "pashmina", "scarf"],
  ["cheap", "affordable", "budget", "offer", "sale", "discount"],
  ["new", "latest", "arrival"],
];

const SYNONYMS = new Map<string, Set<string>>();
for (const group of SYNONYM_GROUPS) {
  for (const word of group) {
    if (!SYNONYMS.has(word)) SYNONYMS.set(word, new Set());
    for (const other of group) if (other !== word) SYNONYMS.get(word)!.add(other);
  }
}

export function normalizeText(s: string): string {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenize(s: string): string[] {
  return normalizeText(s).split(/[\s-]+/).filter(Boolean);
}

export function expandSynonyms(token: string): string[] {
  return [...(SYNONYMS.get(token) || [])];
}

/** Classic Levenshtein distance, capped early for long strings. */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    prev = cur;
  }
  return prev[b.length];
}

function tokenMatchScore(queryToken: string, fieldTokens: string[]): number {
  // Returns 0..1 quality of the best match of one query token in a field.
  let best = 0;
  const synonyms = SYNONYMS.get(queryToken);
  for (const t of fieldTokens) {
    if (t === queryToken) return 1;
    if (synonyms && synonyms.has(t)) best = Math.max(best, 0.7);
    else if (queryToken.length >= 3 && t.startsWith(queryToken))
      best = Math.max(best, 0.6);
    else if (queryToken.length >= 4) {
      const maxDist = queryToken.length >= 7 ? 2 : 1;
      if (Math.abs(t.length - queryToken.length) <= maxDist &&
          levenshtein(queryToken, t) <= maxDist)
        best = Math.max(best, 0.45);
    }
  }
  return best;
}

export function smartSearchFallback(
  query: string,
  products: AiProduct[],
  limit = 20
): SearchHit[] {
  const queryTokens = tokenize(query).slice(0, 12);
  if (!queryTokens.length) return [];
  const phrase = normalizeText(query);

  const hits: SearchHit[] = [];
  for (const p of products) {
    if (p.status && p.status !== "active") continue;
    const fields: Array<[string, string[], number]> = [
      ["name", tokenize(p.name), 10],
      ["tags", tokenize((p.tags || []).join(" ")), 6],
      ["category", tokenize(p.category || ""), 5],
      ["brand", tokenize(p.brand || ""), 5],
      ["description", tokenize(p.description || ""), 2],
    ];
    let score = 0;
    const matched = new Set<string>();
    const reasons = new Set<string>();
    if (p.sku && normalizeText(p.sku) === phrase) {
      score += 25;
      reasons.add("exact SKU");
      queryTokens.forEach((t) => matched.add(t));
    }
    for (const qt of queryTokens) {
      let tokenMatched = false;
      for (const [field, tokens, weight] of fields) {
        const quality = tokenMatchScore(qt, tokens);
        if (quality > 0) {
          score += weight * quality;
          tokenMatched = true;
          reasons.add(`matches ${field}`);
        }
      }
      if (tokenMatched) matched.add(qt);
    }
    if (score <= 0) continue;
    if (phrase.length >= 3 && normalizeText(p.name).includes(phrase)) {
      score += 8;
      reasons.add("name phrase match");
    }
    if (matched.size === queryTokens.length && queryTokens.length > 1) score += 5;
    if ((p.stock ?? 1) > 0) score += 1;
    if (p.featured) score += 0.5;
    hits.push({
      id: p.id,
      score: round2(score),
      matchedTerms: [...matched],
      reasons: [...reasons],
    });
  }
  const nameOf = new Map(products.map((p) => [p.id, p.name]));
  return hits
    .sort((a, b) => b.score - a.score || String(nameOf.get(a.id)).localeCompare(String(nameOf.get(b.id))))
    .slice(0, Math.max(1, Math.min(limit, 50)));
}

// ---------------------------------------------------------------------------
// Recommendations (category / brand / price / tags / co-purchase)
// ---------------------------------------------------------------------------

const effectivePrice = (p: AiProduct) =>
  p.salePrice && p.price && p.salePrice < p.price ? p.salePrice : p.price;

export function recommendFallback(input: RecommendationInput): RecommendationHit[] {
  const limit = Math.max(1, Math.min(input.limit || 8, 24));
  const seed =
    input.product ||
    input.products.find((p) => p.id === input.productId) ||
    undefined;
  const seedId = seed?.id || input.productId;

  // Co-purchase counts: orders containing the seed, tally the other items.
  const coPurchase = new Map<string, number>();
  if (seedId && input.orders) {
    for (const order of input.orders) {
      const ids = (order.items || []).map((i) => i.productId).filter(Boolean);
      if (!ids.includes(seedId)) continue;
      for (const id of new Set(ids)) {
        if (id !== seedId) coPurchase.set(id, (coPurchase.get(id) || 0) + 1);
      }
    }
  }

  const seedTags = new Set((seed?.tags || []).map((t) => normalizeText(t)));
  const seedPrice = seed ? effectivePrice(seed) : undefined;

  const hits: RecommendationHit[] = [];
  for (const p of input.products) {
    if (p.id === seedId) continue;
    if (p.status && p.status !== "active") continue;
    let score = 0;
    const reasons: string[] = [];
    if (seed) {
      if (seed.category && p.category && normalizeText(seed.category) === normalizeText(p.category)) {
        score += 30;
        reasons.push("same category");
      }
      if (seed.brand && p.brand && normalizeText(seed.brand) === normalizeText(p.brand)) {
        score += 15;
        reasons.push("same brand");
      }
      const price = effectivePrice(p);
      if (seedPrice && price) {
        const ratio = Math.min(seedPrice, price) / Math.max(seedPrice, price);
        if (ratio >= 0.5) {
          score += round2(20 * ratio);
          reasons.push("similar price");
        }
      }
      const shared = (p.tags || []).filter((t) => seedTags.has(normalizeText(t)));
      if (shared.length) {
        score += Math.min(15, shared.length * 5);
        reasons.push(`shared tags: ${shared.slice(0, 3).join(", ")}`);
      }
      const co = coPurchase.get(p.id) || 0;
      if (co > 0) {
        score += Math.min(40, co * 10);
        reasons.push(`bought together ${co} time${co === 1 ? "" : "s"}`);
      }
    } else {
      // Cold start (no seed): surface featured / on-sale / in-stock items.
      if (p.featured) { score += 10; reasons.push("featured"); }
      if (p.salePrice && p.price && p.salePrice < p.price) {
        score += 8;
        reasons.push("on sale");
      }
    }
    if ((p.stock ?? 1) > 0) score += 5;
    else score -= 10; // never recommend out-of-stock first
    if (p.featured && seed) score += 2;
    if (score <= 0) continue;
    hits.push({ id: p.id, score: round2(score), reasons });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

// ---------------------------------------------------------------------------
// Sales forecast (moving average + damped linear trend)
// ---------------------------------------------------------------------------

export function forecastSalesFallback(series: number[], horizonDays = 7): ForecastResult {
  const horizon = Math.max(1, Math.min(Math.floor(horizonDays) || 7, 30));
  const values = (series || [])
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v >= 0)
    .slice(-366);

  if (!values.length) {
    return {
      horizonDays: horizon,
      daily: Array(horizon).fill(0),
      total: 0,
      movingAverage: 0,
      trendPerDay: 0,
      trendDirection: "flat",
      confidence: "low",
      basedOnPoints: 0,
      method: "moving-average+linear-trend",
      source: "fallback",
    };
  }

  const window = values.slice(-Math.min(7, values.length));
  const movingAverage = window.reduce((s, v) => s + v, 0) / window.length;

  // Least-squares slope over the recent stretch (max 30 points).
  const recent = values.slice(-30);
  const n = recent.length;
  const meanX = (n - 1) / 2;
  const meanY = recent.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let den = 0;
  recent.forEach((y, x) => {
    num += (x - meanX) * (y - meanY);
    den += (x - meanX) * (x - meanX);
  });
  const slope = den ? num / den : 0;

  const cap = Math.max(Math.max(...values) * 2, movingAverage * 3, 1);
  const daily = Array.from({ length: horizon }, (_, i) =>
    round2(Math.min(cap, Math.max(0, movingAverage + slope * (i + 1) * 0.5)))
  );

  const variance =
    recent.reduce((s, v) => s + (v - meanY) * (v - meanY), 0) / Math.max(1, n);
  const cv = meanY > 0 ? Math.sqrt(variance) / meanY : 1;
  const confidence: ForecastResult["confidence"] =
    values.length >= 14 && cv < 0.6 ? "high" : values.length >= 7 ? "medium" : "low";
  const relSlope = movingAverage > 0 ? slope / movingAverage : 0;

  return {
    horizonDays: horizon,
    daily,
    total: round2(daily.reduce((s, v) => s + v, 0)),
    movingAverage: round2(movingAverage),
    trendPerDay: round2(slope),
    trendDirection: relSlope > 0.02 ? "up" : relSlope < -0.02 ? "down" : "flat",
    confidence,
    basedOnPoints: values.length,
    method: "moving-average+linear-trend",
    source: "fallback",
  };
}

export function forecastNarrativeFallback(f: ForecastResult): string {
  if (!f.basedOnPoints)
    return "No sales history was provided, so no forecast can be made yet. Add delivered-order/POS sales and try again.";
  const trend =
    f.trendDirection === "up"
      ? "sales are trending up"
      : f.trendDirection === "down"
        ? "sales are trending down"
        : "sales look broadly flat";
  return (
    `Based on ${f.basedOnPoints} day(s) of sales (recent daily average ${fmtRs(f.movingAverage)}), ` +
    `${trend}. The next ${f.horizonDays} day(s) are forecast at about ${fmtRs(f.total)} in total ` +
    `(${f.confidence} confidence, moving-average + trend estimate — not a guarantee).`
  );
}

// ---------------------------------------------------------------------------
// Restock suggestions (stock vs sales velocity)
// ---------------------------------------------------------------------------

export function restockSuggestionsFallback(
  items: RestockItemInput[]
): RestockSuggestion[] {
  const out: RestockSuggestion[] = [];
  for (const item of items || []) {
    const stock = Math.max(0, Math.floor(Number(item.stock) || 0));
    const periodDays = Math.max(1, Number(item.periodDays) || 30);
    const dailySales =
      item.dailySales != null && Number.isFinite(Number(item.dailySales))
        ? Math.max(0, Number(item.dailySales))
        : Math.max(0, (Number(item.soldInPeriod) || 0) / periodDays);
    const leadRaw = Number(item.leadTimeDays);
    const lead = Number.isFinite(leadRaw) && leadRaw > 0 ? leadRaw : 7;
    const target = Math.max(1, Number(item.targetCoverDays) || 14);

    if (dailySales <= 0) continue; // no recent sales: do not suggest buying more
    const daysOfCover = stock / dailySales;
    const reorderPoint = dailySales * lead;
    const suggestedQty = Math.max(
      0,
      Math.ceil(dailySales * (lead + target) - stock)
    );
    if (suggestedQty <= 0) continue;

    const urgency: RestockSuggestion["urgency"] =
      stock <= 0 ? "critical" : daysOfCover <= lead ? "high" : daysOfCover <= lead + target / 2 ? "medium" : "low";
    out.push({
      id: item.id,
      name: item.name,
      stock,
      dailySales: round2(dailySales),
      daysOfCover: round2(daysOfCover),
      reorderPoint: round2(reorderPoint),
      suggestedQty,
      urgency,
      reason:
        stock <= 0
          ? `Out of stock but selling ~${round2(dailySales)}/day — restock about ${suggestedQty} to cover ${lead + target} days.`
          : `${stock} left at ~${round2(dailySales)}/day is about ${round2(daysOfCover)} day(s) of cover; ` +
            `order about ${suggestedQty} to cover lead time (${lead}d) + ${target} days.`,
    });
  }
  const rank = { critical: 0, high: 1, medium: 2, low: 3 } as const;
  return out.sort(
    (a, b) =>
      rank[a.urgency] - rank[b.urgency] ||
      (a.daysOfCover ?? Infinity) - (b.daysOfCover ?? Infinity)
  );
}

export function restockNarrativeFallback(s: RestockSuggestion[]): string {
  if (!s.length)
    return "No restock suggestions: every item with recent sales has enough cover for its lead time plus target period.";
  const urgent = s.filter((x) => x.urgency === "critical" || x.urgency === "high");
  const top = s[0];
  return (
    `${s.length} item(s) may need restocking based on recent sales speed` +
    (urgent.length ? `, ${urgent.length} of them urgently` : "") +
    `. Most urgent: ${top.name} (${top.stock} in stock, ~${top.dailySales}/day, suggested ${top.suggestedQty}). ` +
    `Suggestions only — check supplier and cash before ordering.`
  );
}
