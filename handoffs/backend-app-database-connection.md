# Backend piece 1: one database connection for the whole app

Branch `backend/app-database-connection`. Status 23 December 2026: built and checked on this PC. Open: the native run on GitHub and the independent review. Reports go to the Backend Vice Head.

## How to use it
```ts
const db = await appDatabase(); // null without SOUQAK_DATABASE_URL: keep sample data
const { rows } = await db.query({ personId, businessId }, "SELECT id FROM souqak.products");
try { await db.query({ personId, businessId }, "UPDATE ...", values); }
catch (error) { if (isCommitUnknown(error)) return "check before you try again"; throw error; }
```
- A `null` identity sees public data only. `personId` must come from a session the server has checked.
- `db.transaction(identity, async query => { ... })` runs several statements together. `db.forAccount({ readOnly: true })` fits repositories that take `(account, work)`.
- Keep the shapes of `Query`, `Result` and `query()`: pieces 2 and 4 use them. They hold older copies (`8d603045` and `53737e39`) and need `3c365555`.
- Later migrations identify the person with `souqak.request_user()`.

## How a transaction ends
| What happens | The caller gets | Connection |
|---|---|---|
| COMMIT is answered | The result | Cleaned and reused |
| COMMIT is refused by the server (`ERROR`) | That error: not saved | Cleaned and reused |
| COMMIT gets no answer in 6 seconds, or the connection breaks | `CommitUnknownError`, code `COMMIT_UNKNOWN`: may be saved or not | Destroyed, nothing more is sent |
| The same in a read-only request | `Database unavailable`: there was nothing to save | Destroyed |
| ROLLBACK or the clean-up gets no answer in 6 seconds | The saved result, or the original error | Destroyed |

Everything before COMMIT has 15 seconds. PostgreSQL stops its own 5-second clock before it commits (`finish_xact_command` in its source), so for COMMIT our limit is the only one.

## Files
`lib/server/db.ts`, `lib/server/shopper-basket-reader.ts` (the moved reader is `createDatabaseShopperBasketReader`; the old one stays), `db/migrations/2026-12-22-app-connection.sql`, `tests/db.test.ts`, `tests/app-database.mjs`, `tests/app-database-native.mjs`, `tests/fixtures/app-database.mjs`. `pg` came from piece 3 by merging `d5b6565b`.

Line for `db/pilot/migrations.json`, added by the Vice Head, not here. SHA-256 with LF line ends:
`b94d1e1d738bda1d14bad5c39ae6dcc41b3dcfba137df4df7cc4ef451e778d28`

## Checked
| Check | Result |
|---|---|
| Type check | Pass |
| `npm run build` without `SOUQAK_DATABASE_URL` | Pass. `pg` is not in the browser files |
| All unit tests, 75 files | 460 of 461 pass. One older test is skipped without `SOUQAK_WEB060_LOOPBACK` |
| `tests/db.test.ts` | 17 of 17 |
| `tests/app-database.mjs` on PGlite 0.3.14 | 8 of 8, counting the parent |
| The six older suites that load every migration: `basket-price-inventory`, `checkout-review`, `inventory`, `shopper-basket`, `stock-reservation`, `web-049-signed-in-selection` | 43 of 43 |
| `db.ts` broken on purpose in 14 ways, against the unit tests | All 14 caught |
| `db.ts` and the migration broken in 13 ways, against the PGlite test | 12 caught. The last is a second check inside `inventory.adjust_stock`; `inventory.authorized` refuses before and after it, so nobody gets in |
| The real `pg` driver against a stand-in server that goes silent (a throwaway script, not in the repository) | 10 silent COMMITs at once: all unknown after 6.0 s, nothing sent after them, all connections closed, the next 10 requests work |
| `tests/app-database-native.mjs` | NOT run in its present form. Before the split 7 of 9 passed on PostgreSQL 17.12; the gate case failed on a mistake in the test, since corrected and passing on PGlite |

## Still to do
1. Have piece 3's GitHub job run the native file.
2. Answer the findings of the independent review.

## Limits
- Do not start PostgreSQL on this PC: it serves the demo. PGlite only. No browser. Keep 4 GB of memory free, at most two test files at once.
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
- After an unknown result the change can still land a moment later. A write that must not happen twice needs its own key in the database, not only a careful screen.
- The server is trusted to name the person. SQL built from user text could name someone else, so always pass values as parameters.
- Three gates never read the active business: basket stock, appearance draft and appearance publish. They check the business passed to them, as before.
- The stock gate has its own entitlement, so an inactive membership does not close it.
- A cancelled statement can run on the server for up to 5 seconds, then rolls back.
- PGlite switches logins with `SET SESSION AUTHORIZATION`. It cannot show real sign-in, parallel requests, time limits or cancellation.
- `keepAlive` is on, but no test shows how fast it notices a dead network.
