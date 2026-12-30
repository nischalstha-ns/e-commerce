# Architecture

## Shape
One Next.js 16 app (`app/`): storefront routes, `app/admin/*`, `app/super-admin/*`,
and server route handlers under `app/api/*`. Shared logic lives in `lib/`:
`lib/firestore/*` (client reads/writes), `lib/saas/*` (Admin SDK, pricing,
billing, tenants), `lib/shop/*` (settings, coupons), `lib/pos/*`,
`lib/backup/*`, `lib/performance/*`.

## Trust boundary (the important part)
- **Clients never decide money or stock.** Orders are created server-side
  (`POST /api/orders`, `POST /api/checkout`) via the Firebase Admin SDK,
  which re-prices from Firestore; `firestore.rules` sets `orders` create to
  `false` for clients. Coupons are re-validated server-side at order time.
- **POS sync is server-only.** An external POS sends stock deltas to
  `POST /api/pos/sync` with a bearer token; it never writes Firestore
  directly. `posSyncEvents`/`stockMovements` have no rules match, so the
  deny-all fallback blocks all client access; only the Admin SDK touches them.
- **Backup export/restore-validate are admin-only** (Firebase ID token +
  `users/{uid}.role` in `admin|super_admin`, same pattern as
  `GET /api/database/test`). Restore is dry-run only and never writes.
- Roles live on `users/{uid}.role` and cannot be self-assigned (rules pin
  the role on update; create only allows `customer`).

## Data flow
Storefront reads catalogue/settings via the client SDK (public-read rules)
with SWR; checkout posts to the API; Stripe confirms via
`POST /api/webhook`; media uploads go through `POST /api/upload` to
Cloudinary. POS sales decrement stock through `/api/pos/sync` (transaction +
movement record + idempotency event).

## Performance notes
Existing: `lib/performance/virtualScroll.tsx` (windowed lists), SWR deduping
in product reads, `Cache-Control: no-store` on `/api/*` (next.config.js).
Added: `lib/performance/pagination.ts` — cursor pagination (clamped limit,
opaque base64url cursor) and cache-header helpers for new list endpoints.
