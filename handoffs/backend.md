# Backend coordination

- Status: active, reporting to the Head
- Owner: Backend Vice Head, thread `mcp:launch:602df76166f1de7a3c40512bf38f329f5196ff4c28766a71d6bed5ba647e349e`
- Head: thread `mcp:launch:e2f7630467ba2e538093f1b99a92bd1f3a82b9213acbe637b87d701f00ff1958`
- Quality Vice Head: thread `mcp:launch:434907f426e1ab94fbd32b06979496f02ca4fce071720cf0a24688e9420a4254`
- Branch and worktree: `coordination/vice-backend`, find it with `git worktree list`. Its commits are local, not pushed.
- Updated: 2026-12-23 00:20 Asia/Amman
- Read with this: [briefs for pieces 4b and 5 to 9](backend-wave-2-briefs.md). Only when needed: [stock-take](backend-stocktake-2026-12-22.md). Not needed: [older records](backend-history.md).

## Order from the Head, 23 December 2026

1. Lead the four builders below. Their reports and questions come to the Backend Vice Head.
2. Read each result yourself against `docs/CODE-STYLE.md` and `docs/CODE-APPROVAL.md`. Pieces 1 and 2 decide who can see what: read every line of them.
3. When a piece is right, open its pull request and ask Quality for its review. Nothing is merged without Code Review and the Head's order.
4. Briefs for pieces 5 to 9: done, see the link above.
5. The demo goes first on this PC: no browser runs, database tests in short parts.
6. Report to the Head once, when the four are ready for review, or at once if something blocks.

## The four pieces

No pull request is open and nothing is merged. Main was at `7580854e`.

| Piece | Thread | Branch | Last commit | State |
|---|---|---|---|---|
| 1 Database connection | `mcp:launch:dc8603185fd9ba1c00768edf1b06c5fec18aeeb6b05b71edd90b2541b681430b` | `backend/app-database-connection` | `53737e39` | Working on my finding below. Final report outstanding |
| 2 Accounts and sessions | `mcp:launch:8c25533d83ca5c786eae1d3a475c5bba8f1a293110a8dc1e836e0494ee895b0e` | `backend/permanent-accounts` | `0a2437ee` | Has joined piece 1. Report outstanding |
| 3 Database tests on pull requests, `pg` | `mcp:launch:19eacba7c04ca570efa0fb18b59beeb6a81942ed32d40b747d1ae7dc8ac887a3` | `backend/pr-database-tests` | `f4252956` | Reported. Corrections ordered, see below |
| 4 Products | `mcp:launch:55a9ac68d5cd455a8e9dd68758ccb683be996846d7c362981959e498520ed28c` | `backend/product-editing` | `1f3e15cb` | Has joined piece 1. Report outstanding |

Merge order: 3, native suites (3 part B), 1, 2, 4. Then step 4b, then pieces 5 to 9.

## Agreed between the pieces

- Migrations run in file-name order: `2026-12-22-app-connection.sql`, `2026-12-23-accounts.sql`, `2026-12-23-product-management.sql`.
- In SQL the person is `souqak.request_user()`, never `principal = session_user`.
- The shared query type is `Query` in `lib/server/db.ts`: `(sql, values?) => Promise<{ rows, rowCount }>`. `db.query(identity or null, sql, values)` is one statement, already committed when it resolves. `db.transaction(identity, work)` is for several.
- The app has one login in the role `sq_app`, which inherits `sq_guest`, `sq_member`, `sq_shopper` and `sq_accounts`.
- Confirming an account writes its `souqak.identities` row with an empty principal. It grants no membership.
- `pg` and PGlite come only from piece 3. No other builder edits `package.json`.

## Review state

### Piece 1

- I read the migration, `db.ts`, the moved reader and all older grants, row rules and functions at `8d603045`. All eight identity checks in the migrations are covered. Everything the app login inherits is tied to the person or is the public catalogue. The order-cancel and return functions are not granted to it.
- My finding, sent, fix outstanding: `COMMIT`, `ROLLBACK` and `DISCARD ALL` have no time limit on our side, because the driver's `query_timeout` is off by default. A silent database would hold requests forever and use up the ten connections. Ordered: a limit for each, a recognisable error for "commit result unknown", `keepAlive`, and tests.
- An independent review of `8d603045` was started at 00:13 (two readers, then one sceptic). Its result goes into `handoffs/backend-review-piece-1.md`. If that file is missing, read `journal.jsonl` in the folder `subagents/workflows/wf_e311394b-4b6` of session `d7e5b0d4-701a-4a83-995d-5b46d489d049`, under the Claude project folder of this worktree. Send the confirmed findings to piece 1.
- Still to read: everything after `8d603045`, including `53737e39` (tests split into embedded and native).
- Its report must list the server files that still expect one database login per person.

