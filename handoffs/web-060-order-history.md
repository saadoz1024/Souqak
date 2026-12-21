# WEB-060/061 PostgreSQL order reader

The Database task owns the synthetic order read projection, adapter and native checks on `t3/own-order-status`, based on `1a11270`. Windows and Mac T3 assignments were checked. Checkout review, cancellation and document metadata have separate owners.

The recovered protected contract is in `0538bae`, with WEB-060 verification at `3f8caf3` and `cbe26c4`, and the Windows replay at `1d84aa1`. The list returns order IDs. Detail returns an ID and authorized status. The reader consumes the handler's checked session, membership and action grant. The handler rechecks authority after the database read.

The fixture SQL is applied explicitly after the synthetic checkout migration on disposable PostgreSQL. A fixture owner binds opaque order IDs and tenant IDs to actual checkout rows and supplies fulfillment status when available. Checkout submission provides no fulfillment evidence. The standalone fixture has no application route or deployment wiring.

History sorts by opaque order ID using PostgreSQL's `C` collation. The order ID and tenant come from the fixture association because checkout has only an internal request key and merchant ID. Archived detail turns a missing stored status into a 503. Neither request keys nor checkout lines enter the read projection.

## Reproduce

Use Node 24 with `pg` available, and point `SOUQAK_ORDER_READ_PG_BIN` to PostgreSQL 17 binaries. Run `node --test tests/shopper-order-native.mjs`. It applies main's migrations first, seeds existing checkout rows, then applies the order-read SQL and grants execute to two dedicated disposable shopper logins. Teardown stops PostgreSQL, removes the temporary cluster and checks the port can be rebound.

On Windows, PostgreSQL 17.12 passed 7/7 checks. A separate in-process replay using the exact protected handlers from `0538bae` passed 8/8, including the ID-only list, shipped detail, missing-status 503, foreign-order 404, private cache headers and denial when a grant was revoked after the SQL read. The 325 default tests and TypeScript passed. The mounted application, browser and hosted behavior were outside this verification.

## Integration dependency

Current main needs the recovered protected order handlers composed with a trusted synthetic shopper session, tenant membership, separate list/detail authorization and dedicated shopper pools. The fixture owner must supply checkout-to-order bindings and authoritative synthetic status for detail. No hosted route or status ingestion is part of this task.

# HTTP handler and screens (PR #68)

- Status: WEB-060 independently replayed on Windows. WEB-061 checked on the Mac synthetic loopback.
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

## WEB-061 own-order detail

The prior offline checkpoint is in the J1 fixture imported at `070414e` (tree
`36c1ea2c386f71efe0aac335b5b9e63ed8521d6a`). The in-process J1 case checks own
detail, denial for another signed-in shopper, loss of access during sign-out and
private, no-store responses. LS-02/03/04/06/08 cover the projection, independent
order grant, authority recheck, malformed status and closed app route.

The existing J1 handler checks `orders.detail` for the selected order, along
with the active session, account, tenant and membership. It projects only
`{ order: { id, status } }` from an owned synthetic record. A missing or
foreign record returns the same 404. An owned record without a valid status
returns 503. The handler rechecks authorization after the read.

The same default-off listener now exercises that detail handler. The existing
synthetic `shipped` row yields the exact own projection. A signed-in foreign
shopper is denied before reading, and an authorized lookup given a mis-scoped
row receives the same response as a missing row. An absent status returns 503.
Actual J1 sign-out denies the old cookie on both a fresh request and a held
detail read. All responses are checked for private, no-store. The test server
closed and a separate bind and close confirmed port 4372 was released.

The WEB-061 patch applies to Mac parent `c89ebfdd4484ef3e21e967b6cc3301a3422554c1`,
tree `4ed48911ae0bd345d3e95bf08904e9f331bbbd2a`, which matches the independently
replayed Windows WEB-060 tree. Node 24.14.1 passed 41/41 focused tests with opt-in,
325 default tests with one opt-in skip, and TypeScript. The existing app route
was checked in process. Browser, mounted app, database and hosted behavior
remain unverified for WEB-061.

Application integration needs an approved authoritative fulfillment-status
source and an own-order detail reader bound to the current shopper session,
tenant and grant. The synthetic checkout migration at `259427f` provides order
submission and private stored lines, without a fulfillment-status field or
shopper read interface. No status is derived from checkout submission.

## WEB-055 own checkout outcome

Claimed the synthetic loopback coverage in `tests/local-shopper-orders-j1-fixture.test.ts`
and this handoff. Mac and Windows thread searches found no other active WEB-055
claim. The starting WEB-061 tree is `6afa74694054e44aad4e89de2bd1dba5ac7ed399`,
which Windows independently replayed. The offline outcome and J1 cases were
recovered at `070414e`.

The same opt-in command above returns the existing synthetic `uncertain`,
`processing`, `unavailable` and `confirmed` outcomes. A missing attempt or
missing or mismatched confirmation returns `unavailable`. Confirmation
requires an owned fixture record for the same attempt and returns only the
outcome. Missing session, foreign caller or record, exact expiry, and revoked
scope return 404. A confirmation held across revocation is discarded. POST
returns 405 before a read. Each response uses `private, no-store`.

Node 24.14.1 passed 9/9 recovered offline checks, 41/41 focused opt-in checks
and 325 default checks with one opt-in skip. TypeScript passed. A separate bind
confirmed port 4372 was released. The test server only reads synthetic fixtures.

The app handler stays closed. Application integration needs an approved
authoritative checkout attempt and confirmation source, with an own-account
reader bound to the active J1 session, tenant and attempt grant. The tracked
`inventory.checkout_orders` schema stores submission keys and order lines,
with shopper execution scoped to the submission function. Mounted application,
browser, native database and hosted behavior remain unverified.
