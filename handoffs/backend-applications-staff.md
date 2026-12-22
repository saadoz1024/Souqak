# Backend piece 14: store application, staff review, support and disputes

- Status: active. Read and designed. Nothing is built and no test has run.
- Branch: `backend/applications-staff`, from `backend/base` ee2dca56
- Updated: 2026-12-23
- Reports to the Backend Vice Head. The backend brief holds the rules: one builder, no subagents, no workflows.

## Goal
- A person applies as vendor, supplier, factory or investor, saves each step and comes back later.
- Souqak staff see waiting applications, ask for more, approve or refuse with a reason.
- Approving creates the business and the owner's membership exactly once.
- Setup progress for the vendor home page.
- A customer or a business opens a support case. Staff answer and close it.
- A dispute about an order holds both sides' words and the staff decision. No money moves.
- Staff rights are separate from business rights. This piece gives and withdraws them, with a history line.
- Every staff look at private data leaves a history line.

Functions: VEN-001, VEN-006, OPS-001, OPS-003, OPS-004, OPS-009. If it is too big: applications and staff review first.

## Next step
1. Merge `origin/backend/base`. It should bring `2026-12-23-permissions.sql` with the staff table, and the shopper and staff checks in `lib/membership.ts`. Then `npm ci` through the queue.
2. Write `db/migrations/2026-12-24-applications.sql`, first for applications, staff and setup.
3. Write `lib/server/staff.ts` and `lib/server/applications.ts`, their routes and tests. Send the first report.
4. Add cases to the same migration, then `lib/server/support.ts`, its routes and tests. Send the last report.

## What the screens hold
| Screen | Step of 7 | Data |
|---|---|---|
| V002 | 1 | Kind. "Customer" is a plain account and "Verify" leads to V050, so neither is an application |
| V003 | 2 | Full name, phone with country code, language `ar` or `en`. The password belongs to accounts |
| V004 | 3 | Email code: accounts. A signed-in person is already confirmed |
| V005 | 4 | Activities, several: electronics, fashion, home, sports, beauty, grocery, supplies, toys |
| V006 | 5 | Store name, link, logo, cover, description. One language per field. Pictures JPG, JPEG, PNG, GIF up to 3.1 MB |
| V007 | 6 | Country (`id`, `sa`, `ae`), postal code, city, building type (`house`, `flat`, `office`), building number if any, full address |
| V008 | 7 | Documents: name and size, any number, 5 GB in total |
| V009 | | Sent and under review |
| V010, V053 | | "Finish setting up": add a product, store details, documents, shipping |
| V017 | | Six links to other pieces. No own data |
| W046, W051 | | Help from an order. Topics: shipping, orders, account, technical, returns, payment. Reply promised within 24 hours |

V016 shows coupons and orders only. There are no staff screens.

## Facts in the code
- **Staff comes ready-made in `2026-12-23-permissions.sql`, by order of the Backend Vice Head on 23 December. Do not build another.** Not in `backend/base` when this was written; check the real shape first.
  - Kind `staff` in `souqak.permissions`, for example `staff.application.review`.
  - Table `souqak.staff(user_id, active, permissions)`, empty after the migration.
  - In SQL `souqak.staff_allowed(name)`, with the person from `souqak.request_user()`.
  - On the server, in `lib/membership.ts`: `staffActions` and `staffPermits(granted, name)`.
  - Piece 19b uses staff names for the home page and help topics, piece 16 later for payouts.
- `may_change_catalog` needs an active store. An approved store must be active or its owner cannot add a product.
- A store id is never free again: check `souqak.basket_merchant_identities` and `team_private.state` as well as `souqak.stores`.
- A new team is revision 0 with no events: `{"members":[[person,{permissions,manage:true,owner:true,membershipVersion}]],"pending":[],"events":[]}`.
- Older rights are separate rows. With the membership version: `inventory.entitlements`, `appearance_private.entitlements`, `appearance_private.publish_entitlements`. Without it: `dashboard.entitlements` (area, tab), `directory.entitlements`.
- `products.ts` does not export its request checks (host, origin, body limit). This piece needs one shared copy of its own.
- No server code to reuse. PR #44 and its successor #63 are screens only. Reviewer candidates for OPS-001 and OPS-002 are recorded as Mac only.

