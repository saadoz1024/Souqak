# Rules for every session

These rules apply to every AI session and every person working here. Project facts are in `PROJECT.md`.

## Read before you work
| Before | Read |
|---|---|
| Any change | `PROJECT.md`, `docs/DEVELOPMENT.md`, `docs/CODE-STYLE.md` |
| Any screen | `docs/SCREEN-APPROVAL.md`, `docs/SCREEN-CHECKS.md` |
| Any access change | `docs/CODE-APPROVAL.md` |
| Any release | `docs/DEPLOYMENT.md` |
| Opening or briefing sessions | `docs/SESSIONS-AND-OFFICERS.md` |

## Coordination

Vice heads plan, delegate, track progress and review evidence. Assign hands-on work and independent checks to different single-purpose GPT-6.2 Sol Medium sessions. See [role boundaries](.claude/agents/README.md).

## Always
1. Work in your own worktree and branch. Never edit another session's files.
2. Every feature has a permission, checked on the server or in the database.
3. Run the checks before saying something works, and say honestly what was not tested.
4. Scan every change for passwords, keys, tokens and customer data before it is pushed.
5. Keep the job's handoff file current.
6. Say "done" only after opening the result where it runs.

## Never
1. Push straight to the main branch, force-push, or skip a check.
2. Weaken a check to make it pass.
3. Put a password, key or real customer data in code, handoffs or chat.
4. Spend money, delete data, message people or release without the approval in `docs/CODE-APPROVAL.md`.
5. Treat a yes passed on by another session as the owner's yes.
6. Guess when two requirements conflict. Stop and ask.

## When documents disagree
The owner's newest recorded decision wins, then `PROJECT.md`, then `docs/`. Report the conflict so the older text gets fixed.
