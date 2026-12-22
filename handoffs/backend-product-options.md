# Backend piece 10: product options, specifications, categories, brands

- Status: active. Read and designed. Nothing is built: no table, server file, route or test of this piece exists yet
- Owner session: backend builder for piece 10. Reports go to the Backend Vice Head, address in the backend brief
- Branch: `backend/product-options`, with `backend/base` merged in up to `7557ae04`
- Running version: none, not released
- Updated: 23 December 2026

## Goal
A store manages its categories (a tree), brands, tags and attributes with permission. A product can be sold in options such as size and colour; each combination has its own price, stock number and picture. Choosing options finds exactly one combination or says that it is sold out. Basket and order lines name the combination. Specifications and warnings in Arabic and English. Filters with counts for the search page. A product without options works exactly as it does today.

Functions WEB-031, 038, 043, 045, 078, VEN-021, 022, 071. Screens V024 to V029, V061, V062, W022, W023, W025, W031, W034, W036, W038. V022, V023 and V057 show the same data.

## Next step
Write `db/migrations/2026-12-24-product-options.sql`, with `tests/product-options.mjs` beside it, in this order:
1. Permission names, `souqak.plain_text`, the four kinds of terms, attribute values, history. Test.
2. Options, combinations, `sale_line`, `move_option_stock`, the guard on holds, the lowest price. Test, scan, push. **Send the first report here**, because others build on these names.
3. `lib/server/taxonomy.ts`, `lib/server/product-options.ts`, their routes, unit tests.
4. Category, brand, tags, specifications and warnings of a product.
5. Public reads, choosing, filters with counts.
6. Break one check on purpose, see the test fail, put it back. Type check, unit tests, build, embedded suites in parts. Scan, push, last report.

Read only this before writing, the rest is summarised here: `lib/server/products.ts` (242 lines) and `db/migrations/2026-12-23-product-management.sql` (268), the pattern to follow; `tests/permissions.mjs` lines 1 to 62, the test setup with all roles; `docs/CODE-STYLE.md`. Read `lib/filters.ts` and `lib/catalog.ts` at step 5.

## The interface for other pieces (planned names, not built)
Pieces 5 and 6 already call their column `option_id`, so that is the name everywhere: text, no link, NULL for a product without options. It holds `souqak.product_combinations.id`, for example `v-<uuid>`.

```sql
-- What one line of a basket, order, quote or coupon is worth now.
SELECT * FROM souqak.sale_line(product_id text, option_id text);
--   state: ok | sold_out | choose (the product has options and none is named) | gone
--   merchant_id, slug, price_halalas, original_halalas, currency, sku, picture_id, label_ar, label_en, available

-- Stock of a line that names an option. A line without one keeps the code of piece 5.
outcome := souqak.move_option_stock(option_id text, units integer, step text);
--   step: hold | release | sell | return      outcome: ok | short | gone
```
- Internal: no app role may call them, and they check no permission. The calling function does.
- Call them from `plpgsql` only. The migrations of files, coupons and orders run before this one, and a `LANGUAGE sql` body is checked when it is created.
- Go through the lines by product id, then option id, so that two buyers cannot block each other.
- A combination is retired, never deleted, so an old order keeps its option.

| Piece | To join |
|---|---|
| 5 orders | `option_id` on `inventory.basket_stock_holds`, and in its two indexes `basket_stock_held_product` and `basket_stock_held_slug` |
| Basket code | `option_id` on `souqak.shopper_items`. Its key is (account, slug), so today one product can be in the basket only once |
| 6 quotes | Refuses `option_id` until this piece is there |
| 7 files | Purpose `catalogue-picture` waits for a gate function of this piece. It allows one file per record, but a brand has a logo and a banner: ask for a second purpose, or use the parent `<brand id>-banner`. A combination's `picture_id` is one of the product's own `product-picture` files. Read that handoff again once it is in the base: a file can now belong to a person too |
| 19a coupons | `souqak.coupon_basket` takes the price from `sale_line` |
| 19b store settings | Category name, text and picture for W033 and W034 come from the public category tree |

