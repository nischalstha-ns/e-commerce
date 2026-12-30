# Changelog

## Unreleased
- Ecosystem transformation (2026-12-30, see
  ECOSYSTEM-TRANSFORMATION-REPORT-2026-12-30.md): costPrice/supplier
  field-split into staff-only `productPrivate` (+ migration endpoint
  and Admin > Products banner), shipping zones (Settings editor,
  server-matched at checkout), blog (Admin > Blog, `/blog`), abandoned
  carts (checkout capture, Admin > Abandoned Carts), cart cross-sell,
  backup v2 (+productPrivate/blogPosts, v1 still verifies),
  RoleDebugger + setAdminRole disabled pending deletion.
- POS stock sync: `POST/GET /api/pos/sync`, `GET /api/pos/status`
  (bearer `POS_SYNC_TOKEN`, idempotency dedupe, transactional stock deltas,
  conflict responses, `stockMovements` audit records). Pure logic in
  `lib/pos/sync.ts`.
- Backup: admin-only bounded export `GET /api/backup/export` with SHA-256
  checksum manifest; dry-run-only validation `POST /api/backup/restore`.
  Pure logic in `lib/backup/export.ts`.
- Performance: cursor pagination + cache-header helpers in
  `lib/performance/pagination.ts`.
- Docs set (README, architecture, API, database, deployment, backup,
  admin guide, testing report, security, contributing) and CI workflow
  (install, tsc, lint, jest, build, audit, gitleaks).
- `.env.example` completed from code (`POS_SYNC_TOKEN`, Cloudinary server
  keys, base URL, site verification) — placeholders only.

## Earlier (from repo history/reports)
- Security/error audit fixes: server-side order pricing/status, COD
  protection, login-bounce cookie, dependency overrides
  (websocket-driver 0.8.3, cross-spawn 7.1.2), Next 16.4.1.
- Variants/stock decrement, bulk/CSV entry, guest checkout, Nepal QR
  payments (eSewa/FonePay/Khalti), coupons, wishlist/reviews, dashboard.
