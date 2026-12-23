# Backend piece 10: product options, specifications, categories, brands

- Status: running (23 December). Step 3 and the public search are built. Next: term pictures
- Owner session: backend builder for piece 10. Reports go to the Backend Vice Head, address in the backend brief
- Branch: `backend/product-options`, with `backend/base` merged in up to `a4f82862`
- Running version: none, not released
- Updated: 23 December 2026, after the public search

## Goal
A store manages its categories (a tree), brands, tags and attributes with permission. A product can be sold in options such as size and colour; each combination has its own price, stock number and picture. Choosing options finds exactly one combination or says that it is sold out. Basket and order lines name the combination. Specifications and warnings in Arabic and English. Filters with counts for the search page. A product without options works exactly as it does today.

Functions WEB-031, 038, 043, 045, 078, VEN-021, 022, 071. Screens V022 to V029, V057, V061, V062, W022, W023, W025, W031, W034, W036, W038.

## Done and open
| Part | State |
|---|---|
| Five permission names, in the migration and in `lib/membership.ts` | Built |
| Categories, attributes with values, brands, tags: create, edit, publish, unpublish, delete, list, read, history | Built in the database |
| Options, combinations, stock, `sale_line`, `move_option_stock`, the guard on holds, the product's own price, category and brand | Built in the database |
| Category, brand, tags, SKU of a simple product, specifications, warnings of a product | Open. The tables `product_details` and `product_tags` exist, no function fills them. The tables for specifications and warnings do not exist |
| Public reads, choosing in the browser, filters with counts | Open |
| Pictures of terms and combinations | Open. The ids are stored and not checked |
| `lib/server/taxonomy.ts`, `lib/server/product-options.ts`, routes, unit tests | Open |

Files: `db/migrations/2026-12-24-17-product-options.sql`, `tests/taxonomy.mjs`, `tests/product-options.mjs`, `tests/fixtures/product-options.mjs`, `lib/membership.ts`.

## The Head's order for the public search (done)
W031 reads the whole product list and sends it to the browser. Filter, sort, counts and pages move into one database query with a limit on the page size. Counts follow the chosen filters, so `public_filter_facts` becomes part of it and is not built twice.
1. Read `lib/catalog.ts` (`searchProducts`), `lib/filters.ts`, `lib/catalog-handler.ts`, `lib/database-contract.ts`, `lib/persistent-catalog.ts`, and what W031 needs on `origin/app/base`.
2. Write the contract first (question, answer, sort orders, limits, what a count means) and agree it with Frontend: `mcp:launch:c7c91fabf074ddcb281c48c111eab27627cf28685923a5b8aa5312ead8553c67`. No code and no change to W031 before Frontend agrees.
3. Only published products of `souqak.open_shops`. The same results as `searchProducts` for the same question, shown by a test that compares both, Arabic and English.
4. Prove the speed with 5,000 invented products in the embedded database and write the times down.

## Basket change (step 3): agreed with piece 9
A saved product is saved once, whatever option is in the basket. When `option_id` joins the key of `souqak.shopper_items`, replace `set_saved` in this piece's migration: its `ON CONFLICT (account_id, slug)` names the new key, and a saved row without a quantity has no option. Do not edit piece 9's file. Details: `handoffs/backend-people-lists.md` on `origin/backend/people-lists` (`0313ef85`).

## Speed
`public_filter_facts` at 5,000 products with 3 combinations each, embedded: 7.4 s with `sale_line` per combination, about 0.2 s in one pass. The answer is about 800 KB.

