# E-commerce (Nischal Fancy Store codebase)

Next.js 16 / React 19 storefront + admin for a Nepal fancy/clothes store:
catalogue, cart, guest + signed-in checkout (COD, eSewa/FonePay/Khalti QR,
Stripe card), coupons, reviews, returns, wishlist, admin (products, orders,
POS page, settings, analytics), and a SaaS/tenant + Stripe billing layer.

## Stack
- **Next.js 16.4.1** (App Router), React 19, Tailwind CSS 3, HeroUI, SWR, Zustand
- **Firebase**: Firestore + Auth (client SDK), Firebase Admin SDK server-side
- **Stripe** (checkout/billing/webhook), **Cloudinary** (media), Nodemailer
- Jest + Testing Library; TypeScript (mixed with legacy `.js`/`.jsx`)

## Run locally
```bash
npm ci
cp .env.example .env.local   # fill in your own values, never commit them
npm run dev                  # http://localhost:3000
npm run type-check           # tsc --noEmit
npm test                     # jest
npm run build
```

## Docs
[ARCHITECTURE.md](ARCHITECTURE.md) · [API-DOCUMENTATION.md](API-DOCUMENTATION.md) ·
[DATABASE-STRUCTURE.md](DATABASE-STRUCTURE.md) · [SECURITY.md](SECURITY.md) ·
[DEPLOYMENT-GUIDE.md](DEPLOYMENT-GUIDE.md) · [BACKUP-RESTORE.md](BACKUP-RESTORE.md) ·
[ADMIN-USER-GUIDE.md](ADMIN-USER-GUIDE.md) · [TESTING-REPORT.md](TESTING-REPORT.md) ·
[CONTRIBUTING.md](CONTRIBUTING.md) · [CHANGELOG.md](CHANGELOG.md)

> Live Firebase/Stripe/Cloudinary behaviour is **NOT TESTED** from this
> workspace (no live credentials); unit tests cover pure logic only.
