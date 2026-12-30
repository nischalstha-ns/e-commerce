# Optional AI features (`lib/ai`)

Everything works **without an API key**. With a key, an OpenAI-compatible
provider improves product-description text and writes summary narratives;
all numbers/rankings stay rule-based either way.

## Configuration (server env only — never `NEXT_PUBLIC_*`)

| Var | Default | Notes |
| --- | --- | --- |
| `AI_API_KEY` | _(unset)_ | Unset ⇒ rule-based fallback everywhere |
| `AI_BASE_URL` | `https://api.openai.com/v1` | Any OpenAI-compatible endpoint (OpenRouter, Groq, local gateway). HTTPS required except localhost. |
| `AI_MODEL` | `gpt-4o-mini` | |
| `AI_TIMEOUT_MS` | `15000` | Clamped 1000–60000 |

The key is read only in `provider.ts`, sent only as the `Authorization`
header to `AI_BASE_URL`, and never returned to clients or logged.

## Honest source labelling

Every result carries `source: "provider" | "fallback"` (+ `reason`:
`no-key`, `provider-error`, `provider-empty`, `deterministic`).
Forecast/restock numbers are always `source: "fallback"` (moving
average + trend / stock-vs-velocity maths); only their summary text may
come from a provider, labelled `narrativeSource`. Smart search and
recommendations are deterministic ranking by design (fast, free,
explainable) and are labelled as such. Admin UI shows these labels.

## Safety

Suggestions only: nothing auto-saves a description, auto-orders stock,
or writes to the database. The admin clicks Apply / decides to order.

## API routes

| Route | Auth | Body cap | Purpose |
| --- | --- | --- | --- |
| `POST /api/ai/description` | admin | 16 KB | Description suggestion from product attributes |
| `POST /api/ai/forecast` | admin | 32 KB | `{series, horizonDays}` → forecast + narrative |
| `POST /api/ai/restock` | admin | 128 KB | `{items:[{id,name,stock,soldInPeriod,periodDays}]}` → suggestions |
| `POST /api/ai/smart-search` | public, 60/min/IP | 128 KB | `{query, products≤300}` → ranked ids/scores/reasons |
| `POST /api/ai/recommendations` | public, 60/min/IP | 128 KB | `{productId?, products≤300, orders?}` → ranked ids/scores/reasons |

Admin routes verify the Firebase ID token + admin role (same
`requireAdmin` gate as backup/database routes) and are rate-limited per
admin. Public routes return only ids/scores/reasons — they never echo
the supplied product data. Inputs are validated/capped in `validate.ts`.

## Files

- `types.ts` — shared types + provider interface
- `provider.ts` — OpenAI-compatible provider (server only, timeout)
- `fallback.ts` — pure rule-based implementations (no I/O)
- `service.ts` — orchestration: provider → fallback on any failure
- `validate.ts` — input validation/sanitisation
- `http.ts` — body caps + rate limiting for the routes
- `client.ts` — browser fetch helper + source labels (no secrets)

Admin UI: `app/admin/components/AiDescriptionButton.jsx` (product form)
and `app/admin/components/AiInsights.jsx` (analytics page).

Tests: `app/__tests__/ai.test.ts` (pure fallback, provider mock,
service fallback-on-error, validators).
