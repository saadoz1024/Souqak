# WEB-066 durable synthetic return requests

The returns branch starts at cancellation DB commit
`b8700ca1f19a9db377d621d1a5cacab11309267c`. It owns the new synthetic return
migration, return repository and focused native tests. The pilot manifest
sequences returns immediately after cancellation.

The private line table links a received quantity and unit to the existing
order, tenant and buyer. The receipt row stores the attempt, its input and
the returned metadata. An earlier fixture receipt can use a null attempt and
still count toward the consumed quantity. The migration enrolls zero orders
and grants zero privileges. The repository requires a fixture shopper session,
tenant membership and order-scoped `shopper.aftercare.returns.submit` grant.

Supply a trusted loopback fixture and disposable owner pool. Seed only private
synthetic orders, received lines and any earlier receipts before exercising
the repository. PostgreSQL serializes admission under an order lock in
READ COMMITTED and uses a buyer-and-tenant scoped unique key for attempts
that race across orders. Exact retry recovers the receipt after a lost
acknowledgement. The repository rechecks the grant just before sending COMMIT.

The existing orders have no seller or merchant fields. This path covers
shopper submission and replay scoped to the order, tenant, buyer and line.
Shopper listings, seller visibility, decisions, compensation, checkout
eligibility and HTTP wiring remain outside this database handoff.

```powershell
$env:SOUQAK_PILOT_PG_BIN = '<PostgreSQL 17 bin directory>'
$env:SOUQAK_AFTERCARE_PG_DEPS = '<directory with pg 8.23.1 installed>'
node --test tests/local-shopper-returns-db.mjs
```

PostgreSQL 17.12 verified upgrade with existing synthetic orders, private
privileges and foreign-key scope, rejection with preserved stored rows,
rollback after grant revocation, two concurrent admissions of one attempt
returning one receipt, replay after restart, and races for remaining units
and for the same attempt across orders.

The pilot test checks the full migration inventory and confirms fresh
bootstrap leaves the private returns tables empty.

## Main-based review

This branch carries the return migration, repository and fixture checks from
PR #64 at `64ad22d` onto main at `f922434`. The original draft retains its
stacked review history. In addition to the focused returns test above, run
`node --test tests/merchant-pilot-db.mjs` to verify the full migration sequence
and existing cancellation coverage on this branch.
