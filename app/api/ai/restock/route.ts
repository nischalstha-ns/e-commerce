import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/backup/admin-auth";
import { aiJson, aiRateLimit, readAiJsonBody } from "@/lib/ai/http";
import { restockWithInsight } from "@/lib/ai/service";
import { validateRestockInput } from "@/lib/ai/validate";

/**
 * POST /api/ai/restock — ADMIN ONLY.
 * Body: { items: [{ id, name, stock, soldInPeriod?, periodDays?,
 *         dailySales?, leadTimeDays?, targetCoverDays? }] }
 * Returns restock SUGGESTIONS (stock vs sales velocity). Nothing is
 * ordered or changed; the admin decides. Numbers are rule-based;
 * `narrativeSource` labels the summary text honestly.
 */
export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if ("error" in auth) return auth.error;

  const limited = await aiRateLimit(request, "restock", 30, auth.uid);
  if (limited) return limited;

  const parsed = await readAiJsonBody(request, 128 * 1024);
  if ("response" in parsed) return parsed.response;

  const input = validateRestockInput(parsed.body);
  if (!input.ok) return aiJson({ error: input.error }, 400);

  const result = await restockWithInsight(input.value.items);
  return aiJson(result);
}
