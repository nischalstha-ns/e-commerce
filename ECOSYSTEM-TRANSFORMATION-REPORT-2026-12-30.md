# NFS E-commerce ecosystem transformation — 2026-12-30

Scope: audit the whole storefront/admin ecosystem, fix problems, close
feasible gaps, keep everything that already works. Local only — not
pushed (push list: `~/workspace/eco-ecom-push.txt`).

**Honest framing:** this is a Next.js + Firestore shop with a
WordPress-*like* admin (sidebar sections, pages/blog/media/menus/theme),
not WordPress. There is no WP plugin/theme ecosystem, no PHP, and the
live WordPress store (nischalfancystore.com.np) is a separate system.

## Audit result by area

| Area | State before | Action this pass |
|---|---|---|
| Products / categories / brands / collections | Working (variants, bulk/CSV, auto-SKU, inline edit) | **costPrice/supplier field-split** (below) |
| Variants / inventory / stock sync | Working (matrix, transactional decrement, reservations, movements, POS sync API, branches) | Preserved; bulk delete/patch now also scrub private docs |
| Customers / CRM | Working (from real orders, roles/RBAC, loyalty) | Preserved |
| Cart | Working (variant lines, coupon hint, WhatsApp order) | **Cross-sell** "Complete your look" (other-category, featured-first) |
| Checkout / orders / payments | Working (guest COD, eSewa/FonePay/Khalti QR, Stripe, server pricing, state machines, ledger) | Zone-aware delivery + abandoned-cart conversion marking |
| Shipping | Flat fee + free threshold only | **Shipping zones** (city > district > `*` catch-all > flat), admin editor in Settings, server-matched, zone stored on order, ETA shown at checkout |
| Coupons / reviews / wishlist / search | Working (server-validated coupons, moderated reviews, wishlist, full-catalogue search) | Preserved |
| SEO | Working (sitemap/robots/JSON-LD, scheduled publishing) | Blog posts added to sitemap |
| Blog | **Missing** | **Built**: Admin > Blog CRUD (draft/publish/schedule, cover, tags, SEO), storefront `/blog` + `/blog/[slug]`, footer link, rules (published-only public read) |
| Media / settings | Working (authenticated upload, settings drive storefront) | Settings gained shipping-zones editor |
| Homepage builder / drag sections / menus / header-footer / theme / banners / landing | Working (drag reorder in Homepage + Page Builder, menus, theme, banners, CMS landing pages at `/pages/[slug]`, slug `home` = homepage) | Preserved |
| Abandoned cart | **Missing** (only Stripe reservation expiry) | **Built**: capture at checkout once valid phone typed, Admin > Abandoned Carts with WhatsApp/call follow-up, contacted/recovered, auto-converted on order |
| Analytics / alerts / campaigns / notifications | Working (real numbers, low-stock/pending badges, campaign queue, stock alerts) | Preserved |
| Related / cross-sell / up-sell | Related on product page only | Cart cross-sell added |
| Backup | settings/products/orders | **v2**: + `productPrivate` + `blogPosts`; v1 files still verify |
| RoleDebugger | Dev self-promote widget, still wired in dashboard | **Disabled**: removed from dashboard, component + `setAdminRole.js` inert stubs, **delete both files on push** |

## costPrice field-split (the known open item)

`products/{id}` is world-readable, so cost price/supplier stored there
were public. Now:

- Writes (`lib/firestore/products/write.js`) split every save:
  public fields → `products/{id}`, `costPrice`/`supplier` →
  `productPrivate/{id}` (same batch); every update scrubs legacy
  copies off the public doc; deletes remove both docs.
- Reads strip the fields for storefront callers even on legacy docs;
  admin merges `productPrivate` back (Products page + `useProducts`
  `{includePrivate:true}`), so margin/supplier/CSV export keep working.
- Rules: `productPrivate` staff-only (inventory write, finance read);
  product creates may not carry the fields, updates may not add/change
  them (scrub or leave-legacy-untouched only, so stock updates on
  pre-split docs keep working).
- Migration: Admin > Products shows a banner when legacy products
  exist → one click calls `POST /api/products/migrate-private`
  (`products:update`, idempotent, 500/call, never overwrites an
  existing private value).

## Security / performance notes

- New APIs follow existing patterns: rate limits + capped JSON
  (abandoned-cart capture), `requirePermission` RBAC + MFA step-up
  (migration, abandoned list/update), server-side zone matching (client
  fee is a hint), abandoned prices are hints only (recovery re-prices).
- Blog content is plain text rendered as React text nodes — no raw
  HTML injection path. Abandoned carts (phone/email PII) are
  server-written only; clients cannot read/write the collection.
- No new dependencies. Pure logic in `lib/shop/{productPrivacy,
  shippingZones,blog,abandonedCart,crossSell}.ts`, unit-tested.

## Verification

- `tsc --noEmit` clean.
- Jest: 192 tests; new `ecosystem.test.ts` (16) covers split/zones/
  blog/abandoned/cross-sell/backup-v1-compat. One pre-existing MFA
  TOTP test flaked once at a 30-second window boundary and passed on
  re-run (not touched by this pass).
- `next build` — see push list / final report for result.
- NOT TESTED live: Firestore rules deploy, migration against real
  data, blog/abandoned/zone flows against live Firebase, device visual.

## Owner steps (unchanged + new)

1. `firebase deploy --only firestore:rules` — required for
   `productPrivate`/`blogPosts`/`abandonedCarts` rules and the
   anti-regression product guard. Until deployed, admin private-data
   reads/writes and blog/abandoned capture will fail on rules.
2. After deploy: Admin > Products → "Move to staff-only storage"
   (repeat if it reports remaining), then spot-check margin column.
3. Admin > Settings → add shipping zones (or keep flat fee).
4. Delete `app/components/RoleDebugger.jsx` and
   `lib/auth/setAdminRole.js` in the push (inert stubs until then).
5. Still open from before: server env (`POS_SYNC_TOKEN`,
   `MFA_ENCRYPTION_KEY`, optional AI/SMTP/WhatsApp), disable unsigned
   Cloudinary preset, live guest COD/QR/Stripe tests, staff roles,
   audit `role:"shop"`/unpaid-plan tenants.
