# Backend piece 5: one order record, place an order, simulated payment

- Status: paused on 23 December 2026, 01:29 Amman, on the Head's order. Not complete. Tables, checkout, simulated payment and reading are written in SQL. Server code and routes are written, their tests are not.
- Branch: `backend/orders`, with `backend/base` 88a5486c merged. Reports go to the Backend Vice Head (thread named in the brief). Updated: 23 December 2026.
- Permission or product code from other pieces is not edited here, only `lib/membership.ts` (three names).

## Where it stands
| Part | State |
|---|---|
| `db/migrations/2026-12-24-orders.sql` | Written. The head of the file says how other pieces join |
| `tests/orders.mjs`, `tests/fixtures/embedded-app.mjs` | Main path tested. The fixture runs the real `db.ts` on PGlite, and `app.loseNextCommit = true` loses one COMMIT answer |
| `lib/server/orders.ts`, `checkout-submission.ts`, `simulated-payment.ts`, five routes in `app/api/shopper` | Written. NOT run by any test yet |
| `souqak.read_order`, `read_attempt`, `list_orders`, `read_store_order`, `list_store_orders` | Written. NOT called by any test yet |
| Coupon calls | Written against the agreed contract. NOT tested: needs a stand-in `souqak.use_coupon(order_id text, code text, lines jsonb)` and `souqak.release_coupon(order_id text)` in the test |

## Checked
| Check | Result |
|---|---|
| `tests/orders.mjs`, final table shape | 10 of 10, counting the parent |
| `stock-reservation`, `app-database`, `permissions` | 26 of 26. Run before the lines were numbered per store and before the reading functions. The stock functions have not changed since |
| `shopper-basket`, `product-management` | 24 of 24, at the same moment |
| Type check with the server code and the routes | Pass |
| Four rules broken on purpose in a copy | All four noticed, on the table shape before the last change |

## Found in the last session, nothing of it changed yet
No test has run since `backend/base` 88a5486c (staff permissions) was merged. The merge had no conflicts. Do these before the list below:
1. **`node tools/test-db.mjs` stops on this branch, before any suite.** It looks for the text `@electric-sql/pglite` in each `tests/*.mjs`, and `tests/orders.mjs` reaches PGlite only through the fixture. Let the test create the `PGlite` and pass it to `embeddedApp`. Check with `node tools/test-db.mjs embedded --list`.
2. Rename the answer `uncertain` to `unconfirmed`, the word in the brief.
3. Refusals in `createOrderDoor` have an empty body. The shared form is `{ error }`: 401 `signed_out`, 403 `denied`, 404 `missing`, 413 `too_large`, 415 and unreadable JSON `not_json`. `lib/server/route.ts` (piece 2) is on `origin/backend/sign-in`, not in the base. Once it is there, use it instead of the door. Its `send` does not carry `order` and `review`; its `refuse(status, code, more)` can.
4. The lists call `order_time`, `order_status`, `order_steps`, `order_lines_view`, `order_view` and `store_order_view` for every row. They are SQL functions, and the brief asks for plpgsql there. Not measured: `test-results/measure-lists.mjs` (local, not in Git) was stopped in the queue.

Joins, looked up on 23 December: no pushed branch of piece 4 calls `product_is_ordered`. Piece 19a has pushed `use_coupon` and `release_coupon` (`origin/backend/coupons-reviews`, 2763d77b). By reading, they match the calls here; they have not run together.

## Next step, in this order
1. Extend `tests/orders.mjs`: the three reading functions for shoppers, the two for stores (own part only, no line number or total that shows another store, a member without `vendor.order.read` refused by server and database, unpaid part invisible), the lost COMMIT for placing and for paying, coupons with the stand-in (used once, given back on failure and expiry, a review uses nothing up), tax and a missing charge, same day after its hour, quantity raised during the payment, a saved item that stays saved.
2. Write `tests/orders.test.ts` (unit): field errors, every refusal and its HTTP status, 404 without a database, 401, 403 for a wrong origin, 415, `uncertain` never looks like success.
3. Run all older embedded suites in parts through the queue: `node tools/test-db.mjs embedded --shard=1/4` and so on. `node tools/test-db.mjs migrations` ends with an error about the pilot list until the Vice Head adds the file: expected.
4. Break rules on purpose in a copy (put the copy in `test-results/`, which Git ignores, because Node refuses TypeScript below `node_modules`). Done so far for the owner check, the price check, the late yes and the restock: all four were noticed.
5. Add the migration's SHA-256 with LF line ends to this file, push, last report.

## Changed against the design below
- No `stale` outcome and no basket version from the page. The fingerprint `review` covers lines, prices and charges, so an unrelated change of the basket does not disturb an order. Any relevant one answers `changed` with a fresh review.
- Lines are numbered inside each store, key (order_id, merchant_id, line). One numbering would show a store that others are in the order. The `line` that `use_coupon` receives is the place in the list it is given.
- Cancelling a paid part puts its pieces back in stock by a trigger. Whoever cancels only changes the status.
- Small functions that another piece replaces: `order_address(choice)` (9), `delivery_quote(store, service, address)` (11), `order_store_name(store)` (19b), `order_part_may_move(was, becomes)` (11, 15).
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
- **Pattern to follow:** `lib/server/products.ts`, `app/api/vendor/products/[store]/route.ts`, `db/migrations/2026-12-23-product-management.sql`, `tests/products.test.ts`, `tests/product-management.mjs`. Read them again after merging the base, because piece 4 changed them.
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

Any failure leaves nothing behind and names the lines with availability words only. An optional list of slugs selects the ticked lines and also serves "Buy now".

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
| 4 permissions | `2026-12-23-permissions.sql` is joined in the Vice Head's local `backend/base` (34b38ef9) but was not pushed when this was written. `shopperPermits` comes with it |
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
