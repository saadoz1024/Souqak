# Backend: the older server files on the one database connection

Branch `backend/shared-connection`, from `backend/base` `88a5486c` with `backend/app-database-connection` `2b3f29d0` merged in. Status 23 December 2026, 01:30: only this plan is done. No code, no migration, and no test or type check has run on this branch, not even on the merge. Stopped at the request of the Head. Reports go to the Backend Vice Head. The shared rules are in `D:/Souqak-Setup/backend/BRIEF.md`.

## Goal
`appDatabase()` serves dashboards, directories, stock, documents, baskets, selections, price check and order reading. Until now these files expect one database login per person.

## Plan
Each function keeps its name and place of its parameter. Where it took a login per person it now also takes the app's database. The older tests and local launchers keep handing in logins, so none of their files change.

| File | Today | New |
|---|---|---|
| `shopper-read-transaction.ts` | A pool for each shopper | Also the app's database, through `forAccount`. This one change serves the next six |
| `shopper-basket-reader.ts` | Two readers, one for each way | One reader for both |
| `shopper-basket-selection.ts`, `checkout-review.ts`, `local-saved-items.ts`, `local-cart.ts`, `basket-price-check.ts` | Pass the pool on | Pass either on |
| `shopper-order-reader.ts`, with `shopper-order-handlers.ts` and `local-shopper-orders-http.ts` | A pool for each shopper and tenant | Also the app's database, read-only |
| `stock-reservation.ts` | Takes a transaction. An unknown COMMIT looks like a failure | `db.forAccount()` fits. An unknown COMMIT stays visible to `isCommitUnknown` |
| `dashboard-service.ts`, `directories.ts` | Own BEGIN, setting and ROLLBACK on a login of the person | One shared helper, `account-scope.ts`, for both ways |
| `inventory.ts` | The same, with COMMIT | The same helper. An unknown COMMIT stays visible |
| `document-service.ts`, `document-metadata-read.ts` | The same, and the login's name must be the account | The same helper. On the app's login the database must name the person |
| `team-repository.ts` | An owner pool reads the whole team | A second reader on the app's database: only the person's own place in the team |

## Migration `2026-12-24-shared-connection.sql`
- `sq_member` may read the dashboard, ask the directory and read document details. The row rules and gates that exist decide what a person sees.
- One new function gives a person their own place in a store's team, with the version that the stock and document gates compare.
- No right on `aftercare_private.cancel_order` and `request_return`: they trust the store and buyer they are given.

## Order of work
1. Shopper files, orders and reservations. 2. Migration, team reader, dashboards and directories. 3. Stock and documents.

Push after each group.

## Next step
Start with group 1: `shopper-read-transaction.ts`. If the source is not a function, return `source.forAccount({ readOnly: true })`.

## Found while reading, not tested
- Helper `account-scope.ts`: `db.transaction({ personId, businessId }, work, { readOnly })` on the app's database. On a login per person: BEGIN, setting, work, last word, release. The last word is ROLLBACK for dashboards and directories, COMMIT for stock and documents: the old unit tests assert exactly this order. A failed last word discards the connection.
- `document-service.ts`: keep `session_user::text = $1` for a login per person, use `souqak.shopper_id() = $1` on the app's login. Older tests load no basket migration, so one text cannot serve both.
- `dashboard-repository.ts`: let `query` return general rows, so that the `query` of `who.member()` fits `readDashboard` directly.
- Rights go to `sq_member`, because `sq_app` does not exist when migrations run. Dashboard: USAGE, `dashboard.reader`, SELECT on `dashboard.activity`. Directory: USAGE, `directory.snapshot`. Documents: USAGE, SELECT (id) on `bound_ids`, and on `metadata` only document_id, merchant_id, order_id, request_id, media_type, bytes, expires_at, retain_until.
- Then remove the three dashboard grants from `tests/fixtures/app-database.mjs`: they would hide a missing right.
- Team reader: call `readTeam(merchantId, accountId)`, return only the person's own row from `team_private.state`, and drop permission names that `privateActions` does not know, as `who.member()` does. `who.member()` on `backend/sign-in` gives no `membershipVersion`.
- `souqak.read_synthetic_shopper_orders` is a sample in `db/pilot`. `tests/shopper-order-native.mjs` asserts that `sq_shopper` may not run it, so give that right in the new test only.
- In `inventory.ts` and `stock-reservation.ts` the final `catch` must pass on an error for which `isCommitUnknown` is true.
- `backend/native-suites-on-github` edits the older native tests. Leave those files alone.
- Measure a dashboard with some thousand rows: its row rule calls an SQL function for every row.

## Tests to write and run
- New `tests/shared-connection.mjs` on PGlite: each service for the right person, another store, a missing permission, a withdrawn right, a double click, an edit conflict, nothing left after a failure, and no right on `cancel_order` and `request_return`.
- Unit tests for the unknown COMMIT in stock and reservations.
- Then everything: `sh D:/Souqak-Setup/backend/check.sh <worktree> <log folder>`. Its `migrations` part should fail until the Vice Head updates `db/pilot/migrations.json`: the list still holds the old digest of `2026-12-22-app-connection.sql`. The new one is in `handoffs/backend-app-database-connection.md`.
