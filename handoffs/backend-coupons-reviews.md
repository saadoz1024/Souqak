# Backend piece 19a: coupons and product reviews

- Status: active. The design is finished. NO CODE IS WRITTEN YET.
- Branch: `backend/coupons-reviews`, from `backend/base` at `ee2dca56`
- Owner session: backend builder for piece 19a. Reports go to the Backend Vice Head
- Updated: 23 December 2026

## Goal
Functions VEN-072, VEN-073, WEB-044, WEB-083. Screens V016, W024, W029, W036, W039.
- **Coupons:** a store makes one (percent or amount, start and end, smallest basket, uses in total and per person, all or some products), stops it and sees its use. A check gives the exact discount per line in whole minor units, with the rounding written down and tested. A use is counted once with the order, also when two people take the last one at the same moment.
- **Reviews:** only a person who received the product, one per product, stars and text, editable for a while. The store answers once. Staff hide one with a reason. The average and the counts per star are exact.

## Files
Mine: `lib/server/coupons.ts`, `lib/server/reviews.ts`, one small shared helper for the routes, routes below, `db/migrations/2026-12-24-coupons-reviews.sql`, `tests/coupons.test.ts`, `tests/reviews.test.ts`, `tests/coupons.mjs`, `tests/reviews.mjs`, `tests/coupons-native.mjs`, new lines in `lib/membership.ts`.
Read the backend brief again before starting: the migration name and the permission rules were added on 23 December.

## Next step, in this order
1. `git fetch`, then look whether `backend/base` holds `2026-12-23-permissions.sql`. Merge the base only when the Vice Head says so.
2. Write the migration: coupons first, then reviews.
3. Write `coupons.ts`, its routes and tests. Push. Send the FIRST report: others wait for the tables and `use_coupon`.
4. Write `reviews.ts`, its routes and tests. Push.
5. Look at the tables that pieces 5, 7, 9 and 14 have pushed and fill the join points that are ready.
6. Break one check on purpose, see the test fail, put it back. Type check, unit tests, build. Send the last report.

`npm ci` is done in this worktree, PGlite included.

## What the screens show
| Screen | Fields and states |
|---|---|
| V016 | Form: name, code, type (amount or percent), maximum uses, start date, end date, save. Search box. Rows are orders: number, customer, price, code with value (`$GKT$ - 20%` or none), price after, status. Numbered pages, total, 10 per page |
| W024, W029 | Average out of 5.0, number of reviews and number of ratings (two numbers), count for each star. Filter by star, sort by newest. Each review: name, picture or initials, stars, date, "Verified buyer", colour and size bought, text, buyer photos, helpful and not helpful with counts (one choice), show all |
| W036, W039 | Only "you can apply a promo code in the next step". W036 has a tick for each line |
| W042 | The code box itself: "Code applied", "You got 20% off". So a check must return the kind and the value |

## Contract sent to piece 5 (do not change it without telling them)
- `souqak.use_coupon(order_id text, code text, lines jsonb) returns jsonb`. Called inside their transaction from their SECURITY DEFINER function. Not granted to the app login.
- `lines`: every line of the order, all stores: `[{"line":"1","productId":"p-..","amountMinor":2100}]`, where `amountMinor` is price times quantity.
- ok: `{"outcome":"ok","discountMinor":420,"currency":"SAR","lines":[{"line":"1","discountMinor":420}],"coupons":[{"id","merchantId","code","kind","value","discountMinor"}]}`
- Otherwise nothing is saved: `unknown, not_started, ended, stopped, used_up, used_by_you, below_minimum, not_applicable, invalid, denied`. `below_minimum` also carries `minimumMinor` and `basketMinor`.
- `souqak.release_coupon(order_id text)` gives the use back. It checks no person, because an expiry job has none. Safe to repeat.
- They were asked for: who bought which product, in which order line, and a state that means "received".

