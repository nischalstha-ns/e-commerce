# E-commerce security + error report — 2026-12-29

Scope: local staged tree `~/workspace/ecom-fix` vs remote
`nischalstha-ns/e-commerce` master (last commit 2026-10-15). Read-only
check; nothing pushed or fixed. npm audit could not run (registry policy
403 in this VM) and Dependabot alerts are not readable via connector, so
dependency verdicts are by pinned version, not live advisory scan.

## What staged fixes already solve (unpushed)

- Next.js `^16.0.0` (remote) → **16.4.1** staged: covers React Server
  Components CVE class (PR #2 superseded by this bump).
- **node-forge removed** (0 matches in staged lockfile).
- **websocket-driver 0.8.3**, **cross-spawn 7.1.2** overrides staged.
- Server-side checkout pricing (`app/api/checkout/route.ts`): client
  price/name ignored, re-read from Firestore, qty/item caps.
- Role validation fixed: uid from verified ID token, never body
  (`app/api/auth/validate-role/route.js`).
- Upload: auth + admin/shop role, image type allowlist, 8MB cap, folder
  regex (`app/api/upload/route.ts`).
- Billing checkout/portal/cancel: token verified; checkout checks
  `tenant.ownerId === uid`; portal derives tenant from uid (no IDOR).
- Webhook: Stripe signature verified, Admin SDK writes.
- Firestore rules: role self-escalation blocked, orders owner-scoped,
  deny-all default. Headers: frame/nosniff/HSTS/referrer/permissions,
  `poweredByHeader` off. No hardcoded secrets found in code surface;
  secret env names are server-only (NEXT_PUBLIC_* are publishable).

## Critical

None found in staged code. Remote master still carries the old Next.js
and vulnerable transitive deps until staged fixes are pushed — that is
the live exposure.

## High

1. **Protected pages unreachable / middleware cookie never set.**
   `middleware.ts` gates /dashboard /orders /profile /checkout /cart
   /admin on `firebase-auth-token`/`__session` cookie, but no code in
   app/lib/contexts sets that cookie (grep: zero writers). Logged-in
   users get bounced to /login. Either set cookie on auth state change
   or drop middleware gate to client guard.
2. **Client-created orders can set any total/status (COD price
   manipulation).** Firestore rules allow order create when
   `userId == uid` with no field validation; `lib/firestore/orders/
   create.js` writes client-computed orderData. A shopper can create a
   COD order with total 1 / paymentStatus paid. Fix: validate fields in
   rules or create orders server-side like Stripe path.
3. **Staged security fixes unpushed since Oct** — remote still
   `next ^16.0.0`; PR #1 glob and PR #2 RSC CVE open/unmerged.

## Medium

4. `/api/analytics` and `/api/errors`: unauthenticated, no rate limit,
   no body size cap, logs arbitrary body — log spam/cost abuse.
5. No CSP header (other headers good). Add Content-Security-Policy.
6. Middleware admin gate checks token presence only, no role — admin
   pages rely on client guard + Firestore rules (data safe, UI shell
   reachable with any token).
7. Checkout guest flow: `metadata` object passed through to Stripe
   session metadata unsanitized (size/key abuse, orderId spoofing into
   webhook update path — webhook trusts `metadata.orderId` to mark an
   order paid; guest could supply another order's id and pay small
   amount to flip it paid/accepted). Strip orderId/userId from client
   metadata server-side.
8. Tenant create: any signed-in user becomes `shop` role + tenant, no
   rate limit / one-tenant-per-user check seen.
9. glob 7.2.3 in staged lockfile (PR #1 bumps to 10.5.0; old glob has
   known ReDoS advisories in dev tooling chain).
10. Only 1 test file in repo; checkout/orders/auth untested.

## Low / errors

- `tsc --noEmit`: **clean**. ESLint on api+saas: 0 errors, 34
  no-console warnings.
- `next lint` script deprecated in Next 16 (lint script may fail).
- React 19 with @types/react 18 mismatch (type-check passes anyway).
- Duplicate role endpoints check-role + validate-role; duplicate
  monitoring/performance utils; SEOHead dangerouslySetInnerHTML
  (JSON-LD, verify escaping of product names).
- apple-app-site-association rewrite points to non-existent API route.
- PR #3 Codex draft: large checkout/SaaS restore, build unverified —
  review carefully, likely overlaps staged fixes; do not merge blind.

## Recommended order

1. Push staged security fixes (package.json + lock) → GitHub re-scan.
2. Fix High #1 cookie and #2 order validation, Medium #7 metadata.
3. Close/supersede PR #1/#2 after push; decide PR #3.
4. Batch-3 sync to fancy-store repo last.

## Fixes applied 2026-12-29 (staged, pending push to master)
- High 1: `/api/auth/session` sets verified httpOnly cookie; AuthContext syncs on login/logout. Protected pages reachable.
- High 2: `/api/orders` server-side COD order creation (server pricing, pending status); client createOrder calls it; Firestore rules deny client order create.
- High 3 (metadata): client metadata ignored in /api/checkout; server creates pending order, binds orderId+expectedAmount; webhook verifies owner+amount+paid before marking paid.
- Medium: CSP header; analytics/errors rate-limited (60/30 per min/IP), 8KB body cap, sanitized fields.
- Shared server pricing `lib/saas/pricing.ts`; tests `app/__tests__/security/fixes.test.ts` 3/3; tsc clean; eslint 0 errors.
- Owner step after push: deploy Firestore rules (`firebase deploy --only firestore:rules`) — rules file in repo does not auto-apply.
