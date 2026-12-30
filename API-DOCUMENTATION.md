# API documentation

All routes are Next.js route handlers under `app/api/`. `/api/*` responses
carry `Cache-Control: no-store`. Admin routes expect a Firebase ID token:
`Authorization: Bearer <idToken>` and role `admin|super_admin`.

## Existing routes
| Route | Method | Purpose |
|---|---|---|
| `/api/orders` | POST | Create order server-side (re-priced; COD/eSewa/FonePay/Khalti QR; guest allowed) |
| `/api/orders/track` | POST, GET | Track order by order id + checkout phone |
| `/api/checkout` | POST | Stripe card checkout session |
| `/api/webhook` | POST | Stripe webhook (signature-verified) |
| `/api/coupons/validate` | POST | Coupon preview (re-validated at order time) |
| `/api/reviews` | POST | Create review (rate-limited, starts pending) |
| `/api/returns` | POST, GET | Return request (order id + phone) / admin list |
| `/api/shop/settings` | GET | Public shop settings (delivery fee, QR, payment methods) |
| `/api/database/test` | GET | Admin-only provider configured/reachable booleans |
| `/api/auth/session` | POST, DELETE | Session cookie set/clear |
| `/api/auth/check-role` | POST | Role lookup for a signed-in user |
| `/api/upload` | POST | Media upload (Cloudinary) |
| `/api/analytics` | POST | Analytics event intake |
| `/api/errors` | POST | Client error intake |
| `/api/tenants/create` | POST | Create SaaS tenant |
| `/api/billing/checkout|portal|cancel` | POST | Stripe subscription billing |

## POS sync (new)
Auth: `Authorization: Bearer <POS_SYNC_TOKEN>` (server env, ≥16 chars,
constant-time compare; unset ⇒ `503`). The POS never writes Firestore
directly.

`POST /api/pos/sync`
```json
{ "idempotencyKey": "pos-2026-0001", "source": "nfs-pos", "deviceId": "till-1",
  "occurredAt": "2026-12-30T10:15:00.000Z",
  "items": [{ "productId": "<firestore id>", "variantId": "m-red", "delta": -1 }] }
```
- `201` applied — stock, `stockMovements`, and the `posSyncEvents` record
  commit in one transaction; body lists per-line `before`/`after`.
- `200` duplicate — same key + same payload; nothing re-applied.
- `409` conflict — insufficient/untracked/missing stock (per-line
  `conflicts`), or key reused with a different payload. No stock changed;
  fix and retry with a **new** idempotency key.
- `400` invalid payload (≤100 lines, non-zero integer deltas within ±10000,
  duplicate product+variant lines merged before the stock check).
- `401` bad token.

`GET /api/pos/sync` and `GET /api/pos/status` — same auth; last 20 sync
events (key, status, source, device, item count, time).

## Backup (new, admin-only)
- `GET /api/backup/export?limit=500` — bounded export (hard cap 1000 docs
  per collection) of `settings`, `products`, `orders` with counts and a
  SHA-256 `checksum`. `truncated: true` = not a complete backup. Contains
  customer order data — handle as sensitive.
- `POST /api/backup/restore` — **dry-run only**: validates schema +
  checksum, reports counts, writes nothing (`restored: false` always).
  `200` valid, `422` invalid with `errors[]`.

Live endpoint behaviour against real Firebase is **NOT TESTED** here.
