# Vendor sample routes: no sample dashboard or chats once accounts are stored

- Status: active. Pull request open, waiting for one review, CI and the Frontend vice head's yes to merge.
- Branch: `fix/vendor-sample-routes`, from main ef7e3209.
- Updated: 29 December 2026

## Goal
With the account database on (`SOUQAK_DATABASE_URL`), `/vendor` showed the sample dashboard and `/vendor/conversations` the sample chats while stored messaging was off. Without a database both stay as they are.

## Done
- `/vendor` with a database: redirect to `/vendor/home` with the store and the language of the address. A wrong store goes along too, so that the home refuses it as before and does not open another store.
- `/vendor/conversations` with a database and messages off: the existing notice "Messages are not available here yet." with the existing words "Back to dashboard", to `/vendor/home` with store and language. Nobody is asked who they are, so everybody reads the same.
- With messages on, `openVendorChats` answers `closed` only without `SOUQAK_DATABASE_URL`. A database that does not answer gives `failed`. The page now never falls through to the samples with a database, whatever the answer.
- Hosted addresses answered 404 at `/vendor/conversations` with messages off, because the sample reader is local only. With a database they now show the notice.

## Checks
- `tests/vendor-sample-routes-native.mjs`: what the server sends, in CI (job database-app). On main's code 6 of its 8 tests fail; messages on and demo mode pass there.
- `tools/checks/vendor-sample-routes.mjs`: the same visitors in Chrome, by hand. `SOUQAK_CHECK_LANG=ar` or `en` runs one language.
- Review of 4e289c84: no fault in the code, three gaps in that test, closed in the next commit.

## Known, not changed here
- The stored vendor home takes its language from the `souqak-lang` cookie alone (`vendorLang` in vendor-page.tsx, not to be touched now). The address carries `lang`, but a link in another language than the cookie opens the home in the cookie's language.
- `tools/checks/vendor-notifications.mjs` starts from a link of the sample home that the stored overview replaced (VEN-003), so it stops at its first step.

## Limits
No change to access, rights, SQL, migrations, switches, messaging or vendor-page.tsx. No release. This handoff grants no authority.

## Next step
Read the review, wait for CI, report once to the Frontend vice head. After the merge: one line to Backend (SUP-023 waits for components/store/messages.tsx) and one to the VEN-054 session (waits for vendor-tabs.ts).
