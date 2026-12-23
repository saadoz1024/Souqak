# Backend piece 4: create, edit, unpublish and archive a product

- Status: everything on the list is built. See "Tests" for what has run on the last commit
- Owner session: backend builder for piece 4. Reports go to the Backend Vice Head
- Branch: `backend/product-editing`, contains `backend/base` at `e8e8509b`. `f7a6a4b7` holds the supplier part alone
- Running version: none, not released
- Updated: 23 December 2026

## Goal
A store's team member with the right permission can create a draft, edit, publish, unpublish, archive and delete it. Checked on the server and in the database. Functions VEN-017, 018, 020, 049, 050, 060, 061. Screens V054, V055, V057 to V060. The other backend builders copy this piece, so it must be a good example.

## Done: the permission list
Branch `backend/permission-list`. `bcd43173`, and `a00ed522` with Souqak staff, are joined into `backend/base`.
- `db/migrations/2026-12-24-02-permissions.sql`: the table `souqak.permissions` with the kinds business, shopper and staff, the table `souqak.staff`, one trigger that refuses unknown names or names of the wrong kind, `souqak.shopper_allowed` and `souqak.staff_allowed`.
- `lib/membership.ts`: `privateActions`, `shopperActions`, `staffActions` (empty), `shopperPermits`, `staffPermits`.
- `tests/permissions.mjs`: compares everybody's access before and after all migrations, and the server's lists with the table.
- `vendor.team.invite` is on the server only, because a membership could not hold it before. The test names it as the one exception.

## Files and tables of the product part
`lib/server/products.ts`, the two route files under `app/api/vendor/products/[store]`, `db/migrations/2026-12-24-10-product-management.sql`, `tests/products.test.ts`, `tests/product-management.mjs`. Tables: `souqak.products` (new columns `currency`, `archived_at`) and `souqak.product_history` (new).

## Next step
The Vice Head fixed this order. Push after each step and send the commit: every step is joined on its own. The product migration has not been applied anywhere, so it may be edited.

### Step 1: done, the vendor's product list (screen V056)
At `0c3f88d4`: type check, 7 unit tests, and the database suites products, sign-in and permissions (35), applications, files, inventory and app database (48), baskets, checkout, stock and catalogue (34) pass. 11 rules of the list were broken on purpose and the tests noticed all 11. With 2,000 products in one store a page takes about 20 ms and a search about 50 ms, in the embedded database.
Joined into `backend/base` at `c90d49fe`. The next section was sent to the Frontend Vice Head.

### The list: call and fields
`listProducts(actor, input)` in `lib/server/products.ts`. `actor` is the `Member` from `who.member(headers, store)`. `GET /api/vendor/products/<store>` answers the same as `{ result }`. Permission `vendor.catalog.read`.

| Input, all optional | Values |
|---|---|
| `search` | Part of the name in Arabic or English, up to 200 characters. Case, marks, spelling variants and Arabic digits do not matter |
| `category` | One of the answered `categories` |
| `status` | `published`, `draft` or `archived`. Without it everything except archived |
| `stock` | `in` or `out`. The screen's choice "Out of stock" is `stock=out`, its box "In stock only" is `stock=in` |
| `page`, `size` | From 1, and 1 to 100. Without them 1 and 10 |

An empty field counts as not chosen. A wrong one gives `{ error: "invalid", fields }` with 400.

Answer: `{ items, total, page, size, counts, categories }`
- `items`: `id`, `number`, `slug`, `status`, `nameAr`, `nameEn`, `category`, `priceMinor`, `originalPriceMinor`, `currency`, `revision`, `stock`. The descriptions come from `readProduct`.
- `total`: how many match. `counts`: `all`, `published`, `draft`, `archived`, `outOfStock` for the whole store, whatever was searched for. `all` leaves out archived ones.
- `stock` is null when nobody entered a number, and in every row when the person may not see stock. `counts.outOfStock` is null only in the second case, so the page can hide the column. The filter `stock` then answers `denied`.
- `number` is the short number of the drawer in V054, "#100001".
- Publish, hide and delete of several products: one `changeProduct` per product, with the `revision` of its row.

