# Backend piece 11: accept, decline, ship and track an order

- Status: complete, pushed and reported to the Backend Vice Head.
- Branch: `backend/fulfilment`, with `backend/base` 803967f7 merged. Reports go to the Backend Vice Head.
- Running version: none, not released.

## Goal
A store moves its part of a paid order from new to completed, the buyer follows it, nobody else can do either.
Order: `D:/Souqak-Setup/backend/orders/piece-11.md`, rules `D:/Souqak-Setup/backend/BRIEF.md`.

## Files
`db/migrations/2026-12-25-fulfilment.sql`, `lib/server/fulfilment.ts`, `lib/server/shipping.ts` (SIMULATED company),
`tests/fulfilment.mjs`, six new permission names (also in `lib/membership.ts`), routes below.

## For pieces 15, 16 and 17
- One list of states for both kinds: `new`, `accepted`, `shipped`, `completed`, `cancelled` (`unpaid` is never seen by a seller).
  Screen words are `stage`: `accepted` is `being_prepared`, or `ready_to_ship` when every piece is in a waiting parcel.
- Shopper parts stay in `souqak.shopper_order_stores`. Wholesale orders: `souqak.wholesale_orders` (lines are
  `sourcing.lines` of the accepted version).
- Parcels: `souqak.parcels` (`order_id`, `merchant_id`, `number`, `made_at`, `shipped_at`) and `souqak.parcel_lines`.
- Declines: `souqak.order_declines` (reason, who, when). Money: `souqak.cancelled_amount(order_id, merchant_id)` is
  what a cancelled share of a paid order owes. Days for a return start at `received_at`.
- A part can be partly shipped while still `accepted`: before cancelling (15), check for a parcel with `shipped_at`.

## Routes (form of `lib/server/route.ts`; 404 without a database)
| Route | Does |
|---|---|
| GET `/api/vendor/orders/{store}` | piece 5's list: `status`, `page`, `size` |
| GET, POST `/api/vendor/orders/{store}/{order}` | the part with parcels and labels. POST `{ action, key, revision, reason?, lines? }`, action `accept`, `decline`, `pack`, `ship` |
| GET `/api/supplier/orders/{store}` | `stage`, `search`, `page`, `size`; answers `counts` per stage |
| GET, POST `/api/supplier/orders/{store}/{order}` | the same steps |
| GET, POST `/api/vendor/purchases/{store}/{order}` | the vendor's own wholesale order. POST `{ revision }`: it arrived |
| GET `/api/shopper/orders/{id}/tracking` | parts, steps, parcels, expected day. `driverContact` is `not_available` |
| POST `/api/shopper/orders/{id}/received` | `{ merchantId, revision }` |

Refusals: `stale` (with `revision`), `state` (that step is not possible now), `conflict` (same key, other content).

## Stock of a wholesale order (with piece 6, ee73f4d9)
Accepting a quote holds lines that name a size or colour. A trigger here sells them when the order is `shipped` and
releases them at `cancelled`. Lines without one hold nothing. An optioned order accepted without a hold could not be
declined or shipped: none exists, because nothing is released yet.

## Choices of the builder, not of Saad
- Decline is possible from `new` and `accepted`, while no parcel has left. From `accepted` the buyer's notice says cancelled.
- `ship` sends the waiting parcels; with `lines`, or with none waiting, it makes one first. No `lines` means all that is left.
- A vendor confirms the arrival of a wholesale order (`vendor.order.receive`).
- Free delivery counts the items before the coupon. A product without weight weighs nothing. With several carriers that the
  customer chooses, standard delivery takes the cheapest: checkout has no carrier choice.
- Delivery days for search: the store's `days_to`, else 7.

## Must be joined
- This migration keeps its name and runs after all of base's `2026-12-24-NN-` files.
- `db/pilot/migrations.json`: pin `2026-12-25-fulfilment.sql` (Vice Head).
- `souqak.checkout_quote` and `checkout_deliveries` are replaced here, with `souqak.is_ticked` of the product options migration.
- Piece 10 (search): `souqak.delivery_days(store_id)` for "delivery speed" (0 today, 1 tomorrow, up to 3 a few days).
- Notifications: a wholesale order tells the supplier (`supplier.order.new`). No kind exists to tell the vendor that a
  wholesale order was accepted, declined or shipped. `subjectChecks` opens a supplier order as `missing`.
- `souqak.orders` of a wholesale order stays `pending` until it is declined (`cancelled`, no sale in reports) or
  received (`completed`, which releases the money of piece 16). Accepted and shipped read `pending` there; the
  dashboards should read the lists here (17, 21).
- Members who already exist do not get the new permission names; only new owners do.

## Checked, embedded PostgreSQL, with base 803967f7
| Check | Result |
|---|---|
| `fulfilment`, `money`, `money-earlier-sales`, `reports`, `quotes`, side by side | 76 of 76 |
| `completed` not passed on, on purpose | the wholesale test fails; restored |
| Type check | Clean |

Run before this merge (base cd75d3dd), not again: `orders`, `product-options-orders`, `notices`, `permissions`,
`coupons`, `reviews`, `shared-basket`, `checkout-review`, unit tests (647 pass, 1 skipped).

`checkout_quote` and `checkout_deliveries` of base are unchanged since this migration replaced them.
Not run: the other database suites, the pilot migration and runner suites on a real PostgreSQL (the file is not pinned
yet), a build, two people at the very same moment on a real PostgreSQL, a browser, routes with a real session.

## Not built
Averages of shipping cost and delivery time (V037, shared with piece 17): the data is in the parts and `souqak.parcels`.
Contact with a driver (W046, W048). A tracking link by email (V043).

## Next step
None. Waiting for the Vice Head to pin the migration and join the branch.

## Approvals given
None.
