# Backend piece 5: one order record, place an order, simulated payment

- Status: active, 23 December 2026. Built. The tables and functions are in `backend/base` since e82499e6. **After that join `product_is_ordered` changed, and the server part and routes are new: join again.**
- Branch: `backend/orders`, with `backend/base` 2bc8e5e1 merged. Reports go to the Backend Vice Head (thread named in the brief).
- Migration: `db/migrations/2026-12-24-16-orders.sql`, SHA-256 with LF line ends `f3a23cbe7df2d9438a5fe469fd31b797e912f5d66d8649dd134a8cc4b97939b2`.

## What pieces 11, 15, 16 and 17 may use
Everything is in schema `souqak`. The app login has no right on the tables or on the functions of the second table. Use them
inside your own `SECURITY DEFINER` functions, in a migration `2026-12-25-...`, after your own permission check.

| Table | What it holds |
|---|---|
| `shopper_orders` | One row per order: `id`, `account_id`, `status`, `delivery`, `ship_to`, `bill_to`, amounts, `placed_at`, `paid_at`, `revision` |
| `shopper_order_stores` | One part per store, key (`order_id`, `merchant_id`): `status`, `coupon_code`, amounts, `expected_on`, `received_at`, `placed_at`, `revision` |
| `shopper_order_lines` | Key (`order_id`, `merchant_id`, `line`), numbered from 1 in each store: `product_id`, names, option (empty until piece 10), `quantity`, `unit_price_minor`, `original_price_minor`, `discount_minor` of the whole line |
| `shopper_order_payments` | One row per order: `provider` simulated, `method`, `amount_minor`, `status`, `started_at`, `ended_at` |
| `shopper_order_history` | Who, when, which status, which store. Triggers write it: never insert here yourself |

Amounts are whole halalas (`items_minor`, `savings_minor`, `discount_minor`, `shipping_minor`, `tax_minor`, `total_minor`), currency SAR.
`total = items - discount + shipping + tax`. Savings are information and are not taken off again.

| Function | Answer | For |
|---|---|---|
| `store_order_view(order_id text, merchant_id text)` | jsonb of that part, or NULL when it is missing or unpaid. No phone, no billing address | every answer to a store |
| `order_view(order_id text)` | jsonb of the whole order | the shopper who owns it only. Check `account_id = request_user()` first |
| `order_part_may_move(was text, becomes text)` | boolean | 11 and 15 may replace the body |
| `delivery_quote(store text, service text, address jsonb)` | one row `price_minor bigint, expected_on date`, or no row: not deliverable, and then nobody can order | 11 replaces the body. `address` is `ship_to`, or NULL before one is chosen |
| `order_store_name(store text)` | one row `name_ar, name_en` | 19b replaces the body |
| `product_is_ordered(product_id text)` | boolean: an order that waits for its payment or is paid. An attempt that ended unpaid does not count | piece 4 |

**States of a part:** `unpaid` → `new` → `accepted` → `shipped` → `completed`. `new` and `accepted` may also become `cancelled`.
Every other step raises SQLSTATE 23514. `unpaid` becomes `new` only through the payment. Read the parts with `status <> 'unpaid'` and you never count a sale nobody paid.
**States of an order:** `awaiting_payment`, then `paid`, `payment_failed`, `abandoned` or `expired`. It stays `paid` whatever happens to its parts.
**States of a payment:** `processing`, then `succeeded`, `failed`, `abandoned` or `expired`. There is no `refunded`: piece 16 keeps refunds in its own ledger.

**To move a part:** `SELECT ... FOR UPDATE` the part, compare `revision` with the one the person saw (different: answer `stale`), then `UPDATE ... SET status`.
Triggers raise the revision, set `received_at` at `completed`, write the history line and, at `cancelled`, put the pieces back in stock.