## Coupon design
**Tables** (row security on, no grants, reached only through functions): `souqak.coupons`, `souqak.coupon_products`, `souqak.coupon_uses`, `souqak.coupon_history`.
- `coupon_products` and the reviews point to `souqak.basket_product_identities (product_id, merchant_id)`, not to `products`. That proves the product belongs to the store, and a deleted draft product does not break anything.
- `coupon_uses`: primary key (order_id, coupon_id), person, store, code, kind and value as they were, the store's total before the coupon, the discount, the discount per line, used_at, released_at. `order_id` has no link yet.

**Rules**
- A code is unique inside one store. The order has one code box, so the code applies to every store in the basket that has it: each coupon to its own store's lines, each counted once.
- Code: trimmed, NFKC, Arabic digits to 0-9, upper case, then `^[A-Z0-9$_-]{3,30}$`.
- States: draft, active, stopped. Shown as draft, scheduled, running, ended, used_up, stopped. Saving makes a draft (VEN-073). Start from draft or stopped, refused after the end date. Stop from active. Editing a running coupon needs publish as well as write.
- Dates, not times, as on the screen: `startsOn` and `endsOn`, both days included, in Riyadh days: `(moment AT TIME ZONE 'Asia/Riyadh')::date`. PGlite knows the zone (checked). An inner function takes the moment as a parameter, so tests can stand at 20:59:59Z and 21:00:00Z.
- Percent is a whole number from 1 to 100. An amount is at least 1 halala, counts once per order and never exceeds the lines it applies to.
- Smallest basket: all lines of this store at today's selling price, before the coupon, without shipping and tax. Other stores' lines do not count.
- An empty limit means no limit. A draft answers `unknown` to a shopper. A discount of 0 answers `not_applicable`, so no use is wasted.

**Rounding.** The total discount comes first: percent of the lines it applies to, to the nearest halala, a half goes up for the shopper. Then it is spread by line total: each share is cut down to whole halalas, and the halalas left over go one by one to the lines with the largest cut-off part, the earlier line first on a tie. The lines always add up to the total and no line goes below zero. Use `numeric` with `div` and `mod`: bigint overflows. One SQL function does this for both the check and the use.

**The last one.** Lock the coupons with `ORDER BY id FOR NO KEY UPDATE`, then count the uses in the NEXT statement. The second person waits, then sees the first use. Count from `coupon_uses`, keep no counter.

**Repeats.** The same order with the same code returns the stored result. After a release the same order may take it again, with all checks. Creating takes a uuid key and the id is `c-<key>`: same content gives the same coupon, other content gives a conflict.

**Functions:** `create_coupon`, `change_coupon` (edit, start, stop, with the version), `list_coupons` (search, state, page, size, total), `read_coupon` (uses with price before, discount and price after, page, history), `check_coupon(code, picked slugs)`, `use_coupon`, `release_coupon`. The store always comes from `current_setting('souqak.merchant_id', true)`, never from a parameter. One gate locks the membership and store rows FOR SHARE and then asks `souqak.allowed`.
`check_coupon` reads the person's own basket and prices in the database, through one function `souqak.coupon_basket(picked)`. The browser never sends a price.

## Review design
**Tables:** `souqak.reviews`, `souqak.review_votes`, `souqak.review_history`.
- One per person and product (unique). Whole stars 1 to 5. Text is optional, because W024 counts ratings and reviews separately. Up to 2000 characters, line breaks allowed, other control characters refused.
- The text is kept as written, with its language (`ar` or `en`).
- Kept from the purchase: order id, line id and the options bought, for the colour and size on the screen.
- Editable for 30 days after writing, from one function `souqak.review_edit_period()`. Not editable while hidden.
- The store answers once and cannot change it. Staff hide with a reason and can show again. Hidden reviews leave the list, the average and the counts.
- Edit, answer, hide and show carry the version. Writing twice with the same content returns the same review.
- Average: `round(sum / count, 1)` in `numeric`, always computed from the visible rows. The totals stay those of the whole product when a filter is on.
- Public reading works without a person and never returns a person's id. A signed-in reader also gets `mine`: may write, or the own review.
- Helpful or not: one vote per person, changeable, not on the own review.

