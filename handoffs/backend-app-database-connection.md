# Backend piece 1: one database connection for the whole app

Branch `backend/app-database-connection`. Status 23 December 2026: finished, with every finding of the independent review. Open: the native run on GitHub. Reports go to the Backend Vice Head. The shared rules are in `D:/Souqak-Setup/backend/BRIEF.md`. **The next job is at the end of this page.**

## How to use it
```ts
const db = await appDatabase(); // null without SOUQAK_DATABASE_URL: keep sample data
const { rows } = await db.query({ personId, businessId }, "SELECT id FROM souqak.products");
try { await db.query({ personId, businessId }, "UPDATE ...", values); }
catch (error) { if (isCommitUnknown(error)) return "check before you try again"; throw error; }
```
- A `null` identity sees public data only. `personId` must come from a session the server has checked.
- `db.transaction(identity, async query => { ... })` runs several statements together. `db.forAccount({ readOnly: true })` fits repositories that take `(account, work)`.
- Keep the shapes of `Query`, `Result`, `query()`, `transaction()` and `isCommitUnknown`: twelve builders use them.
- Later migrations identify the person with `souqak.request_user()`.
- The address: encrypted and with a checked certificate by default. A database on this computer needs `?sslmode=disable`. Any parameter that is not an ssl one is refused, and so is a bare `?ssl`, which the driver reads as "no encryption".

## How a transaction ends
| What happens | The caller gets | Connection |
|---|---|---|
| COMMIT is answered | The result | Cleaned and reused |
| COMMIT is refused by the server (`ERROR`) | That error: not saved | Cleaned and reused |
| COMMIT gets no answer in 6 seconds, or the connection breaks | `CommitUnknownError`, code `COMMIT_UNKNOWN`: may be saved or not | Destroyed, nothing more is sent |
| The same in a read-only request | `Database unavailable`: there was nothing to save | Destroyed |
| ROLLBACK or the clean-up gets no answer in 6 seconds | The saved result, or the original error | Destroyed |
| A statement failed and the work ignored it or did not wait for it | `Transaction failed`: not saved | Cleaned and reused |
| The work ended the transaction itself, for example behind a comment | `Transaction control is not allowed` | Cleaned and reused |
| No connection | `Database unavailable`. The log gets the error code only | None |

Everything before COMMIT has 15 seconds. PostgreSQL stops its own 5-second clock before it commits (`finish_xact_command` in its source), so for COMMIT our limit is the only one.

## Files
`lib/server/db.ts`, `lib/server/shopper-basket-reader.ts` (the moved reader is `createDatabaseShopperBasketReader`; the old one stays), `db/migrations/2026-12-24-01-app-connection.sql`, `tests/db.test.ts`, `tests/app-database.mjs`, `tests/app-database-native.mjs`, `tests/fixtures/app-database.mjs`. `pg` came from piece 3 by merging `d5b6565b`.

Line for `db/pilot/migrations.json`, added by the Vice Head, not here. SHA-256 with LF line ends:
`f220eb04eed49582fa3ee1000c5940b01f606354a0b31c984384ec78847811e3`

## Finding the person among 50,000 identities (PGlite)
| Version of `souqak.request_user()` | One call | A list of 60 own products |
|---|---|---|
| First: one `CASE` in the condition, reads all 50,002 rows | 15.8 ms | 2,066 ms |
| `UNION ALL` in SQL, two index lookups | 2.1 ms | 97 ms |
| Now: PL/pgSQL, one index lookup | 1.3 ms | 14 ms |

All versions give the same answer in nine cases: the app login with two people, with nobody, an empty and a missing name, and with a person who has an own login; an own login with and without the setting; and a login without a person.

