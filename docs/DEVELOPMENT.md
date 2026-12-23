# How we develop

## The path of one piece of work
1. **Understand:** write what was asked and what "done" looks like. Ask only when the answer changes the work.
2. **Check the handoffs:** is another session already doing this?
3. **Open a worktree** (a separate copy of the code for one task) with its own branch, from the latest main branch:
   `git worktree add <folder> -b <type>/<topic> origin/main`
4. **Claim your files:** write in the handoff which files and database tables you will change. If someone else has them, agree first.
5. **Build** with made-up data and test settings. Never copy live settings or customer data.
6. **Commit** small pieces, naming the exact files.
7. **Check:** quick checks while working, full checks for database, dependency or configuration changes.
8. **Update** onto the latest main branch and check again.
9. **Review and approve:** see `CODE-APPROVAL.md`, and `SCREEN-APPROVAL.md` for screens.
10. **Release:** see `DEPLOYMENT.md`.
11. **Open the feature** where it runs, record the result, and close the task.

Status words: planned → active → checked → approved → released → verified → closed. Unfinished work is "handed off" or "waiting on owner".

## Rules for the product
1. Every feature has a permission.
2. Differences between customers are settings, not special code.
3. One customer can never see or reach another's data.
4. New features that are risky or cost money start switched off.
5. A button whose service isn't available is hidden or explains why. It never fails silently.
6. Database changes keep the running version working.

## Testing
- Test the whole feature as a user would, not only the line that changed.
- A bug fix comes with a test that fails without the fix.
- End with one list: **tested live**, **tested only in code**, **not tested**.

## Database tests
- `npm run test:db` applies every migration to an empty embedded database and runs its tests. It works on Windows and Mac after `npm ci`.
- Tests that need a real PostgreSQL run only when `SOUQAK_PG_BIN` points to a PostgreSQL 17 `bin` folder. GitHub runs them on every pull request.
- A new database test needs no list: use `tests/<name>.mjs` for the embedded database, or `tests/<name>-native.mjs` for real PostgreSQL. Suites that start the built app are named in `tools/test-db.mjs` and need `npm run build` first.

## Never
- Force-push, skip checks, or reset a shared branch.
- Mix unrelated changes into one commit.
- Switch on a service, timer or integration as a side effect.
- Leave the only copy of important work in a chat.
