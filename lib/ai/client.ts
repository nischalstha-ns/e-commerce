// Browser-side helper for calling /api/ai/* — contains NO key/env access.
// The caller supplies a Firebase ID-token getter for admin routes.
import type { AiFallbackReason, AiSource } from "./types";

export async function postAi<T>(
  path: string,
  body: unknown,
  getToken?: () => Promise<string | null | undefined>
): Promise<T> {
  const token = getToken ? await getToken().catch(() => null) : null;
  const res = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      (data && typeof data.error === "string" && data.error) ||
        `AI request failed (${res.status})`
    );
  }
  return data as T;
}

/** Honest label for where a result came from, for admin UI badges. */
export function aiSourceLabel(
  source: AiSource | undefined,
  reason?: AiFallbackReason,
  model?: string
): string {
  if (source === "provider") return model ? `AI provider (${model})` : "AI provider";
  switch (reason) {
    case "no-key":
      return "Rule-based fallback (no AI key configured)";
    case "provider-error":
      return "Rule-based fallback (AI provider unavailable)";
    case "provider-empty":
      return "Rule-based fallback (AI provider returned nothing usable)";
    case "deterministic":
      return "Rule-based (deterministic ranking)";
    default:
      return "Rule-based fallback";
  }
}
