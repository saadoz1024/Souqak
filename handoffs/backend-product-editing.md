# Backend piece 4: create, edit, unpublish and archive a product

- Status: active. It works and is tested, but the list under "Next step" is still open
- Owner session: backend builder for piece 4. Reports go to the Backend Vice Head
- Branch: `backend/product-editing`, with `backend/app-database-connection` merged in up to `53737e39`
- Running version: none, not released
- Updated: 23 December 2026

## Goal
A store's team member with the right permission can create a draft, edit, publish, unpublish, archive and delete it. Checked on the server and in the database. Functions VEN-017, 018, 020, 049, 050, 060, 061. Screens V054, V055, V057 to V060.

## Files and tables in use
`lib/server/products.ts`, `app/api/vendor/products/[store]/route.ts`, `app/api/vendor/products/[store]/[product]/route.ts`, `db/migrations/2026-12-23-product-management.sql`, `tests/products.test.ts`, `tests/product-management.mjs`, and two added names in `lib/membership.ts`. Tables: `souqak.products` (new columns `currency`, `archived_at`), `souqak.product_history` (new), the permission list on `souqak.memberships`.

## How it works
- The routes answer 404 until a launcher sets `globalThis.souqakVendorProducts = createVendorProducts(resolve, origin)`. `resolve(headers)` returns `{ accountId, merchantId, memberships, query }` or null, with `query = (sql, values) => db.query({ personId: accountId, businessId: merchantId }, sql, values)`.
- Every change sends the version the person was looking at. The database locks the row, compares, and answers `stale` with the current version.
- A trigger writes the history, so publishing through the existing `publish_product` leaves a line too.
- Editing a published product needs the publish permission as well as write, because shoppers see it at once.

## Permissions
| Permission | Allows |
|---|---|
| `vendor.catalog.write` (new) | create, edit |
| `vendor.catalog.publish` | publish, unpublish |
| `vendor.catalog.archive` (new) | archive, delete a draft nobody bought |

- Nobody receives the new ones. A test checks that no migration writes memberships.
- Store owners must be given both, then the staff they choose. An owner can pass on only what they hold, so the first grant comes from the operator.
- A grant is needed in two places: `souqak.memberships` (database check) and the team record in `team_private.state` (server check). Nothing copies one to the other today.
- Put the new code live before granting. The old `lib/membership.ts` refuses everyone in a list that contains a permission it does not know.

## Checked on the merged tree
| Check | Result |
|---|---|
| `tests/product-management.mjs`, embedded database, one shared app login | 12 of 12, counting the parent |
| Unit tests, `tests/*.test.ts` | 459 of 460. The other one, WEB-055, is skipped and is older |
| The other ten embedded suites that need no browser | 54 of 54, see the two notes |
| Type check | clean |
| Production build | passes and lists both new routes |

- `tests/persistent-catalog-db.mjs` fails on a Windows checkout with or without this branch: it compares a checksum, and Windows changes the line endings. It passes against the committed file.
- `tests/team-grant-change.mjs` skips itself unless `SOUQAK_TEST_TEAM_GRANT_CHANGE=1`. It was run with that.

## Decisions, and options rejected
- The version is the existing `products.revision`, which a trigger already raises on every change. No second counter.
- Fields that belong to later pieces are refused with `not_supported`, not dropped in silence.
- A database login per person was rejected. Piece 1 has one app login and names the person for each statement.
- The limits of 200 characters for a name and 5000 for a description are the builder's choice.

## Approvals given
None. Nobody has approved a grant, a database change on test, or a release.

## Next step
Do these in order, starting with 1. Then run the checks again and send the final report, under 200 words.
1. SQL: take the store from the active business (`current_setting('souqak.merchant_id', true)`) and drop the `owner_id` arguments and the `set_config` calls. Today the functions overwrite the active store that `db.ts` sets. Membership is still checked, so nobody gains access.
2. SQL: put "was it ordered" in one function, used by the delete guard and by `change_product`. Piece 5 will need to extend it.
3. SQL: stop refusing deletion for an open stock hold. Holds never expire today, so one abandoned basket would block deletion for ever.
4. SQL: history should use the names of the API (`priceMinor`, `status`), keep the values on create and delete, and report how many lines exist. Today it uses column names and returns the newest 100 without saying so. Comparing `product_view` before and after needs typed `souqak.products%ROWTYPE` variables, because NEW and OLD cannot be passed directly.
5. SQL: decide the rule for an inactive store. Today every write needs an active store. `souqak.allowed` asks that for publishing only, which would let a new store prepare drafts.
6. Server: resolve the session again after reading the body, as `merchant-inventory.ts` does. Check input before permission, as `docs/CODE-STYLE.md` says. Give a line break its own error code, and answer `required` when `action` or `product` is absent. Answer `{ product }` instead of `{ result }`. Write `\uFFFD` instead of the raw character. Stop exporting types nobody imports.
7. Tests: use `customers`, `prepare` and `createDatabase` from piece 1 instead of the test's own connection. Read the catalogue through `readPublicSnapshot` without a person, by search and by direct link. Add: an edit of a published product shows at once and stays published, two edits sent together, an ordered product keeps its order after archiving, a draft with an abandoned hold can be deleted, `permits` for the two new permissions.

## Waiting on
- Vice Head: the line for this migration in `db/pilot/migrations.json`. Add it after steps 1 to 5, because they change the file and so its checksum. Until then `tools/merchant-pilot-db.mjs` refuses to run.
- Vice Head: `docs/CODE-APPROVAL.md` says every action has its own permission. Here three permissions cover six actions, so whoever may archive may also delete an unsold draft. Split them or accept it?
- Vice Head: the same page says to give a new permission to the right roles in the same change. This branch follows the newer instruction that nobody receives it automatically.

## Limits
- PGlite only on this PC, which serves the demo. No browser. At most two test files at a time. Keep 4 GB of memory free.
- Do not edit `package.json`, the lock file, `lib/server/db.ts` or `db/pilot/migrations.json`.
- No pull request, merge to main or release. No subagents, workflows or threads.
- PGlite 0.3.14 was copied into `node_modules` by hand. `npm ci` removes it.

## Not tested or not certain
- Two saves at the very same moment. The embedded database has one connection. This needs a case that runs on GitHub's PostgreSQL.
- All native PostgreSQL suites, and `tests/merchant-handover-tab.mjs`, which needs a browser.
- The routes with a real session, and a new product on the storefront. It has no picture, and `uncategorized` is not in `lib/labels.ts`.

## To report
- No real store name is stored: `souqak.stores` has only `id` and `active`. A new product copies `store_label` from another product, otherwise shoppers see the store id.
- Category, brand and pictures are refused. Until piece 10 a new product carries `uncategorized` and `unbranded`.
- V059 also has size, weight, shipping cost and search engine fields. No later piece lists them, so someone must own them. SKU appears only per option (V061), which is piece 10.
- The screens have one name and one description box. This needs both languages.
- Text with a line break is refused, because `lib/catalog.ts` hides such a product from shoppers.
- Stock can be set only after publishing: the existing stock code refuses drafts.
- The vendor product list (V056) reads `dashboard.activity`, not the stored products, so a saved draft does not appear there.
