# Backend piece 12: manufacturing

- Status: PAUSED by the Head on 23 December 2026, to free a place. Built and joined with the base, but NOT finished: the brief changed and five edits are open (Next steps).
- Branch: `backend/manufacturing`, `backend/base` joined at 88a5486c. Reports go to the Backend Vice Head.
- Updated: 23 December 2026. The Vice Head accepted the design on 23 December.

## What it does
A supplier writes a request and sends it to up to 10 factories. Each factory sees only its own copy and quotes or rejects. The supplier
accepts one quote and the other copies close. The factory plans batches with steps, records progress and hands over. The supplier
confirms accepted and damaged units. Both sides read a timeline. Functions SUP-016, 017, 019, 020, 025 and FAC-011, 013, 015, 016, 017.

## Files
| File | What |
|---|---|
| `db/migrations/2026-12-24-manufacturing.sql` | schema `manufacturing`: settings, requests, offers, batches, steps, events, keys, and the functions |
| `lib/server/manufacturing.ts` | permission, input, answers, HTTP handler, types for the screens |
| `app/api/supplier/manufacturing/[store]` and `[store]/[request]` | GET list, POST create; GET page, POST action |
| `app/api/factory/manufacturing/[store]` and `[store]/[request]` | GET list; GET page, POST action |
| `lib/membership.ts` | ten new names in `privateActions` |
| `tests/manufacturing.mjs`, `tests/manufacturing.test.ts` | embedded database, unit |

## How to use it
- The routes answer 404 until a launcher sets `globalThis.souqakManufacturing = { supplier, factory }`, each made with
  `createManufacturing(side, resolve, origin, attachable?)`.
- Every POST carries `key` (a new uuid for each click). Every POST on a page also carries `action` and `revision`.
- `revision` is the offer's for `accept`, `end`, `review`, `ready`, `quote`, `reject` and a new `plan`; the batch's for `receive`, `start`,
  `finish`, `handover` and a changed `plan`; the request's for the rest.
- Supplier actions: create, edit (always the whole draft), delete, send, withdraw, accept, receive, end.
  Factory actions: review, ready, quote, reject, plan, start, finish, handover.
- Refusals: `denied`, `missing`, `stale`, `reused` (same key, other content), `status`, `order` (not this step's turn), `busy` (line booked,
  with `freeOn`), `expired`, `under_way`, `nothing_received`, `invalid` with a code per field such as `steps.0.startsOn`.

## Rules that are easy to break
- Lock the request first, then the offer. Do every check before the first write: a refusal is a normal answer and commits.
- `events` lines with an `offer_id` are shown to that factory. Never mention another factory in them. A copy closes without a reason.
- `supplier_view` is for the supplier only. `specification()` must never hold the list of factories.
- The key is written last, so a refusal does not use it up.

## Next steps
None of these edits is in the code yet. Line numbers are those of this commit.

1. Migration, `may_read` (line 211): it calls `set_config('souqak.merchant_id', ...)`, which the brief now forbids. Delete the
   function and call `souqak.allowed` in its five callers. The connection already names the business. The four reading functions can then
   be `STABLE`. Add a test: a person with two stores, connected for one, is refused for the other.
2. Migration, functions called for every row: make `utc` and the file gate plpgsql, put the CASE of `status_group` into `list_offers`, and
   read `today()` once in `line_free_on`.
3. Migration, files: piece 7 asks a gate `(store_id text, parent text, step text)`, so `file_allowed(file_id, file_owner)` does not fit.
   Replace it with `manufacturing.request_files`; parent is the request id as text, and a text that is no uuid answers false.
   - Supplier: `read` with `supplier.manufacturing.read`; `add` and `change` with `.write`, only in a draft, with the request locked FOR SHARE.
     Without a parent: `add` with `.write`.
   - Factory: only `read`, by the rule that `file_allowed` has now, and only when `store_id` owns the request.
