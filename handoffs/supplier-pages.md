# Supplier's real pages (S001 to S007, S010, S011)

- Status: working
- Owner: Functional Testing officer, since 23 December 2026 (before: Supplier officer, who keeps the team page)
- Worktree `app-supplier-pages`, branch `app/supplier-pages`, saved as `save/supplier-pages`
- Rules of the job: own files only (`supplier-*`), shared changes go as a list to Frontend. What the server does not give is left out and listed. Messages, uploads and payment stay closed. Nothing into main, no release.

## State, 23 December
| Part | State |
|---|---|
| S010, S011 repair ef8a95e0 | `act-forward` passed on code WITHOUT the repair too (16 rounds), so it proved nothing. New case `act-forward-at-once` forces Forward before the redraw. Proof running |
| "Delete a draft" | Read in the code: closing the quote started a change of the address, and that change wiped every message after its wait, also the new one. Repaired in `supplier-list.tsx` (old messages go at the start). Proof running |
| Form on a phone | The main button lay outside the window at 390, and no check saw it. Repaired. The check now refuses any control outside the window; it fails on the old code |
| S004 at 1440 | Showed cards, drawn as a table. Table from 1360 wide on |
| Steps, chosen product | Half line to the next step and the dot on a chosen product, as drawn |

## How to run
- Build: `node node_modules/next/dist/bin/next build --webpack`, about 2 minutes, in the background. Never while a browser part of this folder runs.
- Parts: `sh D:/Souqak-Setup/app/supplier-pages/part.sh <port> '<pattern>'` (orders), `quotes.sh` (quotes). Use ports 3581 and up: 3181 and 3190 are taken by others. The wait for a browser place can be over 10 minutes.
- Code without the repairs: worktree `app-supplier-before`, script `before.sh`. Its `node_modules` is a junction: remove the junction with `rmdir` BEFORE removing that worktree, or the real folder is emptied.

## Next
1. Read both proofs, then the full set of orders and quotes on the final build, both server tests.
2. Look at the pictures again, gitleaks, push the save, Code Review on the exact commit, list to Frontend, report to Head.
3. Take in `backend/base` fd3214f4 and build S001.
