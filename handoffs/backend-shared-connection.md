# Basket contract (for Frontend)

**Status: WORKS, 23 December. All four functions exist, tested on the embedded database only** (`tests/shared-connection.mjs`). No web address yet: Frontend writes it. No migration.

In `lib/server/shopper-basket.ts`. `person` is `await (await app())?.who.person(request.headers)`; never the old sign-in.

```ts
readBasket(person)                               // Result<Basket>
changeBasket(person, revision, change)           // Result<Basket>: the whole new basket
clearBasket(person, revision)                    // Result<Basket>: every quantity goes, saved items stay saved
basketListings(person, slugs /* 1 to 100 */)     // Result<{ listings: Listing[] }>, only for merge
```

A route: `stop(request, origin, methods)`, `who.person` (nobody: `refuse(401, "signed_out")`), `readJson`, then `send(await fn(...))`, last `catch (error) { return failed(error) }`. The route checks the names of its own body fields.

`revision` is the string last read, `"0"` for a basket never written. `change` is exactly one of:

```ts
{ type: "quantity", slug, quantity /* 1 to 99, or null to take it out */, selection? }
{ type: "save", slug, saved /* boolean */, selection? }
{ type: "merge", id /* new UUID v4 per device basket, same one on retry */,
  items: [{ slug, quantity /* or null */, saved, selection /* required */ }] }  // 1 to 100
```

`selection` is `{ productId, merchantId }`. Leave it out for `quantity` and `save`: the server takes the one already in the basket, else what is on sale under the slug now. For `merge`: after sign-in call `basketListings`, show the person what will be added, then send with those selections. A quantity already in the basket wins, nothing is summed.

```ts
Basket = { revision: string, currency: "SAR", items: Item[] /* by slug */,
  count: number /* pieces that are for sale */, itemsMinor: number, savingsMinor: number }
Item = { slug, productId, merchantId, quantity: number | null, saved: boolean,
  nameAr: string | null, nameEn: string | null, storeName: string | null, image: string | null,
  priceMinor: number | null, originalPriceMinor: number | null,
  availability: null /* no quantity */ | "sufficient" | "insufficient" | "out-of-stock" | "unknown" | "unavailable" }
Listing = { slug, productId, merchantId, nameAr, nameEn, storeName, image, priceMinor, originalPriceMinor }
```

An item that is no longer for sale has `null` names, image and prices and can only be removed (`quantity: null`, `saved: false`). Money is halalas. Delivery, discount, tax and the final total come from checkout (`souqak.review_checkout`), not from here. `availability` counts stock held for unpaid orders, as checkout does. It can still change before the order is placed. A size or colour comes later (piece 10) as a new field of the item.

| Answer | Status | When |
|---|---|---|
| `{ error: "invalid", fields }` | 400 | `fields` keys: `revision`, `change`, `slug`, `quantity`, `saved`, `selection`, `id`, `items`, `slugs`. Values: `required`, `invalid` |
| `{ error: "signed_out" }` | 401 | From the route: nobody is signed in |
| `{ error: "denied" }` | 403 | No right to a basket, or a foreign origin |
| `{ error: "stale", revision }` | 409 | The basket changed elsewhere. Read it again. Also a double click |
| `{ error: "not_for_sale", field: slug }` | 409 | Cannot be added or raised. `basketListings` leaves such a slug out instead |
| `{ error: "conflict", field: slug }` | 409 | The basket holds an older product under this slug. Take it out first |
| `{ error: "used" }` | 409 | This merge was already done |
| `{ error: "unconfirmed" }` | 503 | Saved or not, nobody knows. Read the basket before trying again, never show it as saved |
| `{ error: "unavailable" }` | 503 | Could not be done, nothing saved |

---

# Backend: the older server files on the one database connection

Branch `backend/shared-connection`, `backend/base` `ff63e4d7` merged in. Status 23 December: groups 1, 2 and 3 are complete. The Vice Head started groups 2 and 3. Reports go to them. Shared rules: `D:/Souqak-Setup/backend/BRIEF.md`.

