# Backend piece 4: create, edit, unpublish and archive a product

- Status: paused on 23 December 2026, because only a few sessions may work at once. The permission list is finished. Step 1, the vendor's list, is written, but its database tests and the type check HAVE NOT RUN. Do not join it into `backend/base` before they pass. Steps 2 to 6 are open
- Owner session: backend builder for piece 4. Reports go to the Backend Vice Head
- Branch: `backend/product-editing`. It contains `backend/base` at `88a5486c`. The last commit whose database tests passed is `1734db3e`
- Running version: none, not released
- Updated: 23 December 2026

## Goal
A store's team member with the right permission can create a draft, edit, publish, unpublish, archive and delete it. Checked on the server and in the database. Functions VEN-017, 018, 020, 049, 050, 060, 061. Screens V054, V055, V057 to V060. The other backend builders copy this piece, so it must be a good example.

## Done: the permission list
Branch `backend/permission-list`. `bcd43173`, and `a00ed522` with Souqak staff, are joined into `backend/base`.
- `db/migrations/2026-12-23-permissions.sql`: the table `souqak.permissions` with the kinds business, shopper and staff, the table `souqak.staff`, one trigger that refuses unknown names or names of the wrong kind, `souqak.shopper_allowed` and `souqak.staff_allowed`.
- `lib/membership.ts`: `privateActions`, `shopperActions`, `staffActions` (empty), `shopperPermits`, `staffPermits`.
- `tests/permissions.mjs`: compares everybody's access before and after all migrations, and the server's lists with the table.
- `vendor.team.invite` is on the server only, because a membership could not hold it before. The test names it as the one exception.

## Files and tables of the product part
`lib/server/products.ts`, the two route files under `app/api/vendor/products/[store]`, `db/migrations/2026-12-23-product-management.sql`, `tests/products.test.ts`, `tests/product-management.mjs`. Tables: `souqak.products` (new columns `currency`, `archived_at`) and `souqak.product_history` (new).

## Next step
The Vice Head fixed this order. Push after each step and send the commit: every step is joined on its own. The product migration has not been applied anywhere, so it may be edited.

### Step 1, first: finish the vendor's product list (screen V056)
The first real page of the app waits for it. Server, route, SQL and tests are written. Only the 7 unit tests in `tests/products.test.ts` have run, and they pass.
1. Run `node --test tests/product-management.mjs` (the five new cases start at "the list pages, filters and counts") and the type check, both through the queue. Correct what they show.
2. Break each rule once on purpose and see a test fail: the store in `WHERE p.merchant_id = store`, the read permission on the server and in the database, `sees_stock`, the order, the limit of 100, archived products left out, the counts of the whole store, the folding of the search text.
3. Measure the list with about 2,000 products in one store, once with a search word.
4. Run the other database tests that insert products, because `souqak.products` has the new column `number`.
5. Push, tell the Vice Head, and send the section "The list: call and fields" to the Frontend Vice Head. It HAS NOT been sent.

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

### Step 2: `product_is_ordered` and the rest of the SQL
Piece 5 needs the first point.
- `souqak.product_is_ordered(product_id text) RETURNS boolean`, used by `change_product` and `keep_ordered_products` instead of their two copies. No app role may run it. Piece 5 replaces only this function. Write `product_is_ordered.product_id` in its body and say why: a table column of the same name wins over the parameter, and the check would then always be true.
- Make `souqak.shopper_allowed` and `souqak.staff_allowed` `plpgsql` as well. The row rules of the other pieces call them for every row. They are in `2026-12-23-permissions.sql`, which is already joined, so tell the Vice Head that its checksum changes.
- The store comes from `current_setting('souqak.merchant_id', true)`. Drop the `owner_id` arguments and both `set_config` calls: `may_change_catalog(permission)`, `create_product(new_id, fields)`, `change_product(target_id, expected, step, fields)`, `read_product(target_id)`, the last one STABLE.
- Drop the check for open stock holds when deleting. Holds never expire today, so one abandoned basket would block deletion for ever. Checked: stock rows are deleted with the product, holds do not point at the product row, `release_basket_stock` copes with a deleted product, and checkout locks the product row, so an order in progress cannot be missed. Do not update holds here: checkout locks them in the other order, which can deadlock.
- History uses the names of the API. Compare `product_view` (now `plpgsql`, with `category` and `number`) before and after with a FULL JOIN, without `id` and `revision`. Use typed `souqak.products%ROWTYPE` variables, because NEW and OLD cannot be passed directly. Creating goes from null, deleting goes to null. A change outside the view still leaves a line, with empty changes. `read_product` also returns `historyTotal`, because it sends only the newest 100 lines.
- A double click on Create: the caller sends `key`, a UUID, and the id is `p-<key>`. On `unique_violation` return the stored product if it is in this store and `product_view(saved) @> fields`, otherwise the outcome `used` (409). This also covers a key whose draft was deleted, because the identity trigger refuses it.
- Decided: keep the rule that every write needs an active store. The stock and appearance writes have the same rule.

### Step 3: the routes on `lib/server/request.ts`
- Both route files use `const a = await app()`, 404 when it is null, otherwise `createVendorProducts(headers => a.who.member(headers, store), a.origin)`. Remove `configuredVendorProducts` and its global switch. Use the type `Member` from there instead of `Actor`.
- Piece 2 is filling `app()` in now, so it may answer more than null by then. Merge the base first.
- Order as in `docs/CODE-STYLE.md`: method, signed in, input, permission, work. Read the body first and ask who it is after that, so a session that ended meanwhile counts as ended. A store id with a wrong shape answers 404.
- `isCommitUnknown(error)` from `lib/server/db.ts` gives the code `unknown`, any other error `unavailable`, both 503. With the version and the key, both can be sent again safely.
- Answer `{ product }` and `{ product, history, historyTotal }` instead of `{ result }`. A line break gets its own code `line_break`. A missing `action`, `product` or `key` gets `required`. Write `\uFFFD` instead of the raw character. Stop exporting types nobody imports.

