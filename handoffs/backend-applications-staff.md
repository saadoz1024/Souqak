# Backend piece 14: store application, staff review, support and disputes

- Status: paused on 23 December, 01:30, because only 12 sessions may work. Whoever continues is called back by the Head.
- **Last tested commit: `e5420a65`.** After it, the SQL for support and disputes was written and has NEVER run, not even once. Do not join a newer commit into `backend/base` before its tests pass.
- Applications, staff review, staff rights and setup progress are built and tested. Support and disputes: only the SQL and the permission names exist. The listing review is not started.
- Branch: `backend/applications-staff`, with `backend/base` 88a5486c merged in
- Updated: 2026-12-23
- Reports to the Backend Vice Head. The backend brief holds the rules: one builder, no subagents, no workflows, also when the session has them switched on.
- Running version: none. Every route answers 404 until signing in with stored accounts is joined.

## Goal
- A person applies as vendor, supplier, factory or investor, saves each step and comes back later. **Built.**
- Souqak staff see waiting applications, ask for more, approve or refuse with a reason. **Built.**
- Approving creates the business and the owner's membership exactly once. **Built.**
- Setup progress for the vendor home page. **Built.**
- Staff rights are given and withdrawn with a history line. **Built.**
- A customer or a business opens a support case. Staff answer and close it. **SQL written, never run.**
- A dispute about an order holds both sides' words and the staff decision. No money moves. **SQL written, never run.**
- Staff approve a product before it is published, as a setting that starts off (OPS-002). **Not started, do it last.**

Functions: VEN-001, VEN-006, OPS-001, OPS-002, OPS-003, OPS-004, OPS-009.

## Next step
1. When the Vice Head says that `lib/server/route.ts` is in `backend/base`: merge, then take `stop`, `readJson`, `send` and `failed` from it, and remove `readJson`, `reply` and the origin checks from `lib/server/service.ts`. `serve`, `ask` and the field checks stay on top. In `ask`, a lost COMMIT answer is `unconfirmed`, not `unavailable` (`isCommitUnknown` in `lib/server/db.ts`), and only the error's code is logged.
2. Support and disputes. The SQL is in the migration, from the heading "Support cases and disputes". First load it once (`tests/applications.mjs` opens every migration) and repair what fails. The test "no app role reaches the tables" lists each function with its role and will fail until the eight new ones are added to it. Then write `lib/server/support.ts`, the routes, `tests/support.mjs` and `tests/support.test.ts`, as planned below.
3. Files: when piece 7 is in the base as `2026-12-23-shared-files.sql`, join it as described below.
4. Listing review: thin staff routes over piece 4's functions. On 23 December they were not in `backend/base`, and `origin/backend/product-options` held only a handoff.
5. Break checks on purpose. Two are proven: without the `own` test in `decide_application`, and without the line in `open_application`, the right tests fail. Three were prepared but the queue took too long, so they did NOT run: the right in `change_staff` (`beyond`), the staff right in `decide_application`, and `repeated`. Do it in a copy inside the worktree (`.mut/<n>` with `lib`, `db/migrations`, `tests/fixtures` and the test), never in the real file.
6. Last report, under 200 words.

## What is built
| File | Holds |
|---|---|
| `db/migrations/2026-12-24-applications.sql` | Schema `service_private`: tables `applications` and `history`, and the functions |
| `lib/server/service.ts` | Shared by this piece: `Result`, `ask` (one database function), field checks, `serve` (request checks) |
| `lib/server/applications.ts` | The person's side, the field checks per step, and the setup list |
| `lib/server/staff.ts` | Review of applications, and staff rights |
| `app/api/applications`, `app/api/vendor/setup/[store]`, `app/api/staff/applications`, `app/api/staff/people` | Routes. They take the person from `app()` in `lib/server/request.ts` |
| `tests/applications.mjs` (embedded database), `tests/applications.test.ts` (unit) | Tests |
| `tests/fixtures/service-database.mjs` | Opens the embedded database with every migration. Use it for `tests/support.mjs` too |

How it works, where the code does not say it:
- The answer of a database function is `{outcome, ...}`. A wrong field answers `{outcome: invalid, fields: {name: code}}`.
- The link is also the id of the new store. It is reserved from sending until a refusal. "Used" means: a store, a basket identity, a directory identifier, a team record or another sent application.
- A repeat by the same person from the same version gets the first answer and leaves one line. Anyone else gets `stale`.
- Documents are optional when sending. Opening a document needs `staff.application.review`, opening the application only `staff.application.read`. Both leave the line `look`.
- `change_staff` has `give`, `withdraw` and `end`. Whoever makes the change cannot change themselves, so one person who may give rights always remains.

