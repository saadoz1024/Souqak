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
- GitHub on d5e92cf1: database-native (1) and (2) green, 93 and 62 tests, none failed or skipped. supplier-stock-read-native ran in (1): 12 tests. All other checks green too, `database` included.
- The vice head read d5e92cf1: PASS, no findings, SQL SHA-256 e38b4bed08f0c3ff07f0c414519aa32e78fb7d17e3f0d42fef647b38943fec6f. An independent row and a new membership version: existing behaviour, stays.

- VEN-005 is on main (PR 222, dd85ee97) and is merged in here; only db/pilot/migrations.json conflicted, our line is last. On that merge: 52 migrations in order, and 36 embedded tests (this suite, VEN-005, counted stock) green, logs m1 and m2. The full run of condition 3 comes after VEN-054, which is PR 227, open.

- VEN-054 is on main (PR 227, ecf73047) and is merged in here at 9590f963, our line last. Conditions 2, 3 (embedded part) and 4 are met on that commit: 101 + 132 embedded tests with tests/vendor-stock.mjs and tests/applications.mjs, 33 unit and runner tests, 53 migrations in order, none failed or skipped; logs f1 to f4. bodies.diff is new and shows VEN-054's function unchanged; the first one is in the folder `first`. The hash is unchanged.
- Left: GitHub's checks on the pushed head, with `database` and both native suites (ours and tests/ven-054-stock-native.mjs) read in the log. Then out of draft, merge, one line to mcp:launch:8bace1c86e5de73108497d84b2e1b0145b669d00af0e9d7d8d7f54d24d4d6abd (waits for 226), and the report.

## The vice head's yes to the merge, with these conditions
1. The native suite is green in GitHub on PR 226.
2. VEN-005 (PR 222) and VEN-054 (thread ca2e4d63) are both on main. Take main in after them; this migration stays last in db/pilot/migrations.json, and no merged one is touched.
3. On that merged commit: our suites again, tests/vendor-stock.mjs, tests/ven-054-stock-native.mjs (GitHub only) and tests/applications.mjs. Write bodies.diff once more, showing the final body with the empty-version line and VEN-054 beside it.
4. The SQL file still has the hash above. If it changes in any way, the reviewer (mcp:launch:7923df92419cbbd8becebe57973f3c3620d2be3121f4fa9efd0e8760a19483d5, environment 61c6b9ec-e840-4455-8a4e-430989bf5c9a) and the vice head look at the change first.
5. All GitHub checks green, `database` too. Then out of draft and merge.

## Next
1. Wait without polling: the vice head or ca2e4d63 writes when VEN-054 (PR 227) is on main. Then conditions 2 to 5. Fix a GitHub check that fails before that.
2. The merged lines in sup-001.md and sup-023.md are pushed.
3. One report to the vice head: PR, main commit, tested commit, native and embedded results, what was not tested. Nothing goes to staging or live.
