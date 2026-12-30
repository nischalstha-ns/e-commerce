import { NextRequest } from "next/server";
import { aiJson, aiRateLimit, readAiJsonBody } from "@/lib/ai/http";
import { recommendations } from "@/lib/ai/service";
import { validateRecommendationsInput } from "@/lib/ai/validate";

/**
 * POST /api/ai/recommendations — PUBLIC, rate-limited.
 * Body: { productId?, product?, products: [...] (max 300),
 *         orders?: [{items: [{productId}]}] (co-purchase signal),
 *         limit? }
 * Ranks by category/brand/price/tags/co-purchase and returns only
 * ids + scores + reasons. Deterministic rule-based ranking — labelled
 * source "fallback". Callers should pass only public product fields
 * and anonymised order item ids (no customer data needed).
 */
export async function POST(request: NextRequest) {
  const limited = await aiRateLimit(request, "recommendations", 60);
  if (limited) return limited;

  const parsed = await readAiJsonBody(request, 128 * 1024);
  if ("response" in parsed) return parsed.response;

  const input = validateRecommendationsInput(parsed.body);
  if (!input.ok) return aiJson({ error: input.error }, 400);

  return aiJson(recommendations(input.value));
}
