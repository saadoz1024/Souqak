# Deploy rules

Commands and addresses are in `PROJECT.md`.

## The path
Branch → checks → main branch → **test** → a person looks → owner's yes → **live**.

## Release by hand, until the project has its own command
1. Commit everything, and update onto the latest main branch.
2. Run the full checks. Scan for secrets and customer data.
3. Open a pull request and wait for the checks to pass on that exact version.
4. If the database changes: make sure no other release is running, then apply the change to test **before** the code.
5. Merge, and wait for the test environment to build.
6. Confirm the running version is yours, then open the changed feature.
7. For live: get the owner's yes, confirm a fresh backup if the database changes, then repeat steps 4 to 6 there.
8. Record what was released, then watch the errors for a while.

Once this is done often, turn it into one command, so nobody can forget a step.

## Rules
1. Nothing goes straight to the main branch.
2. One release at a time. Write who is releasing, and don't clear another session's lock without asking.
3. Release the same version that was checked.
4. Test first, always. Live never gets something test hasn't run.
5. Database first, then code. Old code must keep working in between.
6. A failed build must leave the old version running.
7. Know how to undo before you start.
8. Releasing code never switches on a feature that is off.
9. Keys live in the secret manager. Server changes are written as files, shown as a plan, then approved.
10. "Pushed" is not "done". Done means the new version runs and the feature was opened.

## After each release, report
- The version and where it runs.
- Which checks passed, and which were not run.
- "Scan clean".
- Database changes, if any.
- What was opened and seen.

## Undo
- **Code:** return to the previous version first, then find the cause. Afterwards, undo the change on the main branch too, or the next release brings it back.
- **Database:** write a new change that corrects it. Restore a backup only with the owner's yes, because newer data may be lost.
- Before returning to old code, check it still works with the current database.

## If a release fails halfway
Stop. Keep the lock. Write what was applied and what wasn't. Fix it, or hand it over clearly, before anyone releases again.
