# My website: the vendor's website builder

- Status: Code Review's seven findings of step 1 are repaired in 6d228c40 (only that difference goes back to Code Review). Step 2 is in its last checks. No pull request, no release, no connected database
- Owner: Vendor Dashboard officer. Branch `app/site-editor`, from `app/base`, with `backend/base` 19bd908a merged. Save branch `save/site-editor`
- Updated: 23 December 2026

## Next
State on 23 December, 13:45. **Steps 1 and 2 passed on a finished build with the repairs below, every part, no browser errors.** Pictures looked at: good.

1. **Code Review of 6d228c40: two faults, two small things. Repaired in the commit that brings this text; Code Review has to read it.** `lib/site-editor.ts` (a page that did arrive stays known), `keepMine` in `editor.tsx` (their version aside before saving),
   `Goods` in `fields.tsx` (ticking moves nothing), `Sections` in `editor.tsx` (looks up again after 10 seconds). Also the zoom box stands level. Every one has a test that was seen to fail on the build without the repair.
   When Code Review has passed: send Frontend (app/join, thread mcp:launch:c7c91fabf074ddcb281c48c111eab27627cf28685923a5b8aa5312ead8553c67) the commit id; it holds d7b39f32 and waits.
2. **The reload: proven.** The development server loads open pages again while it compiles another one (`watch.mjs`: again and again). A finished build with 8 other addresses opened beside it: never. One reload on purpose gives the old symptom (`reload.mjs`).
3. `sh D:/Souqak-Setup/plan/logs-editor/all.sh` builds and runs every job on its own port (3161 to 3166), then the watch on a development server (3167). Logs are named after the jobs; `all.sh nobuild` skips the build.
4. Unsaved work and a reload: Head wants it to survive. Not built; the way proposed in the report to Head waits for an answer.
5. **Step 3, publish and versions, begun.** `backend/base` 635a1cd9 is merged (02d5d283). Ready in `lib/site-editor.ts` and tested on the real route (`tests/site-editor.mjs`, "publishing, and earlier versions"): `publishSite`,
   `readVersion`, `restoreVersion`, `showVersion`, `keep` in `saveDraft`, `Site` with `open`, `store`, `versions`. Each finds out by itself what happened when an answer is lost. No screen uses them yet. To build:
   - `lib/server/site-screen.ts`: pass `open` on, and `mayPublish` (right `vendor.store.publish`).
   - Header of `editor.tsx`: "Publish" beside "Save". Save first when something changed, then read again: a newer draft of somebody else opens the known question. The question before publishing lists what goes out
     when `store` is not null (name, link, phone, WhatsApp, e-mail, hours, policies, logo, cover) and sends `store.revision`. `store_unseen`: read and show again. Afterwards say whether shoppers see it now (`open`).
   - A list of versions: published or kept, when, which one is live. "Bring into the editor" (unsaved work goes aside first; tell `left`, and null means unknown) and "Show it to shoppers" (published ones; right to publish).
   - `keepMine`: send `keep: true`. `components/store/my-website.tsx`: "Published" must say when shoppers do not see it yet.
   - `mistakeWords` has no words for `profile.handle` and `profile.name`.
   - Links in the store get real addresses (`components/site/views.tsx`). Code Review wants to see that part.
   - Every dialog through `openQuestion`. Checks in Arabic and English, 1440 and 390, as a new job in `all.sh`.
   **Gap:** the first publication needs the store's name and link, and no screen on this branch lets a vendor enter them. Head is asked.

Unsaved work today: it lives only in the open page. Leaving or reloading makes the browser ask first; after "yes", or after a crash, it is gone.
Do not run `tsc` beside a development server: it reports missing files under `.next/dev/types`.

## Code Review of step 1, 23 December: ISSUES, all seven repaired in 6d228c40
Line numbers are those of d7b39f32; step 2 moved some. Each fix gets a test that fails without it. Commit these fixes apart from step 2, and send Code Review only that difference.

To fix:
1. **A person's own save is shown as somebody else's** (`lib/site-editor.ts:78`, `editor.tsx:121`). The save arrives, but its answer and the look-up after it are lost; the person types on, saves, and reads "Somebody else saved this page
   before you". The same when the look-up runs before a slow save has landed. Remember each page sent without a clear answer. If the server's newest draft is one of those, take its number and save again without asking.
2. **The version kept aside is lost at a second clash** (`editor.tsx:131`, `:140`). `aside` holds one version, so the second choice replaces the long first work. Keep a list, or ask before replacing.
3. **More than 100 published products** (`site-screen.ts:39` reads one page of 100). The others cannot be chosen, and a chosen one is called "not published" (`fields.tsx:163`) or "No longer there" (`:145`) and is missing from the preview.
   Without the right to see products the box says "Your store has no published products yet" (`:162`), also untrue. `readSitePage` answers the named products with `published`: use it for the state, and a search or more pages for choosing.
   The category links of step 2 come from the same list and have the same fault.
4. **"Phone only" cannot switch anything off** (`site-css.ts:37` to `:40`). Hide, shadow, entrance and hover set for all devices stay on the phone, because "no", 0 and "none" make no CSS. Write the opposite rule for the phone.

Small:
5. `views.tsx:101` shows prices when `price` is empty, but `Switch` (`fields.tsx:83`) shows it as off.
6. `fields.tsx:142`: choosing "product" for a link removes the old target at once; saving then stores "leads nowhere" without a word while the box says product.
7. `editor.tsx:80`: the saved time has no date, here and in the question about two versions.

Found good: access, the vendor's text, the package, editing. A finished build works and passes our Chrome check there. **Code Review wants to see the part where links get real addresses (step 3).**

## Step 2, written on 23 December
| Part | Where | State |
|---|---|---|
| All 33 blocks | `components/site/views.tsx`, `moving.tsx`, `site.css` | Chrome check passed: all drawn, no sideways scroll, Arabic and English |
| Own list of sections: choose, up, down, copy, remove, place | `components/site-editor/sections.tsx`, `lib/site-order.ts` | Choosing, moving and removing with the keyboard passed; place fails, see 1 |
| Adding with a press or Enter, Puck's tabs as real buttons, keys on the page itself (Enter, Alt and arrow) | `sections.tsx` | Tabs passed. The rest not proven |
| Small pictures in the add list, own drop-downs, zoom box | `lib/site-shapes.ts`, `components/site-editor/pick.tsx` (`components/choice.tsx` up to 10 entries, a list with a search box above that) | Seen in pictures; see "Next" 3 |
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
  - Backend, 23 December: built, on a local branch, **not in `backend/base` yet; Backend sends the commit**. `open` (true or false) is in `GET .../home` (right `vendor.store.read`) and in the answer to `publish`: `{ live, open, store? }`.
    False: shoppers see nothing of the store, because it was not opened yet or Souqak stopped it. The answer to `show` does not carry it: use the value of the last read.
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