## Now (23 December, after the Vice Head's second message)
- Step 3 is built: a product with options is put in the basket, ordered, paid, abandoned and cancelled per combination.
- Review again: only new words or pictures. Price, stock, SKU, weight and size do not call `review_again`. Renaming or publishing a brand, category, tag or attribute calls it for the published products that show it.
- Term pictures must be image files of the same store, combination pictures the product's own `product-picture` files. No file purpose for term pictures exists yet.
- Suppliers cannot create attributes or enter option stock. Left so (Vice Head).
- Vendor list at 5,000 products with 3 combinations each, embedded: one page 33 ms.
- Built in the database: product details (category, brand, tags, SKU, weight, size, specifications, warnings) and the guest reads `public_product`, `public_filter_facts`, `public_categories`. Their routes exist.
- Server files, routes, `lib/option-choice.ts` and unit tests are built. Open: a file purpose for term pictures, step 3 (basket and order holds).

## Checks
| Check | Last result, 23 December, on base `a4f82862` |
|---|---|
| All embedded suites, three parts | 421 of 421 |
| `tests/*.test.ts` | 561 of 561 |
| Type check | Passed |
| Returning a cancelled combination removed on purpose | 4 tests failed, then put back |

Since the pause: `plain_text`, `catalog_allowed` and `may_change_products` come from the products piece; `sale_line` joins `open_shops`; `souqak.product_stock` counts combinations; changed options, option prices, combination pictures and option names call `review_again` (the Vice Head's order; "Agreed between the pieces" still says price does not need approval).

## The interface for other pieces (built)
The column is `option_id` everywhere: text, no link, NULL for a product without options. It holds `souqak.product_combinations.id`, for example `v-<uuid>`. Orders and quotes already use this name.

```sql
SELECT * FROM souqak.sale_line(product_id text, option_id text);   -- always exactly one row
--   state: ok | sold_out | choose (the product has options and none is named) | gone
--   merchant_id, slug, price_halalas, original_halalas, currency, sku, picture_id, label_ar, label_en, available
outcome := souqak.move_option_stock(option_id text, units integer, step text);
--   step: hold | release | sell | return      outcome: ok | short | gone
```
- No app role may call them, and they check no permission. The calling function does.
- Call them from `plpgsql` only: the migrations of files, coupons and orders run before this one.
- Go through the lines by product id, then option id, so that two buyers cannot block each other.
- `available` is NULL when no stock number was ever entered. The state is then `sold_out`, because `reserve_basket_stock` refuses such a product today.
- Never show `available` to a shopper.
- A line without an option keeps the stock code of piece 5.
- A dropped combination is retired: `sale_line` says `gone` and still gives its label, `hold` answers `gone`, the other three steps work. It is deleted only when the store deletes one of its values and nothing is held. An order line therefore keeps its own copy of the label.

| Piece | To join |
|---|---|
| 5 orders | `option_id` on `inventory.basket_stock_holds`, and in its two indexes `basket_stock_held_product` and `basket_stock_held_slug`. A trigger of this piece refuses a hold without an option for a product that has options, and reads the column as soon as it exists |
| Basket code | `option_id` on `souqak.shopper_items`. Its key is (account, slug), so today one product can be in the basket only once. `shopper_basket_availability` looks only at the stock of the product |
| 6 quotes | Refuses `option_id` until this piece is there |
| 7 files | A gate function for the purpose `catalogue-picture`. It allows one file per record, but a brand has a logo and a banner: ask for a second purpose, or use the parent `<brand id>-banner`. A combination's `picture_id` must be one of the product's own `product-picture` files. Read that handoff again first, the piece has moved on |
| 19a coupons | `souqak.coupon_basket` takes the price from `sale_line` |
| 19b store settings | Category name, text and picture for W033 and W034 come from the public category tree, not built yet |

## How the database part works
- The store always comes from `current_setting('souqak.merchant_id', true)`, never from a parameter.
- `change_term(id, version, step, form)`: step is create, edit, publish, unpublish or delete. The form is complete each time. `kind` is part of it. With publish it is optional, so that the button "Publish" also saves the screen.
- The id of a new term is `t-<key of the form>`. A second click finds the first term; the same key with other content answers `used`.
- `save_product_options(product, version, {options, combinations})` takes the complete lists. `valueIds` follow the order of `options`. The same values always find the same combination again, so no combination id is sent. Both lists empty: a product without options.
- `onHand` is sent only when the person changed it, for an existing combination with its `stockRevision`. `set_option_stock(product, lines)` changes only stock.
- `read_term`, `list_terms`, `read_product_options` read.
- Answers: `ok`, `denied`, `missing`, `stale` with the version, `archived`, `used`, `in_use` with id and number of uses, `stock_changed` with the lines, `invalid` with a code per field. Lines are counted from 0: `combinations.2.sku`.
- Field codes from the database: required, invalid, missing, taken, too_many, too_deep, circle, in_use, below_held, not_supported.
- A refusal in the middle raises `SQ001` through `refuse_change`; the handler of the main function gives the answer, and everything written is undone.
- `parent_id` of a term is always a category: the one above it, or the one an attribute or tag is listed under.
- An address that nobody typed follows the English name, because the filters put equal addresses of several stores together.
- `products.category` and `products.brand` receive only published terms, otherwise `uncategorized` and `unbranded`. A product that never had a term keeps its text.
- An attribute that is not published still works as an option. Published means: offered as a filter.
- A term used by an archived product cannot be deleted. It can be unpublished.
- Term changes take an exclusive lock per store, product saves the shared one, before any row.

## Step 3, what changed (in this piece's migration)
- `shopper_items` and `basket_stock_holds` have `option_id`. One basket line per (account, slug, option).
- Replaced: `inventory.hold_stock` (new last argument, default NULL), `release_stock`, `spend_stock`, `restock_cancelled_part`, `checkout_quote`, `finish_order`, `expire_unpaid_orders`, `place_order` (piece 5), `set_saved` (piece 9), `shopper_basket_availability`. When piece 5 or 9 changes one of these, the copy here must follow.
- New: `shopper_basket_option_lines()` (app: shopper) and the guard `require_option_in_basket`.
- Edited piece 1's file `lib/server/shopper-basket.ts`: `optionId` in every change and merge item; a line with a combination answers with `optionId`, `optionAr`, `optionEn` and its own price; new error `choose_option` with `field`. A line without a combination answers as before. **Frontend and the Vice Head must be told.**
- At checkout `lines` names each ticked line by `slug` and `optionId`. `souqak.is_ticked(choice, slug, option_id)` decides it in `checkout_quote` and `place_order`: whoever replaces these keeps the call.
- Not changed: `basket-price-check.ts` and the older `submit_basket_checkout`. Nothing in the app calls them; with a line that has a combination they fail, they do not sell.

## Public search (built, contract agreed with Frontend on 23 December)
- `searchCatalog(guest, params)` and `publicProducts(guest, slugs)` in `lib/server/catalog-search.ts`; `GET /api/catalog/products?slug=a&slug=b` (1 to 100) answers `{ result: Product[] }`. An error is never an empty list. The search has no route: the page calls it.
- `souqak.search_catalog(wanted)` does filtering, numbers and pages in one query. 18 per page.
- The answer is `searchResults` of the app, except: `priceSteps: { from, count }[]` for `prices`; `specs` and `categories` added; a chosen brand or value that no public product has is not listed; each search word must match somewhere, in any order.
- `spec=<attribute slug>:<value slug>`: "or" inside one attribute, "and" between, met by one combination.
- Frontend switches W031 and keeps `lib/search-results.ts` until then. Do not change their page.
- 5,000 invented products, embedded: no words 0.15 to 0.25 s, words 0.6 to 1.1 s. With 15,000 combinations: 0.4 to 0.6 s, words 1.6 s. A stored search text would cut the word search; not done.
- `supplier.stock.write` is new: option stock asks `<kind>.stock.write`. Suppliers still cannot create attributes, so they cannot create options.

## Quotes (piece 6), once options may be quoted
`lib/server/quotes.ts` refuses `optionId` (`not_supported`). `sourcing.lines.option_id` and `sourcing.change_quote` already carry it, but take name and price from the product only, and `sourcing.create_order` must hold and sell the combination with `move_option_stock`. All three need `sale_line`.

## Next step
1. Still open: a file purpose and gate for term pictures.

### Design of the open parts (the builder's choices, not Saad's decisions)
- Specification: group in ar and en, position, then either attribute and value, or a free label with a text or yes/no.
- Warning: title and text in ar and en, position. One line per paragraph, `- ` starts a list item. Null when the store said nothing, an empty list when it confirmed that there are none. Never show missing data as "safe".
- Choosing: found, sold out, incomplete (which options are missing), or not offered. In the basket (WEB-078) the old choice stays when the new one is not available. The older test fixture in `26b8e3b3` behaves the same way.
- Filters reuse `filterProducts`. `spec=<attribute slug>:<value slug>`: "or" inside one attribute, "and" between attributes, met by the same combination. The counts of a group ignore its own selection. Unpublished attributes and empty groups are hidden.
- Routes: `app/api/vendor/taxonomy/[store]` and `/[term]`, `app/api/vendor/product-options/[store]/[product]`, and with `guest` `app/api/catalog/options/[slug]`, `app/api/catalog/filters`, `app/api/catalog/categories/[store]`.
- The route calls `app()` from `lib/server/request.ts`: null gives 404, otherwise pass `who.member`. `isCommitUnknown(error)` answers 503 with `error: "unknown"`, meaning "check before you try again".
- Limits: 3 options, 100 combinations, 100 values per attribute, names 200 and descriptions 5000 characters.

## Permissions (kind `business`)
`vendor.taxonomy.read`, `vendor.taxonomy.write`, `vendor.taxonomy.publish`, `vendor.taxonomy.delete`, `vendor.stock.write`. Options and details use `vendor.catalog.read`, `.write` and `.publish`. Editing a published term or product needs the permission to publish as well. Nobody receives a name automatically. Whoever edits products also needs `vendor.taxonomy.read` to choose from the lists.

## Good to know
- The embedded database needs about 6 seconds to start and 1.5 for all migrations: few larger test files are faster than many small ones. The queue of the PC is the slow part, so start tests in the background and work on.
- `lib/membership.ts` has Windows line ends in the working copy. `sed` with `\r` in the pattern does not match there.
- `tests/fixtures/product-options.mjs` has the shops, the people with their permissions and the calls.

## Approvals given
None.

## Waiting on
- Vice Head: the line in `db/pilot/migrations.json`, once the migration no longer changes. Until then the check of that list fails.
- Vice Head: who changes the saved basket (`shopper_items`)?
- Vice Head: weight and size of a product (V059). Store settings needs grams for the shipping price, and no piece owns them.

Settings that need Saad, with the starting value:
1. Each size or colour has its own stock: yes. The table `souqak.option_settings` changes it, and refuses while goods are on hold.
2. Who owns the categories: each store its own tree. The site's twelve stay as they are.
3. The same SKU twice in one store: refused, although the sample on V061 repeats one.
4. "Available in stores" on W031: read as "in stock".
5. No vendor screen asks for warnings or groups of specifications. Until one does, they can be saved only through the route.
6. The screens have one box for a name. This needs both languages.

## Not tested or not certain
- Two saves at the very same moment need the native PostgreSQL on GitHub. The embedded database has one connection.
- The build was not run. Two buyers at the same moment for one combination needs real PostgreSQL.

## Limits
Running again since 23 December (Vice Head); the brief's rule to restart yourself past 300,000 tokens applies. Sonnet 5.6 Medium, no workflows, no new threads, at most two Sonnet helpers. Heavy commands through `sh D:/Souqak-Setup/backend/slot.sh`. Scan with `scan.sh <worktree> <merge base> HEAD`. No pull request, nothing into `backend/base` or `main`. Do not edit `package.json`, the lock file, `lib/server/db.ts`, `db/pilot/migrations.json`, any page, or another piece's files. Reports under 200 words to the Backend Vice Head.