Why it is built this way:
- Newest product first, by `number`, not by last change: with the latter a product jumps to page 1 when somebody uses its switch.
- Stock needs the right `inventory.read`, as on the stock screen. Showing it with `vendor.catalog.read` alone would widen access. Piece 14 gives this right to a new owner. Staff added later have no way to receive it yet.
- Piece 10 replaces only the view `souqak.product_stock` (`product_id`, `on_hand`) when stock is counted per option.
- `souqak.plain_text(value text)` is the function piece 10 planned under the same name, here in `plpgsql`. Piece 10 must drop its own `CREATE FUNCTION`.

### Products of a supplier (done)
- `souqak.stores.kind`; it cannot change while a product is published. `souqak.stores.label` is the store's name for people. An approved application fills both, and a store's first product takes over the name.
- `souqak.open_shops(id)`: active stores of kind vendor, the only place with that condition. Everything for shoppers and guests joins it.
- `souqak.catalog_allowed(store, step)`: picks `vendor.catalog.*` or `supplier.catalog.*` by the kind. `may_change_products(store, step)` also locks. `may_change_catalog(store, permission)` stays for the other pieces, with the full name of their permission.
- `souqak.publish_product` locks the store first, because a member may call it directly.
- Join only together with piece 7's supplier pictures, otherwise a published supplier picture is public.
- Product options, messages and store settings read `souqak.stores` for shoppers and must join `open_shops`. Product options also needs `catalog_allowed`.
- Pictures and stock of suppliers for traders (V031) belong to piece 6. Decided by the Backend Vice Head.

### The routes: what changed for Frontend
- Create: `POST { key, product }`. `key` is a UUID that the page makes once for its form. The same key with the same words answers the stored product, anything else answers `used` (409). After `unconfirmed` send the same key again.
- One product: `{ product, history, historyTotal }`. `history` has the newest 100 lines. `changes` uses the names of the product, such as `{ priceMinor: { from, to } }`. `actor` is null when Souqak decided.
- New field code `line_break`. A missing `action`, `product` or `key` answers `required`.
- New status `waiting`, new field `refusal`, new number `counts.waiting`, new conflict `waiting`.
- In the database: `create_product(key, fields)`, `change_product(id, revision, step, fields)`, `read_product(id)`. The store comes from the request. No function sets it.

### Souqak's approval before publishing (done, starts switched off)
- Vendor side and the switch's table: `2026-12-24-10-product-management.sql`. Staff side: `2026-12-24-11-listing-review.sql`. Rights: `staff.listing.review`, `staff.listing.manage`.
- While it is on: publish makes a product `waiting`. New words for a published product make it wait again, a new price does not. Editing a waiting product needs the publish right. Unpublish takes it back.
- A trigger refuses every other way into the shop, also for the database owner.
- `waiting_listings(after_id, most)` answers `{ outcome, isOn, products }`: each has all fields of the product, `storeId`, `sentAt`, `own`. After a product that was deleted the list starts again, so staff screens should skip ids they have already.
- `decide_listing(id, revision, approve, reason)` answers `ok` with `product`, `denied`, `missing`, `own`, `stale` with `revision`, or `closed`. A refusal without a reason raises error 23514. The staff route must check it first.
- `set_listing_review(is_on)` answers `ok` with `isOn`, or `denied`.
- `review_again(product_id)`, only for functions of the migration owner: whoever changes the pictures or options of a published product calls it.
- Turned off again, a waiting product keeps waiting until its vendor publishes it or staff decide.
- Store settings counts new products by the history action `publish`. With the approval on the action is `approve`, so it must look at both.

