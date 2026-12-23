# Functional Testing: supplier's real pages, then the basket round

- Updated: 23 December 2026, 14:55. Owner: Functional Testing officer (Opus 5.6 Medium, no Ultracode, no Workflow, at most two sonnet helpers; none used today)
- Nothing of this session is running.

## START HERE: order of Head, 23 December
1. DONE: S002 to S007, S010, S011 tested, pushed, sent to Code Review and Frontend, reported to Head.
2. DONE: this handoff, restart.
3. **NEXT: Quality's full round on the basket W036 W037 W038 and V056, exact commit `00256a2577d2a3889f3b0892761f2652456f84aa` = origin/app/basket.** Order below. Repeat nothing that Quality lists as passed. In parts through `D:/Souqak-Setup/demo/fix/slot.sh`. Look at the free space on C: before each part, start none below 5 GB (it was 6.3 GB). Your runs delete their own browser profiles when they end.
4. After that: S001, the supplier's Home (below).

## Quality's order (thread `mcp:launch:434907f426e1ab94fbd32b06979496f02ca4fce071720cf0a24688e9420a4254`)
Passed already, do not repeat: types, 710 unit tests, secret scan, Code Review of the chain, Frontend's own cases (`D:/Souqak-Setup/app/round-00256a25`). Do not repair and do not change the commit.
1. The two faults and the known delete fault again:
   - Double click with no pause on "Delete" and "No, keep this" with a switch really under the buttons, 768 and 1024.
   - Double click on a switch with an earlier message standing: answer slowed to 0.6 s, page at its end, message of one and of several lines. The cause was the message, not the list. `old-checks/rnd-try2.mjs` seeds 2001 and 2004, and the random mix with 4001, 4006, 4009, 4011, 4018.
   - New: three, four and five quick presses while a row, notice or message leaves, on the basket AND on V056 (nobody has tried V056).
2. Parts A, B, C, D as in Quality's order for `3ddefbb3` (read it in this thread's older messages): basket and V056, double presses, a second person in another tab, success only after the server's yes, Enter and Space twice and held. "Clear all" also on a list the browser drew itself (filter, notice, Back). Look at the saved data, not only at the page.
3. Not pressed by anybody yet:
   - Device box that changes its height; double click on every cross and closing control with a switch, tick box or page number behind it (widths 660, 1040, 1300 too); advanced filter, language, Previous/Next, "Try again", "Sign in", "Sign out".
   - Filter that a second press opens after a shorter list: can it change or save anything?
   - Old-list message: a save with a lost answer, then the connection comes back while somebody reaches for "Load the list again".
4. Does a wanted press get lost? From when one deliberate press works after a change; quick work by an ordinary person (several switches one after the other, plus three times, two hides by keyboard); a slowed page. At least one random run at 390 must also ANSWER on purpose.
5. Once: the older specs, 768, 1024, 1280, 320. Pictures to Design: 768, 1024, keyboard focus, "No longer for sale", plus off, category list at 320, "Remove them from this device?" in Arabic and at 390.
- Answer to Quality: PASS or ISSUES; each fault with steps, how often, blocker or not; what was not tested. A fault that deletes, publishes or mixes two people: send at once.

## Supplier pages: state
- Worktree `app-supplier-pages`, branch `app/supplier-pages`. Tested commit `f1556e6507c7fa414bdffcb490f34cec7b769eb3`, pushed to `save/supplier-pages`, gitleaks clean. A later commit holds only this file.
- Browser, on that exact build: 89 of 89 (orders 34, quotes 55): Arabic and English at 1440, 1366, 1280, 1024, 768, 390, 360; actions with double click; keyboard; trouble; states. Types clean. Server tests 7 of 7 and 7 of 7, run before the last change, which touched only styles and browser checks.
- Proven on code without the repairs: Forward before the redraw keeps the order (and quote) hidden, `act-forward-at-once` fails there. The older `act-forward` passed there 16 of 16 rounds, so it proves nothing alone. "The draft was deleted" stood 13 ms, because the change of address wiped all messages after its wait.
- Found and repaired: the form's main button lay outside the window at 390; S004 was cards at 1440; a heading stuck out at 1366; half step line, dot of a chosen product.
- `sound()` in `tools/checks/supplier-browser.mjs` now also refuses controls outside the window and headings wider than their column. Both were shown to be real faults; the window rule was run against the old code and fails there, the heading rule was not.

## Gaps told to Head
Left out, the server does not give it: trader's city, picture, email, "since", verified mark; SKU, barcode; product pictures (uploads closed); attachments; "needs follow-up"; advanced filter; the three dots per row. S006 shows a tick instead of the drawn picture. A supplier can offer only to traders who asked before. Not tested: high contrast, a screen reader, a real phone, several people at once in the browser, native PostgreSQL.

## S001, after the basket round
- `backend/base` fd3214f4 merges without conflict (tried with merge-tree). Uploads are closed there, so the vendor applicants of the shared test fixtures fail: take `tests/fixtures/vendor-applicants.mjs`, `tests/fixtures/test-uploads.mjs`, `tools/app-local.mjs` unchanged from app/vendor-home 274e9a29, as the team page did (restart point 31 of the supplier handoff).
- Then use `saveProfile` and `listProfile` of `lib/server/business-profile.ts` in `tests/fixtures/supplier-people.mjs` instead of writing `directory.profiles`. `rating` is null.
- Sources for the page: row S001 in `D:/Souqak-Setup/plan/connect/pages.md`; `supplierFigures` (`lib/server/reports.ts`, right `supplier.report.read`), quotes list, `money_overview`. "Orders in progress" is drawn as days, the server gives a number. Messages stay closed.
- Drawing: `D:/Souqak-Setup/demo/eye/4aae4011/shots/S001-*`.

## How to run
- Build about 2 minutes, in the background: `node node_modules/next/dist/bin/next build --webpack`. Never while a browser part of the same folder runs.
- Everything: `sh D:/Souqak-Setup/app/supplier-pages/full.sh` (11 parts). One part: `part.sh <port> '<pattern>'` for orders, `quotes.sh` for quotes. Ports 3581 and up; others use 3181 and 3190. Waiting for a browser place can take over 10 minutes: always in the background.
- Pictures side by side: `node compare/pair.mjs out.png=a.png,b.png` in the same folder.

## Open, not mine to decide
`handoffs/functional-tests.md` in the worktree `officers-functional-tes-5f7d823048504457` had 2571 uncommitted lines before this session began. Not touched, not read in full. The next session should look and commit it if it is the officer's own older handoff.
