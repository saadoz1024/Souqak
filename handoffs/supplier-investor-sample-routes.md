# Supplier and investor sample routes: no sample dashboard once accounts are stored

- Status: active. PR 231. Mac helper has read it. Waiting for the Backend vice head's one reading.
- Owner: thread `mcp:launch:965e83a0e8ca8ebcd0e048f547ee76fbfd044553d36704fafec92ab595e70d2c`. Reports to the Backend vice head `mcp:launch:602df76166f1de7a3c40512bf38f329f5196ff4c28766a71d6bed5ba647e349e`.
- Branch: `fix/supplier-investor-sample-routes`, from main 0edcc279.
- Updated: 29 December 2026

## Goal
With the account database on (`SOUQAK_DATABASE_URL`) nobody gets a sample dashboard as if it were real. Without a database everything stays as it is. The vendor's part was `handoffs/vendor-sample-routes.md`.

## Found on a build of main ecf73047, database on, signed out, Arabic and English alike
| Route | Sent | Sample |
|---|---|---|
| `/supplier` | sample page, the browser loads one invented order | yes |
| `/supplier/home` | redirect to `/supplier/overview`, store kept (SUP-001) | no |
| `/investor` | sample page, "Total orders 2" | yes |
| `/investor/home`, every tab | sample home with invented stores and order values | yes |
| `/dashboards` | a directory of links, no figures | no |

The figures were not in the HTML. The page fetched them from `POST /api/dashboard`.

## Decision by Head (802d27fa), 29 December, passed on by the Backend vice head
- `/investor` and `/investor/home`: the same notice "not available here yet" in both languages until a stored investor home exists. The link Messages only for who may read messages today, by the existing check. No new right. The language is kept, and the way back from the conversations does not loop.
- `/supplier`: redirect to the stored home. `/dashboards`: left alone, being only links.
- Signed-out handling and the demo without a database stay as they are.

## Done
- `/supplier` and `/supplier/home` share `app/(dash)/supplier/home-address.ts`. A repeated store stays repeated and is refused by the home.
- `app/(dash)/[area]/investor-closed.tsx`: the language and the check for the Messages link, moved from the home page unchanged. `Workspace` keeps its frame and draws the notice in place of the samples, so nothing asks `/api/dashboard`.
- The notice has the words and the look (`products.module.css`) of the supplier's notice on main. No new control, so nothing was compared on 21st.dev.

## Checks
- `tests/supplier-investor-sample-routes-native.mjs`: what the server sends, in CI (job database-app). On main's code 7 of its 8 tests fail; the demo test passes there. Locally run on the embedded database only.
- `tools/checks/supplier-investor-sample-routes.mjs`: the same in Chrome, by hand, 390 and 1366 px, Arabic and English.
- Unchanged and passing: `tests/investor-conversations-stored-browser.mjs` (production build), `tests/investor-messages.mjs`, `tests/vendor-sample-routes-native.mjs`, `tests/supplier-home.mjs`, `npm test`, type check, build.
- Demo pictures at 1366 px: five of six are identical to main's byte for byte. The sixth, Arabic `/supplier`, was taken while it was still loading.

## Review
Mac helper 4c7ad724 (Codex Plus, Medium, reading only) on 5eea9152: no way back to the samples on the changed routes, no change found in the demo.
- Taken: the server test now asks the stored supplier home too (opens for its supplier, refuses others and a repeated store). The Chrome check opens the demo's `/supplier/home` as well. Application code unchanged since the review.
- Not taken, listed below: the opt-in previews, the language button with `lang` in the address.

## Known, not changed here
- Previews that a developer switches on by a flag (`/investor/demo/*`, `/vendor/appearance`, onboarding) do not look at `SOUQAK_DATABASE_URL`. By reading only, not tried.
- With `?lang=en` in the address, the language button changes the page, but loading it again returns to English. The sample home did the same.
- `POST /api/dashboard` still answers anybody with samples while the database is on. No page changed here asks it any more.
- `/dashboards` still says "Sample data only", which is not true with a database.
- `/investor/conversations` answers 404 on a hosted address (`conversationLocale` is local only), so there the Messages link would lead nowhere. It was so before.
- Whoever may read the messages of two investor businesses gets no link, as before.

## Limits
No change to access, rights, SQL, sign-in or switches. No release. This handoff grants no authority.

## Next step
The vice head reads the commit once. After the PASS: merge on green checks.
