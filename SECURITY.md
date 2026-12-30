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

## Admin MFA (TOTP)
Authenticator-app TOTP (RFC 6238, server-side, no extra dependency) via
`/api/auth/mfa`; profile UI in `TwoFactorAuthModal`. Secrets are
AES-256-GCM encrypted in server-only `mfaSecrets/{uid}` (rules deny all
client access) with `MFA_ENCRYPTION_KEY` (fallback: derived from the
Firebase Admin key + warning — set the env var in production). The
`users/{uid}.twoFactorAuth` field is a display mirror only and is frozen
for client writes in rules. Verification uses a ±1-step window with a
transactional replay guard (`lastUsedCounter`); recovery codes are
single-use scrypt hashes shown once. Disable requires a valid
code/recovery code or password re-auth. Attempts are rate-limited
(5/5 min per account) and audit-logged (`auditLogs`, `mfa.*`).

Login step-up: staff/admin accounts with MFA enrolled must verify a code
per login. `POST /api/auth/mfa {action:"verify"}` mints an HMAC-signed
httpOnly `mfa-verified` cookie bound to uid + the ID token's `auth_time`
(fresh login invalidates it; 12 h TTL). `requirePermission` in
`lib/security/serverGuard.ts` returns `403 MFA_REQUIRED` for enrolled
staff without it (fail-closed 503 if enrollment cannot be checked); the
session route reports `mfaRequired/mfaVerified` so the client prompts
immediately, and middleware bounces `/admin` to that prompt via a
non-secret `mfa-enrolled` hint cookie (UX only, not the boundary).
Customers may enroll but are never step-up-gated. Deploying
`firestore.rules` is required for the `mfaSecrets`/mirror protections.

## Headers / platform
CSP is set per-request by `middleware.ts` (`lib/security/csp.ts`):
`script-src` uses a random nonce + `'strict-dynamic'` — no
`'unsafe-inline'` scripts (dev adds `'unsafe-eval'` for HMR only).
`style-src` keeps `'unsafe-inline'` because HeroUI/framer-motion inject
runtime inline styles with no nonce path; inline styles cannot execute
script. Nonce CSP forces dynamic rendering of HTML pages. Other headers
(`X-Frame-Options: DENY`, HSTS, nosniff, Referrer-Policy,
Permissions-Policy, `no-store` on `/api/*`) come from middleware /
`next.config.js`. Do not add a static CSP in `next.config.js`.
CI (`.github/workflows/ci.yml`) runs gitleaks secret scanning + `npm audit`.

## Reporting
Found a leak or exposed key? Rotate it first (Firebase/Stripe/Cloudinary
consoles), then tell the owner. Do not paste secrets into issues or chat.
Live security posture (deployed rules, key rotation) is **NOT TESTED** here.

## Tenant / billing boundary (2026-12-30 audit)
A SaaS tenant is not main-shop staff: `POST /api/tenants/create` never
sets `users/{uid}.role` (legacy "shop" = shop_admin for the whole store)
and starts every tenant on the free plan — the requested paid plan is
activated only by the Stripe webhook after payment + customer match.
One tenant per account; subdomain is the tenant doc id (atomic claim).
Billing portal/cancel re-check `tenants/{id}.ownerId === uid` (the
`users/{uid}.tenantId` pointer alone is never trusted, and Firestore
rules freeze `tenantId`/`shopId` against client writes). Coupon codes
are manager-read only in rules (validation is server-side); uploads go
through `/api/upload` only — no unsigned Cloudinary preset anywhere.
