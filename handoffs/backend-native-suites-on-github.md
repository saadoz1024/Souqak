# Backend piece 3, part B: the older PostgreSQL suites run on GitHub

- Status: built and pushed. Waiting for a pull request to `main`, because GitHub runs the checks only there
- Owner session: backend builder for piece 3. Reports go to the Backend Vice Head
- Branch: `backend/native-suites-on-github`, with `origin/main` merged in (pull request 174)
- Last code commit: `8ef75014`
- Running version: none
- Updated: 23 December 2026

## Goal
The suites that found PostgreSQL only in a Mac folder run on GitHub on every pull request, and the gaps Quality found in pull request 174 are closed (`D:/Souqak-Setup/quality-pr174-20261223/result.md`).

## Done
- Points 1 to 6 of the plan: the twelve suites (the five dashboard and directory ones first), the checkout helper and the five pilot upgrade cases run; the one Docker case is in `tests/merchant-pilot-compose.mjs`; the pinned list may grow after position 21 (`tests/fixtures/pilot-migrations.mjs`).
- GitHub jobs: `verify` (also `tests/e7`), `database`, `database-native` (two parts, no build), `database-app` (the three suites that start the built app), and `all-checks`, which needs them all.
- Quality "Soon" 1 to 6 and the small points about reasons, shards, time limit and the runner's own tests.

## Checked on Windows
| Check | Result |
|---|---|
| Unit tests with `tests/e7` | 484 of 485, one skips itself |
| Type check | clean |
| 20 migrations with the fictional stores, list compared with main | pass |
| Embedded suites | 46 of 46 |
| Runner's own tests | pass: 14 about migrations and files, 12 about how a file is judged. Removing the block-skip check makes 4 fail |
| Trial merge with `backend/base` at `63a598e9` | 34 migrations pass the new checks, its two native suites are found |

## Not tested
- Nothing native and nothing in the workflow has run. 22 native suites and the new jobs first run on the pull request. A suite that fails there for a real reason is reported, not adjusted.
- Whether a PostgreSQL server that a stopped suite started also stops. GitHub ends it with the job.

## Next step
Vice Head asks the Head for the pull request. Then read the job results.

## To join
- Merging with `backend/base` conflicts in `tools/test-db.mjs` only. Take this branch's version: it already holds base's changes (fixtures rule, no `comingRoles`).

## Waiting on
- Saad's yes to make `all-checks` a required check on GitHub. No setting was changed.

## Approvals given
None for a pull request, a merge or a release. The Vice Head opens the pull requests.

## Limits
The brief for the backend builders applies. No native PostgreSQL and no browser on this PC. `db/pilot/roles.sql` and `db/pilot/migrations.json` belong to the Vice Head.

## To report
- `db/pilot/roles.sql` runs only when a pilot database is new. A pilot database that already has 21 entries lacks `sq_app` and `sq_accounts`, so the new migrations in `backend/base` would probably fail there. Read from the code, not tried.
