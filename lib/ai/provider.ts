// OpenAI-compatible AI provider — SERVER ONLY.
//
// Configuration (server env, never NEXT_PUBLIC_*):
//   AI_API_KEY   secret key; unset = AI features use rule-based fallback
//   AI_BASE_URL  default https://api.openai.com/v1 (any OpenAI-compatible
//                endpoint works, e.g. OpenRouter / Groq / local gateway)
//   AI_MODEL     default gpt-4o-mini
//   AI_TIMEOUT_MS default 15000, clamped 1000..60000
//
// The key is read only here, sent only in the Authorization header to the
// configured base URL, and never returned, logged or included in errors.
// Only import this from API routes / server code — never client components.
import type { AiProvider } from "./types";

export class AiProviderError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "AiProviderError";
  }
}

export interface AiProviderConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
}

const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_MODEL = "gpt-4o-mini";
const MAX_OUTPUT_CHARS = 4000;

function assertServer(): void {
  // Defence in depth: the key env var is not NEXT_PUBLIC_*, so it would be
  // undefined in a browser bundle anyway; fail loudly instead of silently.
  if (typeof window !== "undefined" && process.env.NODE_ENV !== "test") {
    throw new AiProviderError("AI provider must only run on the server");
  }
}

/** Validate a base URL: https anywhere, http only for localhost gateways. */
export function normalizeBaseUrl(raw?: string): string | null {
  const value = (raw || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const isLocal = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocal)) return null;
  if (url.username || url.password) return null; // no credentials in URL
  return value;
}

export function readAiConfig(
  env: Record<string, string | undefined> = process.env
): AiProviderConfig | null {
  const apiKey = (env.AI_API_KEY || "").trim();
  if (!apiKey) return null;
  const baseUrl = normalizeBaseUrl(env.AI_BASE_URL);
  if (!baseUrl) return null;
  const model = (env.AI_MODEL || DEFAULT_MODEL).trim().slice(0, 100) || DEFAULT_MODEL;
  const rawTimeout = Number(env.AI_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(rawTimeout)
    ? Math.min(60000, Math.max(1000, Math.floor(rawTimeout)))
    : 15000;
  return { apiKey, baseUrl, model, timeoutMs };
}

/** Safe status for admin UI/logs — never includes the key or full URL. */
export function aiProviderStatus(
  env: Record<string, string | undefined> = process.env
): { configured: boolean; model: string | null } {
  const config = readAiConfig(env);
  return { configured: Boolean(config), model: config?.model ?? null };
}

export class OpenAiCompatibleProvider implements AiProvider {
  readonly name = "openai-compatible";
  readonly model: string;
  readonly isConfigured = true;

  constructor(
    private config: AiProviderConfig,
    private fetchImpl: typeof fetch = fetch
  ) {
    this.model = config.model;
  }

  async complete(input: {
    system: string;
    user: string;
    maxTokens?: number;
    temperature?: number;
  }): Promise<string> {
    assertServer();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.config.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.config.apiKey}`,
        },
        body: JSON.stringify({
          model: this.config.model,
          messages: [
            { role: "system", content: input.system },
            { role: "user", content: input.user },
          ],
          max_tokens: Math.min(1000, Math.max(50, input.maxTokens || 400)),
          temperature: input.temperature ?? 0.4,
        }),
        signal: controller.signal,
      });
    } catch (e: any) {
      // Never surface the raw error (may echo request details).
      throw new AiProviderError(
        e?.name === "AbortError" ? "AI provider timed out" : "AI provider unreachable"
      );
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      // Status only — response bodies are not echoed to clients/logs.
      throw new AiProviderError(`AI provider returned ${res.status}`, res.status);
    }
    let data: any;
    try {
      data = await res.json();
    } catch {
      throw new AiProviderError("AI provider returned invalid JSON");
    }
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new AiProviderError("AI provider returned empty content");
    }
    return content.trim().slice(0, MAX_OUTPUT_CHARS);
  }
}

/**
 * Provider from env, or null when no key / invalid config (callers then
 * use the rule-based fallback). fetchImpl is injectable for tests.
 */
export function getAiProvider(
  env: Record<string, string | undefined> = process.env,
  fetchImpl?: typeof fetch
): AiProvider | null {
  assertServer();
  const config = readAiConfig(env);
  if (!config) return null;
  return new OpenAiCompatibleProvider(config, fetchImpl);
}
