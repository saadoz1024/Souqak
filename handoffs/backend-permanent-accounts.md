# Backend piece 2: permanent accounts, sessions and recovery

- Status: checked, waiting on review. No pull request, merge or release.
- Branch and worktree: backend/permanent-accounts
- Updated: 2026-12-23

## Goal
Accounts, password hashes, sessions, one-time codes and recovery kept in PostgreSQL, behind one
store interface, with the in-memory store as the default.

## Done
- `lib/server/account-store.ts`, `db/migrations/2026-12-24-05-accounts.sql`, `auth.ts` over the store.
- Piece 1 commit 8d603045 is merged; `Query` comes from `./db.ts`.
- The Backend Vice Head's seven findings are done.

## Files and tables in use
The files above, `tests/account-store.mjs`, `tests/auth-under-test.ts`, the two auth test files.
Schema `auth_private`; inserts into `souqak.identities` on confirmation.

## Decisions
- `createAuth` stays synchronous (in memory). `createStoredAuth` is the same rules returning
  promises. About 30 callers use `resolve` synchronously and are not mine to change.
- A delivery that returns a promise is not awaited, so timing does not reveal an account.
- The database login may only call functions; it has no table access.

## Next step
Review. Then the Backend Vice Head adds the migration to `db/pilot/migrations.json`.

## Before first use
Create role `sq_accounts` before applying the migration, and `GRANT sq_accounts TO sq_app`.
Without the role, the migration grants nothing.

## Not tested or not certain
- No route uses `createStoredAuth` yet: no screen keeps people signed in after a restart.
- `tools/test-local.mjs` does not list `tests/account-store.mjs`; it needs PGlite 0.3.14.
- Piece 1's `tests/app-database-native.mjs` at 8d603045: 3 of 8 fail ("permission denied for
  table products"), the same with and without this migration. Its newer commits were not merged.
- No real email or SMS, no browser check, no load or memory measurement.
- The clock high-water mark is per process. A step back across a restart is not detected.
- A network address is limited only when a caller passes it; no route does yet.
