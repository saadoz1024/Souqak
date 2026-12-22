# Backend piece 6: quotes between vendor and supplier

- Status: active. The tables, both sides' steps, the lists and the routes are written and tested on the embedded database. Open work is under "Next step"
- Branch: `backend/quotes`, with `backend/base` merged in up to `7557ae04`
- Running version: none, not released
- Reports go to the Backend Vice Head
- Updated: 23 December 2026

## Goal
A vendor asks a supplier for a quote with products, quantities and delivery wishes. The supplier drafts it with a price per line, discount, shipping cost and end date, sends it, revises it (each version stays readable) or declines. The vendor accepts or declines. An expired quote cannot be accepted. Accepting makes exactly one supplier order with exact quantities and totals. Both sides see the same numbers.

Functions SUP-004, 005, 006, 007, 024 and VEN-030, 059. Screens S003 to S007, V031, V032.

## Files and tables in use
- `db/migrations/2026-12-24-quotes.sql`: schema `sourcing` with `quotes`, `versions`, `lines`, `minimums`, `history`, and eight names in `souqak.permissions`
- `lib/server/quotes.ts`, seven route files under `app/api/vendor/quotes` and `app/api/supplier/quotes`, eight names in `lib/membership.ts`
- `lib/server/supplier-quote.ts`: the arithmetic of the preview is now the exported `calculateQuoteLines`. Preview and quotes both use it. The preview behaves as before
- `tests/quotes.test.ts` (server), `tests/quotes.mjs` (embedded database, through `createDatabase` and the shared app login)

## How it works
- A quote is a series of versions. Version 0 is what the vendor asked for, versions 1, 2, ... are the supplier's offers. A version without `sent_at` is the private draft of the side that writes it. A trigger refuses any change to a sent version, also by the schema owner, and refuses to send lines that do not add up.
- States: `draft`, `requested`, `offered`, `accepted`, `declined`. `expired` is worked out when reading. An offer ends when its last day ends in Riyadh.
- One revision counter per side, raised only by changes that side can see. So a vendor never notices that the supplier is preparing something, and an accept with the old revision is `stale` after a new offer.
- Each step carries a click key. The same key and content gives the same quote again, other content gives `key_used`. After a lost answer the person can repeat the same click.
- The database checks everything before its first write, because an answer with a refusal is still committed.
- Accepting runs `sourcing.create_order`: `souqak.orders` with id `so-<year>-<number>`, taken from the quote's id, and one line in `dashboard.activity`, which the supplier's order list on main reads. That table has forced row security, so the migration adds an insert policy for its owner, for supplier orders only.
- Vendors know a supplier by its public directory id. The supplier's store id, people's accounts and drafts never reach the other side.

| Side | Step | Permissions |
|---|---|---|
| vendor | draft, send, delete (own draft) | `vendor.quote.request` |
| vendor | accept, decline | `vendor.quote.accept`, `vendor.quote.decline` |
| supplier | draft, delete (own draft) | `supplier.quote.write` |
| supplier | send | `supplier.quote.write` and `supplier.quote.send` |
| supplier | decline | `supplier.quote.decline` |
| both | read, list | `vendor.quote.read`, `supplier.quote.read` |

## Addresses
| Address | Does |
|---|---|
| `/api/vendor/quotes/{store}` and `/api/supplier/quotes/{store}` | GET list (`status`, `month`, `search`, `page`, `size`, with a count per status). POST starts a quote: `{ action: draft or send, key, supplierId, request }` or `{ ..., traderId, offer }` |
| the same with `/{quote}` | GET one. POST a step: `{ action, key, revision, request or offer }` |
| `/api/vendor/quotes/{store}/products/{supplier}` | products of a listed supplier (V031, V032) |
| `/api/supplier/quotes/{store}/products` and `/traders` | the pickers of S004, S007 and S003 |

