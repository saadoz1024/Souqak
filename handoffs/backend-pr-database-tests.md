# Backend piece 3: database tests on every pull request

- Status: active. Part A is pushed. Part B has not been started
- Owner session: backend builder for piece 3. Reports go to the Backend Vice Head
- Branch: `backend/pr-database-tests`. Part B gets its own branch, `backend/native-suites-on-github`, made from this one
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

## Next step: part B
The Vice Head's words: "Let each take the folder from SOUQAK_PG_BIN and fall back to today's path. Change only how PostgreSQL and its packages are found, never an assertion. Then take them off the left-out list, and use more shards if a part would pass three minutes." And: "If a suite then fails for a real reason, report the reason and do not adjust the test to pass." Separate commits.

1. **Twelve suites, one line each.** Change `resolve("<path>")` to `resolve(process.env.SOUQAK_PG_BIN ?? "<path>")`. They already import the project's own `pg`.

   | Line in `tests/` | Makes its folder in |
   |---|---|
   | `catalog-integration.mjs:79`, see "Waiting on" | parent of the checkout |
   | `catalog-upgrade.mjs:187` | parent |
   | `dashboard-repository.mjs:165` | checkout, and leaves it behind |
   | `dashboard-service-fixture.mjs:18`, used by `dashboard-service.mjs` | checkout |
   | `directories.mjs:96` | checkout |
   | `directory-legacy.mjs:97`, `directory-reconsent.mjs:97` | checkout |
   | `document-metadata.mjs:163` | parent |
   | `document-repository.mjs:206` | parent |
   | `document-service.mjs:269` | parent |
   | `document-withdrawal.mjs:197` | parent |
   | `native-catalog.mjs:95` | parent |

2. **Runner.** Take them off `leftOut`. Give the native suites an environment without any name that starts with `PG`: the image sets `PGDATA`, `PG_MAJOR` and `PG_VERSION`, and `catalog-integration` refuses them. Pass `SOUQAK_PG_BIN` on as a full path.
3. **Windows.** All twelve connect through a Unix socket, so only `dashboard-service`, which has its own Windows path, can run there. Say so in the runner's output, not in silence.
4. **GitHub job.** `postgres` cannot write next to the checkout, so add `chown postgres:postgres ..`. Raise the limit from 10 to 15 minutes: it also covers the image, `npm ci` and the build, and a stopped job does not show which suite hung. `merchant-appearance-smoke`, `merchant-stock-rehearsal` and `merchant-handover-http` need `npm run build`. Give them their own part, so that the others skip the build.
5. **`tests/checkout-native-postgres.mjs`, lines 240 to 246.** The Vice Head's words: "Compare with the real files instead of a fixed number, keep the check that the applied history equals the list, and take it off the left-out list." Compare the listed names with the sorted files in `db/migrations`, plus the fixture in `db/pilot`, and use the real count in the message. The file is a helper for `local-cart-browser.mjs` without a test, so the runner would fail it. Give it one that runs only when it is started directly: `if (import.meta.main) test("...", t => openCheckoutDatabase(t))`.
6. Check with `node tools/test-db.mjs native --list`, the runner's own tests and the unit tests. Report plainly that the native suites were not run here.

## Waiting on
- Vice Head: may lines 24 and 25 of `scripts/local-catalog.mjs` use the project's `pg`? They load it from a folder above the checkout and insist on 8.16.3, and the project has 8.23.1. `catalog-integration` uses that file, so it cannot run on GitHub before this changes. Until then it stays left out with this reason. The same file refuses every `SOUQAK_` name, so the suite must read `SOUQAK_PG_BIN` first and then remove those names from its own process.
- Vice Head: `db/pilot/roles.sql` and the lines in `db/pilot/migrations.json` for the coming migrations.

## Decisions, and options rejected
- `SET SESSION AUTHORIZATION`, not only `SET ROLE`: otherwise a migration could go back to the superuser with `RESET ROLE`.
- PGlite starts in `template1`, where it cannot grant rights on the database. The runner therefore reopens the empty cluster in `postgres`.
- These stay left out: `merchant-pilot-db` (two cases need the Docker CLI), `recovery-rehearsal` (takes the folder as an argument), and the browser tests, helpers and launchers.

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
