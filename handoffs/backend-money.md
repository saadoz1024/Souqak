# Backend piece 16: simulated money, ledger, withdrawals, plans and invoices

- Status: built and pushed, not joined, not released. No real money anywhere
- Branch: `backend/money`, from `backend/base` `7ad9c6a2`, with `cd75d3dd` merged in (06fe048a). Reports go to the Backend Vice Head
- Migration: `db/migrations/2026-12-25-money.sql`. It runs after the fulfilment migration and before the reports migration
- Updated: 23 December 2026

## For pieces 15 and 17 (and 11)
| Need | Use |
|---|---|
| Refund a part, whole or partly | `souqak.refund_part(order_id, merchant_id, amount_minor, key, reason)`. `amount_minor` NULL: all that is left. `key` comes from your source, such as `return:<id>`. Answers `{outcome: ok, nothing, missing, too_much, conflict or invalid, amountMinor, leftMinor, simulated}` |
| Keep money back, for example while a return is open | `souqak.hold_part_money(order_id, merchant_id, key)`, later `souqak.release_part_money(key)` |
| Cancel or decline a part | Only move the part to `cancelled`. A trigger takes back everything left, once |
| Read the ledger | `money.events` with `money.entries`, or the view `money.store_lines` (store amount, Riyadh day, `mature`) |

None of these functions has a grant: call them from your own `SECURITY DEFINER` function after your permission check.
`order_id` may be a shop order (`ord-`) or a supplier order from a quote (`so-`).

## How money moves
- Payment (part `unpaid` to `new`): a `sale` of the part's `total_minor`, and a `fee` when the rate is above 0. A trigger, in the payment's transaction.
- A quote has no payment step, so **accepting it counts as the simulated sale** to the supplier. A builder's choice, for Saad.
- On its way until 7 days after the buyer received the part (supplier: after `souqak.orders.status` became `completed`) and no hold. Then available.
- A withdrawal moves the amount at once to "in transfer". Staff set `paid`, or `cancelled`, which gives all of it back.
- Entries are only added: triggers refuse update, delete and truncate for every role. A balance is always a sum.
- Fee: on goods after discount, without delivery and tax; half a halala rounds up. Its rate is kept on the event. A refund returns it in proportion, exactly all of it on a whole refund.
- `money.differences()` (staff: `souqak.money_differences()`) names: `sale_missing`, `sale_without_order`, `sale_amount`, `refunded_more_than_paid`, `cancelled_not_refunded`, `entries_not_zero`, `withdrawal_not_booked`.

## Routes (404 without a database; `{ result }` or `{ error }`, amounts in halalas, `simulated: true`)
| Route | Does |
|---|---|
| GET `/api/vendor/money/{store}` (same under `/api/supplier/`) | `availableMinor`, `onTheWayMinor`, `inTransferMinor`, `earnedMinor`, `previousEarnedMinor`, `changePercent`, `earnedTodayMinor`, `last30`, `previous30`, `asOf`. `?period=today, week, month, year, all` or `?from&to` |
| GET `.../transactions?kind&state&month=YYYY-MM&page&size` | lines, `total`, counts per `kinds` and `states` |
| GET `.../transactions/{id}` | one line with its order, quote or withdrawal |
| GET `.../statement?from&to` | CSV file, at most 5000 lines |
| GET, POST `.../destination` | POST `{ revision ("0" first), label, bankName, lastFour, password }` |
| GET `.../withdrawals`, `?amount=` | wallet with the last 100 requests; with `amount` the preview (fee, what arrives) |
| POST `.../withdrawals` | `{ key, amountMinor, password }` |
| GET, POST `/api/business/plan/{store}` | plans, current plan, invoices; POST `{ action: choose or stop, revision, key, planId, period: month or year }` |
| GET, POST `/api/staff/money` | requests (`?state`); POST `{ id, revision, state: paid or cancelled }` |
| GET `/api/staff/money/differences` | the check |

Errors beside the shared ones: 403 `wrong` with `field`, 429 `too_many`, 409 `no_destination`, `conflict`, `stale`, `too_long`; 400 `invalid` with `fields` (`full_number`, `too_small`, `too_much`).

## Rights
`vendor.money.read`, `vendor.money.withdraw`, `supplier.money.read`, `supplier.money.withdraw`, `business.plan.manage`, `staff.money.read`, `staff.money.manage`. Added to `lib/membership.ts`. Existing members receive none by themselves.

## Settings that need Saad (starting values)
| Setting | Start | Where |
|---|---|---|
| When money may be withdrawn | 7 days after received | `money.settings.release_days` |
| Souqak's fee per kind of store | 0 | `money.fee_rates` |
| Withdrawal fee | 0 | `money.settings.withdrawal_fee_minor` |
| Plan prices | 0; two plans per kind, `basic` and `plus`, with placeholder features | `money.plans` |
| Accepted quote counts as paid | yes | trigger on `sourcing.quotes` |

## To report to the screens
- V049 shows a field for a full IBAN. It is never taken: only a label, the bank's name and the last four characters. Five digits in a row are refused. Real accounts wait for a payment company.
- V049 automatic withdrawal with an own minimum is not built (it is in `gaps.md`, not in the order).
- S013 draws an account holder's name: not kept.
- A plan change or stop takes effect when the period ends; nothing is prorated.

## Must be joined
- `db/pilot/migrations.json` needs a line for this migration (the Vice Head).
- Piece 15: refunds and holds as above. Without a hold, money matures 7 days after receipt even while a return is open.
- Piece 11: supplier orders must reach `completed` in `souqak.orders.status`, or that money stays on its way.
- Piece 18: investor plans use `money.plans` (`investor-basic`, `investor-plus`).
- Piece 13: no notice "Earnings sent to your account" yet.
- A timer may call `money.renew_all(batch)`; reading the plan renews by itself.

## Checked on 23 December (embedded PostgreSQL), on the merged base `cd75d3dd`
| Check | Result |
|---|---|
| `money.mjs` (16), `money-routes.mjs` (7), `permissions` | 32 of 32 |
| `orders`, `quotes`, `app-database` | 57 of 57 |
| All `tests/*.test.ts` (with `money.test.ts`, 4) and the type check | 612 passed, 1 skipped, 0 failed; type check passed |
| Refund limit removed on purpose | noticed, then restored |

Not run: `tests/money-native.mjs` on a real PostgreSQL (its statements ran one after another on the embedded one), build, browser, the pilot migration tests, the other database suites, the backfill of sales made before this migration.