## Design (the builder's choices, not Saad's decisions)
### Tables
Schema `souqak`. Row rules on, no direct grants, only `SECURITY DEFINER` functions with a fixed `search_path`. Every link carries `merchant_id`, so another store's record cannot be named.

| Table | Columns |
|---|---|
| `catalog_terms` | id `t-<uuid>`, merchant_id, kind (category, attribute, brand, tag), category_id (parent of a category, or the category of an attribute or tag), slug, name and description in ar and en, display (dropdown, buttons, swatches, checkbox), for_options, picture_id, banner_id and website (brand), published, revision, created_at |
| `attribute_values` | id, attribute_id, slug, name in ar and en, colour `#rrggbb`, position |
| `product_details` | One row per product: category_id, brand_id, no_warnings, own `revision` for everything of this piece |
| `product_tags`, `product_options` | Links. An option is an attribute with a position |
| `product_specifications` | Group in ar and en, position, then either attribute and value, or a free label with a text or yes/no |
| `product_warnings` | Title and text in ar and en, position. One line per paragraph, `- ` starts a list item |
| `product_combinations` | id `v-<uuid>`, product_id, key made of its value ids, sku, price, original price, currency, picture_id, on_hand, held, stock_revision, position, retired_at |
| `combination_values` | One value per option of the combination |
| `catalog_history` | Who, when, what, on which record |
| `option_settings` | One row: `stock_per_option` true. False means that all combinations share `inventory.stock` of the product |

### Rules
- Functions take the store from `current_setting('souqak.merchant_id', true)`, never as a parameter. Use an own `souqak.may_change_options(permission)`: piece 4 is about to change the arguments of `may_change_catalog`.
- The same name twice is refused by unique indexes on `plain_text(name)`: among sisters for categories, in the store for the other kinds. Catch `unique_violation` and answer `taken` for the field. This is also the double click: the second save finds the name taken.
- Tree: no circle, at most 5 levels, one advisory lock per store while it changes.
- A term or value in use cannot be deleted: `in_use` with the number of uses.
- A combination names exactly one value per option. The key is unique among the active ones of a product, the SKU among the active ones of a store. Options without a combination are refused.
- Editing a published product needs `vendor.catalog.publish` as well, as in piece 4. An archived product is refused.
- A stock number is sent only when the vendor changed it, with the version it was read with. A sale in between gives a conflict and saves nothing.
- The product's own price stays the lowest price of its combinations, by a trigger `keep_lowest_price`. The price field of piece 4's form then has no effect, so the screen must close it.
- `products.category` receives the slug of the TOP category, and `products.brand` the English brand name. `lib/catalog.ts` compares the category for equality and `lib/labels.ts` knows only the site's twelve, so today's pages keep working. The public facts carry the whole path. Renaming or moving a term follows through to the products.
- A guard on `inventory.basket_stock_holds` refuses a hold for a product with options that names none. Read the column with `to_jsonb(NEW)->>'option_id'`, because it does not exist yet.
- Warnings: null when the store said nothing, an empty list when it confirmed that there are none, otherwise the list. Never show missing data as "safe".
- Choosing: found, sold out, incomplete (which options are missing), or not offered. In the basket (WEB-078) the old choice stays when the new one is not available. The older test fixture in `26b8e3b3` behaves the same way.
- Filters reuse `filterProducts`. `spec=<attribute slug>:<value slug>`: "or" inside one attribute, "and" between attributes, met by the same combination. Equal slugs of several stores count together. The counts of a group ignore its own selection. Unpublished attributes and empty groups are hidden.
- Limits: 3 options, 100 combinations, 100 values per attribute, names 200 and descriptions 5000 characters.