## Decisions of the Backend Vice Head, 23 December
- The staff table comes from piece 4 (`a00ed522`, now in the base). A new owner gets every business right whose first word is the kind or `business`, plus the older rights. Confirmed.
- Only the server names the active store: no `set_config` in functions. `who.staff(headers)` gives `granted`; no function of this piece reads it.
- Files belong to a store OR a person. My purposes are `application-document` and `application-picture`, both personal. I set the gate in my own migration: the applicant, and staff with the review right, nobody else. On approval call `souqak.hand_over_files(ids, store_id, 'store-picture', parent)` in the same transaction, null means done. The documents stay with the application. Until piece 7 is in the base the check stays a parameter and files are refused as `not_supported`.
- Support and disputes keep their own messages. Piece 8 has no subject for them.
- Listing review (OPS-002): piece 4 owns `staff.listing.review`, `staff.listing.manage`, `souqak.waiting_listings(after_id, most)`, `souqak.decide_listing(product_id, revision, approve, reason)` and `souqak.set_listing_review(is_on)`. I own the staff routes. I asked piece 4 for the answer `own` for a member of the product's store, and for the same outcomes as mine.

## Design of support and disputes (mine, not yet reviewed)
Written in the migration:
- `cases`: one table for both. A case is open while `outcome` is null. `waiting_since` says since when somebody waits for Souqak, for the 24 hours.
- `case_messages`: side, author, key, words, files. It only grows. A message raises the version, so nobody decides without having read it.
- No table for closings, unlike the first plan: each decision and its words are a line in `history`, so earlier ones stay.
- `order_customer(order_id, store)` answers null for now. Piece 5 replaces it with `CREATE OR REPLACE`, as it does with `souqak.product_is_ordered`. Its migration runs after this one. In its tables: `shopper_orders.account_id`, joined with `shopper_order_stores`. The owner of that answer should also say whether an unpaid order counts.

Planned, not written:
- `lib/server/support.ts`: checks `shopperPermits`, `permits` or `staffPermits`, then `ask`. The person acts for a store when a store is given. A new outcome `reused` (409, the key was used for another message) must be added to `statuses` in `service.ts`.
- Routes, with kind `support` or `dispute`: `app/api/cases/[kind]`, `app/api/business/[store]/cases/[kind]`, `app/api/staff/cases/[kind]`, each also with `/[case]`.
- Files of a message: refused as `not_supported` until piece 7. Its purpose list has none for a case, so this migration must add one.
- Tests: the good path of both kinds; another customer, store and a member without the right; staff who take part (`own`); an earlier assignee; double click and a reused key; `stale` after a new message; reopening; nothing left after a failed step. In the test, replace `order_customer` with an invented one.

Permissions, also in `lib/membership.ts`:
- Shopper: `shopper.support.own`, `shopper.dispute.own`.
- Business: `business.support.read`, `business.support.write`, `business.dispute.read`, `business.dispute.write`.
- Staff: `staff.support.read`, `.answer` and `.assign`, `staff.dispute.read`, `.decide` and `.assign`.

Rules:
- Topics of W046 and W051: shipping, orders, account, technical, returns, payment. Reply promised within 24 hours.
- Opening and each message take a key. Support has one party, a dispute has the customer and the store.
- Staff take an unassigned case. Only the assignee reads, answers and closes it. Reassigning needs a reason and ends the earlier person's access.
- A dispute ends for the `customer`, the `business` or `shared`. Someone with `staff.dispute.assign` can reopen it with a reason.
- Staff cannot decide a case where they are the customer or a member of the store.
- The customer and store of an order come from piece 5 as a check function. Without it no dispute can be opened.

## Checked
Last run on 23 December at `e5420a65`, with `backend/base` 88a5486c merged in. Nothing ran after the SQL for support and disputes was added:

| What | Result |
|---|---|
| Embedded database: `tests/applications.mjs`, `tests/permissions.mjs`, `tests/product-management.mjs` | 37 passed, 0 failed |
| Unit tests: `tests/applications.test.ts`, `tests/membership.test.ts`, `tests/products.test.ts` | 28 passed, 0 failed |
| Type check | Clean |

## Not tested
- Everything about support and disputes: the migration was not loaded, and types, unit and database tests did not run after the change.
- Two people at the same moment. The embedded database has one connection, so locks were read, not run.
- The routes with a real session, and any screen.

## To report
- `db/pilot/migrations.json` needs the line for this migration (`pin-migrations.mjs`).
- The brief says staff belong to no store. The database does not enforce it. It only blocks deciding on one's own application.
- The database owner enters the first staff person. A staff name that a later piece adds must be entered for one person in the same way, because nobody can give a right they do not hold.
- Not seen anywhere: who copies an accepted team member from `team_private.state` to `souqak.memberships`. Approval writes both, the team code writes only the first.
- Pieces that can join: 13 (tell the person about a decision), 19 (the approved application is the first content of the store profile, and `service_private.link_used` must know other links), 11 (shipping is set up).
- Settings for Saad: one open application at a time, the same steps for all four kinds, documents optional when sending, at most 100 documents, the activity and country lists, 5 GB and 3.1 MB.
