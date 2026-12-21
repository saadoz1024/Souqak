# WEB-060 shopper order history

- Status: Checked on a synthetic loopback server. Independent replay pending.
- Branch: `mac/web-060-order-history`.
- Updated: 21 December 2026.

## Goal

Run the recovered WEB-060 own-order list behind its existing synthetic J1 session, membership and list grant. Keep the application route closed while a trusted application order source is unavailable.

## Files and scope

The bridge extends `tests/local-shopper-orders-j1-fixture.test.ts` and runs only with `SOUQAK_WEB060_LOOPBACK=1`. It listens on `127.0.0.1:4372` during the test and closes at teardown. It uses the existing list handler and J1 resolver. The fixture reader filters by the authorized account and tenant and returns order IDs in source order. The bridge has no database or application route changes.

## Reproduce

The two PC transfer patches reproduce trees `36c1ea2c386f71efe0aac335b5b9e63ed8521d6a` and `f228575d15862ce7b0caf113f2939187cc14ea88` from `bf9d21a76ca53c78ab7e7cce39dada7ea3bd5006`. The latter matches PC checkpoint `3f8caf3ade47e7cfe25b879675af5bccb300ae79`. The Mac replay has different commit IDs and matching trees. Apply the bridge patch to that exact candidate tree.

With Node 24 and the pinned project dependencies:

```sh
SOUQAK_WEB060_LOOPBACK=1 node --test tests/customer-test.test.ts tests/customer-test-shopper.test.ts tests/local-shopper-orders.test.ts tests/local-shopper-orders-j1-fixture.test.ts
node --test tests/*.test.ts
npm run typecheck
```

## Verified

- Loopback HTTP returned 200 with an empty own list and with ordered own IDs. A different signed-in shopper and an account query selector received 404 without rows. Both were denied before a reader call.
- After grant revocation, a fresh request and the held read both returned 404 without stale rows. The fixture and the offline checkpoint assert private, no-store responses.
- Opt-in focused coverage passed 41/41. The default suite passed 325 with the loopback case skipped. TypeScript passed. Native database, built application, browser rendering and hosted behavior remain unverified.

## Waiting on

Current main `259427fd0311bf68f135a5453d4f34272982f44e` has no WEB-060 list route or trusted shopper order reader binding. The checkout table is private and its shopper API is submission-only. Before application integration, obtain an approved own-order read primitive and trusted shopper session, tenant grant and dedicated connection binding. WEB-061 and an order history screen are separate.