4. `lib/server/manufacturing.ts` and the four route files:
   - Remove `globalThis.souqakManufacturing`. Each route file calls `app()` and gives `running.who.member(headers, store)` to
     `createManufacturing`, as `app/api/vendor/quotes` does on `origin/backend/quotes`.
   - A write that fails with `isCommitUnknown(error)` answers 503 `unconfirmed`, not `unavailable`.
   - Every refusal has a body `{ error: code }`; 401, 403, 405, 413, 415 and some 400 are empty or different today. Use
     `lib/server/route.ts` once it is in the base (now only on `origin/backend/sign-in`). Its `send` drops `status`, `step`, `line` and
     `freeOn`, so use its `refuse` for those.
5. `tests/manufacturing.mjs`: remove the stand-in permissions table (line 61). It is unused now.
6. Run `tests/manufacturing.mjs`, all unit tests and the type check. Break one check on purpose (for example the version check in
   `change_request`), see the test fail, restore it. Correct the SHA-256 below. Then the last report.

## Checked (23 December 2026)
| Check | On which version | Result |
|---|---|---|
| Type check, with `tests/manufacturing.test.ts` | joined with the base | Passed |
| All unit tests, in two halves | joined with the base | No failure, 1 skipped |
| `tests/permissions.mjs`, the real permissions table with this migration | joined with the base | 9 of 9 |
| `tests/manufacturing.mjs` | 67632001, BEFORE the join, with the stand-in table | 18 of 18, counting the parent |

Migration read again with fresh eyes, by reading only: a factory finds nothing about the others, no refusal comes after a write, and both
sides lock in one order (membership and store, key, request, offer, then other stores or the factory's lines). Piece 7 asks its gate before it
locks files, so attaching after the request lock keeps one order.

The database test found one real mistake, now fixed: a parameter of `line_free_on` had the name of a column, so no step with a line
could be planned. Heavy commands wait in the queue for minutes: start them in the background.

## Not tested
- `tests/manufacturing.mjs` on the joined version: it was still waiting in the queue when the work was paused.
- The break on purpose.
- Real parallel requests: PGlite has one connection. The locks are read, not proven. A native test needs PostgreSQL 17, which is not
  allowed on this PC.
- The other embedded suites on this branch, and `tools/test-db.mjs migrations`.
- The routes in a running app, and any screen.

## To join
| Piece | What |
|---|---|
| 4 | done: `souqak.permissions` is joined |
| 7 | after step 3 above: set the gate and the permission names of `manufacturing-attachment` in `souqak.file_purposes`, and call `souqak.attach_files` in `change_request` before its first write. `attachable` then goes. Until then files are refused. Limits differ: 10 files here, 20 there |
| 13 | notifications from `manufacturing.events`, written only by `manufacturing.note`. A line of side `factory` goes to `requests.merchant_id`, a line of side `supplier` with an offer to `offers.factory_id` |
| 14, 19 | F003 shows a trader's name only when its public directory profile is approved |
| 21 | F001 and F002 read `list_offers`, not `dashboard.activity`. S016 has no SKU field, F002 shows one: `sku` is optional |
| Vice Head | the SHA-256 line in `db/pilot/migrations.json`, with LF line ends: `21469c60401f89fd3150203daaf486ec93b0391a20ad53206f503615d9da7dab`. It changes with every edit of the migration |

## For Saad, with the value that is built
1. Damaged or missing units stay owed until the supplier ends the agreement. Setting `short_units_stay_owed`.
2. No cancelling after a quote is accepted. Setting `withdraw_after_accept`: until the first step starts.
3. A quote does not expire. Setting `quote_valid_days`.
4. The -5% and +5% on S018 are only a stored choice. There is no base price to calculate from, so there is no switch.
5. Colour, sizes, printing and fabric are optional when sending, because a chair has no fabric. The board still asks which fields
   depend on the product type.
