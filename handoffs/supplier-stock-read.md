# Supplier stock writers read stock

- Status: first review (e18afe96) found an empty membership version accepted for the new right, and three missing cases. All fixed, second look PASS on both parts at 4ce9addd. Pull request is a draft so that GitHub runs the native suite. Not merged, applied nowhere, nothing released.
- Owner is the supplier stock-read implementer, reporting to the Backend vice head.
- Branch feature/supplier-stock-read from aff5801f.
- Updated: 2026-12-29

## Decision
Saad, 29 December 2026, 14:30 UTC, in the CEO thread (answer to question 3): supplier team members with the right to change stock also read stock.

## What changes
- One migration, `2026-12-29-writers-read-supplier-stock.sql`. The right to read is derived from `supplier.stock.write`, not stored: no rows to fill in, and it ends with the right.
- `inventory.authorized` accepts it for `inventory.read` only, in a store of kind supplier only. All its other conditions stay. New internal `inventory.reads_stock(store)`; `souqak.reads_supplier_stock` and `souqak.list_products` ask it. So the product list shows such a person stock too, as column and filter.
- Not touched: `service_private.copy_team`, `inventory.adjust_stock`, `inventory.entitlements` and its rows, vendors, every screen.
- An independent row stays when the right goes. As before, it counts only for the membership version it names, and every change in the team record makes a new version.

## Tests
- `tests/fixtures/supplier-stock-read.mjs` holds the cases, run by `tests/supplier-stock-read.mjs` (embedded) and `tests/supplier-stock-read-native.mjs` (PostgreSQL 17, in GitHub's jobs: no server may start on this PC).
- Local evidence includes function bodies before and after, results for 14 conditions tested by breaking each one individually, and suite logs. All 14 failures were caught.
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
- Left: GitHub's checks on the pushed head, with `database` and both native suites (ours and tests/ven-054-stock-native.mjs) read in the log. Then out of draft, merge, one line to the [supplier workload implementer](sup-001.md), who is waiting for PR 226, and the report.

## The vice head's yes to the merge, with these conditions
1. The native suite is green in GitHub on PR 226.
2. VEN-005 (PR 222) and VEN-054 (PR 227) are both on main. Take main in after them; this migration stays last in db/pilot/migrations.json, and no merged one is touched.
3. On that merged commit: our suites again, tests/vendor-stock.mjs, tests/ven-054-stock-native.mjs (GitHub only) and tests/applications.mjs. Write bodies.diff once more, showing the final body with the empty-version line and VEN-054 beside it.
4. The SQL file still has the hash above. If it changes in any way, the reviewer and the vice head look at the change first.
5. All GitHub checks green, `database` too. Then out of draft and merge.

## Next
1. Wait without polling: the vice head or the VEN-054 implementer writes when VEN-054 (PR 227) is on main. Then conditions 2 to 5. Fix a GitHub check that fails before that.
2. The merged lines in sup-001.md and sup-023.md are pushed.
3. One report to the vice head: PR, main commit, tested commit, native and embedded results, what was not tested. Nothing goes to staging or live.
