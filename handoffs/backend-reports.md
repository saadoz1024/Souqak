# Backend piece 17: customers, sales, statistics and exports

**Closed since 23 December 2026:** Number sold, visits, the customer list and page, and the exports of customers and orders answer 503 `sales_closed or customers_closed` until the server has `SOUQAK_PUBLIC_SALES=1 (number sold, visits) and SOUQAK_CUSTOMER_LISTS=1` (`lib/server/access-switches.ts`). The functions ask too, not only the routes. It needs the owner's own yes.

- Status: complete on its branch, waiting for review and joining. Updated 23 December 2026.
- Branch: `backend/reports`, `backend/base` 88da0d74 merged. Reports go to the Backend Vice Head.
- The reports migration runs after fulfilment (11) and money (16); changes to older functions go into it with CREATE OR REPLACE.
- Order: `D:/Souqak-Setup/backend/orders/piece-17.md`. No pull request, merge or release.

## Files
`db/migrations/2026-12-25-reports.sql`, `lib/server/{reports,customers,exports,visits}.ts`, routes under
`app/api/{vendor,supplier,factory}/reports`, `app/api/vendor/customers`, `app/api/shopper/totals`,
`app/api/catalog/{sold,visits}`, `tests/reports.mjs`, nine names in `lib/membership.ts`.

## What counts
- A sale: a part of a paid order that is not cancelled, amount = the part's total (delivery and tax in it).
  Refunds are not taken off (piece 16). Days are days in Riyadh.
- Best sellers: pieces less `souqak.returned_units` (answers 0), amount of the lines after their discount.
- Customers: one row per person with a counted order (or blocked). Name and city of the newest order.
- Wholesale: accepted quotes whose order is not cancelled, on the day of acceptance.
- Factory: the factory's own copies of requests, by the day they reached it.

## To join
| Piece | What |
|---|---|
| 11 / whoever owns `place_order` (body now in the product options migration) | After the `'changed'` check, inside the same block, add the lines below, and `cannot_order` to the server's outcomes. The screen says "this store cannot take your order now", never that the person is blocked |
| 15 returns | Replace the body of `souqak.returned_units(product, store, from_day, to_day)`; the dates may be `-infinity`/`infinity` |
| 4, 10 readers of the shop | "Number sold": `souqak.units_sold(slugs text[])`, or `GET /api/catalog/sold?slugs=a,b` (at most 100) |
| Screens | `POST /api/catalog/visits` `{kind:"product"\|"store", name}` when a page is opened |
| Vice Head | Pin the migration in `db/pilot/migrations.json` |

```sql
IF EXISTS (SELECT FROM jsonb_array_elements(quote->'stores') s
           WHERE NOT souqak.may_order_from(person, s->>'merchantId')) THEN
    answer := jsonb_build_object('outcome', 'cannot_order');
    RAISE EXCEPTION 'Blocked' USING ERRCODE = 'SQ001';
END IF;
```

## For Saad to decide (starting value)
- When is a customer "active"? (an order in the last 90 days)
- Should a store add a customer by hand? (not built)
- How many rows may one export hold? (10,000)
- How often does one caller count one page? (once in 30 minutes, 120 pages an hour)
- Figures count the delivery charge and tax of a part (yes), refunds not taken off (yes).
- May a store see a customer's picture, phone and email? (never, answered as `hidden`)

## Not built
Adding a customer by hand, satisfaction, investor figures (18), returns (15), product export VEN-070,
digital sales (answers `available: false`), average shipping cost and time of V037 (piece 11's data).

## Checked (23 December, embedded PostgreSQL, base 88da0d74)
| Check | Result |
|---|---|
| `tests/reports.mjs` | 20 of 20 |
| With `permissions`, `orders`, `quotes`, `manufacturing`, `product-options-orders` | 98 of 98 |
| Unit tests `tests/*.test.ts` | 597 pass, 1 skipped |
| Type check | clean |
| Broken on purpose: cancelled counted, database permission gone, block ignored, days in UTC, CSV formula not neutralised | all five noticed |

Times with 20,000 orders, 40,000 lines and 4,000 customers in one store (median of 3): figures 33 ms (30 days) and
58 ms (90 days), best sellers 48 ms, one product 105 ms, customer list 101 ms, search 84 ms, one customer 60 ms,
number sold of one product 18 ms, customer export 106 ms, order export of 10,000 rows 686 ms.

## Not tested
- Two people at the same moment: PGlite has one connection.
- `tools/test-db.mjs migrations`: needs the pin in `db/pilot/migrations.json`. The other embedded suites, and the build.
- The routes with a real session, and any screen. No route file in `app` was run; the handlers behind them were.
- Store page visits and names use stand-ins for the publishing functions.
- Number sold for a page of 40 products (only two products in the timing data).