### Piece 2

I read an early draft, not the committed version. Read every line of `43348fb9` and later, and check each point I sent:

1. `auth_private.confirm` creates the identity in the same transaction. An unconfirmed account has none.
2. The answer time of `register` and `requestRecovery` does not depend on the delivery, or a stranger can learn whether an address has an account. Test with a slow delivery.
3. A clock that steps back does not stop sign-in and never lengthens a session or a code.
4. `prune` is cheap or occasional, and expired rows are refused even when it has not run.
5. The existing auth tests keep every assertion, or each change is explained.
6. The whole path runs through one login in `sq_app`, which cannot read the account tables.

Not sent yet: password hashing uses `scryptSync`, which stops the whole server for the length of one hash. For public sign-in the stored version should use the asynchronous `scrypt`. Check whether it still does.

### Piece 3

Read in full at `f4252956`. Rights, pinned versions, lock file and secret scan are right. The builder's own run: 45 of 46 embedded tests pass, one fails on Windows only because of line endings. The 8 native suites and the GitHub jobs have never run. Ordered:

- Part A, same branch: the migration-list check accepts any "file not found" as success (I proved it with the list deleted). Run the migrations as an ordinary owner, not as superuser. Fix the line endings in `tests/persistent-catalog-db.mjs`.
- Part B, new branch `backend/native-suites-on-github`: let 12 suites that know only a Mac folder run on GitHub, and replace the fixed number 19 in `checkout-native-postgres.mjs`. These suites guard dashboards, directories, documents and buying, whose identity check piece 1 changes, so part B is merged before piece 1.

### Piece 4

I read an early draft, not the committed version. Read `6908d25b` and later, and check each point I sent:

1. `request_user()` in `may_change_catalog` and in `record_product_history`, so that history names the person and not the shared login.
2. A new product must not silently show the store id as the store's name (`store_label`).
3. Tests through one shared login: two people in two stores, a revoked membership, two editors with one winner.
4. Nobody receives `vendor.catalog.write` or `vendor.catalog.archive` automatically. The report lists who needs them.

## Next steps, in order

1. Take the review result of piece 1 (above) and send the confirmed findings to its builder.
2. When piece 3 reports part A: check it, open its pull request, and watch the GitHub jobs, the only place where the native suites run. Then part B the same way.
3. Read pieces 1, 2 and 4 in full when they report. Correct, then open their pull requests in merge order.
4. Ask Quality for the review of each. Report to the Head once, with the questions below.

**Before opening a pull request:** the branch contains current main, the full difference has been read, the secret scan is clean, and the new migration has its line in `db/pilot/migrations.json`. Only the Backend Vice Head adds that line, at the end of the list: file name, then the SHA-256 of the text with Windows line endings turned into plain ones. The file must consist of comments, `BEGIN;`, the statements and `COMMIT;`, or `tools/merchant-pilot-db.mjs` refuses it.

**With piece 2:** add `sq_app` and `sq_accounts` to `db/pilot/roles.sql`. `sq_accounts` must exist before the accounts migration runs, or the account functions stay out of reach.

## Limits

- No native PostgreSQL on this PC, no browser runs, at least 4 GB of memory free, at most two test files at the same time.
- At most two helpers at once and six per day. On 23 December three are used, by the review of piece 1. Three are left, meant for piece 2.
- No spending, no release, no merge without the Head's order. The repository is public: nothing private in commits or pull requests.

## Questions for the Head, for the next report

1. May every confirmed account buy and manage its own records? Recommended: yes. Today's code needs a separate grant per person and store. Step 4b needs a recorded yes before it is merged.
2. Do pieces 7 and 8 have approval to store invented files and messages on this PC? The function board asks for separate approval.
3. Uploaded files need a virus scanner before any real file. None is chosen.
4. `PROJECT.md` says the repository is private. GitHub shows it as public. Is that intended?

## Not tested

Nothing of the four pieces has run on a real PostgreSQL server since the split. The Backend Vice Head has read code and run one small check of piece 3's list guard, no test suite.
