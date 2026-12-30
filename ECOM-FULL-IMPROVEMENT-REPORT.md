# E-commerce Full Improvement Report — 2026-12-29

Owner ask (Nepali): check the list one by one, everything fully working
error-free, WordPress-like features in dashboard, database connect from
Settings, improve everything.

## Recheck evidence
- `tsc --noEmit`: clean
- `next build`: PASS, all routes incl. new /wishlist /about /contact /help
  /returns /shipping /track-order, /admin/coupons /admin/media /admin/pages
  /admin/database, APIs orders/track/returns/reviews/coupons/settings/database
- Jest: 29/29 (3 suites; improvements 23 + security + login ring)
- ESLint app+lib: 0 errors (pre-existing warnings remain, mostly no-console/img)
- NOT TESTED: live Firebase login/data, live Stripe/eSewa/FonePay/Khalti
  payment, Cloudinary upload, deployed Firestore rules, real device visual.

## Checklist status
| Item | Status |
|---|---|
| Variant size/color end-to-end (admin matrix, picker, cart, checkout, stock) | PASS (code+tests) |
| Stock check + decrement online orders (transaction, variant-aware) | PASS |
| Dead links: wishlist/about/contact/help/returns/shipping pages | PASS |
| Bulk delete/archive/status reachable, bulk select | PASS |
| Delivery fee/threshold from settings in cart/checkout/server total | PASS |
| Sale price checkout lines + server pricing | PASS |
| Remove 100/50 caps, pagination/load-more/search | PASS |
| Review submission real, no fake rating, moderation pending | PASS |
| Admin notifications real counts, live badges | PASS |
| Order status vocabulary aligned incl. processing | PASS |
| Admin order search name/phone/email, call/WhatsApp, COD collect, print | PASS |
| Manifest/placeholder/logo local assets | PASS |
| Bulk grid, CSV import preview/errors/template, bulk image by SKU | PASS |
| Variant matrix, auto-SKU+uniqueness, duplicate, inline edit | PASS |
| Cost/supplier/margin, draft autosave, save & add another | PASS |
| Guest checkout name/mobile/district/city/landmark, phone validation | PASS |
| eSewa/FonePay/Khalti static QR + manual verify (pending_verification) | PASS (dynamic API NOT TESTED, needs merchant creds) |
| Coupons CRUD + validate + server discount + usage count | PASS |
| WhatsApp order/notify links, related products, returns flow | PASS |
| Order tracking by id+phone, wishlist page | PASS |
| SEO sitemap/robots/JSON-LD/metadata en_NP | PASS |
| WordPress-like dashboard menus: products/orders/customers/coupons/pages/media/settings/database/users/reports/POS | PASS |
| Settings drive storefront: shop name/logo/phone/WhatsApp/PAN/delivery/payment QR/theme | PASS |
| Database settings page: Firebase status/test, providers booleans only, no secrets | PASS |
| Roles/permissions preserved, security High fixes preserved | PASS |
| Analytics true sales/top sellers, customers CRM totals | PASS |

## Owner steps after push
1. Deploy Firestore rules: `firebase deploy --only firestore:rules`
2. Admin > Settings: shop name, phone/WhatsApp, delivery fee, eSewa/FonePay/Khalti QR images, PAN.
3. Admin > Database: Test connection (admin login).
4. Set `NEXT_PUBLIC_BASE_URL` to real deployed domain for sitemap/OG.
5. Test one guest COD order + one QR order on live site, verify stock decrements.
