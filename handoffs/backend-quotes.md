# Backend piece 6: quotes between vendor and supplier

- Status: active. The design is finished. No code, migration or test is written yet
- Branch: `backend/quotes`, made from `backend/base` at `ee2dca56`
- Reports go to the Backend Vice Head
- Updated: 23 December 2026

## Goal
A vendor asks a supplier for a quote with products, quantities and delivery wishes. The supplier drafts it with a price per line, discount, shipping cost and end date, sends it, revises it (each version stays readable) or declines. The vendor accepts or declines. An expired quote cannot be accepted. Accepting makes exactly one supplier order with exact quantities and totals. Both sides see the same numbers.

Functions SUP-004, 005, 006, 007, 024 and VEN-030, 059. Screens S003 to S007, V031, V032.

What the function board promises:
- SUP-004: chosen products belong to this supplier, an empty choice blocks, no contacts are shown.
- SUP-005: quantity times price gives line and total. A missing price is flagged, never counted as zero.
- SUP-024: the earlier version is kept and the buyer must review the new one.
- VEN-059: only the latest unexpired offer can be accepted, and a second conflicting decision is refused.

## Files this piece owns
`lib/server/quotes.ts`, `app/api/vendor/quotes/**`, `app/api/supplier/quotes/**`, `db/migrations/2026-12-24-quotes.sql`, `tests/quotes.test.ts`, `tests/quotes.mjs`, new lines in `lib/membership.ts`, and one small change in `lib/server/supplier-quote.ts` (next section).

## The calculation
`createSupplierQuoteCalculator` in `lib/server/supplier-quote.ts` refuses every quote whose source is not `synthetic`, so real quotes cannot go through it as it is. Do not pass `synthetic` for real data. Move its last part (missing price, line totals, sum, overflow) into an exported `calculateQuoteLines(lines)` in the same file, and let both the preview and this piece call it. Its behaviour must not change: a wrong source line is still `invalid` even when an edit replaces it. `tests/supplier-quote.test.ts` and `tests/supplier-quote-preview*.test.ts` must pass unchanged.

Total = sum of lines - discount + shipping, with the same safe-integer check. The database stores the results, and its constraints refuse numbers that do not add up.

## Design

### One quote is a series of versions
Version 0 is what the vendor asked for. Versions 1, 2, ... are the supplier's offers. A version without `sent_at` is the private draft of the side that writes it. A sent version and its lines never change: a trigger refuses it, also for the schema owner.

A supplier can also start a quote (S003). It then has no version 0.

### Tables, in a schema of their own named `sourcing`
Row security on, no policies, no grants on tables. Only functions are granted, to `sq_member`.

| Table | Holds |
|---|---|
| `quotes` | id, vendor_id, supplier_id, started_by, state, version (latest sent offer, 0 = none), vendor_revision, supplier_revision, created_at, closed_at, closed_by, order_id (unique, foreign key with supplier_id to `souqak.orders (merchant_id, id)`) |
| `versions` | quote_id, version, sent_at, notes. Request only: wanted_by, delivery_address. Offer only: valid_until, delivery_days_min and max, attachment_ids, currency, subtotal, discount, shipping, total. One unsent version per quote. A sent offer has every amount and date |
| `lines` | quote_id, version, position (1 to 100), product_id, option_id, name_ar, name_en, quantity (1 to 1,000,000), unit_price_halalas, total_halalas. Unique per version, product and option (`NULLS NOT DISTINCT`) |
| `minimums` | product_id, merchant_id, quantity: the minimum order. No row means 1 |
| `history` | quote_id (no foreign key, it outlives a deleted draft), at, side, store_id, actor, action, version, request_key, fingerprint. Unique per store and key |

- Id: `q-<Riyadh year>-<number of at least 5 digits>` from one sequence. The number people see is the id in capitals, as on S006. `lpad` cuts longer numbers, so pad only below 100,000.
- Amounts are `bigint` from 0 to 9007199254740991. Multiply as `numeric` in the check.
- Names are copied into the line, so a version stays readable when a product is renamed or deleted.

### States
`draft` (only the side that started it sees it), `requested`, `offered`, `accepted`, `declined`. `expired` is worked out when reading, not stored: the offer ends at midnight after `valid_until` in Riyadh.

### Steps
| Side | Step | Permissions | Allowed in |
|---|---|---|---|
| vendor | draft, send, delete | `vendor.quote.request` | own `draft` |
| vendor | accept | `vendor.quote.accept` | `offered`, not expired |
| vendor | decline | `vendor.quote.decline` | `requested`, `offered` |
| supplier | draft | `supplier.quote.write` | own `draft`, `requested`, `offered` |
| supplier | send | `supplier.quote.write` and `supplier.quote.send` | the same |
| supplier | delete | `supplier.quote.write` | own `draft` |
| supplier | decline | `supplier.quote.decline` | `requested`, `offered` |

Reading needs `vendor.quote.read` or `supplier.quote.read`. All eight names are kind `business`.

