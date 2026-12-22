# Backend piece 3, part B: the older PostgreSQL suites run on GitHub

- Status: active. Nothing is built yet, this branch holds only the plan
- Owner session: backend builder for piece 3. Reports go to the Backend Vice Head
- Branch: `backend/native-suites-on-github`, made from `backend/pr-database-tests` at `8fdf0a19`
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
- More parts if one would pass three minutes. "If a suite then fails for a real reason, report the reason and do not adjust the test to pass."

## Next step
Start with 1. One commit per point, pushed each time.

1. **Old `pg`.** In `scripts/local-catalog.mjs` replace lines 23 to 26 with the project's `pg`, and drop `createRequire` if nothing else uses it. In `docs/operations/hosting.md` lines 13 and 14 name the project's `pg` instead of 8.16.3.
2. **Twelve suites, one line each**, in this order. Change `resolve("<path>")` to `resolve(process.env.SOUQAK_PG_BIN ?? "<path>")`. They already import the project's `pg`, and sign in without a password through their own Unix socket.

   | Line in `tests/` | Makes its folder in |
   |---|---|
   | `dashboard-repository.mjs:165` | checkout, and leaves it behind |
   | `dashboard-service-fixture.mjs:18`, used by `dashboard-service.mjs` | checkout |
   | `directories.mjs:96` | checkout |
   | `directory-legacy.mjs:97`, `directory-reconsent.mjs:97` | checkout |
   | `document-metadata.mjs:163` | parent of the checkout |
   | `document-repository.mjs:206` | parent |
   | `document-service.mjs:269` | parent |
   | `document-withdrawal.mjs:197` | parent |
   | `catalog-upgrade.mjs:187`, `native-catalog.mjs:95` | parent |
   | `catalog-integration.mjs:79` | parent |

   `catalog-integration` calls `installLocalCatalog`, which refuses every name that starts with `SOUQAK_` or `PG`. It must read the folder first and then remove the `SOUQAK_` names from its own process.
3. **Runner, `tools/test-db.mjs`.** Take the twelve off `leftOut`. In the native part remove every name that starts with `PG` from `process.env` (the image sets `PGDATA`, `PG_MAJOR` and `PG_VERSION`) and set `SOUQAK_PG_BIN` to the full path. On Windows print which suites cannot run there: all twelve except `dashboard-service`, which has its own Windows path. Correct the reason for `merchant-pilot-db.mjs`: only its first case needs the Docker CLI, not two.
4. **Fixed numbers.**
   - `tests/merchant-pilot-db.mjs:166`: at least 21 entries. Line 167: `slice(14, 21)` with the same seven names. Then: no entry after position 21 has a kind.
   - `tests/checkout-native-postgres.mjs:241`: the same rule instead of 19, and the names without a kind equal the sorted files in `db/migrations`. Line 246 prints the real number.
   - That file is a helper for `local-cart-browser.mjs` without a test, so the runner would fail it. Give it one that runs only when it is started directly: `if (import.meta.main) test("...", t => openCheckoutDatabase(t))`. Then take it off `leftOut`.
   - Neither file can run on this PC. Put the shared rule in one small helper with a unit test: today's list passes, one more migration passes, a second fixture fails, two swapped positions fail.
5. **GitHub job.** `postgres` cannot write next to the checkout, so add `chown postgres:postgres ..`. The runner sets no time limit per suite, so one that hangs uses up the 10 minutes of the job and the log does not name it. Give `run()` a `timeout`, for example 5 minutes. `merchant-appearance-smoke`, `merchant-stock-rehearsal` and `merchant-handover-http` start the built app. Give them their own part, so that the others skip `npm run build`. On pull request 174 the tests of the two native parts took 5 and 15 seconds. The rest of the job is installing and building: read its whole time in the log before adding more parts.
6. **Checks here**: `node tools/test-db.mjs native --list`, `node --test tools/test-db.test.mjs`, unit tests, type check. Then the report.

## Waiting on
- Vice Head: may the first case of `tests/merchant-pilot-db.mjs` move to its own file? It is the only one that needs the Docker CLI. The other six could then run on GitHub, and they cover checkout and stock. Five of them may take up to 240 seconds each, so they would need a part of their own.

## Approvals given
None for a pull request, a merge or a release. The Vice Head opens the pull requests.

## Limits
- The brief for the backend builders applies. Heavy commands go through its queue. No helpers and no workflows, the PC is full.
- No native PostgreSQL and no browser on this PC. So nothing in this part is proven until GitHub runs it. Say so in the report.
- `db/pilot/roles.sql` and `db/pilot/migrations.json` belong to the Vice Head.
