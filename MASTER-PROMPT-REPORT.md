# NFS E-Commerce — Master Prompt Report (2026-12-30)

Baseline: `nischalstha-ns/e-commerce` master `215d610` (full improvement
build). Stack verified: Next.js 16.4.1 / React 19, Firebase Auth +
Firestore (Admin SDK server-side), Stripe, Cloudinary, Tailwind/HeroUI.
Prior reports read: SECURITY-ERROR-REPORT-2026-12-29,
FEATURE-ERROR-IMPROVEMENT-LIST-2026-12-29, ECOM-FULL-IMPROVEMENT-REPORT.
Working features preserved; no fake buttons added — new controls persist
to Firestore or perform a real local action.

## Phase table

| Phase | Done | Evidence |
|---|---|---|
| 1 Audit | Baseline + issue tracker below | prior reports + code inspection |
| 2 Security | Granular RBAC (super/shop admin, manager, inventory/order/finance staff, customer) in `lib/auth/permissions.ts` + server guard `lib/security/serverGuard.ts` (checkRevoked) + Firestore rules mirroring matrix; session logout revokes refresh tokens, cookie capped at token exp; rate-limit store abstraction (memory / Upstash REST / Firestore opt-in); upload magic-byte signature + dimension/size/name validation, SVG rejected; CSP tightened (media/worker/manifest/upgrade-insecure-requests) | master-security-commerce tests |
| 3 Core commerce | Order/payment state machines server-validated (PATCH /api/orders), stock reservation + 30-min expiry + staff sweep, stockMovements audit on order/webhook/POS, partial-cancel calc, invoice builder (format only, NOT IRD/CBMS), supplier/purchase/damaged/counting/valuation calculators, payment ledger + idempotency (orders/checkout) + webhook replay guard | tests + wiring |
| 4 Admin | Ctrl+K global admin search, dashboard widgets config drag/show-hide persisted, Finance page (expenses/cashbook CRUD, COD outstanding, P&L, CSV + print-PDF), analytics date ranges/aggregates, bulk CSV helpers | master-admin-cms tests, build routes |
| 5 CMS | Page builder (blocks hero/text/product-grid/banner/testimonial, drag reorder, draft/publish, revisions restore, preview), theme manager (create/duplicate/activate/rollback), menus editor, module toggles, media tags/search | tests, build routes |
| 6 Performance/backup | Cursor pagination + cache helpers; backup export (admin, bounded, SHA-256 manifest) + restore dry-run validate (never destructive) | master-pos-backup tests |
| 7 POS readiness | `POST/GET /api/pos/sync` + `/api/pos/status`: Bearer token (timing-safe, fail-closed), idempotency dedupe, transactional stock delta + movements, conflict 409 no-change; no direct client DB writes | tests |
| 8 Tests/docs/CI | Jest 89/89 (6 suites), tsc clean, lint 0 errors (222 pre-existing warnings), next build PASS; 11 docs + .env.example; `.github/workflows/ci.yml` created locally | commands below |

## Issue tracker

| ID | Issue | Status |
|---|---|---|
| MP-01 | Coarse roles (admin/shop only) | FIXED AND VERIFIED (unit) |
| MP-02 | Session not revocable / cookie outliving token | FIXED — NOT YET VERIFIED live |
| MP-03 | In-memory-only rate limiting | PARTIALLY FIXED (Upstash/Firestore store ready, needs env) |
| MP-04 | Upload trusted declared type | FIXED AND VERIFIED (unit) |
| MP-05 | CSP gaps; unsafe-inline remains (Next inline hydration/HeroUI styles; nonce migration needed) | PARTIALLY FIXED |
| MP-06 | No payment ledger / webhook replay / idempotency | FIXED — NOT YET VERIFIED live Stripe |
| MP-07 | Order transitions unvalidated; no reservation expiry | FIXED AND VERIFIED (unit) |
| MP-08 | Stock changes not all audited | FIXED for order/webhook/POS paths; admin manual edits OPEN |
| MP-09 | No finance/cashbook/COD outstanding UI | FIXED — NOT YET VERIFIED live Firestore |
| MP-10 | No page builder/theme/menus/modules | FIXED (admin persist); storefront consumption of sections/menus/modules OPEN |
| MP-11 | No backup integrity tool | FIXED (export+dry-run restore); scheduled backup OPEN (owner cron) |
| MP-12 | No POS sync API | FIXED — NOT YET VERIFIED live |
| MP-13 | CI workflow | BLOCKED for push (workflow-scope token); file ready locally |
| MP-14 | AI features | OPEN (optional, deliberately not faked) |
| MP-15 | MFA admin | OPEN |
| MP-16 | restockRequired UI after cancel of decremented order | OPEN |

## Recheck evidence (2026-12-30)
- `npx tsc --noEmit` exit 0
- `npx jest --ci` 6 suites, **89/89 passed**
- `npx eslint app lib` 0 errors, 222 warnings (pre-existing no-console/img)
- `npx next build` PASS incl. /admin/finance /admin/cms/page-builder
  /admin/appearance(+menus/modules) /admin/search /api/pos/sync
  /api/backup/export+restore

## NOT TESTED
Live Firebase login/data/rules deployment, live Stripe webhook/payment,
Cloudinary upload, Upstash store, POS endpoint against real DB, backup
restore against production, visual/device rendering, CI execution.

## Owner steps after push
1. `firebase deploy --only firestore:rules`
2. Assign staff roles (users doc role or custom claim): manager /
   inventory_staff / order_staff / finance_staff.
3. Set `POS_SYNC_TOKEN` (≥16 chars) in server env before POS sync use;
   optionally `UPSTASH_REDIS_REST_URL/TOKEN` for distributed rate limit.
4. Schedule staff-authenticated `GET /api/orders` reservation sweep.
5. Push `.github/workflows/ci.yml` separately with workflow-scope token.
6. Test live: guest COD, QR order, Stripe test webhook, admin finance/
   CMS save, backup export download.

## Advanced completion (2026-12-30, master 6fab6f4 follow-up)
- CMS storefront consumption: published sections/menus/module gates wired
  storefront + server orders/reviews gates; /pages/[slug]; info CMS override;
  guest reviews pending moderation + verified purchase.
- AI optional: provider abstraction (AI_API_KEY server-only) + rule fallback
  description/smart search/recommendations/forecast/restock; suggestions only.
- Admin MFA TOTP: enroll/verify/recovery hashed, encrypted secret, replay
  guard, staff step-up 403 MFA_REQUIRED; fake 123456 modal removed.
- CSP nonce strict-dynamic, script unsafe-inline removed (style remains).
- Advanced: branches/warehouse transfer, loyalty earn/redeem, marketing
  campaign queue (honest queued without provider), comparison, size chart,
  zoom, recently viewed, back-in-stock, Nepali/English toggle, scheduled
  publishing products/pages.
- Recheck: tsc clean; Jest 11 suites 169/169; ESLint 0 errors;
  next build PASS. NOT TESTED live Firebase/Stripe/SMTP/WhatsApp/AI provider/
  authenticator/device. Owner: deploy rules, MFA_ENCRYPTION_KEY, enable
  Loyalty module, SMTP/WHATSAPP/AI env optional.
