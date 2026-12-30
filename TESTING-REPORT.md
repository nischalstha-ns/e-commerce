# Testing report

## What is tested (Jest, `app/__tests__/`)
- `improvements.test.ts` — Nepal phone normalisation, server pricing/sale
  price, variant stock + decrement planning, coupons, shop settings.
- `master-pos-backup.test.ts` (new, 18 tests) — POS payload validation
  (bounds, merging, zero-cancel), idempotency hash/dedupe decisions,
  timing-safe token check, stock conflict calculation, backup
  build/checksum/verify (tamper + schema errors), cursor pagination
  (clamping, page walk, unknown cursor), cache headers.
- `security/` and `components/` suites as present in the repo.

Run: `npx jest --ci` (all), `npx tsc --noEmit` (types), `npm run build`.

## Honestly NOT TESTED
- Live Firebase (Firestore/Auth/Admin SDK), Stripe, Cloudinary, email —
  no live credentials in this workspace; routes are code-reviewed and
  their pure logic unit-tested only.
- POS sync and backup endpoints against a real database (transaction,
  dedupe, and export behaviour need a staging Firebase project).
- Browser/device rendering, payment QR flows, webhook delivery.
- CI workflow execution (runs only after the file is pushed to GitHub).

## Gates
`.github/workflows/ci.yml`: gitleaks secret scan, `npm ci`, tsc, lint,
jest, build, `npm audit --audit-level=high`.