| Piece | Joins like this |
|---|---|
| 11 shipping | Moves parts to `accepted`, `shipped`, `completed`. Replaces `delivery_quote`. Keeps parcels in its own table with the key of the part |
| 15 cancelling, returns | Cancels by moving the part. A return points at a line and counts its days from `received_at`. A return does not restock by itself |
| 16 money | A sale is a part that is not `unpaid`. Its money is the part's `total_minor`, its moment the order's `paid_at` |
| 17 reports | Parts by `merchant_id` and `placed_at` (indexed), lines by `product_id` (indexed). Leave out `unpaid` and `cancelled` |

## What the server calls (piece 5 only, by the app login)
| Function | Outcomes besides `denied` |
|---|---|
| `review_checkout(choice jsonb)` | `ok` with `review`, `open` with `order`, `empty`, `missing` or `stale` with `field` |
| `place_order(key uuid, seen text, choice jsonb)` | `ok`, `open`, `empty`, `changed` with `review`, `conflict`, `unavailable`, `missing` or `stale` with `field`, `invalid` |
| `settle_simulated_payment(order_id text, result text)` | `ok`, `conflict` with `order`, `missing`, `invalid`. Result: `succeeded`, `failed`, `abandoned` |
| `read_order(id)`, `read_attempt(key uuid)` | `ok` with `order`, `missing` |
| `list_orders(status, page, size)`, `list_store_orders(status, page, size)` | `ok` with `page` |
| `read_store_order(id)` | `ok` with `order`, `missing`. Needs `vendor.order.read` |
| `expire_unpaid_orders(batch)` | the number of orders that ended |

`choice`: `lines` (the ticked lines, each `{slug, optionId}`, `optionId` null without options; left out: the whole basket), `delivery` (`standard`, `express`, `same-day`), `coupon`, `address` and `billing` (each `{id, revision}` from the address book), `method`.

## Checked on 23 December, embedded PostgreSQL
| Check | Result |
|---|---|
| `tests/orders.mjs` (18 with a whole purchase through the routes), `orders.test.ts` (8), `product-management`, `permissions`, `shopper-basket`, `stock-reservation`, and `orders.mjs` again with the real coupon functions of 19a in a copy | 93 of 93, on base 2bc8e5e1 |
| 30 migrations on an empty database as the ordinary owner | Pass. `db/pilot/migrations.json` still has the old checksum of this migration: the Vice Head changes it |
| Type check | Pass |
| Four server rules broken on purpose | All four noticed: `unconfirmed`, store permission, signed out while sending, the review's form |
| Seven rules broken on purpose in copies | All seven noticed: owner of an order, owner of an attempt, unpaid part hidden, coupon given back, store permission, missing charge, phone hidden from a store |
| Lists with 20,000 orders in one store and 200 for one person | 20 to 100 ms on this busy PC. A person with 19,800 orders: over a second, because their status is worked out for each |

## The routes, for Frontend
Under `app/api/shopper`, in the shared form of `lib/server/route.ts`: `{ result }`, or `{ error }` with `fields`, `field`, `revision`, `order` or `review` beside it.
**Payment is closed unless `SOUQAK_SIMULATED_PAYMENT=1`, and closed whatever is set when `SOUQAK_ORIGIN` is not plain http on this computer or `SOUQAK_PREVIEW_MODE` is set.** Then placing and paying answer 503 `payment_closed` and hold no stock, and the review says `payment: null` (open: `"simulated"`).
Each line of a review and of an order has `optionId`, `optionAr`, `optionEn`, null without options.
404 `missing` without a database. A signed-out person gets 401 `signed_out`.

| Route | Sends | Answers |
|---|---|---|
| POST `checkout` | `lines`, `delivery`, `coupon`, `address`, `billing`, `method`, all optional | The review: lines, prices, deliveries, `review` (null: cannot be bought now). 409 `open` with `order`, 409 `empty`, 404 `missing` or 409 `stale` with `field` |
| POST `orders` | The same, with `delivery`, `address` and `method` required, plus `key` (a new UUID for each attempt) and `review` | The order. 409 `changed` with the new `review`; `open`, `empty`, `conflict`, `stale` |
| GET `checkout/[key]` | | The order of that attempt. 404: nothing was saved, so the same key may be sent again |
| POST `orders/[id]/payment` | SIMULATED: `result` is `succeeded`, `failed` or `abandoned` | The order. 409 `conflict` with `order`: it had ended otherwise |
| GET `orders` | `status`, `page`, `size` (at most 50) in the address | `{ orders, total, page, size }`, newest first, without attempts that ended unpaid |
| GET `orders/[id]` | | The order |

