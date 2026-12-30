# Contributing

1. Branch from the default branch; keep changes scoped and reviewable.
2. `npm ci`, copy `.env.example` to `.env.local` with your own dev values.
   Never commit `.env*` files or real keys (CI runs gitleaks).
3. Before pushing: `npx tsc --noEmit`, `npm run lint`, `npx jest --ci`,
   `npm run build` — the same gates as `.github/workflows/ci.yml`.
4. Money/stock logic must stay server-side (Admin SDK routes); add pure
   logic under `lib/` with Jest tests in `app/__tests__/`.
5. Changing `firestore.rules`? It only takes effect after
   `firebase deploy --only firestore:rules` by the project owner — say so
   in the PR. Do not weaken order/role protections.
6. Update `CHANGELOG.md` and the relevant doc in the same change.