**Product rating on the cards.** Do not write `products.rating` from a trigger: it raises the product's version and gives vendors false conflicts. Change the view `souqak.public_catalog` by reading `pg_get_viewdef`, replacing `p.rating` with `coalesce(<average>, p.rating)`, and stopping if the text does not match. Never restate the view: other pieces may change it too. A test must check the catalogue, so a later piece that erases this is noticed.

## Join points
Each is one small function that refuses until the other piece is there. Tests replace it with a stand-in.
| Function | Until joined | Comes from |
|---|---|---|
| `souqak.received_purchase(person, product)` | returns nothing, nobody can write | pieces 5 and 11 |
| `souqak.may_moderate_reviews()` | false | piece 14, staff rights |
| `souqak.public_name(person)` | null, the screen says "Verified buyer" | piece 9, already pushed to `backend/people-lists` |
| `souqak.review_photos_ok(person, ids)` | only an empty list | piece 7 |
| `souqak.coupon_basket(picked)` | price of the product | piece 10, price of the chosen option |

## Permissions
- business: `vendor.coupon.read`, `vendor.coupon.write`, `vendor.coupon.publish` (start and stop), `vendor.review.answer`
- shopper: `shopper.coupon.use`, `shopper.review.write`, `shopper.review.vote`
- staff: decided by piece 14
- In the migration: `INSERT INTO souqak.permissions (name, kind) VALUES (...)`. In `lib/membership.ts`: `privateActions` and `shopperActions`, one name per line. `shopperActions` and `shopperPermits` arrive with piece 4 (branch `backend/permission-list`).
- Nobody receives a permission automatically.

## Routes
`vendor/coupons/[store]` and `vendor/coupons/[store]/[coupon]`, `shopper/coupon`, `reviews/[product]` (by slug), `vendor/reviews/[store]/[review]`, `staff/reviews/[review]`, all under `app/api`. Closed with 404 until a launcher supplies the database, as the products route is.
What the Vice Head asked of piece 4 applies here from the start: check input before permission, resolve the session again after reading the body, answer `{ coupon }` and not `{ result }`, say `required` when a field is absent, history in the names of the API, export no unused types.

## Tests to write
- Use `customers` and `prepare` from `tests/fixtures/app-database.mjs`, `createDatabase` from `lib/server/db.ts` and the PGlite `poolFor` of `tests/app-database.mjs`.
- Until the base has the permissions table: wrap the `exec` given to `prepare`, so that it creates a stand-in just before the file that contains `INSERT INTO souqak.permissions`. Test only. Delete it after the merge.
- Until then the other suites that apply every migration fail on this branch. That is expected.
- Coupons: the good path, another store, a member without the permission (server and database), double click, edit conflict, nothing left when a later step fails, midnight in Riyadh, both limits, release, two stores with the same code, and many random baskets against a separate BigInt calculation.
- Reviews: not received, second review, edit after the period, answer twice, hide and show, exact average and counts, filter and sort, another person's review, no person id in the public answer.
- `tests/coupons-native.mjs`: two people take the last use at the same moment. It needs real PostgreSQL, so it runs only on GitHub, with a pull request to `main`. It cannot be proven on this PC. Say so in the report.
- Run `tests/coupons.mjs` and `tests/reviews.mjs` side by side, through the queue.

## To report
- Settings for Saad: 30 days to edit a review, stars without text allowed, the store's answer is final, both limits optional.
- V016 has no box for the discount value, smallest basket, uses per person or products, and no start or stop button.
- No screen has a place to write a review or shows the store's answer.
- A code can be guessed: there is no limit on wrong tries yet.

## Approvals given
None. The rules above are the builder's choices, not Saad's decisions.

## Limits
PGlite only, no PostgreSQL server on this PC, no browser. Heavy commands through the queue, each under about 100 seconds. No subagents, workflows or threads. No pull request, merge or release. Do not edit `lib/server/db.ts`, `package.json`, the lock file, `db/pilot/migrations.json`, `lib/dashboard-server.ts`, pages or the gallery. The repository is public.
