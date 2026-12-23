# Backend piece 14: store application, staff review, support and disputes

- Status: steps 1 to 4 of the Vice Head's list are built, tested and pushed (`c1bc1bf7`). Step 5 (rows in `D:/Souqak-Setup/app/map/gaps.md`) waits for the Vice Head's answer on which rows.
- `backend/base` 63a598e9 is merged in. It holds the findings; steps 2 to 4 are not joined yet.
- Branch: `backend/applications-staff`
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
The Vice Head's order of 23 December, one push after each, then a report to them (under 200 words):
1. **Done:** files of applications and of case messages.
2. **Done (stock only).** `copy_team` writes the two `inventory.entitlements` rows for a member who holds `vendor.stock.write` and removes them when the right goes. Not written, because it needs more than the granted right (tell the Vice Head): dashboard (the home page asks for every tab of the area, and notifications, quotes, stores and opportunities have no right name) and appearance (no right name at all). Supplier stock has no team right name. The applications migration was edited, so its pin in `db/pilot/migrations.json` must be renewed.
3. **Done.** S009: a supplier approved through an application lists, adds, publishes and counts its own products, and they stay out of the public shop (test in `applications.mjs`). Still open, piece 10's file: stock per size or colour asks for `vendor.stock.write` (`set_option_stock`, `save_product_options`), which no supplier can hold. The day a store opened: `souqak.stores.opened_at`, set at approval, null for older stores; `readSetup` answers `openedAt`. The pieces behind V053, S004, S005 and I005 read the column.
4. **Not built (19b is stopped).** Needed: a `directory.profiles` row (kind supplier or factory) wants name and city in Arabic and English, a product list, and for a supplier category, rating and minimum order, for a factory capabilities, lead days and minimum units (`2026-12-13-directory-consent.sql`, `directory.project`). The application has one language of name and city and none of the rest. 19b must take these in its store settings, then make the profile; approval can hand over name, city, country, logo and cover.

Not now: the "Verified" mark. City lists stay with 19b. Product approval stays off.

First: `git fetch origin && git merge origin/backend/base`. It has steps 2 to 4 joined (`926972b5` or newer). The Vice Head changed one thing in the join: `ask` in `service.ts` no longer adds `service_private.` and piece 13 calls it, so every call names the schema.

## Files of piece 7, as built
- Gate `souqak.application_files` for `application-document` and `application-picture`: the applicant; staff only with the review right, status `submitted` or `refused`, and a `look` line at this version (`open_application` or `openDocument` writes it).
- `save_application` takes file ids. It attaches the drafts and deletes the files of the record that are no longer named (`keep_files`). There is no `FileCheck` in the server any more.
- Send and approve refuse (`invalid`, the field) when a named file is gone or refused by the scan. Approval hands documents to `store-document`/`documents`, logo and cover to `store-picture`/`logo` and `cover` (one file for both stays the logo). `store-picture` has no permissions until 19b sets its gate.
- After approval staff cannot open the documents: they are the store's. Giving staff that would be a new access.
- Case messages take `files`: up to 5 draft ids of the new purpose `case-attachment`. Gate `souqak.case_files`: the customer, the store's readers, the assignee after a look.

## Built in steps 2 to 4
- Routes use `lib/server/route.ts`; `serve` and `ask` in `service.ts` sit on it. Nobody signed in is 401 `signed_out`.
- Product approval, staff side: `lib/server/listings.ts`, `app/api/staff/listings`, `.../[product]`, `app/api/staff/listing-review`. The switch stays off. Staff have no right to see pictures of waiting products (new access, waits for Saad).
- Team: the trigger `copy_team` on `team_private.state` copies each added, changed or removed member into `souqak.memberships`. A new record is not copied. It does not give the older per-person rows (dashboard, inventory, appearance entitlements) to the new member.
- Support and disputes: `lib/server/support.ts`, routes `app/api/cases/[kind]`, `app/api/business/[store]/cases/[kind]`, `app/api/staff/cases/[kind]`, each also with `/[case]`. Staff POST on one case takes `words`+`key` (a message) or `action`+`revision` (a change). Disputes use the real order tables; an unpaid part is no order.

## What the findings changed
- F1: `change_staff` answers `last` (409) when a change would leave a right that nobody who may give rights holds.
- F2: `refuse` also from status `more`.
- F3: without the review right, `steps.documents` is a number and `look` lines have no note.
- F4: a lost COMMIT answer is `unconfirmed`.
- F5: `listStaff` and `changeStaff` carry `version` per person; `changeStaff` needs it ("0" for somebody new). Routes take `version`.
- F6: the setup step `documents` also counts `store-document` files at record `documents`.
- F7: `sent_steps` keeps what was sent; staff see only that.
- F8: decisions are always in the history; only `save` and `look` are limited to 100. A save that changes nothing leaves no line. No limit on saves yet.
- F9: the next page takes `after` and `afterAt` (the last row's id and `sentAt`).
- F10 holds, no code: a migration that adds a business name after the first approval must also give it to existing owners (`owner` in `team_private.state`).
- F11 does not hold now: this handoff describes the code.
- F12 holds and is open: no test with two real connections. No PostgreSQL server may run on this PC.

## What is built
| File | Holds |
|---|---|
| `db/migrations/2026-12-24-13-applications.sql` | Schema `service_private`: tables `applications` and `history`, and the functions |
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

## Support and disputes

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
23 December, files step: `applications.mjs` and `support.mjs` 34 passed; `files.mjs`, `files-routes.mjs`, `files.test.ts`, `permissions.mjs`, unit tests 90 passed; type check clean; the gates broken on purpose fail the tests (the own-person test in `keep_files` is also held by `attach_files`, so breaking it alone changes nothing).

Earlier, at `c1bc1bf7`:

| What | Result |
|---|---|
| `support.mjs`, `support.test.ts`, `applications.mjs`, `applications.test.ts`, `membership`, `permissions.mjs`, `orders.mjs`, `listing-review.mjs` | 98 passed, then one more support test added (7 of 7) |
| `product-management`, `shared-connection`, `stock-reservation`, `app-database` (before support) | passed |
| Type check | Clean |
| Checks broken on purpose (findings, own case, assignee, unpaid order, other customer, staff rights, team copy) | the tests fail |

## Not tested
- Two people at the same moment (one embedded connection). `team-repository.mjs`: needs a real PostgreSQL.
- The routes with a real session, and any screen.

## To report
- `db/pilot/migrations.json` needs the line for this migration (`pin-migrations.mjs`).
- The brief says staff belong to no store. The database does not enforce it. It only blocks deciding on one's own application.
- The database owner enters the first staff person. A staff name that a later piece adds must be entered for one person in the same way, because nobody can give a right they do not hold.
- Pieces that can join: 13 (tell the person about a decision), 19 (the approved application is the first content of the store profile, and `service_private.link_used` must know other links), 11 (shipping is set up).
- Settings for Saad: one open application at a time, the same steps for all four kinds, documents optional when sending, at most 100 documents, the activity and country lists, 5 GB and 3.1 MB.
