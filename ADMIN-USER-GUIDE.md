# Admin user guide

Sign in with an account whose `users/{uid}.role` is `admin` (or
`super_admin`); the admin area is under `/admin`.

- **Products / Brands / Categories / Collections** — catalogue CRUD,
  variants (size/colour/stock/price), bulk/CSV entry. Keep `stock` numeric
  on every product/variant the POS sells: POS sync refuses untracked stock.
- **Orders** — view and update order status; orders are created by the
  server at checkout, so totals/payment state cannot be faked by shoppers.
  Guest customers track with order id + phone.
- **Coupons** — discount codes; always re-checked server-side at checkout.
- **Settings / Shop** — delivery fee and free-delivery threshold, payment
  methods and QR images (eSewa/FonePay/Khalti), shop profile. Never paste
  API keys/secrets into settings — they are publicly readable.
- **POS** (`/admin/pos`) — in-admin point of sale. An external POS syncs
  stock via `POST /api/pos/sync` with the `POS_SYNC_TOKEN`; a `409`
  conflict means stock was insufficient/untracked — fix stock, then the
  POS retries with a new idempotency key.
- **Database** (`/admin/database`) — provider configured/reachable checks
  (booleans only, no keys shown).
- **Backup** — export via `GET /api/backup/export` (admin token); validate
  a file via `POST /api/backup/restore` (dry-run only, never overwrites).
  See BACKUP-RESTORE.md. Keep backup files private — they contain orders.
- **Analytics / Customers / Media / Pages / Roles / Theme / Homepage** —
  reporting, customer list, uploads, content, role assignment, appearance.

Role changes are admin/server actions only; customers cannot promote
themselves. Live admin behaviour is **NOT TESTED** from this workspace.

## Blog, abandoned carts, shipping zones, cost price privacy

- **Blog** (Content > Blog): write posts, save as draft or publish
  (optional publish date for scheduling). Published posts appear at
  `/blog`. Content format: blank line = paragraph, `## ` = heading,
  `- ` = bullet.
- **Abandoned Carts** (Store > Abandoned Carts): shoppers who typed
  their phone at checkout but did not order. Use WhatsApp/Call to
  follow up, then Mark contacted / Mark recovered. Carts that order
  move to "converted" automatically.
- **Shipping zones** (Settings > Delivery): add zones by district
  and/or city/area with their own fee, free-above amount and delivery
  time. A matching zone replaces the flat delivery fee; districts `*`
  means everywhere else. No zones = flat fee for everyone.
- **Cost price / supplier** are staff-only: they are stored separately
  from the public product data and never shown to customers. If the
  Products page shows a yellow banner about old products, click
  "Move to staff-only storage" once (repeat if it says some remain).
