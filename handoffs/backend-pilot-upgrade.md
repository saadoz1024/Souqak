# Backend: an existing pilot database takes the new migrations

- Status: built and pushed, waiting for the Vice Head to read it and run the native suite on GitHub
- Owner session: backend builder for piece 3. Reports go to the Backend Vice Head
- Branch: `backend/pilot-upgrade`, from `backend/base` at `926972b5`
- Running version: none. No existing pilot database was touched
- Updated: 23 December 2026

## What was wrong
Upgrading a database made by `main` ended without any error and left it broken: no `sq_app` and no `sq_accounts`, and `accounts.sql` and `sign-in-codes.sql` skipped their grants (`IF EXISTS`), while the history said both were done. Afterwards `GRANT sq_accounts TO sq_app` gave `role "sq_app" does not exist`; with the roles made late, the website's login got `permission denied for schema auth_private`, also after running the runner again.

## The correction (agreed with the Vice Head)
- `db/pilot/app-roles.sql`: the two roles, their memberships and CONNECT. Safe to run again. Stops when a role has LOGIN, SUPERUSER, BYPASSRLS, CREATEROLE, CREATEDB or REPLICATION, or holds other memberships.
- `tools/merchant-pilot-db.mjs` runs it as administrator on every run, inside its transaction, before it becomes the owner. It stops on a database that was already upgraded without `sq_accounts`. No repair is offered.
- `db/pilot/roles.sql` no longer names these roles. `tools/test-db.mjs` applies both files.
- The two grants are now unconditional, and their digests in `db/pilot/migrations.json` changed. A database that applied them from this base earlier would refuse the new digests.
- Tests that build their own roles now create `sq_accounts`: `basket-price-inventory`, `checkout-review`, `inventory`, `product-management`, `shopper-basket`, `shopper-basket-native`, `shopper-order-native`, `stock-reservation`, `web-049-signed-in-selection`, and `tools/local-basket-import.mjs`. A branch with a new test of this kind needs the same line.

## Proof
- `tests/pilot-upgrade-native.mjs` (new): builds `main`'s database with rows, upgrades it, compares access with a new one, keeps the old rows, and checks the refusals. `tests/fixtures/pilot-roles-21.sql` is `main`'s `roles.sql`, kept as it was.
- On the embedded database, with the suite's own queries: 592 lines of access, no difference; a second run passes; every refusal fires.
- Windows: 35 migrations, embedded 356 of 356, unit 577 of 578 (one skips itself), type check, runner tests 26 of 26.

## Not tested
The native suite has never run, nor have the other native suites with these changes.
