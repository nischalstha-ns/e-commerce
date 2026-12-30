import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/backup/admin-auth";
import { aiJson, aiRateLimit, readAiJsonBody } from "@/lib/ai/http";
import { generateProductDescription } from "@/lib/ai/service";
import { validateDescriptionInput } from "@/lib/ai/validate";

/**
 * POST /api/ai/description — ADMIN ONLY.
 * Body: { name, category?, brand?, price?, salePrice?, sizes?, colors?,
 *         tags?, attributes?, tone? }
 * Returns a description SUGGESTION with honest `source`
 * ("provider" | "fallback" + reason). Nothing is saved; the admin
 * reviews and applies it in the product form.
 */
export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if ("error" in auth) return auth.error;

  const limited = await aiRateLimit(request, "description", 20, auth.uid);
  if (limited) return limited;

  const parsed = await readAiJsonBody(request, 16 * 1024);
  if ("response" in parsed) return parsed.response;

  const input = validateDescriptionInput(parsed.body);
  if (!input.ok) return aiJson({ error: input.error }, 400);

  const result = await generateProductDescription(input.value);
  return aiJson(result);
}