## Done: basket
- `lib/server/shopper-basket.ts`: the four functions of the contract above, on the same rules as the older `createShopperBasket`.
- The reader and the read transaction needed no change: `createDatabaseShopperBasketReader` was already there, and `tests/fixtures/order-draft-reader-v1.ts` relies on the older type.
- Permission `shopper.basket.own` is checked with `shopperPermits`. The database's side is the row rules on `souqak.shopper_id()`.
- Room for piece 10: an item is keyed by slug today. A chosen option is a new column and field there.
- `souqak.review_checkout` and `souqak.place_order` are the checkout. `basket-price-check.ts` and `checkout-review.ts` were not moved: nothing in the app calls them.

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

## Migration `2026-12-24-03-shared-connection.sql`
- `sq_member` may read the dashboard, ask the directory and read document details. The row rules and gates that exist decide what a person sees.
- One new function gives a person their own place in a store's team, with the version that the stock and document gates compare.
- No right on `aftercare_private.cancel_order` and `request_return`: they trust the store and buyer they are given.

## Order of work
1. Shopper files, orders and reservations. 2. Migration, team reader, dashboards and directories. 3. Stock and documents.

Push after each group.

## Group 1: the other shopper files were not moved
No page or route of the real app reaches them (searched `app`, `lib`, `tools`), so nothing was changed:

| File | Who uses it | What does its work in the app now |
|---|---|---|
| `shopper-basket-selection.ts` | Tests only | `basketListings` and `changeBasket` |
| `local-saved-items.ts`, `local-saved-items-mount.ts` | Tests only | `readBasket`: items with `saved` |
| `local-cart.ts` | `app/(shop)/local-cart` and `api/local-cart`, closed unless a local test host binds them | `readBasket` and `souqak.review_checkout` |
| `shopper-order-reader.ts`, `shopper-order-handlers.ts`, `local-shopper-orders-http.ts` | A local test host, on sample data | `lib/server/orders.ts` (piece 5) |
| `stock-reservation.ts` | Tests only | The order's own stock hold (pieces 4 and 5) |

`shopper-read-transaction.ts` needed no change either. If `stock-reservation.ts` gets a caller on the app's database, its last `catch` must first pass on an `isCommitUnknown` error.

## Group 2: team place, dashboards, directories
- `lib/server/account-scope.ts`: one transaction of a person for a business, on the app's database or on their own login (same statements and order as before).
- `createDashboardService` and `createDirectoryService` take either as `connect`. `createOwnTeamReader(db)` in `team-repository.ts` is their `readTeam`: only the person's own place (`souqak.my_team_place`).
- Migration `2026-12-24-03-shared-connection.sql`: the rights for dashboard, directory and document details, and that function. `db/pilot/migrations.json` needs its digest (Vice Head's file); `test-db.mjs migrations` fails until then.
- No page or route of the app calls these services yet, and they still ask the older session and selection (`actor.resolveSelection`).
- Measured: a dashboard with 3,000 rows in about 0.3 s on the embedded database. No change to the row rule.
- Not run: the older `dashboard-*.mjs` and `directories*.mjs` suites need a native PostgreSQL.

## Group 3: stock and documents
- `createInventory` and `createDocumentService` take the app's database as `connect`, or a login per person as before. `createOwnTeamReader(db)` is their `readTeam`.
- A stock count whose COMMIT gets no answer now leaves `createInventory` as `isCommitUnknown`, not "unavailable". A login per person behaves as before. `merchant-inventory.ts` (the local HTTP wrapper) was not changed.
- `document-service.ts` compares `souqak.shopper_id()` on the app's database and `session_user` on a login. `createPostgresDocumentMetadataRead` takes the database too.
- `stock-reservation.ts` was left alone: no caller.
- No page or route of the app calls these services yet.

## Next step
All three groups are done. Wait for the Backend Vice Head.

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
- Then everything: `sh D:/Souqak-Setup/backend/check.sh <worktree> <log folder>`.