503 `unconfirmed`: saved or not, nobody knows. Read the attempt or the order again. Never pay twice and never show a success.
A store reads with `listStoreOrders(member, search)` and `readStoreOrder(member, id)` from `lib/server/orders.ts`. Its route belongs to pieces 11 and 21.

## Next step
1. Piece 4 changes one condition in `hold_stock` and in `checkout_quote` (`souqak.open_shops`), on `backend/product-editing`. Do not edit those two places here. Take that version.
2. When piece 19a is joined, `tests/orders.mjs` uses its real coupon functions by itself, and the stand-in in the test can go.
3. `GET orders` works out the status of each order of the person. With thousands of orders for one person, store it instead.

## Changed against the design below
- 23 December: a store never receives the customer's phone, email or picture. A safe default from the Head until Saad decides, in one place: `store_order_view`.
- 23 December: addresses come only from the address book (`copy_delivery`), as copies in `ship_to` and `bill_to`. A typed address is not accepted. Without `billing` the bill goes to the delivery address.
- No `stale` outcome and no basket version from the page. The fingerprint `review` covers lines, prices and charges, so an unrelated change of the basket does not disturb an order. Any relevant one answers `changed` with a fresh review.
- Lines are numbered inside each store, key (order_id, merchant_id, line). One numbering would show a store that others are in the order. The `line` that `use_coupon` receives is the place in the list it is given.
- Cancelling a paid part puts its pieces back in stock by a trigger. Whoever cancels only changes the status.
- `souqak.product_is_ordered(product_id)` is created here. It does not count open holds, because `tests/stock-reservation.mjs` deletes a product with a hold. Piece 4 must call it in `change_product` and `keep_ordered_products`: until then an ordered draft can still be deleted.
- The server asks `expire_unpaid_orders(20)` before a review and before an order. A timer is not needed for correctness.

## The order, from the Souqak Head
> You build piece 5 of the backend: ONE ORDER RECORD, PLACE AN ORDER, SIMULATED PAYMENT STEP (functions WEB-042, WEB-053, WEB-055, WEB-060, WEB-061, WEB-074; screens W022, W036, W039 to W044, W046 to W048).
> Read D:/Souqak-Setup/backend/BRIEF.md first: rules, base branch, queue, limits and who gets your report.
> Yours: lib/server/orders.ts, lib/server/checkout-submission.ts, their routes under app/api/shopper, one migration, tests. Look first at 2ad94d0c (place an order), 53a96572 (price check) and the order SQL already on main; reuse, do not start a second order model.
> It must do: turn the signed-in shopper's basket into one order with lines per store; check price and stock again at that moment; hold stock with the existing reservation code; a simulated payment that can succeed, fail or be abandoned, and releases the stock when it does not succeed; a double click makes one order; the result page, the order list and the order detail read this record; each store sees only its own lines.
> Pieces 11 (shipping), 15 (returns), 16 (money ledger), 17 (reports) and the reviews wait for your tables. So push the tables with states and the main path FIRST and report them at once, then finish the rest.

Acceptance, from `docs/function-board/plan.json` on branch `docs/head-coordination`:

| Function | Must be true |
|---|---|
| WEB-042 | An unavailable purchase is explained. Payment and order state stay unchanged |
| WEB-053 | Lines and totals match the selection. A missing charge prevents the final confirmation |
| WEB-055 | Processing differs from confirmed. An uncertain result never starts a second charge and never shows success |
| WEB-060 | Only the own orders, or an empty list |
| WEB-061 | The selected own order opens. Another person's order reveals nothing |
| WEB-074 | The answer is lost after the commit: the same order opens again, with one reservation and one payment. Another basket on the same attempt is refused |

An older plan of the Vice Head said one store per order. The Head's order above is newer and says one order with lines per store: follow the Head.

