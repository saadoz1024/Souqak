# Backend piece 19a: coupons and product reviews

- Status: active. Coupons are WRITTEN BUT NEVER RUN on a database. Reviews are designed, not written.
- Branch: `backend/coupons-reviews`. It holds `backend/base` up to `7557ae04`.
- Owner session: backend builder for piece 19a. Reports go to the Backend Vice Head.
- Updated: 23 December 2026, 01:15

## Goal
Functions VEN-072, VEN-073, WEB-044, WEB-083. Screens V016, W024, W029, W036, W039.
- **Coupons:** a store makes one (percent or amount, start and end, smallest basket, uses in total and per person, all or some products), stops it and sees its use. A check gives the exact discount per line in whole minor units, with the rounding written down and tested. A use is counted once with the order, also when two people take the last one at the same moment.
- **Reviews:** only a person who received the product, one per product, stars and text, editable for a while. The store answers once. Staff hide one with a reason. The average and the counts per star are exact.

## Next step, in this order
1. `git fetch origin && git merge origin/backend/base` (`88a5486c` or newer: it adds the `staff` kind). `lib/membership.ts` may conflict: keep both sides.
2. Run the coupon tests for the FIRST time: `sh D:/Souqak-Setup/backend/slot.sh timeout 80 node --test --test-timeout=70000 tests/coupons.mjs`. Keep the time limit inside the queue, as here, and run it in the background: the wait was more than seven minutes. Expect mistakes, in the SQL and in the tests.
3. Then `tests/permissions.mjs`, `tests/product-management.mjs`, and `npx tsc --noEmit` through the queue. The type check has not run either.
4. Push. Send the FIRST report: piece 5 waits for `use_coupon` and `release_coupon`.
5. Write `tests/coupons-native.mjs`: two people take the last use at the same moment. Follow `tests/app-database-native.mjs`. It runs only on GitHub.
6. Write the reviews: SQL in the same migration, `lib/server/reviews.ts`, routes, tests. Push.
7. Look at the tables that pieces 5, 7, 9 and 14 have pushed and fill the join points that are ready.
8. Break one check on purpose, see the test fail, put it back. Type check, unit tests, build. Send the last report.

## Files
| File | State |
|---|---|
| `db/migrations/2026-12-24-coupons-reviews.sql` | Coupons complete, reviews missing. Never applied |
| `lib/server/coupons-reviews-http.ts` | Shared by both: field rules, `ask`, `serve`, refusal words with their HTTP status |
| `lib/server/coupons.ts` | Complete |
| `app/api/vendor/coupons/[store]`, `.../[coupon]`, `.../uses`, `app/api/shopper/coupon` | Complete. 404 while `app()` is null |
| `lib/membership.ts` | Four coupon names added. The review names are still missing |
| `tests/coupons.test.ts` | 8 of 8 pass |
| `tests/coupons.mjs`, `tests/fixtures/coupons-reviews.mjs` | Written, never run to the end |

## What the screens show
| Screen | Fields and states |
|---|---|
| V016 | Form: name, code, type (amount or percent), maximum uses, start date, end date, save. Search box. Rows are orders: number, customer, price, code with value (`$GKT$ - 20%` or none), price after, status. Numbered pages, total, 10 per page |
| W024, W029 | Average out of 5.0, number of reviews and number of ratings (two numbers), count for each star. Filter by star, sort by newest. Each review: name, picture or initials, stars, date, "Verified buyer", colour and size bought, text, buyer photos, helpful and not helpful with counts (one choice), show all |
| W036, W039 | Only "you can apply a promo code in the next step". W036 has a tick for each line |
| W042 | The code box itself: "Code applied", "You got 20% off". So a check must return the kind and the value |

## Contract with piece 5 (unchanged, now exact)
- `souqak.use_coupon(order_id text, code text, lines jsonb) returns jsonb`, called inside their transaction from their SECURITY DEFINER function. Not granted to the app login.
- `lines`: every line of the order, all stores: `[{"line":"1","productId":"p-..","amountMinor":2100}]`, where `amountMinor` is price times quantity.
- ok: `{"outcome":"ok","discountMinor":420,"currency":"SAR","lines":[{"line":"1","discountMinor":420}],"coupons":[{"id","merchantId","code","kind","value","discountMinor"}]}`. `lines` has one entry for every line sent, in the same order, with 0 for a line that loses nothing.
- Otherwise nothing is saved: `unknown, not_started, ended, stopped, used_up, used_by_you, below_minimum, not_applicable, invalid, denied`. `below_minimum` also carries `minimumMinor` and `basketMinor`.
- `souqak.release_coupon(order_id text)` gives the use back. It checks no person. Safe to repeat.
- To tell them: compare `discountMinor` with what the shopper saw. When two stores share a code, one of the two coupons can run out in between, and the answer is still `ok` with a smaller discount.
- To tell them: V016 needs their orders. Join `souqak.coupon_uses` on order id and store, with `released_at IS NULL`.
- They were asked for: who bought which product, in which order line, and a state that means "received".