## Design (mine, not yet reviewed)
**Tables**, in a private schema `service_private`, row rules on, no grants. Only functions reach them.
- `applications`: person, kind, status, revision, one JSON object per step, the link as a real column, the store it became.
- `application_documents`: file id, name, bytes.
- `cases`: one table for support and disputes. Customer, store, order id, topic, status, outcome, assignee, revision.
- `case_messages` (side, author, key, words, file ids) and `case_closings`, which only grows, so earlier decisions stay.
- `history`: subject, actor, action, time. Also for staff rights: who gave or withdrew what. It names the changed step, never the private values.

**Permissions**
- Shopper: `shopper.application.own`, `shopper.support.own`, `shopper.dispute.own`.
- Business: `business.setup.read`, `business.support.read`, `business.support.write`, `business.dispute.read`, `business.dispute.write`.
- Staff: `staff.application.read` and `.review`, `staff.support.read`, `.answer` and `.assign`, `staff.dispute.read`, `.decide` and `.assign`, `staff.rights.manage`.

**Staff rights**: functions that give and withdraw them, for every staff name and not only those of this piece.
- Ordered by the Backend Vice Head: nobody changes their own rights, and the last active person who may give rights cannot be removed. That covers withdrawing the right and switching the person off, also when two people do it at the same moment, so lock before counting.
- From `docs/CODE-APPROVAL.md`: nobody gives a right they do not hold.
- A business member never gets a staff right through a store.

**Application rules**
- Status: `draft`, `submitted`, `more`, `approved`, `refused`. The person edits only in `draft` and `more`.
- One open application per person, by a partial unique index. Starting twice returns the same one. The kind can change until it is sent.
- Every change carries the revision. An old one gets `stale`. The same person repeating the same step on the same revision gets the first answer again.
- A link is reserved when the application is sent. A link already used gives `taken` on that field and creates nothing.
- The staff list shows business name, kind, status and age, no personal data. Opening an application or a document writes a line before the data is returned.
- Staff cannot decide on their own application, nor on a case where they are the customer or a member of the store.
- The new owner gets every business permission whose first word is the kind or `business`, plus the older rights above.

**Setup progress**: details, documents, products (one published), shipping. A step without data is `unknown` and never counts as done.

**Case rules**
- Opening and each message take a key. Support has one party, a dispute has the customer and the store.
- Staff take an unassigned case. Only the assignee reads, answers and closes it. Reassigning needs a reason and ends the earlier person's access.
- A dispute ends for the `customer`, the `business` or `shared`. Someone with `staff.dispute.assign` can reopen it with a reason.

## Taken as parameters until the other piece is ready
| Needs | From | How |
|---|---|---|
| The file exists, belongs to the person, type and size | Piece 7 | A check function. Later a link to the file table and the same check in the database |
| The customer and store of an order | Piece 5 | A check function. Without it no dispute can be opened |
| Store details | Piece 19 | The approved application is the first content of the store profile |
| Shipping is set up | Piece 11 | A check function for setup progress |

## Tests to write
Good path; another person, store and a member without the permission; a business permission gives no staff right; double click on start, send, approve and message; edit conflict; approval with a taken link leaves no store, membership, team or line; every staff look has its line; the former assignee is refused; nobody changes their own staff rights or gives one they lack; the last rights manager stays; wrong input per field; routes closed without a database. Break one check on purpose and see its test fail.

## To report
- **Conflict:** `tests/product-management.mjs` fails when any migration contains `INSERT INTO souqak.memberships`. Approval must do exactly that, inside a function. The test belongs to piece 4 and must not be dodged by formatting. Suggestion: check that the table is empty after the migrations.
- **OPS-002, listing review, is not planned here.** The task does not name it, and products publish at once today. Saad must decide whether a listing needs approval first.
- The database owner adds the first staff person, because the table starts empty. There is no screen for staff rights.
- Settings for Saad: one open application at a time, the same steps for all four kinds, the activity and country lists, 5 GB and 3.1 MB.

## Not certain
- Other pieces may name business permissions without the kind as first word. A new owner would then not get them.
- Whether store details and a logo are required. No screen says so. Plan: name, link and description required, pictures optional.
