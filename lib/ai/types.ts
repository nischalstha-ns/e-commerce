// Shared types for the optional AI features (lib/ai).
//
// Honesty rule: every result carries `source` — "provider" only when a
// configured LLM actually produced the text, "fallback" when the
// rule-based implementation did (no key, provider error/timeout, or a
// feature that is deterministic by design). Numbers (forecast, restock,
// rankings) are ALWAYS rule-based; a provider may only add a narrative
// summary of those numbers, labelled separately as `narrativeSource`.
// Everything here is a suggestion: nothing auto-applies, auto-orders or
// writes to the database. An admin reviews and applies manually.

export type AiSource = "provider" | "fallback";

export type AiFallbackReason =
  | "no-key" // AI_API_KEY not configured (or base URL invalid)
  | "provider-error" // provider call failed / timed out / bad response
  | "provider-empty" // provider returned unusable text
  | "deterministic"; // feature is rule-based by design (search/ranking)

export interface AiProduct {
  id: string;
  name: string;
  sku?: string;
  category?: string; // categoryName, category or categoryId — compared as-is
  brand?: string;
  price?: number;
  salePrice?: number;
  stock?: number;
  status?: string;
  featured?: boolean;
  tags?: string[];
  description?: string;
  sizes?: string[];
  colors?: string[];
}

export interface DescriptionInput {
  name: string;
  category?: string;
  brand?: string;
  price?: number;
  salePrice?: number;
  sizes?: string[];
  colors?: string[];
  tags?: string[];
  /** Free-form known attributes, e.g. { material: "cotton", fit: "regular" }. */
  attributes?: Record<string, string>;
  tone?: "short" | "standard" | "salesy";
}

export interface DescriptionResult {
  description: string;
  source: AiSource;
  /** Present when source is "fallback". */
  reason?: AiFallbackReason;
  /** Model name when source is "provider" (never the API key). */
  model?: string;
  suggestionOnly: true;
}

export interface SearchHit {
  id: string;
  score: number;
  matchedTerms: string[];
  reasons: string[];
}

export interface SmartSearchResult {
  results: SearchHit[];
  source: AiSource;
  reason: AiFallbackReason;
}

export interface RecommendationInput {
  productId?: string;
  /** Seed attributes when the product is not in `products`. */
  product?: AiProduct;
  products: AiProduct[];
  /** Past orders for co-purchase signal: items bought together. */
  orders?: Array<{ items: Array<{ productId: string; quantity?: number }> }>;
  limit?: number;
}

export interface RecommendationHit {
  id: string;
  score: number;
  reasons: string[];
}

export interface RecommendationsResult {
  results: RecommendationHit[];
  source: AiSource;
  reason: AiFallbackReason;
}

export interface ForecastResult {
  horizonDays: number;
  /** Forecast value per future day (same unit as the input series). */
  daily: number[];
  total: number;
  movingAverage: number;
  trendPerDay: number;
  trendDirection: "up" | "down" | "flat";
  confidence: "low" | "medium" | "high";
  basedOnPoints: number;
  method: "moving-average+linear-trend";
  /** Numbers are always rule-based. */
  source: "fallback";
}

export interface ForecastInsightResult extends ForecastResult {
  narrative: string;
  narrativeSource: AiSource;
  narrativeReason?: AiFallbackReason;
  model?: string;
  suggestionOnly: true;
}

export interface RestockItemInput {
  id: string;
  name: string;
  stock: number;
  /** Units sold over `periodDays` (or pass dailySales directly). */
  soldInPeriod?: number;
  periodDays?: number;
  dailySales?: number;
  leadTimeDays?: number;
  targetCoverDays?: number;
}

export interface RestockSuggestion {
  id: string;
  name: string;
  stock: number;
  dailySales: number;
  /** Null when there are no recent sales (cover is effectively infinite). */
  daysOfCover: number | null;
  reorderPoint: number;
  suggestedQty: number;
  urgency: "critical" | "high" | "medium" | "low";
  reason: string;
}

export interface RestockResult {
  suggestions: RestockSuggestion[];
  source: "fallback";
}

export interface RestockInsightResult extends RestockResult {
  narrative: string;
  narrativeSource: AiSource;
  narrativeReason?: AiFallbackReason;
  model?: string;
  suggestionOnly: true;
}

/** Provider abstraction: any OpenAI-compatible chat endpoint fits this. */
export interface AiProvider {
  readonly name: string;
  readonly model: string;
  readonly isConfigured: boolean;
  complete(input: {
    system: string;
    user: string;
    maxTokens?: number;
    temperature?: number;
  }): Promise<string>;
}