## What the screens need (read from `public/review-gallery`, no need to read them again)
The samples show dollars. Souqak shows riyals.

| Screen | Fields and actions |
|---|---|
| W036 basket | A tick for each store and each line: only ticked lines are bought. Unit price and original price |
| W039, W040 delivery | Standard (5 to 7 business days, free), express (1 to 3 days, 5.99), same day (order before 12:00, 12.99), a pickup switch. Name, phone, full address. Summary: subtotal with number of items, savings, shipping, tax ("shown at payment"), discount code, total |
| W041, W042 payment | Google Pay, Apple Pay, PayPal, credit card. "Code applied", "You got 20% off" |
| W043, W044 result | Processing, then a receipt: order number `#ORD-...`, first item "and 2 others", total, method, ship to |
| W046 list | Tabs all, confirmed, packing, shipped, completed, cancelled. Card: number, expected arrival, status, store, item, total, payer, ship to |
| W047, W048 detail | Steps awaiting confirmation, packing, out for delivery, completed. Items by store with the option text ("Natural, Medium"), date placed, expected delivery, "can be cancelled before the seller confirms", button "Order received" |
| V011, V012 store side | Number, customer name and phone, price, discount code, price after discount, status new, processing, completed, cancelled, date, products, payment method |

## What the code already has
- **Pattern to follow:** `lib/server/products.ts`, `app/api/vendor/products/[store]/route.ts`, `db/migrations/2026-12-24-10-product-management.sql`, `tests/products.test.ts`, `tests/product-management.mjs`. Read them again after merging the base, because piece 4 changed them.
- **Stock holds:** `souqak.reserve_basket_stock` (current body in `2026-12-21-synthetic-checkout.sql`) and `souqak.release_basket_stock` (`2026-12-15-stock-reservation.sql`). Both ask the gate `inventory.lock_basket_stock_permission`, which compares `identities.principal` with `session_user` and needs one row per store in `inventory.basket_stock_entitlements`. A person of the app login has no principal, so they can never pass it.
- `inventory.basket_stock_holds` has the key (account, request_key): one hold for each key, so every order line needs its own uuid. A person has at most one open hold per product and per slug.
- **Basket:** `souqak.shopper_baskets.revision` and `souqak.shopper_items` (quantity is NULL for an item that is only saved). No basket route exists.
- `souqak.shopper_catalog` shows published products of active stores. `souqak.basket_product_identities` survives the deletion of a product.
- A store has no name in the database, only `products.store_label` in one language.
- **Older checkout code to borrow from:** `git show 2ad94d0c:lib/server/checkout-submission.ts` (that commit is NOT on this branch, so the file is new here; it has the outcomes, and checks the permission before and after the query). On this branch: `basket-price-check.ts` (says only unknown, out of stock, insufficient or sufficient, never the number in stock), `checkout-review.ts` (a missing charge is shown as unavailable, never as free), the `local-shopper-*` readers.
- The newer `lib/server/db.ts` in `backend/base` has `isCommitUnknown(error)`: the write may be saved or not. That is the uncertain result of WEB-055. Answer `uncertain` with the request key and let the page ask for the outcome of that key. Never repeat the write.

**The four older order tables stay, with their readers.** Proposal for the report:

| Table | Today | Later |
|---|---|---|
| `souqak.orders` | Wholesale order stub, documents, the investor's count | Stays the wholesale order, not for shoppers |
| `dashboard.activity` | Sample rows for the dashboards | Piece 17 reads the new store part instead |
| `inventory.checkout_orders` | Written by `souqak.submit_basket_checkout`: one store, no prices | Retire when no route calls that function |
| `aftercare_private.orders` | Synthetic orders for cancelling and returns | Piece 15 points its requests at the new store part and lines |

## Design (the builder's choices, not Saad's decisions; nothing is built)

### Tables
Schema `souqak`. Row rules on, no direct grants, only `SECURITY DEFINER` functions with a fixed `search_path`. Money is bigint halalas plus a currency.

