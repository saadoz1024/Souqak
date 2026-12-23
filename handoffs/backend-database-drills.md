# Backend: database drills

Branch `backend/database-drills` (local only, not pushed). `backend/store-opening` is merged in, so the drills cover the migrations up to 2026-12-31.

## Done
- `tests/fixtures/disposable-cluster.mjs`: a throwaway PostgreSQL 17 cluster with `pg_dump` access, and readers for rows, rights, row rules and functions.
- `tests/backup-restore-native.mjs` and `docs/operations/backup-restore.md`: 1 passed, 0 failed; 14 damages on the restored copy and three cut files caught, a control without damage stayed green. `pg_restore` alone accepted 2 of 3 files with one damaged byte, so the checksum is part of the steps.
- `tests/migrations-native.mjs` with `fixtures/drill-fill.mjs` and `drill-rows.mjs`: finished.

## Results (23 December 2026, this PC)
- 2 passed, 0 failed, 39 seconds.
- Empty database: 55 migrations, 166 tables.
- Filled database: 9472 old rows checked across the steps, 13 backfill checks, 1266 lines of access equal to the empty one, same schema; at the end 394 rows in 61 tables.
- No migration failed on filled tables. No migration was changed.

## Seen failing on purpose
File order, a step that errors, a changed old row, a schema difference, a constraint left unchecked, and an extra grant (access). The throwaway copy used for this is deleted.

## Left
- After the staff join: merge `backend/base` here, add rows for `team_private.state` and `directory.profiles`, run both suites again.
- A backfill check of `drill-rows.mjs` was not seen red by itself: the break for it (`is_open = false`) was stopped earlier by the old-rows check.

## Not tested
- Rows exist in 61 of 166 tables only; the other tables are migrated empty.
- Only the order of `db/pilot/migrations.json`, on Windows. Not on the hosted database.

## For the backup suite
Use `startPilot`, `steps`, `fill`, `tables`, `contents`, `access` and `cluster.run("pg_dump" | "pg_dumpall" | "pg_restore", ...)`. Restore into a second `startCluster`; roles come from `db/pilot/roles.sql` and `app-roles.sql`, or `pg_dumpall --roles-only --no-role-passwords`. Run with `SOUQAK_PG_BIN` set, through `D:/Souqak-Setup/backend/slot.sh`.
