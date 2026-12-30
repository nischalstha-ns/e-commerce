// Shared HTTP helpers for /api/ai/* routes — SERVER ONLY.
import { NextResponse } from "next/server";
import { checkRateLimitDetailed, clientIp } from "@/lib/security/rateLimit";

export function aiJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

/**
 * Read a JSON object body with a hard byte cap.
 * Returns { body } or { response } (400 invalid / 413 too large).
 */
export async function readAiJsonBody(
  request: Request,
  maxBytes: number
): Promise<{ body: Record<string, unknown> } | { response: NextResponse }> {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) {
    return { response: aiJson({ error: "Request body too large" }, 413) };
  }
  const text = await request.text().catch(() => "");
  if (new TextEncoder().encode(text).length > maxBytes) {
    return { response: aiJson({ error: "Request body too large" }, 413) };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text || "{}");
  } catch {
    return { response: aiJson({ error: "Invalid JSON body" }, 400) };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { response: aiJson({ error: "Body must be a JSON object" }, 400) };
  }
  return { body: parsed as Record<string, unknown> };
}

/** Rate-limit by an explicit key (admin uid) or client IP. Null = allowed. */
export async function aiRateLimit(
  request: Request,
  bucket: string,
  limitPerMinute: number,
  key?: string
): Promise<NextResponse | null> {
  const id = key || clientIp(request.headers);
  const result = await checkRateLimitDetailed(
    `ai:${bucket}:${id}`,
    limitPerMinute,
    60_000
  );
  if (result.allowed) return null;
  const retryAfter = Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000));
  return NextResponse.json(
    { error: "Too many requests, please retry shortly" },
    { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": String(retryAfter) } }
  );
}
