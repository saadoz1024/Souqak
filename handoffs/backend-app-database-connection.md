# Backend piece 1: one database connection for the whole app

Branch `backend/app-database-connection`. Status 23 December 2026: built, embedded tests pass, not finished. Reports go to the Backend Vice Head.

## How to use it
```ts
const db = await appDatabase(); // null without SOUQAK_DATABASE_URL: keep sample data
const { rows } = await db.query({ personId, businessId }, "SELECT id FROM souqak.products");
const saved = await db.transaction({ personId }, async query => { await query(sql, values); return true; });
```
- A `null` identity sees public data only. `personId` must come from a session the server has checked.
- `db.forAccount({ readOnly: true })` fits repositories that take `(account, work)`.
- Keep the shapes of `Query`, `Result` and `query()`: pieces 2 and 4 use them.
- Later migrations identify the person with `souqak.request_user()`.

## Files
`lib/server/db.ts`, `lib/server/shopper-basket-reader.ts` (the moved reader is `createDatabaseShopperBasketReader`; the old one stays), `db/migrations/2026-12-22-app-connection.sql`, `tests/db.test.ts`, `tests/app-database.mjs`, `tests/app-database-native.mjs`, `tests/fixtures/app-database.mjs`. `pg` came from piece 3 by merging `d5b6565b`.

Line for `db/pilot/migrations.json`, added by the Vice Head, not here. SHA-256 with LF line ends:
`b94d1e1d738bda1d14bad5c39ae6dcc41b3dcfba137df4df7cc4ef451e778d28`

## Checked
| Check | Result |
|---|---|
| Type check | Pass |
| `tests/db.test.ts` | 11 of 11 |
| `tests/app-database.mjs` on PGlite 0.3.14 | 8 of 8, counting the parent |
| `tests/app-database-native.mjs`, before the split | 7 of 9 on PostgreSQL 17.12. The gate case failed on a mistake in the test (a probe not limited to shop A) and took the parent with it. That case now passes on PGlite |
| `tests/app-database-native.mjs`, as it is now | NOT run. It fails without `SOUQAK_PG_BIN`, as intended |

## Still to do
1. Run the existing PGlite suites against the new migration, at most two files at a time: `inventory`, `stock-reservation`, `shopper-basket`, `basket-price-inventory`, `checkout-review`, `merchant-handover`, `web-049-signed-in-selection` (check first that each uses PGlite).
2. Run the unit tests and `npm run build` without `SOUQAK_DATABASE_URL`.
3. Break the code on purpose (session-wide settings and no `DISCARD ALL`) and see the tests fail, then restore it.
4. Have piece 3's GitHub job run the native file.
5. Send the final report, under 200 words.

## Limits
- Do not start PostgreSQL on this PC: it serves the demo. PGlite only. No browser. Keep 4 GB of memory free.
- Do not edit `package.json`, the lock file or `db/pilot/migrations.json`. No pull request, merge or release.
- `node_modules` holds packages installed with `--no-save`: PGlite, `@types/pg` and embedded PostgreSQL.

## `session_user` left in the SQL, and why
- `souqak.request_user()`: the one place that decides. Members of `sq_app` use the setting, all other logins use their own principal.
- `shopper_basket_availability` and the pilot's `read_synthetic_shopper_orders`: they take the person from `shopper_id()` and use `session_user` only to refuse privileged logins.
- The older migration files still show the old text. The new migration replaces those function bodies.

## Server files that still expect one login per person
- Must change: `document-service.ts` line 16 (`session_user::text = $1`).
- Take a pool or connection per account: `dashboard-service.ts`, `directories.ts`, `inventory.ts`, `document-metadata-read.ts`, `shopper-read-transaction.ts` with its users `basket-price-check.ts`, `checkout-review.ts`, `local-cart.ts`, `local-saved-items.ts` and `shopper-basket-selection.ts`, and `shopper-order-reader.ts` with `shopper-order-handlers.ts` and `local-shopper-orders-http.ts`.
- Take a transaction from outside: `shopper-basket.ts`, `stock-reservation.ts`, `document-repository.ts`.
- `team-repository.ts` uses its own owner pool. The app login cannot read `team_private`.
- Dashboard tables have no grant for the app login in any migration. The test fixture adds it.

## Risks
- The server is trusted to name the person. SQL built from user text could name someone else, so always pass values as parameters.
- Three gates never read the active business: basket stock, appearance draft and appearance publish. They check the business passed to them, as before.
- The stock gate has its own entitlement, so an inactive membership does not close it.
- A cancelled statement can run on the server for up to 5 seconds, then rolls back.
- PGlite switches logins with `SET SESSION AUTHORIZATION`. It cannot show real sign-in, parallel requests, time limits or cancellation.
