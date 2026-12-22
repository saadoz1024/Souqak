# WEB-060/061 PostgreSQL order reader

The Database task owns the synthetic order read projection, adapter and native checks on `t3/own-order-status`, based on `1a11270`. Windows and Mac T3 assignments were checked. Checkout review, cancellation and document metadata have separate owners.

The recovered protected contract is in `0538bae`, with WEB-060 verification at `3f8caf3` and `cbe26c4`, and the Windows replay at `1d84aa1`. The list returns order IDs. Detail returns an ID and authorized status. The reader consumes the handler's checked session, membership and action grant. The handler rechecks authority after the database read.

The fixture SQL is applied explicitly after the synthetic checkout migration on disposable PostgreSQL. A fixture owner binds opaque order IDs and tenant IDs to actual checkout rows and supplies fulfillment status when available. Checkout submission provides no fulfillment evidence. The standalone fixture has no application route or deployment wiring.

History sorts by opaque order ID using PostgreSQL's `C` collation. The order ID and tenant come from the fixture association because checkout has only an internal request key and merchant ID. Archived detail turns a missing stored status into a 503. Neither request keys nor checkout lines enter the read projection.

## Reproduce

Use Node 24 with `pg` available, and point `SOUQAK_ORDER_READ_PG_BIN` to PostgreSQL 17 binaries. Run `node --test tests/shopper-order-native.mjs`. It applies main's migrations first, seeds existing checkout rows, then applies the order-read SQL and grants execute to two dedicated disposable shopper logins. Teardown stops PostgreSQL, removes the temporary cluster and checks the port can be rebound.

On Windows, PostgreSQL 17.12 passed 7/7 checks. A separate in-process replay using the exact protected handlers from `0538bae` passed 8/8, including the ID-only list, shipped detail, missing-status 503, foreign-order 404, private cache headers and denial when a grant was revoked after the SQL read. The 325 default tests and TypeScript passed. The mounted application, browser and hosted behavior were outside this verification.

## Integration dependency

The protected-handler follow-up binds the recovered list and detail handlers
to the native adapter through `bindPostgresShopperOrderHandlers`. The
caller supplies the trusted synthetic session, selected tenant membership,
separate list and order grants, and dedicated shopper pools. A real
application route still needs that caller and its fixture checkout-to-order
bindings and authoritative synthetic status.

The native suite passed 8/8 on PostgreSQL 17.12 with the composition. It
verified defaults off, unauthenticated and foreign denial, ID-only list,
explicit detail status, unavailable missing status, and denial when the
grant is revoked after the database SELECT.

## Loopback mount on main's J1 fixture

`startLocalShopperOrdersHttp` serves the reads on loopback only when both
`SOUQAK_LOCAL_CUSTOMER_TEST` and `SOUQAK_LOCAL_SHOPPER` are set to `1`. It is
not part of Next startup. Main's J1 profile and recovery fixture is kept, and
gains the session generation that the shopper authority compares. Signing out
or resetting the password ends that generation.
