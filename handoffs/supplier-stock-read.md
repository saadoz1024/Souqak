# Supplier stock writers read stock

- Status: first review (e18afe96) found an empty membership version accepted for the new right, and three missing cases. All fixed, second look PASS on both parts at 4ce9addd. Pull request is a draft so that GitHub runs the native suite. Not merged, applied nowhere, nothing released.
- Owner mcp:launch:4e235726e16192c969e749081fa3b9e4e2eabf0f70b5bf0ed92bb7c82f30d312, reports to Backend vice head mcp:launch:602df76166f1de7a3c40512bf38f329f5196ff4c28766a71d6bed5ba647e349e.
- Branch feature/supplier-stock-read from aff5801f, worktree C:/Users/saado/.t3/worktrees/Souqak/feature-sup-003.
- Updated: 2026-12-29

## Decision
Saad, 29 December 2026, 14:30 UTC, in the CEO thread (item e8a561a8, answer to question 3 at position 6860): supplier team members with the right to change stock also read stock.

## What changes
- One migration, `2026-12-29-writers-read-supplier-stock.sql`. The right to read is derived from `supplier.stock.write`, not stored: no rows to fill in, and it ends with the right.
- `inventory.authorized` accepts it for `inventory.read` only, in a store of kind supplier only. All its other conditions stay. New internal `inventory.reads_stock(store)`; `souqak.reads_supplier_stock` and `souqak.list_products` ask it. So the product list shows such a person stock too, as column and filter.
- Not touched: `service_private.copy_team`, `inventory.adjust_stock`, `inventory.entitlements` and its rows, vendors, every screen.
- An independent row stays when the right goes. As before, it counts only for the membership version it names, and every change in the team record makes a new version.

## Tests
- `tests/fixtures/supplier-stock-read.mjs` holds the cases, run by `tests/supplier-stock-read.mjs` (embedded) and `tests/supplier-stock-read-native.mjs` (PostgreSQL 17, in GitHub's jobs: no server may start on this PC).
- Evidence: D:/Souqak-Setup/backend/evidence/supplier-stock-read (live bodies before and after, 14 conditions broken one at a time and all caught, suites).
- After VEN-054 is in main, run tests/vendor-stock.mjs, tests/ven-054-stock-native.mjs and tests/applications.mjs, as its owner asked. It calls only inventory.authorized, for vendors, whose answer stays the same.

## Order
Merges after VEN-005 (PR 222) and VEN-054 (vendor-stock). Never ahead of VEN-054 without the vice head: this file sorts after one that would still be missing. After each merge take main in and keep this line last in db/pilot/migrations.json.

## State on 29 December, 14:47 UTC
- PR 226 (draft), head d5e92cf1, reported to the vice head for one read. This paragraph is committed on this PC only: pushing it would change that head, so it goes up with the next merge of main.
- Local suites at d5e92cf1's code: 77 + 131 embedded, 31 unit and runner, 51 migrations in order, all green. No existing expectation changed. Logs n1 to n4 and breaks2.log in the evidence folder; `part.sh <log> <node arguments>` there runs one job through the queue, two at once are allowed.
- GitHub's checks were still running. The native suite has its first run there: read database-native (1) and (2) and see that supplier-stock-read-native really ran.

## Next
1. Read the checks of PR 226. Fix what fails, tell the vice head if the SQL changes (then the Mac reviewer mcp:launch:7923df92419cbbd8becebe57973f3c3620d2be3121f4fa9efd0e8760a19483d5, environment 61c6b9ec-e840-4455-8a4e-430989bf5c9a, reads that change only).
2. Wait for the vice head's yes, and for VEN-005 (thread e44c6733, PR 222) and VEN-054 (thread ca2e4d63, which writes when it is merged; it waits for PR 221 and VEN-005).
3. After each merge: take main in, keep this migration last in db/pilot/migrations.json, never touch a merged one. After VEN-054 run tests/vendor-stock.mjs and tests/applications.mjs; its native suite runs in GitHub.
4. Mark the pull request ready, merge on green after the yes, report. Nothing goes to staging or live.
