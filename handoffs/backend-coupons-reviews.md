# Backend piece 19a: coupons and product reviews

**Closed since 23 December 2026:** Reading and writing reviews, votes and buyer photos answer 503 `stores_closed` until the server has `SOUQAK_PUBLIC_STORES=1` (`lib/server/access-switches.ts`). The functions ask too, not only the routes. It needs the owner's own yes.

- Status: coupon-try limit and own-review rule built and pushed on the branch, NOT joined: the Vice Head joins and pins the pilot list.
- Branch: `backend/coupons-reviews`, `backend/base` c230ebd3 merged.
- Owner session: backend builder for piece 19a. Reports go to the Backend Vice Head.
- Updated: 23 December 2026
- Migration: `db/migrations/2026-12-24-15-coupons-reviews.sql`, changed in place. Two more lines each in `2026-12-24-16-orders.sql` (`review_checkout`) and `2026-12-24-18-options-in-orders.sql` (`place_order`), so their pilot-list sums change too.

## Goal
Functions VEN-072, VEN-073, WEB-044, WEB-083. Screens V016, W024, W029, W036, W039.

## Limit on coupon tries (added 23 December)
- 10 different unknown codes in 15 minutes per person (`souqak.coupon_try_settings`), one count for `check_coupon`, the checkout review and `place_order`. Table `souqak.coupon_tries`.
- Only the answer `unknown` counts; the same code once; not with an empty basket; not text that cannot be a code.
- Then `too_many` with `retryAfterMs` for every code. `/api/shopper/coupon`: 429 and `Retry-After`. In the review it is `coupon.outcome`, the answer stays 200 and `review` null; without a code the basket works.
- A code that gave a discount is remembered for a day and is never blocked.
- The gate is inside `souqak.use_coupon`, so `checkout_quote` needs no change. **Whoever replaces `checkout_quote` keeps `coupon := souqak.use_coupon(new_id, choice->>'coupon', ...)`.** Whoever replaces `review_checkout` or `place_order` keeps `souqak.lock_coupon_tries()` before the rolled-back block and `souqak.note_coupon_try(...)` after it.

## Own reviews (added 23 December)
- An active member of the store, or of another store with the same owner (the team record's `owner` flag), gets `own` for write, edit, vote and photo changes; `mine.mayWrite` is false. A store without a team record counts by its members only.
- Somebody who left may again. Votes cast before joining stay.

## What has run (base 88da0d74)
| Check | Result |
|---|---|
| `tests/reviews.mjs`, `reviews.test.ts` | 11 of 11, counting the parent test |
| `tests/coupons.mjs`, `coupons.test.ts`, `membership.test.ts`, `reviews.mjs` together | Pass |
| orders, permissions, files, notifications, notices | 74 of 74 |
| product management, options (and orders), catalogue search, store settings, lists | 94 of 94 |
| All unit tests `tests/*.test.ts` | 613 of 613 |
| `npx tsc --noEmit`, `npm run build` | Pass |
| "Received" removed on purpose | 7 review tests failed |
| `tests/coupons-native.mjs` (two orders, last use) | NEVER RUN: needs the GitHub PostgreSQL |

## Must be joined
| What | Who |
|---|---|
| Store rating: in `store_card` (`2026-12-24-store-settings.sql`) replace `'rating', NULL` with `'rating', souqak.store_rating(owner_id)`. It answers `{ average, ratings, reviews, stars }`, average null while nobody rated | 19b |
| `subjectChecks` in `lib/server/notifications.ts` has no `review` line, so a review notice opens as `missing` | piece 13 |
| `lib/server/coupons.ts` has its own copy of the `lines` check: export `readLines` from `checkout-submission.ts` to replace it | Vice Head |

## Routes
All answer `{ result }` or `{ error }`; 404 `missing` without a database.
| Route | What |
|---|---|
| GET, POST `/api/vendor/coupons/[store]`, `.../[coupon]`, GET `.../uses` | The store's coupons |
| POST `/api/shopper/coupon` | `code`, `lines` as in checkout (left out: whole basket). `lines` answered as `{ slug, optionId, discountMinor }`. Unknown code: 409 `unknown` |
| GET `/api/reviews/[slug]` | For everybody: `stars`, `sort` (newest, highest, lowest, helpful), `page`, `size`. `mine` for a signed-in reader |
| POST `/api/reviews/[slug]` | `stars`, `text`, `photos` (up to 5 uploaded drafts, purpose `review-picture`) |
| POST `/api/shopper/reviews/[id]` | `{ action: "edit", revision, stars, text }` or `{ action: "vote", helpful }` |
| GET `/api/vendor/reviews/[store]`, POST `.../[id]` | List (`state`: waiting, answered), answer once (`revision`, `text`) |
| GET `/api/staff/reviews`, GET and POST `.../[id]` | List (also `hidden`), history, `{ action: "hide", revision, reason }` or `show` |

## Review rules
- Only after a part with the product is `completed`. One per person and product. Stars 1 to 5, text optional (2000).
- Editable for 30 days (`souqak.review_edit_period`), not while hidden. The store answers once. Staff hide with a reason and can show again.
- Hidden reviews leave the list, the average, the counts and their photos. Public answers carry no person, no order, no file name. `name` is null: the screen says "Verified buyer".
- The option bought is copied from the order line. The product cards' rating is the review average (view `public_catalog`, only that column).

## Settings for Saad (the builder's choices, none is his decision)
- 30 days to edit; stars without text allowed; the store's answer is final; up to 5 photos; both coupon limits optional.
- Should a buyer's name show on a review? Today: "Verified buyer".
- The coupon limit: 10 wrong codes in 15 minutes; an accepted code stays usable for a day.

## Known gaps
- The limit is per account: many accounts still guess many codes (registration is closed).
- V016 has no box for the discount value, smallest basket, per-person limit or products, and no start or stop button. No screen writes a review or shows the store's answer.
- Not tested: the native race, the routes in a running app, real photo upload (the tests insert the file rows).

## Contract with piece 5 (unchanged, now exact)
- `souqak.use_coupon(order_id text, code text, lines jsonb) returns jsonb`, called inside their transaction from their SECURITY DEFINER function. Not granted to the app login.
- `lines`: every line of the order, all stores: `[{"line":"1","productId":"p-..","amountMinor":2100}]`, where `amountMinor` is price times quantity.
- ok: `{"outcome":"ok","discountMinor":420,"currency":"SAR","lines":[{"line":"1","discountMinor":420}],"coupons":[{"id","merchantId","code","kind","value","discountMinor"}]}`. `lines` has one entry for every line sent, in the same order, with 0 for a line that loses nothing.
- Otherwise nothing is saved: `unknown, not_started, ended, stopped, used_up, used_by_you, below_minimum, not_applicable, invalid, denied`. `below_minimum` also carries `minimumMinor` and `basketMinor`.
- `souqak.release_coupon(order_id text)` gives the use back. It checks no person. Safe to repeat.
- To tell them: compare `discountMinor` with what the shopper saw. When two stores share a code, one of the two coupons can run out in between, and the answer is still `ok` with a smaller discount.
- V016 needs the orders. Join `souqak.coupon_uses` on order id and store, with `released_at IS NULL`.
- `coupon_uses.order_id` has no key to `shopper_orders` (this migration runs before theirs): nothing else checks it.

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

## Limits
PGlite only, no PostgreSQL server on this PC, no browser. Heavy commands through the queue. No pull request, merge into the base or release. The repository is public.
