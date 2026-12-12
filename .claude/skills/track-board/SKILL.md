---
name: track-board
description: Build a live track board for any multi-step project or platform connection as a claude.ai Data artifact. It is a vertical tree of phases and steps with a solid blue tick on every step that was checked live (with the proof), an empty blue ring showing how unverified steps will be checked, "Submit to <platform>", "Decision" and "Needs your yes" tags, filters, and rows that working sessions update as they finish steps. Use it whenever the user asks for a plan, step-by-step plan, work tree, roadmap, status board or tracker for a project, wants verified steps marked with a blue tick, or wants a plan that parallel sessions keep live, even if they don't say "track board". Also use it to add phases or steps to an existing board, or to brief sessions on how to update one.
---

# Track board

For Souqak, use this repository's copy only. Work locally until the owner explicitly approves a specific upload through the Head. Keep session links, credentials, source designs and customer data out of the board. Officers and task sessions report to their vice head, who reports to the Head. Only the Head asks the owner for decisions.

A track board is a live plan page the project owner keeps open while one or more sessions work. Each step is a row in the artifact's store, so when a session finishes or verifies a step, the page changes without republishing. "The owner" below means the person who gives the yes in this project.

What the page shows, top to bottom:
1. The title, a summary line ("Next: …" from the focus steps, then counts), and the last change.
2. Optional intro sections: a "what it is connected to" path, and "where we stopped" cards.
3. Filters (All, To submit, Tasks to do, Decisions, Needs your yes, Verified) and a legend.
4. The tree: one node per phase, its steps branching off it. Each step has an id, a title, a blue tick, tags, a status, a note, a verification line, and an optional dropdown of parts.

## What you need

- Claude with artifact tools, signed in to a claude.ai account.
- Node.js, for the build script. No packages to install.

## The rule that matters most: verified means seen live

A solid tick means "someone looked at the real thing". Mark a step `verified: true` only with a `proof` that says what was seen, where and when (a screen, a read-only database count, a URL's answer, a commit on the main branch). Docs, handoff notes and other sessions' reports are leads to check, never proof. If you can't check something now, leave it unverified and write in `check` how it will be checked.

## Workflow

### 1. Gather the facts live

Check the current state yourself before writing steps: the code and its main branch, the test database with read-only queries, the platform's own console (read only), setting names (never secret values), and the existing docs. Note where you saw each fact, because those notes become the `proof` fields.

### 2. Write the plan file

Write a `plan.json` in a temporary folder, shaped like [assets/example-plan.json](assets/example-plan.json):

- `title`, `platform` (used in "Submit to …"), `logFile` (the track file's name), `by` (who wrote the rows).
- `intro` (optional): `flow` {title, steps [{title, text}], side [{title, text}]} and `cards` {title, cards [{title, text}]}.
- `phases`: [{id, label?, title, sub?}]. Use `P0` with label "0" for "Already in place", then A, B, C… in the order the work happens. `sub` says what the phase is for and what it waits on.
- `steps`: one object per step:

| Field | Meaning |
|---|---|
| `id` | Short and stable (A1, B2). Sessions address rows by it. |
| `phase`, `order` | Which phase, and the position in it |
| `title` | What gets done, in plain words |
| `status` | `done`, `in_progress`, `waiting`, `blocked` or `not_started` |
| `kind` | `do` (our task), `submit` (goes to the platform), `decide` (the owner's decision) |
| `verified`, `proof` | Solid blue tick, and what was seen live |
| `check` | How it will be verified (shown next to the empty ring) |
| `yes` | true when the owner's explicit yes is needed (accounts, uploads, submissions, secrets, deletions, releases, money) |
| `note` | One short line: context, blocker, what the owner does |
| `items` | Optional parts: [{label, status, verified?, proof?, check?}] |
| `focus` | true on the one or two steps that are next. They feed the "Next:" line. |
| `session` | The session that owns it, once sessions exist |

Write in plain words and short sentences, and define technical terms. Put anything that needs the owner in `note`. Never put a password, key or customer's personal data in a plan.

### 3. Build

Run this from the skill's own folder:

```bash
node scripts/build.js <path to plan.json> <output folder>
```

It checks the plan, fills [assets/board.template.html](assets/board.template.html), and writes one JSON file per store document plus `batch-1.json`, `batch-2.json`… of at most 50 writes each. Fix any problem it prints and run it again.

### 4. Create the board and fill it

Before either hosted workflow below, confirm the owner's explicit approval for the destination and content. Without it, keep the generated files local and preview the page with a local adapter for the dashboard data. Never send a plan to another account or publish it to obtain a preview.

The page lives in the artifact's store, so never publish `index.html` as a normal file. Use whichever tools this session has, and follow the type's own instructions if they differ from these steps.

**With `Artifact` and `ArtifactData`:**
1. Call `Artifact` `quickstart` with `intent: "other"` and find the **Data** (dashboard) type's `type_url`.
2. `publish` with that `type_url` and the `title`, no files, and `auto_open: "after_first_write"`.
3. For each batch file, call `ArtifactData` `batch` with the artifact URL and the file's contents as `writes`. Entries point at the doc files by `file_path`, so the long page text stays out of the chat.

**With the `claude-artifacts` server's tools:**
1. Find the **Data** type with `list_types`, read `describe_type`, then call `create_from_type` with the title.
2. Write the same documents with `db_write`, at most 50 per call. Each document's `path` is `<collection>/<doc_id>` from the batch file. `db_write` takes the content itself, not a file path, so read each doc file and pass it as `data`.

New boards are private to the account that made them. The owner decides who to share one with.

### 5. Check the page

Open the board in a browser signed in to claude.ai. Check that the summary line is right, every phase shows its steps, and one filter works. The page may also write a result under `data/users/me/check`; if it says `failed`, read its `page` list, fix the plan or template, rebuild, and write `files/index.html` again with its current version. [references/gotchas.md](references/gotchas.md) lists the faults already met.

### 6. Write the track file and brief the sessions

Copy [assets/TRACK-TEMPLATE.md](assets/TRACK-TEMPLATE.md) into the project's docs as `<TOPIC>-TRACK.md` and fill it in. Its "How we work" section is the rule every session follows. Give each session the board URL, the step ids it owns, the track file, and the limits.

## Changing a board later

- **A step's state:** update `data/track/steps/<id>` with the version you last read. If the write is refused because the version moved, re-read the row and redo it: another session changed it in the meantime.
- **The focus:** when priorities change, set `focus: true` on the new next steps and false on finished ones.
- **New steps:** write a new row.
- **New phases:** these change the page. Add the phase to `plan.json`, rebuild, and write `files/index.html` with its current version. Don't resend old step rows from the plan, because that would overwrite the sessions' updates.
