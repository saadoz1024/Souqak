# Backend piece 3: database tests on every pull request

- Status: part A is done and accepted by the Vice Head, who opens the pull request
- Owner session: backend builder for piece 3. Reports go to the Backend Vice Head
- Branch: `backend/pr-database-tests`
- Last code commit: `8058fb4b`
- Running version: none, not released
- Updated: 23 December 2026

## Goal
Every pull request applies all migrations to an empty database and runs the database tests, and fails when one of them is wrong. The app gets the `pg` driver. Part B makes the older suites, which look for PostgreSQL only in a Mac folder, run on GitHub too.

## Done so far
| Commit | What |
|---|---|
| `d5b6565b` | `pg` 8.23.1 with its types |
| `8e39db0d` | PGlite 0.3.14, the embedded database, as a development dependency |
| `f4252956` | `tools/test-db.mjs`, the jobs `database` and `database-native`, `npm run test:db`, three lines in `docs/DEVELOPMENT.md` |
| `8058fb4b` | Part A: the pilot list check accepts only "psql could not be started", migrations run as `sq_pilot_owner`, `tests/persistent-catalog-db.mjs` reads its SQL with LF, the runner has its own tests |

## How it works
- `tools/test-db.mjs` finds suites by rule. `*-native.mjs`, or a file that runs `initdb`, is native. A file that uses PGlite is embedded. Anything else fails until `leftOut` names it with a reason.
- The migrations part creates the roles from `db/pilot/roles.sql`, adds `sq_app` and `sq_accounts` only while that file lacks them, then becomes `sq_pilot_owner`, who may only take the role `sq_publish`.
- `database` runs the migrations, the embedded suites and the runner's own tests. `database-native` runs the native suites in two parts inside the pinned PostgreSQL 17.12 image, as the user `postgres`, because PostgreSQL refuses to run as root.
- A suite with a skipped test, or with no test at all, fails its part.

## Checked on 23 December, on Windows
| Check | Result |
|---|---|
| 20 migrations as `sq_pilot_owner` | applied, and the pilot list matches |
| Embedded suites | 46 of 46 in 9 files, 81 seconds in two halves |
| Runner's own tests, `node --test tools/test-db.test.mjs` | 7 of 7. On the old runner 4 fail: missing `migrations.json`, missing fixture, a migration that creates a role, one that takes another role |
| The three coming migrations (app connection, accounts, products) on a copy | 23 applied as `sq_pilot_owner`. The list check refuses them until their lines are in `migrations.json`, as it should |
| Unit tests | 453 of 454. The other one skips itself and is older |
| Type check | clean |
| Production build | passed at `d5b6565b`, not repeated since |
| Native suites and the GitHub jobs | never run |

## Next step
Part B, on its own branch: [backend-native-suites-on-github.md](backend-native-suites-on-github.md).

## Waiting on
- Vice Head: `db/pilot/roles.sql` and the lines in `db/pilot/migrations.json` for the coming migrations.

## Decisions, and options rejected
- `SET SESSION AUTHORIZATION`, not only `SET ROLE`: otherwise a migration could go back to the superuser with `RESET ROLE`.
- PGlite starts in `template1`, where it cannot grant rights on the database. The runner therefore reopens the empty cluster in `postgres`.
- These stay left out: `merchant-pilot-db` (its first case needs the Docker CLI), `recovery-rehearsal` (takes the folder as an argument), and the browser tests, helpers and launchers.

## Approvals given
None for a pull request, a merge or a release. The Vice Head opens the pull requests. Beyond the runner's own files, the Vice Head allowed: one change in `tests/persistent-catalog-db.mjs` (done), how PostgreSQL is found in the twelve suites, and `tests/checkout-native-postgres.mjs`.

## Limits
- This PC serves the demo: no native PostgreSQL, no browser, at most two test files at once, 4 GB of memory free.
- No secret, no online database, no spending.

## Not tested or not certain
- The GitHub jobs. A review by reading, against the sources of the runner, the actions, `su` and PostgreSQL, found no step that breaks. The real run times are unknown.
- The native suites. Five were read line by line and should pass on Linux: `team-repository`, `shopper-order-native`, `shopper-basket-native`, `document-metadata-read-native`, `local-shopper-returns-db`. The three that start the built app are the least certain.
- Watch in the first run: suites allow 1 to 1.5 seconds for a connection and 30 seconds for `initdb`, while two suites run at once. If one fails that way, repeat it with `SOUQAK_TEST_CONCURRENCY=1` before changing anything. `shopper-order-native.mjs:140` already uses `initdb --no-sync`, the smallest cure for a slow start.

## To report
- `PROJECT.md` line 12 says the repository is private. GitHub says it is public.
- `docs/LOCAL-TESTS.md` line 3 still names PGlite as an extra requirement. It now comes with `npm ci`.