## Coupon design, as written
- One code per store. The order has one code box, so a code applies to every store in the basket that has it, each coupon to its own store's lines. When none applies, the shopper hears the reason closest to working.
- `souqak.coupon_code()` is the only place that spells a code. Then `^[A-Z0-9$_-]{3,30}$`.
- `souqak.coupon_shares()` is the only place that rounds, `souqak.weigh_coupons()` the only place that decides. The check and the use both call them.
- States in the table: draft, active, stopped. Shown: draft, scheduled, running, used_up, ended, stopped.
- Dates are days in Riyadh, both included. `use_coupon_at` takes the moment, for tests only.
- The last use: `use_coupon_at` locks the coupons `ORDER BY id FOR NO KEY UPDATE` and counts in a LATER statement. Do not join those two statements.
- `coupon_uses` has its own id and a unique index on (order, coupon) for uses that are not released. A released row stays as a record.
- The write gate is the existing `souqak.may_change_catalog(store, permission)`, with the store from `current_setting('souqak.merchant_id', true)`.
- Creating takes a uuid key and the id is `c-<key>`. The first history line holds the sent fields, and a repeat is compared with it.
- Refusal words for the store: `stale`, `conflict` (key used for something else), `active` (already started), `inactive` (not running), `ended`. Field words: `taken`, `unknown`, `before_start`. `unconfirmed`: the change may be saved or not, check before trying again.

## Review design (not written)
**Tables:** `souqak.reviews`, `souqak.review_votes`, `souqak.review_history`. Products are linked through `souqak.basket_product_identities (product_id, merchant_id)`.
- One per person and product (unique). Whole stars 1 to 5. Text is optional, because W024 counts ratings and reviews separately. Up to 2000 characters, line breaks allowed, other control characters refused (`text(2000, { lines: true })` exists).
- The text is kept as written, with its language (`ar` or `en`).
- Kept from the purchase: order id, line id and the options bought, for the colour and size on the screen.
- Editable for 30 days after writing, from one function `souqak.review_edit_period()`. Not editable while hidden.
- The store answers once and cannot change it. Staff hide with a reason and can show again. Hidden reviews leave the list, the average and the counts.
- Edit, answer, hide and show carry the version. Writing twice with the same content returns the same review.
- Average: `round(sum / count, 1)` in `numeric`, always computed from the visible rows. The totals stay those of the whole product when a filter is on.
- Public reading works without a person (`guest` from `app()`) and never returns a person's id. A signed-in reader also gets `mine`: may write, or the own review.
- Helpful or not: one vote per person, changeable, not on the own review.

**Product rating on the cards.** Do not write `products.rating` from a trigger: it raises the product's version and gives vendors false conflicts. Change the view `souqak.public_catalog` by reading `pg_get_viewdef`, replacing `p.rating` with `coalesce(<average>, p.rating)`, and stopping if the text does not match. Never restate the view: other pieces may change it too. A test must check the catalogue, so a later piece that erases this is noticed.

## Join points
Each is one small function that refuses until the other piece is there. Tests replace it with a stand-in.
| Function | Until joined | Comes from |
|---|---|---|
| `souqak.received_purchase(person, product)` | returns nothing, nobody can write | pieces 5 and 11 |
| `souqak.public_name(person)` | null, the screen says "Verified buyer" | piece 9, still a design |
| `souqak.review_photos_ok(person, ids)` | only an empty list | piece 7 |
| `souqak.coupon_basket(picked)`, written | price of the product | piece 10, price of the chosen option |

Hiding needs no join point any more: use `souqak.staff_allowed('staff.review.hide')`, `staffActions` and `staffPermits`. Piece 14 gives the right to people.

## Permissions
- business: `vendor.coupon.read`, `vendor.coupon.write`, `vendor.coupon.publish` (start, stop, and edit while started), later `vendor.review.answer`
- shopper: `shopper.coupon.use`, later `shopper.review.write`, `shopper.review.vote`
- staff: later `staff.review.hide`
- Nobody receives a permission automatically.

## Routes still to write
`reviews/[product]` (by slug), `vendor/reviews/[store]/[review]`, `staff/reviews/[review]`, under `app/api`, with `app()` from `lib/server/request.ts` like the coupon routes.

## Tests still to write
- Reviews: not received, second review, edit after the period, answer twice, hide and show, exact average and counts, filter and sort, another person's review, no person id in the public answer.
- The coupon race on GitHub. It cannot be proven on this PC. Say so in the report.

## To report
- Settings for Saad: 30 days to edit a review, stars without text allowed, the store's answer is final, both coupon limits optional.
- V016 has no box for the discount value, smallest basket, uses per person or products, and no start or stop button.
- No screen has a place to write a review or shows the store's answer.
- A code can be guessed: there is no limit on wrong tries yet.
- The Vice Head adds the migration's line to `db/pilot/migrations.json`. Until then the pilot list check fails on this branch.
- The queue for backend jobs is full of demo jobs: 41 of 59 waiting processes at 01:10.

## Approvals given
None for the product rules: they are the builder's choices, not Saad's decisions. The Vice Head accepted the design on 23 December.

## Limits
PGlite only, no PostgreSQL server on this PC, no browser. Heavy commands through the queue, each under about 100 seconds. No subagents, workflows or threads. No pull request, merge into the base or release. Do not edit `lib/server/db.ts`, `package.json`, the lock file, `db/pilot/migrations.json`, `lib/dashboard-server.ts`, pages or the gallery. The repository is public.
