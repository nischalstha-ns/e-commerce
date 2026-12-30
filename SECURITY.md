# Security

## Rules that must not regress
- Orders/reviews/returns are created **server-side only**; clients cannot set
  price, status, or payment state (`firestore.rules` + Admin SDK routes).
- `users/{uid}.role` is server-assigned; clients cannot escalate themselves.
- Secrets stay server-side: `FIREBASE_ADMIN_PRIVATE_KEY`, `STRIPE_SECRET_KEY`,
  `STRIPE_WEBHOOK_SECRET`, `CLOUDINARY_API_SECRET`, `POS_SYNC_TOKEN`.
  Anything `NEXT_PUBLIC_*` is public by design — never put a secret there.
- Never store secrets in the public-read `settings`/`shop` collections.

## POS sync
`POST /api/pos/sync` requires `Authorization: Bearer <POS_SYNC_TOKEN>`
(server env, ≥16 chars, constant-time comparison; unset ⇒ 503). Payloads are
validated and bounded (≤100 lines, integer deltas), applied in one Firestore
transaction, deduplicated by idempotency key (`posSyncEvents`), and recorded
in `stockMovements`. The POS has **no direct Firestore write access**.

## Backup
Export is admin-only and bounded; the file contains customer order data —
treat it as sensitive. Restore validation is **dry-run only** (checksum +
schema, no writes), so a bad file or hijacked session cannot wipe data here.

## Headers / platform
`next.config.js` sets CSP, `X-Frame-Options: DENY`, HSTS, nosniff,
Referrer-Policy, Permissions-Policy, and `no-store` on `/api/*`.
CI (`.github/workflows/ci.yml`) runs gitleaks secret scanning + `npm audit`.

## Reporting
Found a leak or exposed key? Rotate it first (Firebase/Stripe/Cloudinary
consoles), then tell the owner. Do not paste secrets into issues or chat.
Live security posture (deployed rules, key rotation) is **NOT TESTED** here.