## Checked
| Check | Result |
|---|---|
| Type check | Pass |
| `tests/db.test.ts` | 23 of 23 |
| `tests/app-database.mjs` on PGlite 0.3.14 | 10 of 10, counting the parent |
| The six older suites that load every migration | 43 of 43 |
| These files on top of `backend/base`: `account-store`, `product-management`, `app-database`, `products.test`, `db.test` | 87 of 87 |
| Each old fault put back, one at a time | All 17 caught |
| At `3c365555`, before the review findings: all 75 unit files, `npm run build` without `SOUQAK_DATABASE_URL`, and the real driver against a server that goes silent | Pass (460 of 461, one older test is skipped) |
| `tests/app-database-native.mjs` | NOT run in its present form, only its syntax. It needs PostgreSQL 17 on GitHub |

## Limits
- Do not start PostgreSQL on this PC. PGlite only. No browser. Leave 4 GB of memory free. Heavy commands go through `sh D:/Souqak-Setup/backend/slot.sh`.
- Do not edit `package.json`, the lock file or `db/pilot/migrations.json`. No pull request, merge or release. No subagents, workflows or new threads.
- `node_modules` holds packages installed with `--no-save`: PGlite, `@types/pg` and embedded PostgreSQL.

## `session_user` left in the SQL, and why
- `souqak.request_user()`: the one place that decides. Logins that have the rights of `sq_app` use the setting, all others use their own principal.
- `shopper_basket_availability` and the pilot's `read_synthetic_shopper_orders`: they take the person from `shopper_id()` and use `session_user` only to refuse privileged logins.
- The older migration files still show the old text. The new migration replaces those function bodies.

## Risks
- After an unknown result the change can still land a moment later. A write that must not happen twice needs its own key in the database, not only a careful screen.
- A personal database login that is taken from its person during a write can still finish that one write, because the gates ask once per statement. The migration header says what to do first: NOLOGIN, then end its sessions.
- The server is trusted to name the person. SQL built from user text could name someone else, so always pass values as parameters.
- Three gates never read the active business: basket stock, appearance draft and appearance publish. They check the business passed to them, as before.
- The stock gate has its own entitlement, so an inactive membership does not close it.
- A cancelled statement can run on the server for up to 5 seconds, then rolls back.
- PGlite switches logins with `SET SESSION AUTHORIZATION`. It cannot show real sign-in, parallel requests, time limits or cancellation.
- `keepAlive` is on, but no test shows how fast it notices a dead network.

## Next job: `backend/shared-connection`
In the words of the Backend Vice Head, 23 December 2026:

> New branch backend/shared-connection from the newest backend/base: move the server files in your list "still expect one login per person" to the one connection, so that appDatabase() serves dashboards, directories, stock, documents, baskets, selections, price check and order reading. Without this, piece 21 cannot connect a single dashboard.
> - Missing grants for the app login (dashboard, directory, documents) come in ONE migration, 2026-12-24-03-shared-connection.sql. Do not grant aftercare_private.cancel_order or request_return: they trust the store and buyer they are given.
> - Start with a short plan in your handoff: file, today's way, new way. Then the smallest group first, and push after each group. The old tests keep every assertion.
> - Leave lib/dashboard-server.ts, pages and routes as they are.
> - The old instruction to use a dedicated session_user is still in lib/server/basket-price-check.ts line 133 and lib/server/stock-reservation.ts line 59.

The list of server files that still expect one login per person:
- Must change: `document-service.ts` line 16 (`session_user::text = $1`).
- Take a pool or connection per account: `dashboard-service.ts`, `directories.ts`, `inventory.ts`, `document-metadata-read.ts`, `shopper-read-transaction.ts` with its users `basket-price-check.ts`, `checkout-review.ts`, `local-cart.ts`, `local-saved-items.ts` and `shopper-basket-selection.ts`, and `shopper-order-reader.ts` with `shopper-order-handlers.ts` and `local-shopper-orders-http.ts`.
- Take a transaction from outside: `shopper-basket.ts`, `stock-reservation.ts`, `document-repository.ts`.
- `team-repository.ts` uses its own owner pool. The app login cannot read `team_private`.
- Dashboard tables have no grant for the app login in any migration. `tests/fixtures/app-database.mjs` adds it for the tests only.

Not started: no branch, no plan, no code.
