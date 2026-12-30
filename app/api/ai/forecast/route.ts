import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/backup/admin-auth";
import { aiJson, aiRateLimit, readAiJsonBody } from "@/lib/ai/http";
import { forecastWithInsight } from "@/lib/ai/service";
import { validateForecastInput } from "@/lib/ai/validate";

/**
 * POST /api/ai/forecast — ADMIN ONLY.
 * Body: { series: number[] | {value}[] (daily sales, oldest first),
 *         horizonDays?: 1..30 }
 * Numbers are always rule-based (moving average + trend, source
 * "fallback"); `narrativeSource` says whether the summary text came
 * from a provider or the template. Estimate only, not a guarantee.
 */
export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if ("error" in auth) return auth.error;

  const limited = await aiRateLimit(request, "forecast", 30, auth.uid);
  if (limited) return limited;

  const parsed = await readAiJsonBody(request, 32 * 1024);
  if ("response" in parsed) return parsed.response;

  const input = validateForecastInput(parsed.body);
  if (!input.ok) return aiJson({ error: input.error }, 400);

  const result = await forecastWithInsight(input.value.series, input.value.horizonDays);
  return aiJson(result);
}