- `draft` and `send` both carry the whole form, so what is sent is what the person saw. The only difference: `send` needs every price, the shipping cost, the end date and the delivery time.
- One revision counter per side, raised by every change that side can see. A shared counter would tell the vendor that the supplier is preparing something.
- Every step takes a key (uuid). `pg_advisory_xact_lock` on store and key, then look in `history`: the same key and content returns the quote as it is now, other content returns `key_used`.
- Check everything before the first write. A function that returns an error normally still commits, so a row written before the check would stay.
- Take the store from `current_setting('souqak.merchant_id', true)`, never as an argument. Lock membership and store `FOR SHARE`, then the quote `FOR UPDATE`.

Outcomes: `ok`, `denied`, `missing`, `invalid` with a code per field (such as `lines.0.quantity`), `stale` with the current revision, `key_used`, `sent`, `closed`, `no_offer`, `expired`, `partner_inactive`.

### Accept, in one transaction
1. `souqak.orders`: id `so-<year>-<number>`, merchant = supplier, status `pending`, notes from the request.
2. `dashboard.activity`: area `supplier`, tab `orders`, the same id, status `pending`, Riyadh date, exact quantity and total, `active` true. This is what the supplier order list reads (`ea61c66a`, and `readDashboard` on main). Title: product names joined and cut to 256. Detail: the quote number.
3. The quote gets `accepted` and the order id.

`dashboard.activity` has forced row security and no insert policy, so even its owner cannot write. Add `CREATE POLICY ... FOR INSERT TO CURRENT_USER WITH CHECK (area = 'supplier' AND tab = 'orders')`. Tried on the embedded database: it works.

### Who and what can be chosen
- A vendor names a supplier by its public directory id. It must be active and listed in `directory.profiles`. The store id of a supplier is never shown to a vendor.
- A supplier can start a quote only for a store that has asked them before. Names only, no e-mail or phone.
- Vendors choose from the supplier's published products. Suppliers choose from all their own products that are not archived, and see their stock (`on_hand - held`).
- The minimum order is enforced for the vendor's request, not for the supplier's own offer.
- Names: a supplier from its directory profile. A vendor from `products.store_label`, otherwise the store id, because no real store name is stored. Keep this in one function.

### Server and routes
Follow `lib/server/products.ts`, with the corrections listed in piece 4's handoff: check input before permission, resolve the session again after reading the body, answer `{ quote }`, import `Query` from `db.ts`. The routes answer 404 until a launcher supplies the database.

| Route | Does |
|---|---|
| `/api/vendor/quotes/[store]`, `/api/supplier/quotes/[store]` | list (status, month, search, page, counts per status), create |
| `.../[store]/[quote]` | read, and every step |
| `/api/vendor/quotes/[store]/products/[supplier]` | products of a listed supplier, for V031 and V032 |
| `/api/supplier/quotes/[store]/products`, `.../traders` | the pickers of S007 and S003 |

The totals of a request are only approximate. Work them out when reading, with `calculateQuoteLines`.

## Facts found
- No older branch has server code for quotes. The old API examples have none either.
- `tests/fixtures/app-database.mjs` has `customers` and `prepare`, and `tests/app-database.mjs` shows how to run `createDatabase` on the embedded database with the shared login.
- Until `2026-12-23-permissions.sql` is in `backend/base`, the test setup needs a stand-in: create `souqak.permissions (name, kind)` and drop `memberships_permissions_check`. Never in the migration. Other suites that apply every migration fail on this branch until then.
- Checked on the embedded PostgreSQL 17.5: Riyadh dates, `NULLS NOT DISTINCT`, `hashtextextended`, `sha256`, advisory locks.

## Next step
1. Extract `calculateQuoteLines` and run the supplier quote tests.
2. Write the migration, then `tests/quotes.mjs` for the main path. Push, and send the first report.
3. Write `lib/server/quotes.ts`, the routes, the membership lines and `tests/quotes.test.ts`.
4. Prove: the main path, another store refused, a member without permission refused, double click, edit conflict, revise then accept the old version refused, expired refused, second decision refused, nothing left behind when a step fails, the order once in `readDashboard` with exact numbers, a sent version cannot change.
5. Break one check on purpose, see the test fail, put it back.
6. Type check, unit tests, embedded suites in parts. Scan, push, last report.

## To join
- Piece 5 (orders) and 11 (fulfilment): the accept step is the one place that creates the supplier order. Link: `sourcing.quotes.order_id`.
- Piece 7 (files): `attachment_ids` has no link. Refuse attachments with `not_supported` until a file check is supplied. The vendor must then be able to open them.
- Piece 8 and 13 (messages, notifications): every shared step leaves a line in `sourcing.history`.
- Piece 10 (options): `option_id` has no link. Refuse it until options exist. SKU comes from there too.
- Store settings: real store names and cities.
- Nobody edits the minimum order yet. It belongs on the supplier's product form (S009).

## For Saad to decide
Starting values in brackets.
- Which stores may a supplier offer to without being asked? (only stores that asked before)
- May a supplier withdraw or worsen an offer before its end date? (yes)
- VAT appears on no quote screen, so nothing about it is stored.
- Accepting does not hold or reduce the supplier's stock.

## Not tested
Nothing has been run for this piece except the small check of the embedded database above.
