# E-commerce Feature / Error / Improvement Audit — 2026-12-29

Scope: read-only code audit of `~/workspace/ecom-fix` (Next.js 16 / React 19 / Firebase / Cloudinary / Stripe, package.json). No code edited. Security Highs are being fixed by another agent in the same tree — this report covers features, broken/incomplete behaviour, data-entry ease, UI, and prioritised improvements for a Nepal fancy (clothing/general) shop owner. Verdicts: **EXISTS** / **BROKEN-PARTIAL** / **MISSING**, each with file evidence. "Live" = reachable from a routed page; several components exist but are orphaned (never imported), which is itself a finding.

Routes present: `/`, `/shop`, `/category/[id]`, `/product/[id]`, `/cart`, `/checkout`, `/checkout/complete`, `/orders`, `/profile`, `/dashboard`, `/login`, `/sign-up`, `/forgot-password`, `/billing`, `/onboarding`, `/super-admin`, `/test-admin`, `/admin` + analytics/brands/categories/collections/customers/history/homepage/orders/pos/products/reviews/roles/settings/shop-dashboard/theme.

---

## 1. Feature errors / broken or incomplete (exists but broken)

| # | Severity | Finding | Evidence |
|---|---|---|---|
| E1 | P0 | **Rich product form is orphaned; live form is a stripped modal.** The 618-line form with multi-image upload, sizes, colours, quick-add category/brand is never imported. Live admin add/edit is an inline modal: single image **URL paste only** (no file upload), no sizes/colours/status/tags/featured. | `app/admin/products/components/ProductForm.jsx` (no importer); `app/admin/products/page.jsx:200` `ProductFormModal` (imageURL text input only) |
| E2 | P0 | **Sizes/colours silently dropped on save.** Even the orphaned form's `sizes`/`colors` are not persisted — write layer whitelists fields and omits them. Product page has no size/colour selector at all, cart/order items carry no variant. For a clothing/fancy shop this is core-broken. | `lib/firestore/products/write.js` create/update field lists; `app/product/[id]/page.jsx` (quantity only); `lib/store/cartStore.ts` item = id/name/price/qty/image only |
| E3 | P0 | **Online orders never check or decrement stock.** Server pricing validates status/price/qty (1–99) but not stock; no stock decrement on order. Overselling guaranteed; POS does decrement (transaction in createSale) so online vs shop stock will diverge. | `lib/saas/pricing.ts` (no stock check); `app/api/orders/route.ts`, `app/api/checkout/route.ts` (no decrement); contrast `app/admin/pos/page.jsx` comment |
| E4 | P0 | **Dead links in header/footer:** `/wishlist` (header heart + badge), `/about`, `/contact`, `/help`, `/returns`, `/shipping` — none of these routes exist → 404. Wishlist store works, but there is no wishlist page to view it. | `app/components/Header.jsx:132`; `app/components/HomeContent.jsx:343-352`; no `app/wishlist`, `app/about`, etc. |
| E5 | P0 | **Bulk delete is dead UI.** `selectedProducts` state + bulk-delete button exist, but nothing ever selects a product (no checkbox; setter only called to clear). Same for archive + undo-delete handlers and `Upload`/`Undo2` icons: defined/imported, never wired to UI. | `app/admin/products/page.jsx:55,97,109,141` |
| E6 | P1 | **Delivery fee settings ignored.** Admin Settings saves `deliveryFee` + `freeDeliveryThreshold`, but checkout/cart hardcode "Delivery: Free" and total = subtotal. Owner thinks delivery is configured; customers are never charged it. | `app/admin/settings/page.jsx:23-24,152+`; `app/checkout/page.jsx` summary; `app/cart/page.jsx:209`; zero other readers of `deliveryFee` |
| E7 | P1 | **Checkout summary misprices sale items.** Line items show `item.price × qty` (full price) while subtotal/total use sale price — numbers on screen don't add up. Also order item price uses `salePrice \|\| price` (sale > price would overcharge in payload; server re-prices, so display-only, still confusing). | `app/checkout/page.jsx` summary map vs `getTotalPrice()` in `lib/store/cartStore.ts` |
| E8 | P1 | **Catalogue silently capped.** Product list query `limit(100)` newest-first — product 101+ invisible in shop/admin/home/POS. Search scans only first 50 by name A–Z, client-filtered; ≥2 chars required. No pagination/load-more anywhere. | `lib/firestore/products/read.js` `useProducts` limit(100), `useProductSearch` limit(50) |
| E9 | P1 | **Reviews can be moderated but never created.** Admin review list/stats exist; write layer only updates status/deletes — no create-review function or customer review form. Product page says "Be the first to review" with no way to do it. Ratings shown are fake defaults (`rating \|\| 4.5` on cards, `\|\| 4` on product page). | `lib/firestore/reviews/write.js`; `app/product/[id]/page.jsx:242,400`; `app/shop/components/ProductCard.jsx:111,189` |
| E10 | P1 | **Mock notifications + hardcoded badges.** Admin notification centre shows 3 fabricated notifications (fake low-stock/new-order/review) forever. Sidebar badges hardcoded `"new"`/`"3"`, mobile nav `"3"`. Owner cannot trust alerts. | `lib/hooks/useNotifications.js:5` `mockNotifications`; `app/admin/components/sidebar.jsx:46-48`; `MobileBottomNav.jsx:22` |
| E11 | P1 | **Order status vocabulary mismatch.** Customer timeline uses `pending→processing→shipped→delivered`; admin writes `pending/accepted/shipped/delivered/rejected/cancelled`; orphaned OrderList tries to write `processing`, which `updateOrderStatus` rejects as invalid. Accepted orders show timeline stuck at Pending (indexOf fails → 0). | `app/orders/page.jsx` timeline; `lib/firestore/orders/write.js` validStatuses; `app/admin/orders/components/OrderList.jsx:190` (orphaned) |
| E12 | P1 | **Admin order search broken for real orders.** Searches `o.customerEmail`, but orders store email under `customerInfo.email` — search by customer email never matches (only order id works). No search by name/phone (the fields a Nepal shop actually uses). | `app/admin/orders/page.jsx:25-28` vs `app/api/orders/route.ts` shape |
| E13 | P1 | **Orphaned order tooling:** `OrderList.jsx`, `OrderDetails.tsx` (tracking/carrier, USPS-style), `CODPayment.tsx` (mark COD paid/failed) are never imported by the live orders page — so no tracking-number entry, no COD collection recording in the real UI, despite `lib/firestore/orders/cod.js` existing. | `app/admin/orders/components/*` (no importer); live `app/admin/orders/page.jsx` is a simpler list |
| E14 | P1 | **Analytics numbers misleading.** "Top products" = first 5 products (not sales); total revenue sums all orders incl. cancelled/rejected/unpaid COD; no date range, no charts, no category/day breakdown. Two overlapping dashboards (`/admin` + `/admin/shop-dashboard`, neither in sidebar for the latter; POS/roles/history also missing from sidebar). | `app/admin/analytics/page.jsx:24,41`; `lib/firestore/orders/read.js` useOrderStats; `app/admin/components/sidebar.jsx` |
| E15 | P1 | **PWA/manifest broken assets.** Manifest references `/logo.jpg` (all icon sizes) — file does not exist in `public/`. `/placeholder-product.jpg` referenced by cards/product page also missing. Fallback images hotlink `via.placeholder.com` (external dependency, slow/offline-broken). | `public/manifest.json`; `public/` listing; `app/components/ProductCard.jsx:19`; `app/admin/products/page.jsx:27` |
| E16 | P2 | **Homepage banners "Coming Soon"; collections/brands have admin CRUD but no storefront.** BannersControl is a stub and not even in the section list. Collections never rendered on shop/home; brands filterable but no brand page. Featured products = first N newest, ignoring any featured flag (none exists in write layer). | `app/admin/homepage/components/BannersControl.jsx:23`; no `collections` use in shop/home; `app/components/HomeContent.jsx:49` |
| E17 | P2 | **Theme manager saves to localStorage only** — "Theme saved successfully" but customers never see it; only that browser. | `app/admin/theme/page.jsx:79-81` |
| E18 | P2 | **Duplicate/conflicting components:** two ProductCards (home one keeps wishlist in local state only, not the store), two LoadingSpinners, two ErrorBoundaries, orphaned `ProductList.jsx`/`ProductFilters.jsx` (whose price filter writes `minPrice/maxPrice` keys the shop page doesn't read — it reads `priceRange`), `TestProducts`/`ProductDebug`/`ImageOptimizationDemo` dead code, `/test-admin` page + `RoleDebugger` rendered on customer dashboard. | `app/components/` vs `app/shop/components/`; `app/dashboard/page.tsx:246` |
| E19 | P2 | **SaaS/multi-tenant layer distracts and half-works:** `/billing`, `/onboarding`, `/super-admin`, `/checkout/complete` (a second, tenant-gated checkout with US state/ZIP fields) sit alongside the single-shop flow; Stripe card payment is the only online payment (not usable for most Nepal customers) and only appears if a publishable key is set. | `app/billing/page.tsx`, `app/onboarding/page.tsx`, `app/super-admin/page.tsx`, `app/checkout/complete/page.tsx`, `lib/saas/*` |
| E20 | P2 | **Form validation gaps (data entry):** SKU manually typed, required, **no uniqueness check** (duplicates break POS barcode lookup which takes first match); salePrice > price accepted; NaN price/stock via `parseFloat/parseInt` on empty input; category/brand silently default to first item; checkout phone/address unvalidated (no Nepal mobile format), `notes` state exists with no input rendered. | `app/admin/products/page.jsx:203-250`; `lib/firestore/products/write.js` (no SKU query); `app/checkout/page.jsx` |
| E21 | P2 | **Shop page quirks:** first 2 products rendered `variant="featured"` regardless of sort/filter; a reviews block is injected mid-grid when >6 products; no result count beyond total, no clear-filter chips; filters not in URL (not shareable/bookmarkable, lost on back). | `app/shop/page.jsx:205-217` |
| E22 | P2 | **Only 2 test files** (login ring + security fixes); no tests for cart/checkout/orders/products. `console.log` of product data/images left in orphaned form; `alert()` used in onboarding/checkout-complete/OrderDetails. | `app/__tests__/`; `app/admin/products/components/ProductForm.jsx:115` |

---

## 2. Missing features

### 2a. Data-entry ease (owner adding hundreds of fancy-shop items)

| Feature | Verdict | Evidence / note |
|---|---|---|
| Bulk product entry (multi-row grid, add many at once) | **MISSING** | One-at-a-time modal only, `app/admin/products/page.jsx` |
| CSV/Excel import | **MISSING** | Export exists (6 cols: Name/SKU/Price/Stock/Category/Status, `handleExportCSV`); `Upload` icon imported, no import code anywhere |
| Bulk image upload + match images to products (by SKU/filename) | **MISSING** (live) | Live form: single image URL paste. Multi-upload exists only in orphaned ProductForm + Cloudinary util `lib/utils/cloudinary.js` |
| Variant matrix (size × colour, per-variant stock/price/SKU) | **MISSING** | Sizes/colours not even persisted (E2); single stock number per product |
| Auto SKU generation (+ uniqueness) | **MISSING** | Manual required SKU, no generator, no duplicate check (E20) |
| Duplicate / clone product | **MISSING** | No duplicate action in admin products |
| Quick / inline edit (price, stock, status from list) | **MISSING** | Card grid only; every change = open modal. Stock-adjust modal exists (detail → adjust) — partial credit |
| Bulk edit (price %, category, status, archive, delete) | **BROKEN-PARTIAL** | Bulk delete coded but unreachable (E5); no other bulk ops |
| Quick-add category/brand while adding product | **BROKEN-PARTIAL** | Exists in orphaned form (`QuickAddCategory/Brand.jsx`), absent from live modal |
| Barcode generation / label printing | **MISSING** | POS can *scan* SKU/barcode (`app/admin/pos/page.jsx:98`) but nothing generates/prints labels; no barcode field in product form |
| Cost price / supplier / margin | **MISSING** | No cost/supplier fields in form or write layer — no profit view |
| Draft autosave / "save & add another" / remember last category-brand-price | **MISSING** | Modal closes on save; defaults reset to first category/brand |
| Nepali name/description fields, tags/keywords entry | **MISSING** | `tags` in write layer but no UI; single-language fields (admin UI has en/ne translations `lib/i18n/shopTranslations.js`, storefront mostly English) |
| Product slug / SEO fields per product | **MISSING** | URLs are `/product/<firestore-id>`; no slug field (brands/categories/collections do have slug) |
| Image reorder / set main image / crop-compress on upload | **MISSING** (live) | Single URL; orphaned form previews/removes but no reorder |
| Stock history / adjustment log (persisted) | **BROKEN-PARTIAL** | Adjust modal records reason/notes only into local history store, not Firestore |
| Import from existing shop/POS (NFS-POS sync) | **MISSING** | No integration; double entry between POS stock and web stock (compounds E3) |

### 2b. E-commerce features

| Feature | Verdict | Evidence / note |
|---|---|---|
| Search | **BROKEN-PARTIAL** | Header + shop search exist, but 50-item alphabetical scan, no Nepali/transliteration, no suggestions, no search by category/brand name (`lib/firestore/products/read.js`) |
| Filter / sort | **EXISTS** (basic) | Category, brand, availability, price range; sort newest/price (`app/shop/page.jsx`, `ShopSidebar.jsx`). Missing: size/colour/rating filters, URL sync |
| Cart | **EXISTS** (basic) | Persisted zustand cart, qty/remove/clear (`lib/store/cartStore.ts`, `app/cart/page.jsx`). Missing: variant lines, stock cap in cart, save-for-later, coupon field, delivery estimate |
| Checkout COD | **EXISTS** | Cash on delivery default, server-priced order (`app/checkout/page.jsx`, `app/api/orders/route.ts`) |
| Checkout eSewa / FonePay / Khalti / bank QR | **MISSING** | Zero references in codebase. Only Stripe card (key-gated) — wrong rail for Nepal retail |
| Guest checkout | **MISSING** | Forced login redirect (`app/checkout/page.jsx` useEffect) — biggest conversion killer for COD shops; no phone-OTP/Google login either (email/password only) |
| Delivery zones / charge by area, pickup option | **BROKEN-PARTIAL** | Settings exist, never applied (E6); no district/city/landmark fields, free-text address only |
| Order tracking (customer) | **BROKEN-PARTIAL** | Status timeline on `/orders` but status mismatch (E11), tracking number displayed if present but admin has no live UI to enter it (E13); no public track-by-phone/order-id page |
| Order notifications (SMS/email/WhatsApp to customer + owner) | **MISSING** | No WhatsApp/Viber links anywhere; nodemailer dependency unused for orders; owner gets no new-order alert (mock notifications E10) |
| Coupons / promo codes / offers | **MISSING** | Zero coupon code; salePrice per product is the only discount |
| Reviews & ratings | **BROKEN-PARTIAL** | Display + admin moderation exist; customers cannot submit (E9); fake default ratings |
| Wishlist | **BROKEN-PARTIAL** | Store + heart buttons exist; `/wishlist` page missing → 404 (E4); not synced to account |
| Admin dashboard | **EXISTS** (basic) | Stats, recent orders/activity (`app/admin/page.jsx`, components). Misleading analytics (E14), mock notifications (E10) |
| Admin orders | **EXISTS** (basic) | List, status flow pending→accepted→shipped→delivered/rejected, detail modal. Missing: phone/name search (E12), WhatsApp/call buttons, invoice/packing print, bulk status, COD collection (E13), export |
| Admin customers | **BROKEN-PARTIAL** | User/role management exists (`UserManagement.jsx`) — but it's account/role admin, not customer CRM: no order history per customer, total spent, addresses, export |
| Stock alerts | **BROKEN-PARTIAL** | Low-stock badges/lists exist (≤10 card, ≤5 analytics, shop-dashboard) but no real notification; alert centre is mock (E10); threshold not configurable |
| SEO | **BROKEN-PARTIAL** | Root + home metadata exist (`app/layout.tsx`, `app/page.tsx`); no sitemap/robots route, no per-product/category metadata or JSON-LD (product page is client-only), ID URLs, generic keywords, locale en_US. `lib/utils/seo.js` helper unused by product page |
| Related products / recently viewed / recommendations | **MISSING** | Product page has no related items |
| Product Q&A, size chart, delivery/return info on product page | **MISSING** | Tabs = description/reviews only; delivery lines are static text |
| Returns / exchange flow | **MISSING** | Footer links to nonexistent `/returns` (E4); no RMA in admin |
| Abandoned cart / back-in-stock notify | **MISSING** | — |
| Multi-language storefront (Nepali) | **BROKEN-PARTIAL** | Admin translations + language store exist; storefront strings largely hardcoded English, no language switcher in header |
| PWA / offline | **BROKEN-PARTIAL** | SW + manifest + offline page exist; manifest icons 404 (E15) |
| POS (in-shop) | **EXISTS** | Search/scan, cart, discount/tax, receipt, stock decrement (`app/admin/pos/page.jsx`). Not in sidebar; no label printing, no customer/udharo, separate from NFS-POS |
| Homepage CMS | **EXISTS** (basic) | Hero/elegance/features/categories/featured/newsletter controls + live preview; banners stub (E16); newsletter signup writes to Firestore, no admin list/export/send |
| Roles/permissions | **EXISTS** | Admin/shop/customer roles, role management pages |
| Reports export (sales/orders/customers) | **MISSING** | Only product CSV export; no order/sales export for accounting/PAN-VAT records |

---

## 3. UI change / improvement list

Storefront:
1. Fix/remove dead links; build `/wishlist`, `/about`, `/contact`, `/shipping`, `/returns` (or point footer to real pages) — E4.
2. Product page: size/colour selectors (once variants exist), sticky mobile add-to-cart bar, image zoom/gallery thumbnails, delivery charge + COD/eSewa badges, size chart, related products, real rating (hide stars when 0 reviews — kill fake 4.5).
3. Shop: filter chips + clear-all, filters in URL, result count, grid/list toggle, mobile filter drawer with apply/clear, skeleton cards, "load more"/pagination instead of silent 100 cap.
4. Cart: variant label per line, stock warnings, delivery estimate, coupon box, free-delivery progress bar (uses existing threshold setting), continue-shopping + WhatsApp order button.
5. Checkout: one-page, guest-first (name + mobile + district/city/landmark), Nepal mobile validation, payment tiles COD / eSewa / FonePay QR / bank, order summary that matches line prices (E7), place-order confirmation screen with order number + track link (today: silent redirect to /orders).
6. Header: category menu, language toggle (EN/नेपाली), phone/WhatsApp number, search suggestions; mobile bottom nav (Home/Shop/Cart/Orders) like admin has.
7. Replace `via.placeholder.com` + missing `/placeholder-product.jpg`/`/logo.jpg` with local assets; use `next/image` (only 2 files do; ~59 raw `<img>`) for speed on Nepali mobile data; remove `?t=Date.now()` cache-busting on home images (defeats caching).
8. Consistent Rs. formatting (mix of `toFixed(2)` and `toLocaleString()`), hide `.00` paisa.

Admin:
9. Products: table view (dense, sortable) alongside cards; checkboxes wired to bulk bar (delete/archive/status/price); inline price/stock edit; duplicate button; status + low-stock filter; pagination/search across all products (not 100 cap).
10. Product form: merge orphaned rich form into live flow — drag-drop multi-image upload with reorder, size×colour matrix grid, auto-SKU shown, cost/supplier, save-&-add-another, autosave draft, keyboard/Enter flow.
11. Orders: search by phone/name, tap-to-call + WhatsApp buttons, print invoice/packing slip, COD collect action, bulk accept/ship, status tabs with real counts.
12. Dashboard: one dashboard (merge shop-dashboard), real notifications (new order/low stock/pending review counts from Firestore), today/week sales, top sellers by units, low-stock list with quick restock.
13. Sidebar: add POS, shop-dashboard (or merge), history, roles; replace hardcoded badges with live counts; remove `/test-admin` + RoleDebugger from production UI.
14. Settings: make delivery fee/threshold actually drive checkout; add eSewa/FonePay QR upload, shop phone/WhatsApp, PAN/VAT, opening hours — and show them on storefront.
15. Accessibility/mobile: labels on icon-only buttons (export/archive/refresh are title-only), focus states, larger tap targets in admin tables.

---

## 4. Prioritised improvements (Nepal fancy shop owner)

Effort: S ≤ half day, M = 1–3 days, L = 1–2 weeks. Value = sales/time saved for owner.

### P0 — fix before pushing traffic / adding stock
| Item | Effort | Value |
|---|---|---|
| Stock check + decrement on online order (transaction, like POS) — E3 | M | Stops overselling; web + shop stock agree |
| Wire rich product form live + persist sizes/colours; size/colour picker on product page + variant in cart/order — E1/E2 | L | Clothing shop cannot sell correctly without it |
| Guest checkout (name+mobile+address), keep account optional | M | Biggest COD conversion gain |
| eSewa + FonePay static-QR payment option (upload QR in settings, customer uploads/confirms, admin verifies) — full API later | M | Nepal customers actually pay this way; Stripe is near-useless locally |
| Fix dead links + build wishlist page — E4 | S | Trust; wishlist already half-built |
| Remove 100-product / 50-search caps (pagination or higher limit + indexed search) — E8 | M | Catalogue beyond 100 items currently invisible |
| Delivery fee/threshold applied in cart/checkout/order total — E6 | S | Owner stops losing delivery money |

### P1 — data-entry speed + daily operations
| Item | Effort | Value |
|---|---|---|
| CSV import (template + preview + error rows) matching existing export columns + sizes/colours/images | M | Hundreds of items in minutes, not days |
| Bulk add grid (spreadsheet-like rows, paste from Excel) + save-&-add-another + remember last category/brand | M | Fastest manual entry for unlabelled stock |
| Auto-SKU (category prefix + sequence) + uniqueness check; duplicate-product button | S | Kills SKU errors, speeds variants of same item |
| Bulk image upload matched by SKU filename; drag-drop reorder in form | M | Photos are the slowest part of entry |
| Variant matrix UI (size × colour grid, per-variant stock, bulk fill) | L | Correct stock per size/colour |
| Wire bulk select + bulk edit (status/category/price %/archive/delete) — E5 | S–M | Seasonal price/stock updates in seconds |
| Quick inline edit price/stock in product table | S | Daily price/stock tweaks without modal |
| Real admin notifications + live badges (new order, low stock, pending reviews) — E10 | M | Owner reacts to orders same hour |
| Order ops: phone/name search, call/WhatsApp buttons, COD collect, invoice print, status-vocabulary fix — E11/E12/E13 | M | Daily order handling |
| Customer review submission (post-delivery) + remove fake ratings — E9 | M | Trust/social proof |
| WhatsApp order/chat button (storefront + product page) | S | How Nepal customers actually ask/order |
| Checkout summary price fix + phone validation + district/city/landmark fields — E7/E20 | S | Fewer failed deliveries |

### P2 — growth
| Item | Effort | Value |
|---|---|---|
| Coupons/promo codes + festival offers | M | Dashain/Tihar campaigns |
| SEO: sitemap/robots, product slug + per-product metadata/JSON-LD, server-render product page | M–L | Google discovery ("… price in Nepal") |
| Related products, recently viewed, back-in-stock notify | M | Basket size |
| Customer CRM view (orders, total spent, address book) + order/sales CSV export | M | Repeat customers, accounting |
| Analytics that are true: sales by day/category, top sellers, COD failure rate, date ranges — E14 | M | Buying decisions |
| Nepali storefront toggle completion | M | Wider customer base |
| Barcode label printing from product list (SKU labels) | M | Shop-floor + POS speed |
| Cost/supplier/margin fields + profit report | M | Know real profit |
| Abandoned-cart reminder (SMS/WhatsApp) | L | Recover sales |

### P3 — cleanup / later
| Item | Effort | Value |
|---|---|---|
| Delete/merge orphaned components, duplicate cards/spinners, SaaS billing/onboarding/super-admin/test-admin, mock code — E18/E19 | M | Less confusion, faster builds |
| Collections/brand storefront pages, homepage banners — E16 | M | Merchandising |
| Theme manager persisted server-side or removed — E17 | S | Honest UI |
| Returns/exchange flow, Q&A, loyalty points | L | Maturity |
| Tests for cart/checkout/order/product flows — E22 | M | Safe future changes |
| NFS-POS ↔ web stock sync (single inventory) | L | One stock truth across shop + online |

---

## Bottom line

The skeleton is real: catalogue, cart, COD checkout with server pricing, admin CRUD, POS, homepage CMS, roles. But three things block a fancy shop today: **(1) variants (size/colour) don't exist end-to-end, (2) data entry is one slow modal at a time with manual SKU and URL-pasted image — no CSV/bulk/duplicate/auto-SKU, and (3) Nepal payment/conversion basics are missing (guest checkout, eSewa/FonePay, WhatsApp, delivery charge)**. Fix P0, then P1 data-entry, and this becomes usable for hundreds of items; until then adding stock and taking orders will hurt.
