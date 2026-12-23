# Backend: database drills

Branch `backend/database-drills`. Code Review: PASS on e0b54e85. The drills cover the migrations up to 2027-01-02.

## Done
- `tests/fixtures/disposable-cluster.mjs`: a throwaway PostgreSQL 17 cluster with `pg_dump` access, and readers for rows, rights, row rules and functions.
- `tests/backup-restore-native.mjs` and `docs/operations/backup-restore.md`: 1 passed, 0 failed; 14 damages on the restored copy and three cut files caught, a control without damage stayed green. `pg_restore` alone accepted 2 of 3 files with one damaged byte, so the checksum is part of the steps.
- `tests/migrations-native.mjs` with `fixtures/drill-fill.mjs` and `drill-rows.mjs`: finished.

## Results (23 December 2026, this PC)
- 2 passed, 0 failed, 39 seconds.
- Empty database: 57 migrations, 169 tables.
- Filled database: 10272 old rows checked across the steps, 18 backfill checks, access and schema equal to the empty one; at the end 424 rows in 65 tables.
- No migration failed on filled tables. No migration was changed.

## Seen failing on purpose
File order, a step that errors, a changed old row, a schema difference, a constraint left unchecked, and an extra grant (access). The throwaway copy used for this is deleted.

## Left
- A migration that changes old rows on purpose goes into `rowChanges` of `drill-rows.mjs`.
- Large objects, materialized views, publications and event triggers do not exist today, and the comparison would not see their contents.
- A backfill check of `drill-rows.mjs` was not seen red by itself: the break for it (`is_open = false`) was stopped earlier by the old-rows check.

## Not tested
- Rows exist in 65 of 169 tables only; the other tables are migrated empty.
- Only the order of `db/pilot/migrations.json`, on Windows. Not on a hosted database, and not on a large one.

## For the backup suite
Use `startPilot`, `steps`, `fill`, `tables`, `contents`, `access` and `cluster.run("pg_dump" | "pg_dumpall" | "pg_restore", ...)`. Restore into a second `startCluster`; roles come from `db/pilot/roles.sql` and `app-roles.sql`, or `pg_dumpall --roles-only --no-role-passwords`. Run with `SOUQAK_PG_BIN` set, through `D:/Souqak-Setup/backend/slot.sh`.
