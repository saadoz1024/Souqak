# My website: the vendor's website builder

- Status: step 1 of 4 is with Code Review (d7b39f32, base 7561878b). Step 2 is written and NOT finished: one check fails. No pull request, no release, no connected database
- Owner: Vendor Dashboard officer. Branch `app/site-editor`, from `app/base`, with `backend/base` 19bd908a merged. Save branch `save/site-editor`
- Updated: 23 December 2026

## Next: finish step 2, in this order
1. **Failing:** in `tests/site-blocks-browser.mjs`, part `keys`, after choosing "Place: first column" for a section and adding a text to the second column, the saved page has both columns empty. The cause is not found.
   Look at `place` and `add` in `components/site-editor/sections.tsx`. It may be the editor or the check. `SOUQAK_TALK=1` prints the saved page at that point.
2. The part `dragging` has never run past its first lines: the check found the drag handle twice. That is corrected, and not run again. So tilt, dashed place, mouse on the page and the free board are **written, not proven**.
3. Look at the pictures. Only the ready pages (before their repair), the page before approval and the top of the Arabic editor were looked at by a person. The long pictures of all blocks and the English ones exist and were not looked at.
4. Run `tests/site-editor-browser.mjs` again (step 1's check), and write a small test for `lib/site-order.ts` and for `onAccent` and `readable` in `lib/site-css.ts`.
5. **New from Head, 23 December, part of step 2:** every block in the list to add from gets a small drawn picture of its shape. Place: `AddItem` in `components/site-editor/sections.tsx`,
   which now shows Puck's own row. Pressing, Enter and dragging must keep working, and all 33 need one (let a test compare with `blocks`).
6. **New from Head, 23 December, part of step 2:** no browser lists. Use Souqak's shared drop-down, section "Drop-down" of
   `C:/Users/saado/.t3/worktrees/Souqak/docs-head-coordination-a198912fe3e54b47/docs/DESIGN-SYSTEM.md` (not on this branch). Head named "Leads to" and the zoom box.
   "Leads to" is `Pick` in `fields.tsx`, which also draws every other choice; the "Place" list in `sections.tsx` is a browser list too. The zoom box is Puck's own, and its text shows a different font.
7. Report to Head with three pictures: a full page with many blocks, a section being moved, English.

Run one part alone: `SOUQAK_PART=keys` or `all`, `dragging`, `early`. A whole round takes about a minute. The last one (12:05) stopped at its time limit with the processor at 100 % from other sessions, and says nothing about the code.
Do not run `tsc` beside a development server: it reports missing files under `.next/dev/types`.

## Step 2, written on 23 December
| Part | Where | State |
|---|---|---|
| All 33 blocks | `components/site/views.tsx`, `moving.tsx`, `site.css` | Chrome check passed: all drawn, no sideways scroll, Arabic and English |
| Own list of sections: choose, up, down, copy, remove, place | `components/site-editor/sections.tsx`, `lib/site-order.ts` | Choosing, moving and removing with the keyboard passed; place fails, see 1 |
| Adding with a press or Enter, Puck's tabs as real buttons, keys on the page itself (Enter, Alt and arrow) | `sections.tsx` | Tabs passed. The rest not proven |
| Moving feels like Drag Item of ai2 on 21st.dev | `sections.tsx` (list, with `motion`), `drag.css` (page) | Not proven |
| Free board | `components/site-editor/board.tsx` | Not proven |
| Pictures of the ready pages are the real page, small | `open.tsx`, `SiteView` | Seen once, then repaired (cut off, pale button); not seen again |
| Category links, from the categories of the store's published products | `fields.tsx` | Not looked at |
| Before approval: button to `/vendor/start` | `components/store/my-website.tsx` | Passed at 1440 and 390 in both languages. **The page opens only after the join with `app/vendor-home`** |
| Editor in English at 1440 and 390 | | Check passed: no Arabic left, no sideways scroll |

Words on the store's colour are now white or dark, whichever is readable, and coloured words on white are darkened to 4.5 to 1.
Links in the store are still plain words. They become real links with step 3, when shoppers see the page.

## Answers from Head, 23 December
- `keep` on save is agreed. Backend, 23 December: built and in check, **not in `backend/base` yet; Backend tells us**. `{ action: "save", revision, data, keep: true }` keeps the replaced draft among
  the versions, with the same rights and the same limit of 20 kept drafts. Without `keep` nothing changes. Use it in `keepMine` in `editor.tsx`, where a person saves over a newer draft.
- A store gets "open" and "not open", and publishing the website no longer makes the store public by itself. Plan step 3 for that. Backend's shape, 23 December, **planned, not built; Backend tells us**:
  - `GET /api/vendor/opening/{store}` (right `vendor.setup.read`): `{ open, openedAt, missing }`. `missing` holds any of, in this order: application, website (home page not published), product, shipping, plan.
  - `POST` there with `{ action: "open" }` (new right `vendor.store.open`): 200 with the same shape; a second click changes nothing; 409 `{ error: "not_ready", missing }`; 403 without the right. The vendor cannot close it again.
  - A new store starts "not open"; stores from before count as open. Saving, previewing and publishing work in both.
  - After publishing in a store that is not open: say that it is published and shoppers do not see it yet. "Published" beside "For shoppers" in `components/store/my-website.tsx` must say the same.
  - Asked of Backend, no answer yet: `open` also in `GET .../home` and in the answer to `publish`, because a person may publish without `vendor.setup.read` and must still be told.
- In `components/store/dashboard.tsx` the line of `app/vendor-home` wins at the join.
- The computer is shared: heavy checks side by side in independent groups, three browser places for everybody, skip no test. Under 5 GB free on C or D start no new round.

## Done: step 1, the editor opens, shows and saves a draft
| Part | Where |
|---|---|
| "My website" in the dashboard, under Home | `app/(store)/vendor/site/page.tsx`, `components/store/my-website.tsx`, one line in `components/store/dashboard.tsx` |
| The editor, whole window | `app/(store)/vendor/site/edit/page.tsx`, `components/site-editor/` |
| Who may see what, and the store's products | `lib/server/site-screen.ts` |
| Calls, stale saves, two languages in one text | `lib/site-editor.ts` |
| Names of blocks, fields and choices | `lib/site-words.ts`. The list itself is only `lib/site-blocks.ts`; a test fails when a name is missing or left over |
| Design options to CSS | `lib/site-css.ts` |
| How blocks look in a store | `components/site/views.tsx`, `components/site/site.css` |

- Two people: the second save is refused, both versions stay at hand and the person chooses. A lost answer is looked up and never shown as somebody else's save.
- The other version is kept only while the page is open. A plain save on the server keeps no history line. Worth asking Backend: let `save` keep the replaced draft when a person saves over a newer one.

## Still to build
1. Step 2: see "Next".
2. Step 3: publish. `GET .../home` answers `store` (what the first publication sends out). List it, send `store.revision` as `storeRevision`; `store_unseen`: read and show it again. Leave `storeRevision` out when `store` is null. Then versions, `restore` (tell `left`) and `show`.
3. Step 4: pictures and cropping (react-easy-crop 6.2.5, MIT, tried in the trial) behind the closed upload switch.
4. Backend's follow-up, commit 23f2f4ef, is in `backend/base` (Backend, 23 December: full check 1,409 passed, 0 failed, 1 skipped). **It may be merged now and is not on this branch yet.** With it: `whatsapp` needs a name in `contactWords`;
   the store page's `contact` is saved whole, so always send `phone`, `whatsapp` and `email`; each may be null, and `whatsapp` may be missing in older pages; publishing answers 400
   with `profile.logoFileId` or `profile.coverFileId` for a deleted picture; `storeRevision: null` is accepted only from there on.

## Approval first (Saad, 23 December, through Head)
The builder opens only for a store that Souqak has approved. Anybody else gets a plain line and no editor, and the server refuses. **The way to the documents is
missing:** only the demo `/vendor/onboarding` exists and the real app does not open it.
`SiteNotice` links to `/vendor/start` of `app/vendor-home` (Website UI officer), which shows the vendor's true next step. It is not on this branch. Both branches add the "My website" line in `components/store/dashboard.tsx`: keep theirs, with icon `web`.

## Packages
`@puckeditor/core` 0.24.3, MIT, notice in `licenses/puck.LICENSE`. It brings 118 others: MIT, ISC, BSD, Apache-2.0, none with an install script. Its own command line tool exists only as a pre-release and Puck asks for "latest", so `overrides` in `package.json` holds it at one version. The app never loads that tool. We use `no-external.css`: Puck's other stylesheet loads a font from an outside address.

## Tests
- `node --test tests/site-editor.test.ts` and `node --test tests/site-editor.mjs` (real route, embedded database)
- `node tools/app-local.mjs 3161 --dev tests/site-editor-browser.mjs` in Chrome. `SOUQAK_SHOTS=<folder outside Git>` keeps pictures
- 23 December, 11:41: Chrome check passed, all six steps, 1440 and 390, Arabic. `tsc --noEmit` clean. Backend's `tests/site-check.test.ts` still passes
- On the phone run React logs one difference on the search box (`caret-color`). Playwright's own screenshot sets that style; it is not in our code
- The page for a store without approval is tested on the server, not looked at in a browser
- Not tested: Safari, a real phone, a screen reader, moving blocks by touch, English screens, a large page, a finished build, the full suites

## Good to know
- Puck names a "sidebar" by side; in Arabic the add list stands at the right and the fields at the left.
- The menu icon is the one of "Categories" only until the join with `app/vendor-home`, which brings `web`.
- Trial with all blocks: `D:/Souqak-Setup/plan/trial-puck/src/deep`.
