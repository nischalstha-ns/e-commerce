# Backup & restore

## Export (admin)
`GET /api/backup/export?limit=500` with an admin Firebase ID token returns a
JSON file: `settings`, `products`, `orders` (bounded, hard cap 1000 docs
per collection), per-collection `counts`, `createdAt`, `truncated`, and a
SHA-256 `checksum` over the canonical data. If `truncated: true`, the file
is **not** a complete backup — raise the limit (to the cap) or use
Firestore's own export/PITR for a full copy.

The file contains customer order details. Store it encrypted and offline;
never commit it to git or send it over chat/email.

## Validate (dry-run restore check)
`POST /api/backup/restore` (admin) with the backup JSON as the body checks
the schema and checksum and reports counts. It is **dry-run only**:
`restored: false`, nothing is written, updated, or deleted — by design, so
a bad file cannot damage the live shop.

## Actual restore (operator action, not an endpoint)
1. Validate the file with the dry-run endpoint first; stop on any error or
   `truncated: true` unless a partial restore is intended.
2. Take a fresh export of the current data before touching anything.
3. Restore with a one-off Admin SDK script run by the owner against the
   target project (write docs by their stored `id`, collection by
   collection: settings → products → orders), or use Firestore
   import/PITR for whole-database recovery.
4. Verify: product count/stock spot-checks, latest orders, shop settings,
   then a test guest order.

There is intentionally no destructive restore button/endpoint. Live
export/restore against real Firebase is **NOT TESTED** here; checksum and
schema logic is unit-tested (`lib/backup/export.ts`).
