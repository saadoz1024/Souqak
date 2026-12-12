# How we write code

Follow the project's existing style first. These rules fill the gaps.

## General
- Use simple code and clear names. Reuse what exists before adding something new.
- Turn on the language's strict mode. No unused code.
- Keep one job per function and one clear owner per file.
- Put tests beside the code they test.
- Delete old code that a new version replaces.
- Comments explain **why**, not what. Add the date when recording an owner's decision.
- Add a dependency only when it clearly saves work, and pin its version.

## Server code
Each endpoint works in this order:
1. Check the method.
2. Require a signed-in person unless the request qualifies for [guest catalog access](CODE-APPROVAL.md#guest-catalog-access). Resolve that request as a guest with only the approved read permission.
3. Validate the input.
4. Check the permission.
5. Do the work.
6. Return a clear answer.

- Calls to outside services go through one shared helper that allows only known addresses and has a time limit.
- Retry only what is safe to repeat. Never charge or send twice.
- Admin-level database access stays in one shared place on the server, never in the browser.

## Errors
- People see plain words: what happened, what is safe, what to do next.
- Logs hold the technical detail, but no passwords or personal data.
- Never hide an error to make something look successful.

## Database changes
- Every change is a new, dated file. Never edit one that has been applied.
- Add first, remove later. The old code must keep working during the release.
- Limit who can read each new table, in the database itself.
- No customer data in these files.
- They must also run on an empty database.

## Secrets
- Keep them in a secret manager or ignored local files.
- `.env.example` lists the names with fake values.
- If a secret is ever committed, replace it at once. Deleting the line isn't enough, because the history keeps it.

## Commits
- Title: `<Area>: <what changed, in plain words>`.
- Body: what was wrong, then what changed.
