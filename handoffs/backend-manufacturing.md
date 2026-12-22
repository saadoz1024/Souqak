# Backend piece 12: manufacturing

- Status: read and designed, NOTHING BUILT. No code, no migration, no test exists yet.
- Branch: `backend/manufacturing`, started from `backend/base` at ee2dca56. Reports go to the Backend Vice Head.
- Updated: 23 December 2026

## Goal
A supplier sends a request to one or more factories. Each factory sees only its own copy and answers with a price and a date, or
rejects with a reason. The supplier accepts one and the others are closed. The factory plans the steps, records progress and hands
over a batch. The supplier confirms what arrived, also a smaller or damaged quantity. Both sides see every step in a timeline.
No step can be skipped or done twice. Functions SUP-016, 017, 019, 020, 025 and FAC-011, 013, 015, 016, 017. Screens S014 to S018, F001 to F003.

## Next step
Write `db/migrations/2026-12-24-manufacturing.sql` from the design below, then `lib/server/manufacturing.ts`, the routes and the tests.
`npm ci` is done in this worktree (PGlite 0.3.14, TypeScript 5.9.3). Send the first report when tables and main path work.

## Facts found (checked in the files)
- Nothing to reuse on the server. A search by file name in all 1,245 branch refs found only browser screens, and the stock-take says the same.
- The function board is not on this branch. It is on the local branch `docs/head-coordination`, which is not on GitHub:
  `git show docs/head-coordination:docs/function-board/plan.json`. What it promises:
  - SUP-025: accepted and damaged units recorded separately, short deliveries stay open, a second receipt is refused.
  - FAC-015: two requests cannot book the same capacity, and the revised handover date is shown.
  - FAC-016: no backward steps, no quantity above the agreement, only the requester is notified.
  - FAC-017: say what happens to an open quote, refuse a second rejection.
- A factory's public directory id is NOT its store id (`directory.identifiers` keeps them apart). The supplier names a factory by
  `directory.profiles.item->>'id'` with kind `factory`, `active`, `listed` and an active store. Never show a store id to the other side.
- `souqak.allowed()` checks that the store is active only for publishing. Writes also need `s.active` and a `FOR SHARE` lock on
  membership and store, as in `souqak.may_change_catalog`.
- `dashboard.activity` has forced row rules and only a read policy, so a function owned by the migration owner cannot write there.
  Do not copy rows into it. F001 and F002 should read this piece's list instead.
- F003 offers "Create quote" and "Reject" on a request that is still New, so a quote straight from `new` must be allowed.
- `FactorySpecificationRead` in `lib/demo-contract.ts` already fixes the shape: `sizes` is one text, `color`, `fabric` and `print` are `{ar,en}`.
- `products.ts` GET refuses every query string. The lists here need a few known ones (status, q, month, page).

## What the screens need a place for
| Screen | Fields and states |
|---|---|
| S016 | category, product type, picture (file id), quantity, colour, sizes, printing or embroidery, fabric |
| S017 | files (ids), additional notes |
| S018 | speed `economy` 46-60 days, `normal` 31-45, `fast` 21-30; packaging `none`, `custom`, `basic`; special requirements |
| S016-S018 | "Save as draft" on every step, so a draft may be incomplete |
| F002 | number, trader name and city, sizes, colour, SKU, status, quantity, factory minimum, date; counts for new, in review, ready to price; average days; search, status, month, pages |
| F003 | the same plus fabric, printing, notes, files, minimum, status |

F002 groups: New = `new`; In progress = `review`, `ready`, `quoted`, `accepted`, `production`; Completed = `completed`;
Cancelled = `rejected`, `closed`. There is no date field on S018: take an optional wished date and require speed or date when sending.
Revenue and most requested products on F001 (FAC-005, FAC-006) belong to piece 17.

## Design (this session's proposal, nobody has approved it)
Own schema `manufacturing`. No table grants, row security on, only functions granted to `sq_member`, person from `souqak.request_user()`.

**Tables**
- `requests`: what the supplier wrote. Columns, not one JSON. `status` draft, sent, accepted, completed, cancelled. `revision`. A readable
  `number` (identity). A check that a request past `draft` has every required field. `requester`: name and city from the supplier's
  approved directory profile when sent, else null.
- `offers`: one row per factory, "its copy". `status` new, review, ready, quoted, accepted, production, completed, rejected, closed.
  `revision`, the factory's public profile as it was when sent, the quote (quantity, `total_minor`, SAR, date, notes), the reason.
  Unique per request and factory. A partial unique index allows only ONE accepted offer per request.
