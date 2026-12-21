# WEB-065 durable synthetic cancellation

Database owns the private aftercare migration, cancellation repository and
native checks on `database/web-065-durable-cancellation` from `1a11270`.
Windows worktrees and T3 searches on Windows and the linked Mac showed the
archived API and review runs and no competing database implementation.

The archived aftercare orders have no persisted relationship to checkout orders.
The pilot migration adds a private synthetic order table with its winning attempt
stored on the order row. The migration enrolls no orders and grants no access.
The repository uses the archived fixture-only shopper authority and a trusted
disposable owner pool. Integration must supply the existing fixture bindings
and seed its own synthetic orders. Mounted HTTP is a separate dependency.

Run the migration and repository checks with the merchant pilot test runner.
It bootstraps an empty PostgreSQL 17 cluster, migrates a checkout-era schema
containing a synthetic order, then runs the authorized cancellation repository.

```powershell
$env:SOUQAK_PILOT_PG_BIN = '<PostgreSQL 17 bin directory>'
$env:SOUQAK_AFTERCARE_PG_DEPS = '<directory with pg 8.23.1 installed>'
node --test tests/merchant-pilot-db.mjs
```

PostgreSQL 17.12 verified that the pending fixture advances from revision 4
to 5 once, returns the same result through a new pool after PostgreSQL restarts,
and leaves the stored state intact when a request is stale, foreign, ineligible,
conflicting or revoked before commit. Existing application roles could not
access the private table or function. Stock and checkout are outside the
cancellation transaction. The before/after upgrade comparison preserved the
seeded checkout row and the migration left the aftercare table empty.

The transport should parse the archived request contract and pass a validated
cancellation input to the repository. The repository requires the archived
synthetic session, tenant membership and order-scoped cancellation grant. The
final check runs before COMMIT is sent. If the commit acknowledgement is lost,
an exact retry is safe and will recover the persisted result. HTTP and browser
execution remain outside this database handoff.
