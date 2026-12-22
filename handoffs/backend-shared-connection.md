# Backend: the older server files on the one database connection

Branch `backend/shared-connection`, from `backend/base` `88a5486c` with `backend/app-database-connection` `2b3f29d0` merged in. Status 23 December 2026: plan written, code not started. Reports go to the Backend Vice Head. The shared rules are in `D:/Souqak-Setup/backend/BRIEF.md`.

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