| Table | Columns |
|---|---|
| `shopper_orders` | id, account_id, request_key uuid (unique per account), request digest, basket_revision, status, held_until, delivery, ship_to jsonb copy, address_id (no link), totals (items, savings, discount, shipping, tax, total), currency, placed_at, paid_at, revision |
| `shopper_order_stores` | key (order_id, merchant_id). Store name in ar and en, status, the same totals for this store, coupon code and id (no link), expected_on, received_at, revision |
| `shopper_order_lines` | key (order_id, line). merchant_id, product_id, slug, name_ar, name_en, option_id (no link), option text ar and en, quantity, unit price, original price, discount of this line, hold_key uuid |
| `shopper_order_payments` | key order_id. provider `simulated`, method (`card`, `apple_pay`, `google_pay`, `paypal`), amount, currency, status, started_at, ended_at. No card field anywhere |
| `shopper_order_history` | Who, when, what, which store. Written by triggers. An expiry is written as `system`, never as the shopper whose request found it |
| `order_settings` | One row: hold_minutes 15, tax_basis_points 0 |
| `delivery_services` | standard 0, express 599, sameday 1299, with the days and "before 12:00 Riyadh" |

The id is the order number: `ord-261223-7k3m9qxt`, the Riyadh date and 8 random characters, shown in upper case with `#`. Take the low 5 bits of bytes 8 to 15 of `gen_random_uuid()`; no extension is needed.

### States
- Order: `awaiting_payment`, then `paid`, `payment_failed`, `abandoned` or `expired`.
- Store part: `unpaid`, then `new`, `accepted`, `shipped`, `completed`, or `cancelled`. A never-paid order keeps its parts `unpaid`, so pieces 11, 15, 16 and 17 can read the store part alone and never count an unpaid sale.
- `completed` means received, and sets `received_at`. Reviews and the 7 days for returns start there.
- Shown to the shopper: the least advanced part that is not cancelled. All parts cancelled means cancelled.
- Words: `new` is "Awaiting confirmation" (tab confirmed), `accepted` is packing, `shipped` is out for delivery. For the store, `accepted` and `shipped` are both "Processing".

### Stock
- Move the body of both functions into internal `inventory` functions without the gate, and leave the public ones as gate plus call. One body, no copy. No pushed backend branch changes these two functions (checked 23 December); look again before writing.
- Do NOT loosen the gate and do NOT register `shopper.stock.*` as shopper permissions: `tests/stock-reservation.mjs` and `tests/app-database.mjs` expect `denied`.
- Add an internal "spend" for a paid order: on_hand and held go down by the quantity, hold_count by one, revision up, the hold is closed.

### Place an order: one SQL function
1. Permission, then lock the own basket row.
2. The same key: same content returns the same order, other content answers `conflict`.
3. `stale` when the basket version differs.
4. An open unpaid order of this shopper answers `open` with its id. An overdue one is expired first. Then expire a limited number of other overdue orders (SKIP LOCKED).
5. Lock products and stores, then stock rows, always in product order.
6. Check price and availability again. The page sends back a `review` token (SHA-256 of lines, prices and charges). A difference answers `changed` with the fresh review.
7. Use the coupon, write the rows, hold every line, start the payment, write the history.

Any failure leaves nothing behind and names the lines with availability words only. An optional list `lines` selects the ticked lines and also serves "Buy now".

### Settle the payment
- Separate transaction. Lock basket, order, then stock in product order.
- Succeeded: spend the stock, order `paid`, parts `new`, take the bought quantities out of the basket and raise its version.
- Failed or abandoned: release stock and coupon once, keep the basket. Trying again means a new key and a new order.
- After `held_until` the order is expired, also when the payment says yes.
- The same result twice returns the same answer. A different later result gets a clear conflict with the real state.
- `souqak.expire_unpaid_orders(limit)` exists for a timed job. Nothing calls it yet.

### Routes under `app/api/shopper`, closed with 404 until a database is configured
| Route | Does |
|---|---|
| POST `checkout` | Review with prices, charges and the token. Changes nothing |
| GET `checkout/[key]` | The outcome of one attempt |
| POST and GET `orders` | Place an order; the list by tab and page |
| GET `orders/[id]` | Detail |
| POST `orders/[id]/payment` | The simulated result |