### Step 4: the store's name for a first product
Today a first product shows shoppers the store id, because no store name is stored: `souqak.stores` has only `id` and `active`. Look first whether the store settings piece stores a name by now, and use that.

### Tests that belong to steps 1 to 4
- Run through the real `createDatabase` on PGlite. Piece 5 has written the needed fixture: `tests/fixtures/embedded-app.mjs` on `backend/orders`. Use it once it is in the base. `customers` and `prepare` come from `tests/fixtures/app-database.mjs`.
- Read the catalogue through `readPublicSnapshot` without a person, by search and by direct link (VEN-049).
- Add: an edit of a published product shows at once and stays published; two edits sent together, one wins; the same create twice makes one product; an ordered product keeps its order row after archiving (VEN-050); a draft with an abandoned hold can be deleted; `unknown` after a lost COMMIT; the two new names in the list of `tests/membership.test.ts`.
- Break each new rule once on purpose and see a test fail.

### Step 5: the report
Under 200 words with `t3_thread_send` to the Backend Vice Head, and as the last message. Contents: see "To report".

### Step 6, last: Souqak's approval before a product is published, as a setting
Start value: off, published at once as today. Test both ways. This is the Vice Head's proposal. Change it when the code says otherwise, and tell piece 14.
- When it is on, "publish" puts the product in the state `waiting`, invisible in the shop. Staff approve it, or refuse it with a reason that the vendor can read.
- New words or pictures on a published product send it back to `waiting`, otherwise the approval could be avoided. Price and stock do not.
- Switching it on does not hide what is already published.
- Staff names: `staff.listing.review` (see waiting products, decide) and `staff.listing.manage` (the switch). Functions: `souqak.waiting_listings(after_id, most)`, `souqak.decide_listing(product_id, revision, approve, reason)`, `souqak.set_listing_review(is_on)`. This piece owns the tables and functions, piece 14 owns the staff routes on top.
- One migration of its own is fine: `2026-12-24-listing-review.sql`.
- This piece adds both staff names to `souqak.permissions` and to `staffActions`. `tests/permissions.mjs` compares the two.
- The switch leaves a history line too. Whoever may turn it off can publish for their own store without a second person.

Piece 14 asked for the following on 23 December, and it fits. Tell piece 14 only if a name or an answer becomes different.
- `decide_listing` answers `ok`, `denied`, `missing`, `own`, `stale` (with `revision`) or `closed` (it no longer waits for a decision). `own` means the person has an active membership in the product's store: nobody decides on a product of a store they belong to, and nothing changes.
- `waiting_listings` gives for each product `id`, `revision`, `storeId`, `nameAr`, `nameEn`, `sentAt` and `own` (true or false, by the same test). `souqak.products` does not know when a product was sent, so that time needs a place.
- The same decision by the same person on the same revision answers `ok` again and leaves one history line. A decision raises the revision, so look for the repeat before answering `stale`.
- A refusal without a reason is refused by a CHECK in the database too, not only on the server.
- Lock the person's row in `souqak.staff` with `FOR SHARE`, and only then ask `staff_allowed`. A withdrawal updates the same row, so it waits. The row lock does this, not the table lock that `change_staff` takes: `SHARE ROW EXCLUSIVE` does not wait for `FOR SHARE`.
- The pattern, with the order of the checks, is `service_private.staff_may` and `service_private.decide_application` in `2026-12-24-applications.sql` on `backend/applications-staff`.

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
- No pull request, merge to `backend/base` or main, or release. No subagents, workflows or threads.

## Not tested or not certain
- Done meanwhile: broken versions of the permission rules. The tests noticed all 36.
- Two saves at the very same moment. The embedded database has one connection. This needs a case that runs on GitHub's PostgreSQL, and those checks run only for a pull request to main.
- All native PostgreSQL suites, and everything in a browser.
- The routes with a real session: `app()` still answers null.
- The full unit suite and the production build since the merge with `7557ae04`. Both passed before it (459 of 460 unit tests, one old test skipped). On the merged tree the database tests (112 of 112) and the type check passed.
- Step 1: the five new database cases, the type check, broken versions, speed with many products, and the other database tests with the new column `number`. Both jobs were still waiting in the queue when the work was stopped.
- A new product on the storefront. It has no picture, and `uncategorized` is not in `lib/labels.ts`.

## To report
- No real store name is stored: `souqak.stores` has only `id` and `active`. A new product copies `store_label` from another product, otherwise shoppers see the store id.
- Category, brand and pictures are refused. Until piece 10 a new product carries `uncategorized` and `unbranded`.
- V059 also has size, weight, shipping cost and search engine fields. No later piece lists them, so someone must own them. SKU appears only per option (V061), which is piece 10.
- The screens have one name and one description box. This needs both languages.
- Text with a line break is refused, because `lib/catalog.ts` hides such a product from shoppers.
- Stock can be set only after publishing: the existing stock code refuses drafts.
- The vendor page for V056 still reads `dashboard.activity`, not the stored products. It must call `listProducts`.
- V054 and V056 show an SKU and a picture for every product. Nobody stores an SKU for a product without options, and pictures wait for pieces 7 and 10.
- `lib/labels.ts` has no name for the category `uncategorized`.
- The history names people by account id. A screen needs the people piece for the name.
