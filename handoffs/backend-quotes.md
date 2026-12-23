# Backend piece 6: quotes between vendor and supplier

- Status: complete, including the second job of 23 December (options and messages)
- Branch: `backend/quotes`, with `backend/base` joined at `c3741a59`
- Running version: none, not released
- Reports go to the Backend Vice Head
- Updated: 23 December 2026

## Goal
A vendor asks a supplier for a quote with products, quantities and delivery wishes. The supplier drafts it with a price per line, discount, shipping cost, end date and files, sends it, revises it (each version stays readable) or declines. The vendor accepts or declines. An expired quote cannot be accepted. Accepting makes exactly one supplier order.

Functions SUP-004, 005, 006, 007, 024 and VEN-030, 059. Screens S003 to S007, V031, V032.

## Files and tables
- `db/migrations/2026-12-24-19-quotes.sql`: schema `sourcing` (`quotes`, `versions`, `lines`, `minimums`, `minimum_history`, `history`, view `shown_products`), eight permission names
- `lib/server/quotes.ts`, routes under `app/api/vendor/quotes` and `app/api/supplier/quotes`, eight names in `lib/membership.ts`
- `lib/server/supplier-quote.ts`: the preview's arithmetic is exported as `calculateQuoteLines`
- `tests/quotes.test.ts`, `tests/quotes.mjs`, `tests/quotes-native.mjs`

## How it works
- A quote is a series of versions. 0 is the vendor's request, 1, 2, ... are offers. A version without `sent_at` is the private draft of its side. A sent version never changes, its files neither.
- States: `draft`, `requested`, `offered`, `accepted`, `declined`. `expired` is worked out when reading. An offer ends when its last day ends in Riyadh.
- One revision per side, raised only by changes that side can see. Each step carries a click key.
- A side is open only to a store of its kind.
- `sourcing.create_order` is the one place that makes the supplier order.

## Options and messages
- A line carries `optionId` (`souqak.product_combinations.id`). A product with options and no `optionId`: `lines.N.optionId` `required`; a wrong or retired one: `not_found`. Such lines answer with `optionAr`, `optionEn`. One product can take several lines, one per option; its minimum order counts them together.
- The product pickers give `options: [{ id, labelAr, labelEn, unitPriceMinor, stock }]` (supplier also `available`), only on products that have options.
- `souqak.sale_line` gives price and label only: its state is `gone` for every supplier product, because it joins `open_shops`.
- Accept holds the stock of each option (`move_option_stock`, `hold`), all or nothing: `out_of_stock` or `option_gone`. Lines without an option move no stock, as before.
- Messages: `messaging.quote_subject` (kind `quote`, ref the quote id). The vendor is the asking side. Not for drafts. Who may write is piece 8's `business.message.*`, not the quote rights.

## A supplier cannot make options yet
Options need the store's own attribute, and `souqak.change_term` asks for `vendor.taxonomy.write`, which a supplier never gets. Smallest missing right: `supplier.taxonomy.write`, with `change_term` asking `<kind>.taxonomy.write` as `souqak.stock_right` does. `supplier.catalog.write` and `supplier.stock.write` exist. Not granted. The tests give the vendor's name to a supplier to make options.

## Addresses
| Address | Does |
|---|---|
| `/api/vendor/quotes/{store}`, `/api/supplier/quotes/{store}` | GET list. POST a new quote `{ action, key, supplierId, request }` or `{ ..., traderId, offer }` |
| `.../{quote}` | GET one. POST a step `{ action, key, revision, request or offer }` |
| `/api/vendor/quotes/{store}/products/{supplier}` | products with `pictureId`, `stock` (`available`, `out_of_stock`, `unknown`), filter `available=yes` |
| `/api/supplier/quotes/{store}/products`, `/traders` | pickers |
| `/api/supplier/quotes/{store}/minimums/{product}` | GET `{ quantity, revision }`. POST `{ quantity, revision }`, revision "0" before the first save |

- Offer: `lines`, `currency`, `discountMinor`, `shippingMinor`, `validUntil`, `deliveryDaysMin`, `deliveryDaysMax`, `notes`, `attachmentIds`.
- A picture: `/api/files/{pictureId}?as={vendor store}`.

## Files on offers (piece 7)
- One record per version, such as `q-2026-00015-v2`, purpose `quote-attachment`, owner the supplier's store, gate `sourcing.quote_files`.
- Upload drafts to `/api/files/of/{supplier store}/quote-attachment` and send their ids as `attachmentIds`; or upload straight to the record of the next version.
- A revised offer has its own files. Those of the version before are not copied, because a file has one record.
- A vendor gets them in the quote (`offers[].files`) and opens them with `?as={vendor store}`, once sent.

## Changes to other pieces, made in my migration
- `souqak.trader_products` (piece 9): same columns, now reads `sourcing.shown_products`.
- `souqak.product_files` (piece 7): only step `read` widened, by `sourcing.trader_sees`. A person with `vendor.quote.request` in an open vendor store may read the pictures of a supplier product that is published, not archived, in an open and listed supplier store. That also answers the list of that product's pictures (names and scan state). Add, change and public are as before.
- `file_purposes`: `vendor.quote.request` added to the read names of `product-picture`; gate and names set for `quote-attachment`.

## Checked
The last report to the Vice Head holds the commit.
- Embedded suites 527 of 527, `tests/*.test.ts` 586 passed and none failed of 587, type check passed.
- Broken on purpose: without the draft rule in `quote_subject` and without the hold, 3 tests fail. The "two sides only" filter is also enforced by `messaging.my_subject`, so removing it alone fails nothing.
- Broken on purpose: without the expiry line in `sourcing.change_quote` the expiry test fails.
- `npm run build` passed before `d0ee6f04` was joined, not run since.

## Not tested
- `tests/quotes-native.mjs` on a real PostgreSQL: it runs only on GitHub. Its body passed once on the embedded database, one call after the other.
- The routes with a real session. Nothing was opened in a browser.

## To join
- `db/pilot/migrations.json`: the Vice Head pins the migration. Until then `migrations` and `runner` fail.
- Piece 11: an accepted quote leaves option stock **held**. Whoever ships or cancels the supplier order must `sell` or `release` it.
- Piece 11: order lines are `sourcing.lines` of the accepted version, found through `sourcing.quotes.order_id`.
- Piece 13 (notices): every step both sides can see is in `sourcing.history`. No notice is sent yet.
- Piece 10: the supplier's right to make attributes, above.
- Supplier home reads `dashboard.activity`, where quotes do not appear. It should read `sourcing.list_quotes`.
- `sourcing.trader_view` has no city.
- S003 to S007 draw e-mail and phone, which are not served.

## For Saad to decide
Starting values in brackets.
- Which stores may a supplier offer to without being asked? (only stores that asked before)
- May a supplier withdraw or worsen an offer before its end date? (yes)
- Does accepting hold or reduce the supplier's stock? (only for lines with an option: held. Without an option: no)
- VAT appears on no quote screen, so nothing about it is stored.

## Limits
Embedded database only, through `D:/Souqak-Setup/backend/slot.sh`. No subagents, workflows, browser, pull request, merge or release.
