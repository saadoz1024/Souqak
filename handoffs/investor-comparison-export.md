# INV-022 Investor comparison report

- Status: comparison export merged in PR #257. Follow-up fixes discovery in the database checks. Independent review at the original Arabic screen size remains open.
- Owner: assigned INV-022 implementation session
- Follow-up branch: `feature/jan02-inv-022-route-fix`
- Updated: 2027-01-02

## Scope

Connect the existing comparison action to a synthetic report for the two selected stores and current period. Reuse the comparison figures and recheck the investor entitlement, listing consent and disclosure grants when generating the file.

## Ownership

Own the local investor comparison report route and policy, the comparison action, and their focused tests. No database tables.

## Local verification

Start the local investor demo and watchlist with `SOUQAK_LOCAL_INVESTOR_COMPARISON_EXPORT=1` on the same loopback origin as the dashboard. The export flag is off by default. The browser downloads JSON with bilingual store names and integer monetary amounts in halalas. An uncovered period preserves unavailable values from the view. An unconsented or hidden store, missing metric grant, missing entitlement, or stale comparison is refused.

Run `node --test tests/investor-comparison-report.test.ts` for the authorization and projection checks. With the local demo, watchlist and export flags enabled, run `playwright test tests/investor-comparison.spec.ts` against a fresh local app for each project.

The 2 January loopback check passed in Arabic and English at 1366 × 900 and 390 × 844. It verified selected store order, period, table and file values, keyboard download, denied access, stale requests, and retry after a simulated server failure. Screenshots and detailed evidence are local under `test-results/inv-022/`.

## Next step

The follow-up makes the route importable by Node's database test runner. `node --test tests/wrong-account.mjs tests/investor-comparison-report.test.ts` exercises the actual route with a synthetic investor session and with stored-account cookies. The wrong-account check requires all three stored-account requests to return 404 and leave the database unchanged.

Obtain independent review and required PR checks, then verify the integrated journey before accepting INV-022. Review the Arabic 1440 × 1352 capture against Figma I002, node `1:92038`.
