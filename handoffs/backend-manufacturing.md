# Backend piece 12: manufacturing

- Status: complete on its branch, waiting for review and joining. No pull request, no release.
- Branch: `backend/manufacturing`, `backend/base` joined at 7ad9c6a2. Reports go to the Backend Vice Head.
- Updated: 23 December 2026.

## What it does
A supplier writes a request and sends it to up to 10 factories. Each factory sees only its own copy and quotes or rejects. The supplier
accepts one quote and the other copies close. The factory plans batches with steps, records progress and hands over. The supplier
confirms accepted and damaged units. Both sides read a timeline. Functions SUP-016, 017, 019, 020, 025 and FAC-011, 013, 015, 016, 017.

## Files
| File | What |
|---|---|
| `db/migrations/2026-12-24-20-manufacturing.sql` | schema `manufacturing`: settings, requests, offers, batches, steps, events, keys, the functions, the file gate and the notices |
| `lib/server/manufacturing.ts` | permission, input, answers, HTTP handler, types for the screens |
| `app/api/supplier/manufacturing/[store]` and `[store]/[request]` | GET list, POST create; GET page, POST action |
| `app/api/factory/manufacturing/[store]` and `[store]/[request]` | GET list; GET page, POST action |
| `lib/membership.ts` | ten names in `privateActions` |
| `tests/manufacturing.mjs`, `tests/manufacturing.test.ts` | embedded database, unit |

## For the screens
- Routes open with `app()`: without a database they answer 404. Checks and answers come from `lib/server/route.ts`.
- Every POST carries `key` (a new uuid for each click). Every POST on a page also carries `action` and `revision`.
- `revision` is the offer's for `accept`, `end`, `review`, `ready`, `quote`, `reject` and a new `plan`; the batch's for `receive`, `start`,
  `finish`, `handover` and a changed `plan`; the request's for the rest.
- Supplier actions: create, edit (always the whole draft), delete, send, withdraw, accept, receive, end.
  Factory actions: review, ready, quote, reject, plan, start, finish, handover.
- Refusals: `denied`, `missing`, `stale`, `reused`, `status`, `order`, `busy` (with `freeOn`), `expired`, `under_way`,
  `nothing_received`, `invalid` with a code per field, `signed_out` 401, `unavailable` and `unconfirmed` 503.
- Files: purpose `manufacturing-attachment` of piece 7. `picture` and `files` take piece 7 file ids; naming a draft of your own attaches
  it. Leaving a file out removes nothing: remove through `/api/files/{id}`. The answers list what is attached. A file uploaded straight
  to the request appears there too and does not raise the request's revision. Uploads stay closed: no storage or scanner is chosen.
  A factory opens a file as `?as={its store}`.

## Rules that are easy to break
- Lock the request first, then the offer. Do every check before the first write: a refusal is a normal answer and commits.
- `events` lines with an `offer_id` are shown to that factory and drive its notices. Never mention another factory in them.
- `supplier_view` is for the supplier only. `specification()` must never hold the list of factories.
- The key is written last, so a refusal does not use it up.
- Who is connected for which store is decided by `souqak.allowed`. Never set the session settings in a function.

## Checked (23 December 2026)
| Check | Result |
|---|---|
| `tests/manufacturing.mjs` | 20 of 20 |
| All unit tests, in two halves | 588 pass, 1 skipped, no failure |
| `tests/files.mjs`, `files-routes.mjs`, `permissions.mjs` (inside the run above too) | pass |
| All 33 embedded suites, in four shards | 522 of 522 |
| Type check | clean |
| Version check of `change_request` switched off on purpose | the conflict test failed; restored |

## Not tested
- `backend/base` at c3741a59 (messages), pushed after the last run: a trial merge has no conflict, nothing was run on it.
- Real parallel requests: PGlite has one connection. The locks are read, not proven. A native test needs PostgreSQL 17, not allowed here.
- `tools/test-db.mjs migrations`: needs the new checksum in `db/pilot/migrations.json`.
- The routes in a running app, a real upload through `/api/files` and any screen. The build has not run.

## To join
| Piece | What |
|---|---|
| 13 | done for both sides by trigger `manufacturing.tell`, from the kinds already in the notifications migration. Left out: `supplier.production.progress` (needs a percentage nobody defined), `factory.production.started` (the factory's own step). A factory without a quote hears nothing when another is chosen |
| 14, 19 | F003 shows a trader's name only when its public directory profile is approved |
| 21 | F001 and F002 read `list_offers`, not `dashboard.activity`. S016 has no SKU field, F002 shows one: `sku` is optional |
| Vice Head | the SHA-256 line in `db/pilot/migrations.json`, LF line ends: `3fdb88bf04a1dbcb01913e80bc67ae1fce0c1f6d660c6418a7b8d729e7b7a357`. It changes with every edit of the migration |

## For Saad, with the value that is built
1. Damaged or missing units stay owed until the supplier ends the agreement. Setting `short_units_stay_owed`.
2. No cancelling after a quote is accepted. Setting `withdraw_after_accept`: until the first step starts.
3. A quote does not expire. Setting `quote_valid_days`.
4. The -5% and +5% on S018 are only a stored choice. There is no base price to calculate from, so there is no switch.
5. Colour, sizes, printing and fabric are optional when sending, because a chair has no fabric.
