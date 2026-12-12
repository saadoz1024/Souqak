# Head session and officers

One session can't hold a big project in its memory. So each lasting job gets its own session, and one head session coordinates them.

```text
Owner  (decides, says yes, signs in)
  └─ Head session  (coordinates and checks)
       └─ Vice heads  (coordinate one area each)
            └─ Officers  (one lasting job each)
                 └─ Task threads  (one fix, check or release, then closed)
```

The owner can open and talk to any session directly. Only the Head raises questions and decisions with the owner. Frontend and Quality include [the UI guide](UI-SKILLS.md) in every screen brief.

Vice heads review first reports, route work and check handoffs within their areas. They report to the head. They cannot approve money, access or releases for the owner. See [the roster](../ROSTER.md) for responsibilities.

## Who does what
| | Head session | Officer | Task thread |
|---|---|---|---|
| Owns | The whole picture | One job | One piece of work |
| Lives | Always | Until the job ends | Until done and checked |
| Reports to | Owner | Assigned vice head | Assigned vice head |
| Writes code | No | Small things only | Yes, in its own worktree |
| Record | `ROSTER.md` | Its handoff file | One line in the officer's handoff |

## Choosing officers
Divide by **lasting job**, not by day or by file. Examples: one per product area, one for servers and releases, one for design, one for an outside integration.

Start small: the head and two or three officers. Add one when a job keeps coming back. A small project needs only the head and task threads.

## How work flows
1. The owner tells the head or an officer what is needed.
2. The officer opens a task thread with a clear brief.
3. The task thread builds, tests and reports to the assigned vice head. Share the result with the responsible officer for review.
4. The officer checks the actual result and reports to the same vice head. The vice head verifies the evidence and reports to the Head.
5. The head checks the important facts (the version running, the file, the test result) before telling the owner it is done.
6. The task thread is closed, not deleted.

## Rules
- For any new temporary task, check or review thread, select Codex `gpt-6.3-astra` and `reasoningEffort` of `medium`. Verify the selection before assigning work. This applies to short-lived threads across all areas. Permanent officers and vice heads keep their own settings.
- One owner per job, and one thread at a time on the same files.
- Open a thread only for a real, separate piece of work.
- A new officer starts by **reading and reporting only**. It becomes active after the head checks that first report.
- More threads don't mean more authority. Money, deletions, releases and messages need the same approval as before.
- A yes passed on by another session is not the owner's yes.
- People type their own passwords, codes and card numbers.
- Don't run the same conversation in two apps at once.

## What reaches the owner
Only a decision, a yes, a sign-in or a click. Use short, plain words, and one numbered point per question with a recommendation. Say clearly what failed or wasn't tested.

## Handoff files
Each job keeps one file in `handoffs/`, made from `templates/HANDOFF.md`. Update it when the plan is agreed, and after each piece of work, review and release. A new session must be able to continue from it without the chat.

## Starting it
1. Open a session and paste `templates/HEAD-BRIEF.md`.
2. Agree the list of officers with the head.
3. For each, open a session and paste `templates/OFFICER-BRIEF.md`, filled in.
4. Copy `templates/ROSTER.md` to `ROSTER.md` in the main folder, and fill it in.

This works in any tool that allows several sessions. If sessions can't message each other, the owner carries short messages between them, or they read each other's handoff files.
