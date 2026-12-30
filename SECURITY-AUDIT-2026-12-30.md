# E-commerce security audit + fixes — 2026-12-30

Scope: local `~/workspace/ecom-fix` only. No live changes, no push, no
credentials read or exposed. Prior fixes (server pricing, COD server
orders, metadata binding, MFA TOTP, nonce CSP, upload magic bytes, POS
token) were re-checked and left intact.

## Fixed

### Critical
1. **Tenant creation = shop-admin privilege escalation.**
   `POST /api/tenants/create` set `users/{uid}.role = "shop"` for any
   signed-in user; "shop" normalises to shop_admin for the whole store.
   It also stored the requested paid plan (e.g. enterprise) unpaid,
   allowed unlimited tenants/subdomain squatting, and the onboarding
   page never sent the auth token (route always 401). Now: role never
   touched, tenant starts on free plan (`requestedPlan` only, activated
   by Stripe webhook after payment + customer match), one tenant per
   account (idempotent retry returns own tenant), subdomain is the doc
   id (atomic claim, reserved names blocked), rate-limited, body-capped,
   onboarding sends the ID token.

### High
2. **Billing IDOR.** Portal/cancel trusted `users/{uid}.tenantId`
   without checking `tenants/{id}.ownerId`; combined with clients being
   able to write their own `tenantId`/`shopId` in Firestore rules, a
   customer could point at another tenant and cancel/open its Stripe
   billing. Now ownership is re-checked (`lib/saas/billingGuard.ts`),
   rules freeze `tenantId`/`shopId` for client writes, billing routes
   are rate-limited and no longer leak provider error messages.
   Checkout: ownership checked before the free-plan shortcut, plan
   lookup is own-property only (`__proto__`/`constructor` rejected),
   body capped.
3. **Revoked tokens + MFA bypass on legacy routes.**
   `verifyRequestToken` did not use `checkRevoked`, and
   backup/AI-admin/database/returns-GET used ad-hoc role checks that
   skipped MFA step-up (and `getUserRole` collapsed every granular role
   to customer). Now token verification is revocation-checked,
   `requireAdmin` goes through `serverGuard` (super_admin + MFA), and
   returns GET uses `returns:read` RBAC.
4. **Unsigned Cloudinary preset upload bypass.** Admin image upload
   fell back to a public unsigned preset (also used directly by
   QuickAdd brand/category and brand/category/collection writers),
   bypassing auth, RBAC and magic-byte validation — anyone with the
   preset name could upload to the cloud account. All uploads now go
   through `/api/upload` only; preset env vars removed from
   `.env.example`. Profile photos use the same route with
   `purpose=profile` (any signed-in user, folder forced, tighter limit).
5. **Subscription webhook created bogus paid orders** and never
   activated plans. `checkout.session.completed` without `orderId`
   invented a paid/accepted order. Now subscription checkouts activate
   the tenant plan only when paid + Stripe customer matches; sessions
   with neither order nor tenant are ignored. Subscription
   updated/deleted verify tenant customer/subscription match before
   writing; plan changes only on active/trialing. Signature errors no
   longer echo provider messages; payload capped at 1 MB.
6. **Firestore rules data exposure / tampering.**
   - Coupons were world-readable (every code enumerable) → manager+.
   - Generic `settings/*` was world-readable → allowlist of
     storefront docs, rest staff-only.
   - Order staff could rewrite any order field client-side (total,
     items, userId) → diff restricted to fulfilment fields + enums.
   - Reviews: client create denied (API only), moderation update
     field-restricted. Returns update field-restricted.
   - Newsletter create shape/size/email bounded (spam).

### Medium / Low
7. Rate-limit IP: `x-forwarded-for` trusted only behind a known proxy
   (Vercel or `TRUST_PROXY=1`), IP format validated — direct-server
   spoofing no longer dodges limits. `readCappedJson` enforces byte
   cap + declared length. POS sync and backup restore bodies capped
   (64 KB / 10 MB); POS sync rate-limited.
8. CSRF: cookie-authenticated mutations in `requirePermission`/
   `requireAuth` must be same-origin (bearer calls exempt).
9. CSV formula injection in admin exports (customer-controlled names)
   neutralised in both CSV helpers.
10. Login `?redirect=` rejects backslash/control tricks;
    NotificationCenter only follows same-origin paths; SEOHead JSON-LD
    escaped via `jsonLdScript`.
11. Headers: COOP `same-origin-allow-popups`, Permissions-Policy
    `payment=(self)`, legacy `X-XSS-Protection` set to `0`.
12. `.gitignore`: all `.env*` except `.env.example` (`.env.development`
    was committable).

## Remaining / owner decisions (not fixed here)
- **Product docs are world-readable incl. `costPrice` + `supplier`.**
  Firestore rules cannot redact fields; fix needs splitting private
  fields to a staff-only subcollection/collection + reader migration.
  Same for bank account number in public shop settings if not intended
  for checkout display.
- **Direct client writes** for products/coupons/finance/settings by
  staff roles remain (by design, RBAC in rules); order status changes
  from admin UI still bypass the server state machine/ledger — rules
  now limit fields, but migrating admin order actions to
  `PATCH /api/orders` is the fuller fix (needs UI status-flow change).
- **POS sale** (`sales` create + stock decrement) is client-side;
  order_staff cannot update product stock under current rules, so POS
  effectively needs shop_admin/inventory. Server POS-sale route is the
  clean fix.
- **Dependencies:** `npm audit` is policy-blocked in this VM (403), so
  no live advisory verdict. Pinned: next 16.4.1, react 19.3.1,
  firebase 10.14.1 (old major — upgrade needs testing), eslint 8
  (dev, EOL), glob 7.2.3 (jest dev chain only; override to glob 10
  risks breaking jest, not applied). CI already runs `npm audit`.
- RoleDebugger/`setUserAsAdmin` UI exists (dev-only render, rules block
  non-super-admin) — consider deleting before production.
- Rate limiting is per-instance unless Upstash/Firestore store env is
  set (existing design).

## Recheck
- `npx tsc --noEmit` — clean
- `npx jest --ci` — 12 suites, 176/176 (7 new security tests)
- `npx next build` — PASS (exit 0, all routes)
- ESLint on changed API/lib files — 0 errors (pre-existing no-console
  warnings only)
- NOT TESTED: live Firebase rules deployment, live Stripe
  subscription webhook, Cloudinary upload, tenant onboarding end-to-end.

## Owner steps after push
1. `firebase deploy --only firestore:rules` (required for rules fixes).
2. Delete/disable the unsigned Cloudinary upload preset in the
   Cloudinary console (code no longer uses it; preset may still exist).
3. Audit existing users for unexpected `role: "shop"` granted via
   tenant creation, and tenants with unpaid paid plans; downgrade.
4. Set `TRUST_PROXY=1` only if behind a trusted reverse proxy
   (not needed on Vercel).