### Tests that ran on the last commit
- Type check, all embedded database tests (253) and the unit tests (515, one old test skipped). `tests/test-people.mjs` ran again after its expected counts got `waiting`.
- 31 broken versions of the rules: nine for supplier products, 20 for the double click, history and approval, two for the store lock. The tests noticed all.

### Tests that are still missing
- The catalogue through `readPublicSnapshot`. The tests read the same view by SQL.

## Permissions of this piece
| Permission | Allows |
|---|---|
| `vendor.catalog.write` (new) | create, edit |
| `vendor.catalog.publish` | publish, unpublish, and needed as well to edit a published product |
| `vendor.catalog.archive` (new) | archive, delete a draft nobody bought |

- Nobody receives the new ones. Store owners must be given both, then the staff they choose. An owner can pass on only what they hold, so the first grant comes from the operator.
- A grant is needed in two places: `souqak.memberships` (database check) and the team record in `team_private.state` (server check). Nothing copies one to the other today.
- Put the new code live before granting. The old `lib/membership.ts` refuses everyone in a list that contains a name it does not know.

## Decisions, and options rejected
- The version is the existing `products.revision`, which a trigger already raises on every change. No second counter.
- Fields that belong to later pieces are refused with `not_supported`, not dropped in silence.
- A database login per person was rejected. Piece 1 has one app login and names the person for each statement.
- The limits of 200 characters for a name and 5000 for a description are the builder's choice.

## Approvals given
None. Nobody has approved a grant, a database change on test, or a release.

## Waiting on
- Vice Head: the checksums in `db/pilot/migrations.json` after each step that changes a migration. Until then the pilot list check fails.
- Vice Head: `docs/CODE-APPROVAL.md` says every action has its own permission. Here three permissions cover six actions, so whoever may archive may also delete an unsold draft. Split them or accept it?
- Head: the function board (VEN-061) still asks whether the design's delete button means archive or deletion. The brief allows deleting a draft nobody bought, and that is what is built.

## Limits
- PGlite only on this PC, which serves the demo. No browser. At most two test files at a time. Keep 4 GB of memory free. Heavy commands go through the shared queue script.
- Do not edit `package.json`, the lock file, `lib/server/db.ts`, `lib/server/request.ts` or `db/pilot/migrations.json`.
- No pull request, merge to `backend/base` or main, or release. At most two helpers at once, only Sonnet. No workflows or new threads.

## Not tested or not certain
- Done meanwhile: broken versions of the permission rules. The tests noticed all 36.
- Two saves at the very same moment. The embedded database has one connection. This needs a case that runs on GitHub's PostgreSQL, and those checks run only for a pull request to main.
- All native PostgreSQL suites, and everything in a browser.
- The routes in a running app. A test signs in and creates a product through the handler, nobody has opened the address itself.
- The production build since the merges of 23 December.
- The list with a real PostgreSQL server.
- A new product on the storefront. It has no picture, and `uncategorized` is not in `lib/labels.ts`.

## To report
- A store from before the applications has no name (`souqak.stores.label` is null), so its first product shows shoppers the store id.
- Category, brand and pictures are refused. Until piece 10 a new product carries `uncategorized` and `unbranded`.
- V059 also has size, weight, shipping cost and search engine fields. No later piece lists them, so someone must own them. SKU appears only per option (V061), which is piece 10.
- The screens have one name and one description box. This needs both languages.
- Text with a line break is refused, because `lib/catalog.ts` hides such a product from shoppers.
- Stock can be set only after publishing: the existing stock code refuses drafts.
- The vendor page for V056 still reads `dashboard.activity`, not the stored products. It must call `listProducts`.
- V054 and V056 show an SKU and a picture for every product. Nobody stores an SKU for a product without options, and pictures wait for pieces 7 and 10.
- `lib/labels.ts` has no name for the category `uncategorized`.
- The history names people by account id. A screen needs the people piece for the name.
