# My website: the vendor's website builder

- Status: step 1 of 4 built. No pull request, no release, no connected database
- Owner: Vendor Dashboard officer. Branch `app/site-editor`, from `app/base`, with `backend/base` 19bd908a merged. Save branch `save/site-editor`
- Updated: 23 December 2026

## Next
Step 2: the other blocks and the templates, and choosing a block with the keyboard.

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
- Drawn so far: both headers, banner, two banners, product offers, products, large footer, heading, text, button, space. The others show their name in a box.

## Still to build
1. Step 2: the other views, starting content of each block (`first` in `editor.tsx`), pictures of the templates, Free board with drag and arrow keys, countdown, category list for links (it is hidden in the link box because the page does not have the list), our own add and move buttons, English check. **Choosing a block with the keyboard is not solved and must be before shipping.**
2. Step 3: publish. `GET .../home` answers `store` (what the first publication sends out). List it, send `store.revision` as `storeRevision`; `store_unseen`: read and show it again. Leave `storeRevision` out when `store` is null. Then versions, `restore` (tell `left`) and `show`.
3. Step 4: pictures and cropping (react-easy-crop 6.2.5, MIT, tried in the trial) behind the closed upload switch.
4. Backend's follow-up, commit 23f2f4ef on `save/store-contact`, is in review. **Do not merge it before Backend says so.** Then: `whatsapp` needs a name in `contactWords`;
   the store page's `contact` is saved whole, so always send `phone`, `whatsapp` and `email`; each may be null, and `whatsapp` may be missing in older pages; publishing answers 400
   with `profile.logoFileId` or `profile.coverFileId` for a deleted picture; `storeRevision: null` is accepted only from there on.

## Approval first (Saad, 23 December, through Head)
The builder opens only for a store that Souqak has approved. Anybody else gets a plain line and no editor, and the server refuses. **The way to the documents is
missing:** only the demo `/vendor/onboarding` exists and the real app does not open it. The page says so.
**When joined with `app/vendor-home` (Website UI officer):** link the no-store and not-approved line in `SiteNotice` to `/vendor/start`, which shows the vendor's true next step.
It is not on this branch, so a link now would open nothing. Both branches add the "My website" line in `components/store/dashboard.tsx`: keep theirs, with icon `web`.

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
- Trial with all blocks: the trial folder named in the job, `src/deep`.