- Request: `lines [{ productId, quantity }]`, `wantedBy`, `deliveryAddress`, `notes`.
- Offer: `lines [{ productId, quantity, unitPriceMinor }]`, `currency`, `discountMinor`, `shippingMinor`, `validUntil`, `deliveryDaysMin`, `deliveryDaysMax`, `notes`.
- Wrong input: 400 with a code per field, such as `lines.0.quantity: below_minimum`. Conflicts: 409 with `stale` (and `revision`), `sent`, `draft`, `closed`, `no_offer`, `expired`, `partner_inactive`, `key_used`. An unknown COMMIT: 503 `unknown`.
- All routes answer 404 until `app()` in `lib/server/request.ts` is filled in.

## Checked
| Check | Result |
|---|---|
| `tests/quotes.mjs`, embedded database | 19 of 19, counting the parent |
| `tests/quotes.test.ts` | 11 of 11 |
| `tests/membership.test.ts` | 17 of 17 |
| The five suites of the quote preview | 39 of 39 |

One change came after that database run: a vendor's old draft cannot be sent to a supplier that left the directory. Its test is written and has not run yet.

## Next step
1. Run `tests/quotes.mjs` again (see the line above) and the type check. Fix what they find.
2. Break one check on purpose, for example the expiry test in `sourcing.change_quote`, see the test fail, put it back.
3. Run `tests/permissions.mjs`, `tests/app-database.mjs`, `tests/product-management.mjs`, `node tools/test-db.mjs migrations`, all unit tests and the build. The pilot list check fails until the Vice Head adds this migration.
4. Join the files of piece 7 once they are in `backend/base` (next section).
5. Read the code once more as a stranger, scan, push, last report.

The queue `slot.sh` is crowded: one run waited 9 minutes. Put several checks into one place in the queue, and run it in the background.

## To join
- Piece 7 (files): offers have no attachments yet, `attachmentIds` answers `not_supported`. Plan: each version is a record of its own for purpose `quote-attachment`, such as `q-2026-00015-v2`. Write the gate `sourcing.quote_files(owner, parent, step)`: the supplier reads always and may add or change while that version is not sent, the vendor reads once it is sent. Attach with `souqak.attach_files` in `save_draft`. Decide how a revised offer keeps the files of the one before: a file has one record only.
- Piece 5 (orders) and 11 (fulfilment): `sourcing.create_order` is the one place that makes the supplier order. Its lines are `sourcing.lines` of the accepted version, found through `sourcing.quotes.order_id`.
- Pieces 8 and 13 (messages, notifications): every step both sides can see is in `sourcing.history`.
- Piece 10 (options): `option_id` is always empty and refused. SKU, shown on S004 and S007, comes from there too.
- Store settings: no store name is stored. A vendor appears under the label on its products, otherwise under its store id, without a city. Change `sourcing.trader_view` only.
- Supplier home: its quote list and counters read `dashboard.activity`, where quotes do not appear. They should read `sourcing.list_quotes`.
- Minimum order: `sourcing.minimums` is read and enforced, but no screen writes it. It belongs on the supplier's product form (S009).
- Screens: S003 to S007 draw e-mail and phone, which the function board forbids, so they are not served. V032 has no box for delivery wishes, S004 and S005 have none for the discount.
- About 50 lines of request handling repeat `lib/server/products.ts`. One shared file would serve all pieces.

## For Saad to decide
Starting values in brackets.
- Which stores may a supplier offer to without being asked? (only stores that asked before)
- May a supplier withdraw or worsen an offer before its end date? (yes)
- Does accepting hold or reduce the supplier's stock? (no)
- VAT appears on no quote screen, so nothing about it is stored.

## Not tested
- Two people at the very same moment. The embedded database has one connection, so equal clicks ran one after the other. This needs the native PostgreSQL on GitHub.
- Type check, build, the other database suites and the whole unit test run, for this branch.
- The routes with a real session.

## Limits
Embedded database only, through `D:/Souqak-Setup/backend/slot.sh`. No subagents, workflows, browser, pull request, merge or release.
