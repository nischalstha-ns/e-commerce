# Database structure (Firestore)

Access is governed by `firestore.rules`; the Admin SDK (server routes)
bypasses rules, so server code must do its own auth checks.

| Collection | Read | Client write | Notes |
|---|---|---|---|
| `users/{uid}` (+ `notifications`, `wishlist` subcollections) | owner/admin | owner, role pinned | `role`: customer/shop/admin/super_admin; `tenantId`, `shopId` |
| `carts/{uid}` | owner | owner | |
| `products` | public | admin/shop | `name, price, salePrice, stock, sku, variants[] {id,size,color,stock,price}, categoryId, brandId, status, timestampCreate/Update` |
| `categories`, `brands`, `collections`, `homepage` | public | admin | catalogue structure/content |
| `settings`, `shop`, `shops` | public | admin | delivery fee/threshold, payment QR/methods — **never secrets** |
| `coupons` | public | admin | doc id = code; re-validated server-side |
| `reviews` | public | admin (create via API) | starts pending |
| `orders` | owner/admin/shop | **none** (API only) | items, customerInfo, totals, paymentMethod/Status, status |
| `returns` | admin/shop | **none** (API only) | contains customer phone/name |
| `sales` | admin/shop | admin/shop | POS sales records |
| `tenants` | member/super_admin | admin | SaaS tenants |
| `media`, `pages` | public/published | admin/shop | |
| `newsletter` | admin | create-only public | |
| `posSyncEvents` (new) | **none** | **none** | server-only idempotency records: key, payloadHash, status applied/conflict, items, results/conflicts, createdAt. Doc id = SHA-256 of the key |
| `stockMovements` (new) | **none** | **none** | server-only audit: productId, variantId, delta, source, deviceId, idempotencyKey, createdAt |

Everything not listed falls into the deny-all rule. New server-only
collections need no rules change (Admin SDK bypass + client deny-all is
exactly the intended posture). Rules changes deploy separately:
`firebase deploy --only firestore:rules` (owner step).
