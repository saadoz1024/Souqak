# Backend piece 18: investors

- Status: complete on its branch, waiting for joining. Updated 23 December 2026.
- Branch `backend/investors`, `backend/base` `803967f7` merged. Order: `D:/Souqak-Setup/backend/orders/piece-18.md`.
  Reports go to the Backend Vice Head. No pull request, merge or release.
- Information and introductions only: no money, no advice, nothing called "Verified".

## Files
`db/migrations/2026-12-26-investors.sql`, `lib/server/investor.ts`, routes under `app/api/{vendor/investment,
investor/stores,investor/compare,investor/enquiries,stores/[store]/investment}`, `tests/investors.mjs`,
seven names in `lib/membership.ts`.
Changed in other pieces' files: `subjectChecks.investment` in `lib/server/notifications.ts`; in `tests/lists.mjs`
watching now needs the store's consent, and only a vendor store can give it.
Changed by the migration: `souqak.investor_may_see` (piece 9), `souqak.report_best_sellers` (its count is now in
`best_sellers_between`, used by both), the subject of the notice `vendor.investor.enquiry`.

## Rules
- Four groups: sales, growth, orders, products. All off at the start. Closed by the store or locked by the plan is
  `null` with that reason. Average order needs sales and orders; a product's amount needs products and sales.
- A store that never agreed, one that withdrew and one that does not exist answer the same.
- Every figure is counted by the reports migration (`sales_between`, `customer_rows`, `best_sellers_between`).
- Only whole weeks that are over (Sunday to Saturday) and months made of them; 7, 30 and 90 days are the last 1, 4
  and 13 weeks. No free dates. A week with fewer than 10 orders is hidden everywhere.
- Every sum adds up only the weeks that are shown and says how many it left out (`weeksLeftOut`), so no hidden week
  comes out of a subtraction. A month without one shown week shows its whole sum when that has 10 orders.
- "Customers with a second order" is of all customers until the end of the last shown week.
- Market average: stores that agreed to the group, at least 5, two significant digits.
- Enquiry: new, read, answered (a message of the store in the chat), declined, withdrawn. History names a person
  by account ID, and only of the reader's own business (`actor`), as quotes and manufacturing do.
- Chat: subject `investment`, id `chat` from a store page or an enquiry.

## To join
| Who | What |
|---|---|
| Vice Head | Pin `2026-12-26-investors.sql` in `db/pilot/migrations.json` |
| Vice Head, next base | With `lib/server/access-switches.ts`: `takesInvestors` answers `closed("stores")`, with a test for off |
| 15 returns | Replace `souqak.investor_return_percent`; until then returns are `not_counted` |
| 16 money (joined) | `investor_plan_of` reads `money.subscriptions`. A new investor plan needs rows in `investor_plan_opens`, or it opens nothing |

## What one side learns about another
- No name of a person anywhere. The store sees the investor business's name, the investor the store's.
- New for guests: `GET /api/stores/[store]/investment` answers whether a store takes investors.

## Limits and risks
- A cancellation in a past week changes that week's sum, so a daily reader sees the value of that order.
- A week's sales less its shown products is what the products with too few orders sold.
- The average is coarse, not proof: by comparing it before and after a store leaves, somebody can still
  estimate that store's figure roughly (with five stores, to within about half of the average).
- Figures of 100 stores in one comparison take about 1 s, nearly all the market average; it grows with the number
  of stores.
- No limit on how many enquiries an investor sends. The investor gets no notice of a decline.
- Stores approved before this migration do not get the three store rights by themselves.

## For Saad to decide (starting value)
- Every plan opens all four groups, also without a subscription.
- A market average needs 5 stores.
- Is 10 the right number of orders before a week is shown?

## Not built (in the gallery or the gap list)
Investment profile text (VEN-047 is consent only), a filter by expected amount (it is the investor's own words),
the states "In review" and "Interested", investor type, SKU of a product, returns per product, weekly report.

## Checked (23 December, embedded PostgreSQL, base 803967f7)
| Check | Result |
|---|---|
| `tests/investors.mjs` | 15 of 15 |
| All database suites, four shards | 643 of 643 |
| Unit tests | 612 pass, 1 skipped |
| Type check | clean |
| `tools/test-db.mjs migrations` with a local pin, not committed | 46 apply in order |
| Broken on purpose: consent ignored, closed group shown, no minimum, no rounding, no database permission, write after withdrawal | all six noticed |

Timing before the merge of money, 100 stores and 39,800 orders (one store with 20,000): list 153 ms, one store
172 ms (30 days) and 288 ms (90 days), comparison of four 1.1 s.

## Not tested
The routes with a real session, `npm run build`, any screen, two people at the same moment (PGlite has one
connection), a real PostgreSQL.