- `batches`: a part of the agreed quantity that is planned, made, handed over and received as one. planned, started, ready, handed_over, received.
- `steps`: position, name in both languages, optional production line, start and end day, started and finished times.
- `events`: the timeline. Request, offer or null, side, person, action, time, detail.
- `keys`: business, key, action, target and a hash of the content.

**Order of steps**
1. Draft, edit, delete. Then send, which makes one offer per factory. All factories must be available or nothing is sent.
2. Factory: `review` and `ready` are optional marks. Quote from new, review, ready or quoted (a new quote replaces the old one, the timeline
   keeps both). Reject needs a reason and also ends an open quote.
3. Supplier accepts a `quoted` offer. Every other open offer becomes `closed`. The supplier can withdraw only before accepting.
4. Factory plans a batch: quantity up to what is still owed, steps in date order. The same line on overlapping days is refused with the line
   and the day it is free. Show the agreed date and the planned date.
5. Start and finish steps in order. After the last one the batch is `ready`. Hand over once, up to the planned quantity.
6. Supplier receives once: accepted + damaged up to the quantity handed over, the rest is missing. Damaged and missing units stay owed, so
   the factory plans another batch. All accepted means completed. The supplier may end a short agreement when nothing is under way.

**Rules that are easy to get wrong**
- Every write locks the request row FIRST, then the offer. Accepting and quoting can otherwise deadlock. The line check then takes
  an advisory lock per factory.
- Every write takes the version the person saw and a key. Accepting needs the OFFER's version, so a quote changed meanwhile is a conflict.
- A refusal must not use up the key: check everything first, store the key just before the first write. Same key and content returns
  the current state; same key with other content is a conflict.
- A factory must never learn that others were asked, their number, names or prices, or why exactly it was closed beyond "not chosen".
- In the timeline the other side sees the business side, never the person's id.
- Days are compared in Asia/Riyadh. Times are stored in UTC.

**Permissions**, kind `business`, one `INSERT INTO souqak.permissions` and one line each in `privateActions`:
`supplier.manufacturing.read`, `.write`, `.send` (also withdraw), `.accept`, `.receive` (also ending a short agreement);
`factory.request.quote` (also review and ready), `factory.request.reject`; `factory.production.plan`, `.progress`, `.handover`.
Existing and reused: `factory.request.read`, and `factory.attachment.read` without which the file ids are left out.

**Routes**, closed with 404 until a launcher supplies the handler, as for products: `app/api/supplier/manufacturing/[store]` and
`[store]/[request]`, `app/api/factory/manufacturing/[store]` and `[store]/[request]`. GET reads, POST acts.

**Files**: keep ids only. The server takes the check as a parameter, `(actor, fileIds) => ids this business may attach`. Without it, files are
refused. Offer `manufacturing.file_allowed(file_id)` so that piece 7 can let the asked factory open them.

## Tests to write
`tests/manufacturing.test.ts` and `tests/manufacturing.mjs` (PGlite; copy the login switching from `tests/product-management.mjs`).
- Until `2026-12-23-permissions.sql` is in `backend/base`, create its table and drop the old constraint in the TEST setup only, after
  product-management and before this migration. Skip that when a `*-permissions.sql` file exists.
- The whole path; three factories where list, details and timeline show no trace of the others; another store; a member without the
  permission, also with faked server claims; a revoked member and an inactive store.
- Double click on every action; same key with other content; a draft edited twice; a quote changed while it is being accepted.
- Skipped and repeated steps; quantities above the agreement; short and damaged, then a second batch; a line booked twice; an unlisted
  factory; wrong input per field; nothing left behind when a step fails. Break one check on purpose, see the test fail, restore it.

## To join
| Piece | What |
|---|---|
| 4 | `souqak.permissions` and `tests/permissions.mjs` (its list must equal `lib/membership.ts`) |
| 7 | the file check above, and opening through `manufacturing.file_allowed` |
| 13 | notifications from `manufacturing.events`, to the requester only for progress and handover |
| 14, 19 | the supplier's name, description and rating on F003; today only an approved directory profile has a name |
| 21 | F001 and F002 read this list, not `dashboard.activity` |
| Vice Head | the SHA-256 line in `db/pilot/migrations.json`; the `migrations` part of `test-db.mjs` fails until then |

## For Saad, with the starting value to build
1. Damaged or missing units: still owed until the supplier ends the agreement.
2. Cancelling after a quote is accepted: not possible yet.
3. The -5% and +5% on S018: the choice is stored, no price is calculated. The factory's quote counts.
4. A quote does not expire.

## Not tested or not certain
Everything above is reading and design. Nothing was run except `npm ci`. How piece 7 will name its functions is unknown.
