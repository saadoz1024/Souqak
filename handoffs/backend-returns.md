# Backend piece 15: cancel, return, decide, refund and restock

- Status: complete on its branch, waiting for joining. Updated 23 December 2026.
- Branch `backend/returns`, `backend/base` `5430ad5c` merged. Order: `D:/Souqak-Setup/backend/orders/piece-15.md`.
  Reports go to the Backend Vice Head. No pull request, merge or release. Refunds are SIMULATED.

## Files
`db/migrations/2026-12-26-returns.sql`, `lib/server/returns.ts`, `tests/returns.mjs`, `tests/returns-native.mjs`,
five names in `lib/membership.ts`, one assertion in `tests/investors.mjs` (returns are now counted).

## Routes (404 without a database)
| Route | Does |
|---|---|
| POST `/api/shopper/orders/{id}/cancel` | `{ merchantId, revision }` one part; `{}` every part that still can. Answers `cancelled`, `kept`, `order`. 409 `too_late`, `stale`, `state` |
| GET, POST `/api/shopper/orders/{id}/returns` | per part: `canCancel`, `canReturn`, `returnUntil`, pieces left, returns. POST `{ key, merchantId, lines:[{line,quantity}], reason, words?, pictures? }` |
| GET, POST `/api/shopper/returns/{id}` | one return; POST `{ revision }` takes it back |
| GET `/api/vendor/returns/{store}` | `status`, `page`, `size`, with counts |
| GET, POST `/api/vendor/returns/{store}/{id}` | `{ action: approve, refuse (reason) or receive (lines:[{line,good,damaged}]), revision }` |

Reasons: `damaged`, `wrong_item`, `not_as_described`, `not_needed`, `other`. Pictures: file purpose `return-picture`
(piece 7, JPG or PNG, 10 MB, 5), uploaded as drafts by the buyer. `receive` goes to `received` and `closed` at once.

## Choices of the builder, not of Saad
- Pieces of a refused return cannot be asked for again (the way on is a dispute). A withdrawn one frees them.
- The store may count fewer pieces than asked: the rest is free again and not refunded.
- Damaged pieces are refunded like good ones; they only stay out of stock.
- The refund includes the tax on the goods. Delivery and its tax stay, unless the setting is on.
- The store may see the buyer's pictures of the goods (only once a scan passed; no scanner yet).
- Investors' return figure: pieces that came back of pieces sold in the period, one decimal.

## Settings (`souqak.return_settings`)
`days` 7, `refund_delivery` false.

## For Saad
7 days; delivery not refunded; who pays the way back (nothing is charged or recorded); which goods cannot come back
(nothing is blocked today). Also: an approved return whose goods never arrive holds the store's money with no time limit.

## To join
| Who | What |
|---|---|
| Vice Head | Pin `2026-12-26-returns.sql` in `db/pilot/migrations.json` (runs after investors by name) |
| Notifications owner | In `subjectChecks` of `lib/server/notifications.ts`: `return: async (actor, id) => seen(member(actor) ? await readStoreReturn(actor, id) : await readReturn(actor, id))`. Until then a return notice opens as `missing` |
| 14 support | A refused return answers `dispute: { orderId, merchantId, returnId }`. A refund there uses `souqak.refund_part`; a later return then gets only what is left |
| 13 notices | No kind for "taken back" or "goods arrived" |

Members who already exist do not get the three store rights; only new owners do.

## Checked, embedded PostgreSQL, base 5430ad5c
| Check | Result |
|---|---|
| `tests/returns.mjs` | 11 of 11 |
| `investors`, `reports`, `fulfilment`, `money`, `permissions`, `orders`, `notices`, `files` | all pass |
| Unit tests | 618 pass, 1 skipped |
| Type check | clean |
| Damaged pieces restocked, on purpose | noticed, restored |

Not run: `tests/returns-native.mjs` (needs a real PostgreSQL; never run yet), the other database suites, the pilot
runner, a build, routes with a real session, a browser.

## Next step
None.

## Approvals given
None.
