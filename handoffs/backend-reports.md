# Backend piece 17: customers, sales, statistics and exports

- Status: built, NOT YET TESTED (npm ci waits in the shared queue). Updated 23 December 2026.
- Branch: `backend/reports`, `backend/base` 82eca2c4 (manufacturing) merged. Reports go to the Backend Vice Head.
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
