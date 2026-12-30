import { NextRequest } from "next/server";
import { aiJson, aiRateLimit, readAiJsonBody } from "@/lib/ai/http";
import { smartSearch } from "@/lib/ai/service";
import { validateSmartSearchInput } from "@/lib/ai/validate";

/**
 * POST /api/ai/smart-search — PUBLIC, rate-limited.
 * Body: { query, products: [{id, name, ...}] (max 300), limit? }
 * Ranks the supplied products with token/prefix/fuzzy/synonym matching
 * and returns only ids + scores + reasons (never echoes product data).
 * Deterministic rule-based ranking — labelled source "fallback".
 */
export async function POST(request: NextRequest) {
  const limited = await aiRateLimit(request, "smart-search", 60);
  if (limited) return limited;

  const parsed = await readAiJsonBody(request, 128 * 1024);
  if ("response" in parsed) return parsed.response;

  const input = validateSmartSearchInput(parsed.body);
  if (!input.ok) return aiJson({ error: input.error }, 400);

  return aiJson(smartSearch(input.value.query, input.value.products, input.value.limit));
}
