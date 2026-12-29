# SUP-016 prerequisite: a draft names a factory only with the right to see the factories

- Status: built and checked, local. Waits for the independent review, the order of the migration and a decision on team members (below). Updated 2026-12-29
- Owner: Backend. Branch `fix/supplier-draft-factory-right` from main 1b32ff3a. No page, no app code, no new right.

## Goal
The routes that create and edit a manufacturing draft already take factories. Whoever adds one needs `supplier.factories.read` at that very moment, in the same transaction as the write.

## Built
- `db/migrations/2026-12-30-supplier-draft-factory-right.sql`, pinned in `db/pilot/migrations.json`. It must sort after `2026-12-30-read-vendor-product.sql`.
- `manufacturing.change_request` keeps its name and signature and refuses before the reviewed function, now `change_request_without_directory`, does the work.
- Asked for: a create with factories, and an edit that adds one which the locked stored draft does not name. The same conditions as `directory.snapshot`. An edit that cannot be written anyway keeps its old answer: missing, stale or status. Missing right: `denied` (403). An error: nothing written, 503.
- Order: the right to write, then the answer to a click already saved, then this gate. A refused first try leaves its key unused.
- Not asked for: no factory, the same ones, another order, fewer, other fields. An unknown, closed or own factory stays draft data and is refused at sending, as before.
- Withdrawing several rights in one transaction: membership, then `directory.entitlements`, then `dashboard.entitlements`. Another order is correct too, but one side can be stopped as a deadlock and repeats.

## Open decision
An invited team member can hold `supplier.manufacturing.write`, but only the store's owner is given the directory right, at approval. Such a member can name factories through the routes today and no longer after this. Nothing here changes grants.

## Checked
- `tests/supplier-factory-create.mjs` (embedded, the real routes, signed in): 9 cases, refusals compared over whole rows of drafts, keys, timeline and files.
- `tests/supplier-factory-create-native.mjs`: 11 cases on a temporary PostgreSQL 17.12 from `tests/fixtures/native-postgres.mjs`. Withdrawal first and second, for each of the three rows, at create and edit; opposite order; the same click twice at once.
- `tests/manufacturing.mjs` and `tests/manufacturing-native.mjs` pass. Their invented buyers got the directory right.

## Next step
Independent review of the exact commit, then the order with the other migration, push and PR. Database before code. Nothing was applied to a shared database.
