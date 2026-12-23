# Plan: how backend/base goes to main

23 December 2026, for the Head. Plan only: no pull request is open. Measured on `88da0d74` against main `491e136b`.
**Size:** about 22,400 lines without tests and handoffs, of which 13,500 are migrations. The 16,600 lines of tests go with their parts.

## 1. The parts, in this order

| Part | Holds | Lines | Reachable on main afterwards | Right that guards it | Stays closed because |
|---|---|---|---|---|---|
| 1 | One database connection, table of rights, answer form of routes | 870 | No new route. Changes code that main already uses (dashboards, stock, documents) | none new | no database is set |
| 2 | Tables for notices | 800 | nothing, tables only | `shopper.notification.*` | no route |
| 3 | Accounts, sign-in, basket on the shared connection | 2,050 | sign in, sign out, "who am I" | `shopper.basket.own` | no route registers anybody |
| 4 | Password change, two-step, own sessions | 1,130 | 8 routes under `account/security` | `shopper.security.read`, `shopper.password.*`, `shopper.two-step.change`, `shopper.session.end` | needs an account; two-step needs `SOUQAK_TWO_STEP_KEY`, set nowhere |
| 5 | Products, Souqak's approval | 1,290 | vendor product list and editing, staff approval | `vendor/supplier.catalog.*`, `staff.listing.*` | needs a membership; approval is a switch, off |
| 6 | Files | 1,520 | 3 file routes | right of each purpose, `shopper.file.own` | upload answers 503: storage and scanner are null in code |
| 7 | Store applications, staff, support, disputes | 1,840 | 14 routes | `shopper.application.own`, `*.support.*`, `*.dispute.*`, `staff.*` | nobody is staff; documents need uploads |
| 8 | Address book, profile, saved lists | 1,750 | 12 routes | `shopper.address/profile/saved/follow/search.own`, `*.favorite.own`, `investor.watchlist.own` | needs an account |
| 9 | Orders, simulated payment | 1,580 | checkout and own orders | `shopper.checkout.submit`, `shopper.order.read`, `vendor.order.read` | payment works only on a local http address, with its switch |
| 10 | Categories, options, public search | 2,350 | **3 public routes** (categories, filters, products), options | `vendor.taxonomy.*`, `*.stock.write` | public ones read published products only |
| 11 | Options in basket and order | 620 | nothing new | as 9 | as 9 |
| 12 | Quotes | 1,420 | 8 routes | `vendor.quote.*`, `supplier.quote.*` | needs a membership |
| 13 | Manufacturing | 1,550 | 4 routes | `supplier.manufacturing.*`, `factory.*` | needs a membership |
| 14 | Messages | 950 | 2 routes | `shopper.message.*`, `business.message.*` | needs an account. **No switch of its own** |
| 15 | Store settings, public store page | 2,180 | store settings, **public store page and content** | `vendor.store/locations/shipping/tax.*`, `staff.content.write` | only what a store published |
| 16 | Reading notices | 480 | 5 routes | `shopper.notification.*` | needs an account |

**The lock over all of them:** without `SOUQAK_DATABASE_URL` every new route answers 404. No file under `deploy/` sets it. I cannot see the private settings file on the server: GitHub & Deployment must confirm that it is not there.
Parts 3, 10 and 15 are the longest. If Quality wants smaller ones, 10 and 15 can each be cut in two (tables first, then server).

**Tried:** all 41 migrations apply in this order on an empty embedded database.
**It needs four small changes in the base first:** the migrations get names that follow this order (`2026-12-24-01-…` to `-21-…`, before the `2026-12-25-` names of 11, 16 and 17); `order_store_name` and the stores' `label` move into part 1; part 3 gets the simpler `request.ts` from before account security; part 11 becomes a file of its own.
**Not tried:** the test suites on each part alone. Each pull request must show that.
Two actions work only when a later part is in: approving a vendor (7 needs 15), a dispute about an order (7 needs 9). Both fail without saving anything and nobody can reach them before.

## 2. Databases that have the old migrations, and the way back

- A pilot database as main made it takes all new migrations, keeps its rows and gets the same rights as a new one: green on real PostgreSQL in pull request 176. For each part the same test runs with that part's end as its goal.
- A database that already took migrations from `backend/base` refuses the renamed ones. I know of none except throwaway ones. Frontend confirms before the renaming.
- From its merge on a migration is frozen. Every correction is a new file. So 11, 15, 16 and 17 no longer change old files.
- **Way back while no database is set:** revert the merge. Nothing else exists.
- **Way back with a database:** there are no scripts that undo a migration. A backup before the step, and restoring it, is the only way. Old code on a newer database is not tested. Both belong in the plan for the first database, before it is connected.

## 3. How app/base stays in step

- `backend/base` stays the base of all builders and of `app/base`. Parts are cut from it, never written anew, so Frontend waits for nothing.
- Frontend takes the renaming once, at a moment it chooses.
- After each merge I take main into `backend/base` at once and check that the difference became smaller by exactly that part. Corrections from a review go into the base first. After part 16 the difference must be empty, except for newer pieces.
- Pages follow their part: sign-in after 3, V056 after 5, checkout after 11.

## 4. Saad's questions

| Question | Blocks |
|---|---|
| Every confirmed account may buy and manage its own records | **Parts 2 to 16.** It was set as a condition for main. Part 1 is free if its one line for `shopper.basket.own` moves to part 3 |
| Code of 5 digits or a link, password from 8 or 12 | only opening registration and recovery |
| Staff may see pictures of waiting products | only switching the approval on |
| Payment, mail, SMS, storage and scanner companies | only opening each of them |
| 15 minutes stock hold, 7 days for returns, delivery prices, tax, commission | nothing: settings with starting values |
| Older owners do not get new rights | nothing now; before the first real store |
| Database checks required on main | nothing: I ask for no merge before all are green |

## 5. My proposal

1. The Head asks Saad the first question now: it is the only one that stops the order.
2. When 6 and 19a are joined, I make the four changes in one commit in the base, with the full check and 176.
3. Part 1 is the first pull request. It is small, needs no answer, and is the only part that touches code main already uses, so Quality should look hardest there.
4. Then one part at a time, each only after the one before is merged. New access is named in every request.
