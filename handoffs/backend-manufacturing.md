# Backend piece 12: manufacturing

- Status: BUILT, first report sent. Left: the check against the real permissions table, a break on purpose, the last report.
- Branch: `backend/manufacturing`, on `backend/base` at ee2dca56. Reports go to the Backend Vice Head.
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
1. Test against the real table. Put `2026-12-23-permissions.sql`, the changed product migration and `lib/membership.ts` of
   `origin/backend/permission-list` together with this branch in a folder outside the repository. Run `tests/permissions.mjs`
   and `tests/manufacturing.mjs` there. When it is in `backend/base`, merge the base instead. The stand-in in the test then switches itself off.
2. Break one check on purpose (for example the version check in `change_request`), see the test fail, restore it.
3. Run all unit tests (`node --test tests/*.test.ts`) and the type check once more on the final version.
4. Last report to the Vice Head.

## Checked (23 December 2026)
| Check | Result |
|---|---|
| `tests/manufacturing.mjs` on PGlite 0.3.14, with the stand-in permissions table | 18 of 18, counting the parent. 18 seconds |
| `tests/manufacturing.test.ts`, `membership.test.ts`, `products.test.ts` | 30 of 30, 9 of them new |
| Type check | Passed BEFORE `tests/manufacturing.test.ts` was written. Repeat it |
| Secrets scan of the change | Clean |

The database test found one real mistake, now fixed: a parameter of `line_free_on` had the name of a column, so no step with a line
could be planned. Heavy commands wait in the queue for minutes: start them in the background.

## Not tested
- Real parallel requests: PGlite has one connection. The locks are read, not proven. A native test needs PostgreSQL 17, which is not
  allowed on this PC.
- The other embedded suites on this branch: they apply every migration and stop at this one until `souqak.permissions` is in the base.
- The routes in a running app, and any screen.

## To join
| Piece | What |
|---|---|
| 4 | `souqak.permissions` must be in `backend/base` before this branch. Names are in both lists already |
| 7 | `attachable(actor, fileIds)` returns the ids this business may attach. Without it, files are refused. To open a file use `manufacturing.file_allowed(file_id, file_owner)`. ALWAYS pass the owner: then attaching somebody else's file opens it for nobody. It is false after a factory rejected or was not chosen |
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
