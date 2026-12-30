# Deployment guide

## Prerequisites
Node 20+, a Firebase project (Firestore + Auth), Stripe and Cloudinary
accounts if those features are used. Copy `.env.example` to the host's
environment settings — never commit real values.

## Environment variables (from code)
Public (browser-visible): `NEXT_PUBLIC_FIREBASE_API_KEY`,
`NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`,
`NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`,
`NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`,
`NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID`, `NEXT_PUBLIC_APP_URL`,
`NEXT_PUBLIC_BASE_URL`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`,
`NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`, `NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET`,
`NEXT_PUBLIC_CLOUDINARY_API_KEY`, `GOOGLE_SITE_VERIFICATION`.

Server-only secrets: `FIREBASE_ADMIN_CLIENT_EMAIL`,
`FIREBASE_ADMIN_PRIVATE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
`STRIPE_PRICE_BASIC|PRO|ENTERPRISE`, `CLOUDINARY_API_KEY`,
`CLOUDINARY_API_SECRET`, `POS_SYNC_TOKEN` (≥16 chars; unset disables POS sync).

## Steps
1. `npm ci && npm run build`, then `npm start` (or deploy to Vercel/other
   Next.js host; `firebase-admin`/`stripe` are server-external packages).
2. Deploy Firestore rules: `firebase deploy --only firestore:rules`.
   **Until this runs, rule changes in the repo are not live.**
3. Point the Stripe webhook at `https://<domain>/api/webhook` and set
   `STRIPE_WEBHOOK_SECRET` from that endpoint.
4. Set `POS_SYNC_TOKEN` on the server and the same value in the POS.
5. Smoke test: homepage, product page, guest COD order, admin login,
   `GET /api/database/test` as admin, one POS sync delta + duplicate retry.

CI (`.github/workflows/ci.yml`) runs install/tsc/lint/jest/build/audit/
gitleaks on push and PR once the workflow file is pushed. Live deployment
is **NOT TESTED** from this workspace.