### Server and routes
- `createTaxonomy(resolve, origin)` and `createProductOptions(resolve, origin)`. The route calls `app()` from `lib/server/request.ts`: null gives 404, otherwise pass `who.member`. Do not copy the `globalThis` switch that the products route still has.
- `isCommitUnknown(error)`: answer 503 with `error: "unknown"`, meaning "check before you try again". No pushed branch has chosen a word yet (looked on 23 December).
- `app/api/vendor/taxonomy/[store]` and `/[term]`, `app/api/vendor/product-options/[store]/[product]`. Public reads with `guest`: `app/api/catalog/options/[slug]`, `app/api/catalog/filters`, `app/api/catalog/categories/[store]`.
- Choosing and counting are pure functions in `lib/option-choice.ts`, because the product page needs them in the browser.

## Permissions (kind `business`)
`vendor.taxonomy.read`, `vendor.taxonomy.write`, `vendor.taxonomy.publish`, `vendor.taxonomy.delete`, `vendor.stock.write`. Options and details use the existing `vendor.catalog.read`, `.write` and `.publish`.

Insert them in the migration and add the same names to `privateActions`, one per line: `tests/permissions.mjs` fails while the two differ. Nobody receives them automatically. Today's stock change is guarded by `inventory.entitlements`, not by a name in this table, so a name for stock did not exist.

## Proven in the embedded database, outside the repository
| Tried | Result |
|---|---|
| `plain_text` below, as text of a `.sql` file: 11 pairs that must be equal, 6 that must differ | 17 of 17 |
| Unique index on (store, `plain_text(name)`) | Second name in the store refused with 23505 and the index name, the same name in another store saved |
| A trigger that sets the price and sorts before `maintain_product_revision` | The version rises once, and not at all when nothing changed |
| `pg_advisory_xact_lock(hashtextextended(..))` | Works |

```sql
CREATE FUNCTION souqak.plain_text(value text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, pg_temp AS $$
    SELECT btrim(regexp_replace(translate(
        regexp_replace(lower(normalize(value, NFKD)), '[\u0300-\u036F\u0610-\u061A\u0640\u064B-\u065F\u0670\u200B-\u200F\u061C]', '', 'g'),
        'ٱىة٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', 'ايه01234567890123456789'), '\s+', ' ', 'g'))
$$;
```
It can return an empty text for a name made only of marks. Refuse such a name.

## The tests must prove
The good path; another store refused for reading, writing and naming its term or value; a member without the permission; a guest; two equal saves; the edit conflict for terms, options and stock; a bad last row leaves nothing behind; sold out; exactly one combination; a circle in the tree; a term in use; a rename that follows through; a hold without an option refused; shared stock; exact filter counts; and for a product without options the same catalogue row and the same hold as before.

## Decisions, and options rejected
- One table for the four kinds of terms, because the screens give them almost the same fields.
- Own version in `product_details`, because piece 4 owns `souqak.products`.
- No stand-in for the permission table: it is in the base.

## Approvals given
None.

## Waiting on
- Vice Head: the line in `db/pilot/migrations.json`, once the migration no longer changes.
- Vice Head: who changes the saved basket (`shopper_items`)?
- Vice Head: weight and size of a product (V059). Store settings needs grams for the shipping price, and no piece owns them.

Settings that need Saad, with the starting value:
1. Each size or colour has its own stock: yes.
2. Who owns the categories: each store its own tree. The site's twelve stay as they are.
3. The same SKU twice in one store: refused, although the sample on V061 repeats one.
4. "Available in stores" on W031: read as "in stock".
5. No vendor screen asks for warnings or groups of specifications. Until one does, they can be saved only through the route.

## Not tested or not certain
- No unit test, database test, type check or build was run on this branch. The merge with the base was a fast-forward without a conflict.
- Two saves at the very same moment need the native PostgreSQL on GitHub. The embedded database has one connection.
- What a product without a row in `inventory.stock` counts as: `sale_line` must answer as `reserve_basket_stock` does today. Look there first.

## Limits
PGlite only, through the queue in the backend brief. `node_modules` is installed, and the lock file did not change with the merge. No subagents, workflows, new threads, browser, pull request, merge into the base or release. Do not edit `package.json`, the lock file, `lib/server/db.ts`, `db/pilot/migrations.json`, any page, or another piece's files.