The store side gets database and server functions only: its own part, no total of the whole order, no sign of other stores. Its route belongs to pieces 11 and 21.

### Permissions
Shopper: `shopper.checkout.submit`, `shopper.order.read`. Business: `vendor.order.read`. Insert them in the migration (`ON CONFLICT DO NOTHING`) and add the same names to `lib/membership.ts`, one per line. Nobody receives a business permission automatically.

## Joins with other pieces
| Piece | What |
|---|---|
| 4 permissions | `2026-12-24-02-permissions.sql` is joined in the Vice Head's local `backend/base` (34b38ef9) but was not pushed when this was written. `shopperPermits` comes with it |
| 4 products | `souqak.change_product` and `souqak.keep_ordered_products` look only at `inventory.checkout_orders` and open holds. They must also look at `shopper_order_lines` |
| 9 addresses | A SQL function will return a copy of the person's own address by id, inside the order's transaction. Until then the server takes that call as a parameter |
| 10 options | Stock per option. The two "one open hold per product" indexes must then include the option |
| 11 shipping | Replaces one small function that prices a delivery per store. Moves parts to accepted and shipped |
| 15, 16, 17 | Read the store part, the lines and the payment row |
| 19a coupons | See below. Its migration sorts before mine |
| 19b store settings | Store names in both languages |

**Coupons, agreed by message:** `souqak.use_coupon(order_id text, code text, lines jsonb) returns jsonb`, called inside my transaction from my `SECURITY DEFINER` function. `lines` is every line of all stores: `[{"line":"1","productId":"p-..","amountMinor":2100}]`, amount is price times quantity.
ok gives `discountMinor`, `currency`, `lines[{line, discountMinor}]` and `coupons[{id, merchantId, code, kind, value, discountMinor}]`; the lines add up exactly. Otherwise nothing is saved and the outcome is `unknown, not_started, ended, stopped, used_up, used_by_you, below_minimum, not_applicable, invalid` or `denied`.
It locks the coupon until commit, so the payment stays outside. `souqak.release_coupon(order_id text)` gives the use back and is safe to repeat: call it wherever stock is released.
Guard both with `to_regprocedure` while they are absent. A full discount can make the total 0. The review can show the discount with their `check_coupon(code, picked slugs)`.
**Reviews** read: who bought which product, in which order line, and `completed` as "received". Their function `souqak.received_purchase(person, product)` waits for these tables.

## Tests to write
- Use `customers` and `prepare` from `tests/fixtures/app-database.mjs` with the real `lib/server/db.ts`, as `tests/app-database.mjs` does.
- Until the base has the permission table, wrap the `exec` given to `prepare` so that it creates a stand-in just before my migration. Test only. Other suites that apply every migration fail on this branch until then: expected.
- The good path with two stores; another customer, another store and a member without the permission are refused, by the server and by the database alone.
- Same key twice: one order, one hold per line, one payment. Same key with another basket: conflict.
- Price changed after the review; stock gone on the second line: no order, no hold, no history left.
- Failed and abandoned return the stock once; settling twice; success after the hold ended; the released stock can be bought again.
- The answer to the commit is lost: `uncertain`, then the same key finds the one order.
- Two people buying the last piece at the same moment needs real PostgreSQL. It runs only on GitHub and cannot be proven on this PC.

## For the report: settings that need Saad
Stock is held 15 minutes. Tax is 0. Delivery costs 0, 5.99 and 12.99 riyals and is charged per store. Same day means before 12:00 Riyadh. Pickup is not offered until stores have locations. One unpaid order per shopper at a time.

## Not tested or not certain
- Two people buying the last piece at the same moment, and deadlocks: only real PostgreSQL can show that, on GitHub.
- Names from pieces 9, 10 and 11 are proposals until their branches are pushed.

## Approvals given
None. No pull request, merge, release or online database. The repository is public: no secret and no customer data.
