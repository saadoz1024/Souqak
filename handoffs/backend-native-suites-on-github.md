# Backend piece 3, part B: the older PostgreSQL suites run on GitHub

- Status: paused on 23 December, because only 12 sessions may work at once. Points 1 and 2 are built and pushed, 3 to 6 are open
- Owner session: backend builder for piece 3. Reports go to the Backend Vice Head
- Branch: `backend/native-suites-on-github`, made from `backend/pr-database-tests` at `8fdf0a19`
- Last code commit: `c5858976`
- Running version: none
- Updated: 23 December 2026

How the runner and the jobs work is in [backend-pr-database-tests.md](backend-pr-database-tests.md). The Vice Head accepted part A and opened pull request 174. All four checks pass there, with 42 native tests. Push nothing more to that branch unless asked.

## Goal
The suites that find PostgreSQL only in a Mac folder run on GitHub on every pull request. The two files with a fixed number of migrations accept new ones, because twelve more are coming.

## Decided by the Vice Head on 23 December
- The suites take the folder from `SOUQAK_PG_BIN` and fall back to today's path. Only how PostgreSQL and its packages are found changes, never an assertion. Then they leave the left-out list.
- `scripts/local-catalog.mjs` lines 23 to 26 load the project's own `pg`, without the fixed folder and the fixed 8.16.3. The lock file pins the version. `docs/operations/hosting.md` line 14 repeats the old version and is corrected too.
- In the migration list the first 21 positions stay pinned exactly as they are, because recorded positions must never move. Later entries are allowed, but only real migrations, never a second fixture. The check that the applied history equals the list stays.
- First the suites that guard what piece 1 changes: dashboards, directories, documents, buying and the store look.
- The first case of `tests/merchant-pilot-db.mjs` moves, unchanged, into its own file. That file goes on `leftOut` with the true reason: it needs the Docker CLI. The other six cases must then run on GitHub, so `merchant-pilot-db.mjs` leaves `leftOut`. Do this with points 3 and 4.
- More parts if one would pass three minutes. "If a suite then fails for a real reason, report the reason and do not adjust the test to pass."

## Done so far
| Commit | What |
|---|---|
| `19201630` | Point 1: `scripts/local-catalog.mjs` loads the project's own `pg`, and `docs/operations/hosting.md` no longer names 8.16.3 |
| `c5858976` | Point 2: the twelve suites take the folder from `SOUQAK_PG_BIN` and fall back to the old path. No assertion changed. `catalog-integration` reads the folder first, then removes the `SOUQAK_` names from its own process |

The twelve are still on `leftOut`, so no run starts them yet.

## Checked, and not checked
- Checked here: the changed files parse, `local-catalog.mjs` loads and builds a pool with `pg` 8.23.1, all 37 file digests that the twelve suites pin match Git, and a trial merge with `backend/base` at `88a5486c` has no conflict.
- **Not run after these commits:** the unit tests and the type check. They were stopped while they waited for a place or had just started. Run both first.
- **Not run at all:** the twelve suites. GitHub runs checks only on a pull request to `main`, and this branch has none.

## Next step
Go on with point 3. One commit per point, pushed each time.

3. **Runner, `tools/test-db.mjs`.** Take the twelve off `leftOut`. `dashboard-service.mjs` does not contain the word `initdb`, so the rule for native suites must also accept a name like `_PG_DEPS`. The eleven that cannot run on Windows contain `unix_socket_permissions` and not `win32`. `team-repository.mjs` contains both and can. In the native part remove every name that starts with `PG` from `process.env` (the image sets `PGDATA`, `PG_MAJOR` and `PG_VERSION`) and set `SOUQAK_PG_BIN` to the full path. On Windows print which suites cannot run there: all twelve except `dashboard-service`, which has its own Windows path. Correct the reason for `merchant-pilot-db.mjs`: only its first case needs the Docker CLI, not two.
4. **Fixed numbers.**
   - `backend/base` already lists 25 migrations. The first 21 are identical and the later four have no kind, so this rule fits.
   - `tests/merchant-pilot-db.mjs:166`: at least 21 entries. Line 167: `slice(14, 21)` with the same seven names. Then: no entry after position 21 has a kind.
   - `tests/checkout-native-postgres.mjs:241`: the same rule instead of 19, and the names without a kind equal the sorted files in `db/migrations`. Line 246 prints the real number.
   - That file is a helper for `local-cart-browser.mjs` without a test, so the runner would fail it. `import.meta.main` is true under `run()` and false when imported (tried). Give it one that runs only when it is started directly: `if (import.meta.main) test("...", t => openCheckoutDatabase(t))`. Then take it off `leftOut`.
   - Neither file can run on this PC. Put the shared rule in one small helper, for example `tests/fixtures/pilot-migrations.mjs`, with a unit test: today's list passes, one more migration passes, a second fixture fails, two swapped positions fail.
5. **GitHub job.** `postgres` cannot write next to the checkout, so add `chown postgres:postgres ..`.
   - Parts: on pull request 174 the native jobs took 53 and 77 seconds in all, 21 to 23 of them for `npm run build`. Only `merchant-appearance-smoke`, `merchant-stock-rehearsal` and `merchant-handover-http` start the built app. Proposal: one part `native` without the build, and one part `app` with it. Keep `--shard`, sessions on this PC use it.
   - Time limit: tried on Node 24.10. `timeout` in `run()` applies to each test and names the one that hangs, but **does not end its process**, so the job would still hang. Add `signal: AbortSignal.timeout(...)` for the whole part. It ends hanging and blocked suites and names their files. Not yet known: whether a PostgreSQL server that such a suite started also stops.
6. **Checks here**: `node tools/test-db.mjs native --list`, `node --test tools/test-db.test.mjs`, unit tests, type check. Then the report.

## Waiting on
- Vice Head: the smaller points from Quality's review of pull request 174. They come into this part when work goes on. Quality found no blocker at `8fdf0a19`.

## Approvals given
None for a pull request, a merge or a release. The Vice Head opens the pull requests.

## Limits
- The brief for the backend builders applies. Heavy commands go through its queue. No helpers and no workflows, the PC is full.
- No native PostgreSQL and no browser on this PC. So nothing in this part is proven until GitHub runs it. Say so in the report.
- `db/pilot/roles.sql` and `db/pilot/migrations.json` belong to the Vice Head.

## To report
- `db/pilot/roles.sql` runs only when a pilot database is new. A pilot database that already has the 21 entries lacks `sq_app` and `sq_accounts`, so the new migrations in `backend/base` would probably fail there. Read from the code, not tried.
