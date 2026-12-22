# Backend piece 19a: coupons and product reviews

- Status: paused on the Head's request (23 December, 01:29). Coupons work on the embedded database, one test still to be confirmed. Reviews are a draft that has NEVER RUN.
- Branch: `backend/coupons-reviews`. It holds `backend/base` up to `88a5486c`.
- Owner session: backend builder for piece 19a. Reports go to the Backend Vice Head.
- Updated: 23 December 2026, 01:30

## Goal
Functions VEN-072, VEN-073, WEB-044, WEB-083. Screens V016, W024, W029, W036, W039.
- **Coupons:** a store makes one (percent or amount, start and end, smallest basket, uses in total and per person, all or some products), stops it and sees its use. A check gives the exact discount per line in whole minor units, with the rounding written down and tested. A use is counted once with the order, also when two people take the last one at the same moment.
- **Reviews:** only a person who received the product, one per product, stars and text, editable for a while. The store answers once. Staff hide one with a reason. The average and the counts per star are exact.

## What has run
| Check | Result |
|---|---|
| `tests/coupons.mjs` | 21 of 22 checks passed on the merged base. The lock check failed: it could not find `get_raw_page`. Fixed in the test, NOT run again |
| `tests/coupons.test.ts` and `tests/membership.test.ts` | 26 of 26, after the last code change |
| `tests/permissions.mjs`, `tests/product-management.mjs` | 9 of 9 and 11 of 11, counting the parent test |
| `npx tsc --noEmit` | 4 errors, all in the field rules of `coupons-reviews-http.ts`. Fixed, NOT run again |
| Build, two people taking the last use at once, everything about reviews | Never run |

## Next step, in this order
1. Merge `origin/backend/base`. Through the queue: `tests/coupons.mjs` and `npx tsc --noEmit`. Command: `sh D:/Souqak-Setup/backend/slot.sh timeout 80 node --test --test-timeout=70000 tests/coupons.mjs`. Waits were up to 15 minutes.
2. When `lib/server/route.ts` is in the base (it is on `backend/sign-in`, bb82dca6): `git apply handoffs/backend-coupons-reviews-draft.patch`, then delete the patch file. Without `route.ts` the new helper cannot be loaded. The patch changes two files:
   - the migration: the reviews SQL; an own store gate `souqak.may_act_for_store(permission)`, because piece 4 plans to drop the store argument of `may_change_catalog`; plpgsql for functions that a list calls for every row, as the brief asks;
   - `lib/server/coupons-reviews-http.ts`: built on `route.ts`. `ask` returns its `Result`, and `serve` answers `{ result }`.
3. Change `lib/server/coupons.ts` and both coupon tests to `Result` and `{ result }`, the form the brief asks for in every route. TODAY THE COUPON ROUTES STILL ANSWER WITHOUT `{ result }`. `send` drops extra numbers, so answer `below_minimum` with `refuse(409, ...)` and its `minimumMinor` and `basketMinor`. The new `serve` looks the person up once; the old one did it again after the body, and a unit test covers that. Decide which stays.
4. Add the four review names of the patch to `lib/membership.ts`.
5. Write `lib/server/reviews.ts`, the routes and `tests/reviews.mjs`. Run them.
6. Write `tests/coupons-native.mjs` for the race, after `tests/app-database-native.mjs`. It runs only on GitHub.
7. Fill the join points, break one check on purpose, type check, unit tests, build, last report.

## Files
| File | State |
|---|---|
| `db/migrations/2026-12-24-coupons-reviews.sql` | Coupons complete and applied in the tests. Reviews missing, see the patch |
| `lib/server/coupons-reviews-http.ts` | Shared by both: field rules, `ask`, `serve`, refusal words with their HTTP status |
| `lib/server/coupons.ts` | Works, still needs the common answer form |
| `handoffs/backend-coupons-reviews-draft.patch` | Draft of the reviews SQL and the new helper. Never run |
| `app/api/vendor/coupons/[store]`, `.../[coupon]`, `.../uses`, `app/api/shopper/coupon` | Complete. 404 while `app()` is null |
| `lib/membership.ts` | Four coupon names added. The review names are still missing |
| `tests/coupons.test.ts` | 8 of 8 pass |
| `tests/coupons.mjs`, `tests/fixtures/coupons-reviews.mjs` | 21 of 22 checks passed, see above |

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

## Review design (SQL in the patch, never run)
Where the patch differs from the design below, the patch is newer:
- No columns for photos or language. The language follows from the first letter. `photos` is an empty list and `name` is null until pieces 7 and 9 are joined, so `public_name` and `review_photos_ok` do not exist.
- The list holds reviews with text; the average and the counts hold every rating. Sort: newest, highest, lowest, helpful.
- `received_purchase` reads piece 5's draft tables `shopper_orders`, `shopper_order_stores` (`received_at`) and `shopper_order_lines` when they exist. Check the names once they are pushed.
- Extra lists for the store and the staff, so that they can find a review. Refusals: `not_received`, `exists`, `closed`, `hidden`, `answered`, `own`, `stale`, `missing`, `denied`.
- Open question for Saad: may a member of a store review its own products? Today nothing stops it.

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
