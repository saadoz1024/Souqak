# <Topic> track

Started <date>. The live board is the [<Topic> track board](<board URL>). This file is the full log and the rules every session follows.

## Where we are (checked live on <date>)

| Area | State | How it was checked |
|---|---|---|
| <area> | ✅ / ❌ / ⚠️ <state> | <screen, database count, URL answer, commit> |

## The plan

- **0. Already in place:** verified on <date> (the table above).
- **A. <phase>:** <one line>.
- **B. <phase>:** <one line>.

## Sessions

| Session | Steps | Notes |
|---|---|---|
| `<name>` | A1–A5 | <worktree, browser, what needs the owner> |

## How we work

- **Update the board when a step changes.** Update the row `data/track/steps/<step id>` with the version you just read. Fields: `status` (`done`, `in_progress`, `waiting`, `blocked`, `not_started`), `note` (under about 120 characters), `updated` (real UTC from `date -u +%Y-%m-%dT%H:%M:%SZ`, never local time marked Z), `by` (your session name). Leave `focus`, `phase`, `order` and `kind` alone.
- **Verified means seen live.** Set `verified: true` only with a `proof` that says what was seen, where and when. Never mark a step verified from a report, a doc or a plan.
- A step's parts live in `items`. When one part changes, write the whole list back.
- Log each change below under "Log", one line with the date.
- **When a turn ends needing the owner** (a yes, a password, a choice), say so clearly in one line naming the session and what it needs.
- **Limits that stay:** the owner types passwords, codes, card details and secrets. Ask the owner in chat before creating an account, publishing or uploading, submitting or replying to a platform, adding secrets, changing security settings, deleting anything, spending money, or releasing to customers.

## Log

- <date>: Plan and board made after a live check of <what was checked>.
