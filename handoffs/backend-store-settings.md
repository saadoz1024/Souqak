# Backend piece 19b: store settings and stored content

- Status: handed off, stopped on the Head's word (only 12 sessions may work). The first half is built: store page, link, branches, shipping, carriers, tax, investment, workspace look, their addresses and the public store pages. Two fixes in it are NOT tested yet. Home content and help topics are NOT built.
- Branch: `backend/store-settings`. `origin/backend/base` at `88a5486c` (with the kind `staff`) is merged in. Reports go to the Backend Vice Head.
- Running version: none, not released.
- Updated: 23 December 2026

## Goal
Store profile, branches, store menu, fonts, help topics, and the stored content of the home and store pages.
Functions VEN-002, VEN-038, VEN-067, VEN-082, VEN-083, VEN-084, WEB-009, WEB-010, WEB-014, WEB-015, WEB-016, WEB-081.
Screens V006, V007, V037 to V048, V050 to V052, W001, W033 to W035, W051. The function board is not in this repository tree.

## Files that are mine
| File | Content |
|---|---|
| `db/migrations/2026-12-24-store-settings.sql` | One file for the whole piece. The content tables still go into it |
| `lib/server/settings-shared.ts` | Field rules, the database call, the checks every request passes. Made to be used by `content.ts` too |
| `lib/server/store-settings.ts` | Settings, public pages, `createStoreSettings`, `createPublicStores`, the simulated carrier check |
| `app/api/vendor/store/[store]/[[...path]]/route.ts`, `app/api/stores/[[...path]]/route.ts` | Both use `app()` and answer 404 without a database |
| `tests/fixtures/settings-database.mjs`, `tests/store-settings.mjs`, `tests/store-shipping.mjs`, `tests/store-settings.test.ts` | Embedded database and unit tests |
| `lib/membership.ts` | Eight new names in `privateActions` |

Still to write: `lib/server/content.ts`, its routes, `tests/content.mjs`, `tests/content.test.ts`.

## Next step
Wait until you are called back. Then:
1. Run `tests/store-settings.mjs` and `tests/store-shipping.mjs` again, through the queue, side by side in one place.
2. Break one check on purpose, see its test fail, restore it. Plan: in `publish_store_page` ask for `vendor.store.read` instead of `vendor.store.publish`. The refusal test must fail.
3. `sh D:/Souqak-Setup/backend/check.sh <worktree> <log folder>` runs all other parts through the queue. Then the build.
4. Replace `receive`, `readJson`, `reply` and `failure` in `settings-shared.ts` with `lib/server/route.ts` of piece 2, once it is in `backend/base` (now only on `backend/sign-in`). Today my 400, 401, 403, 404, 405 and 415 answers often have an empty body, and the brief wants `{ error: code }`.
5. Full first report to the Vice Head. Only a short line was sent.
6. Home content and help topics, see "Still to build". The kind `staff` is there now, so no stand-in is needed.
7. The file gate, once `backend/files` is in `backend/base`, see "Must be joined".
8. Last report, under 200 words.

## Checked
| Check | Result |
|---|---|
| All migrations on PGlite, then save, publish, read as a guest, branch, zone, price | Works, by a throw-away script |
| `tests/store-settings.test.ts` and `tests/membership.test.ts` | 26 of 26 |
| `tests/store-shipping.mjs` | 11 of 11, counting the parent, but BEFORE the store setting was removed from three read functions. Run it again |
| `tests/app-database.mjs` | 8 of 8, on the earlier version of the migration |
| `tests/store-settings.mjs`, first run | 14 of 18. Three cases failed, and the parent with them. Corrected as below, NOT run again |
| `tests/permissions.mjs`, `tests/product-management.mjs` with base `88a5486c` | 9 of 9 and 11 of 11, before the policy fix |
| Type check | Clean |
| Build, other embedded suites, the deliberate break | NOT run |

What the first run of `tests/store-settings.mjs` found:
- A real fault: an empty policy is stored as a JSON null and counted as present, so the public menu showed a dead link. `public_store` now asks for an object.
- The arrivals count in the last case failed only because the case above stopped halfway. That is my reading, the next run must show it.
- Three tables without row rules are older ones of `2026-12-14-shopper-basket.sql`, which withdraws all rights to them. The test now names exactly these three and checks that the app login cannot read them. Any other table still fails it.

Also changed after the brief: `read_store_page`, `read_settings` and `workspace_look` no longer set `souqak.merchant_id`. The connection names the store. `may_change_catalog` of the products piece still sets it, and `may_change_store` calls that function.

The queue has two places for all sessions, so waiting takes minutes while a test file takes seconds. Start it in the background, take one place and run several files side by side in it, and keep writing meanwhile.

## How it is built
- **Page document** in `appearance_private.drafts.layout`. Parts: `theme` (default, blue, green, yellow), `heading`, `sections`, `products` (slugs), `fonts`, `menu`, `header`, `profile`. A save sends only the parts it changes; `profile` merges field by field. Limit 128 KB.
- **Live version**: `appearance_private.live_versions`, one row per store with its link. Publish copies the draft to `published_versions`; restore points to an older version and leaves the draft.
- **Links**: `souqak.store_handles`. Taken at publish and never given away, so old links lead to the new one. Site paths are refused. At most five per store, so nobody collects links.
- **Older editor**: `access_draft` now merges its four parts and reads only those. It answers 503 for a store that chose one of the new themes, because it does not know the name. It has no own way to go live.
- **Rows** (`location`, `zone`, `carrier`, `shipping`, `tax`, `investment`): one path for all, `save_setting` and `step_setting`. `setting_rule` lists table, permissions and the columns a form may fill. `published`, `main` and `dispatch` have their own buttons.
- **Lock**: `may_change_store` checks the permission and lets the settings of one store change one after the other.
- **Repeats**: the same save, publish or new row (key from the browser) again gives the first answer and no second line.
- **History**: `souqak.setting_history` by trigger. Tax and investment keep only the names of changed fields, the page only the names of changed parts.
- **Carriers**: API key and secret key are refused as `not_supported` and never kept. `simulatedCarrierCheck` looks only at the form of the number, and the answer says `simulated`.
- **Answers**: `unconfirmed` (503) means saved or not, nobody knows. Field codes: required, invalid, too_long, too_many, not_supported, taken, duplicate.

Addresses: `/api/vendor/store/{store}` with `action` save, publish or restore; below it `locations`, `zones`, `carriers` (each with `/{id}` and `action`), `shipping`, `tax`, `investment`, `look`. Public: `/api/stores`, `/api/stores/{link}`, `/branches`, `/arrivals?category=&page=`.

## Still to build
**Home content (W001, WEB-009, WEB-010).** One table `content_items` with a `slot` (hero, categories, pictures, stores, today, feature, tiles, month, exclusive, more, help-email, help-phone), eyebrow, title, text, button, picture file id, target, product list, position, start, end, published, version. The public answer leaves out what is unpublished, outside its time, or has no published product or store behind it. Edited with `staff.content.write`; both languages required. W001 shows hero, category tiles, picture offers, store cards, today's offers with countdown, banners, tiles, best this month, exclusive offer, more products.

**Help (W051, WEB-081).** Topics (title, text, icon) and articles in both languages, search, "view all", write to us, call us with hours. `souqak.search_text` already ignores Arabic marks and letter forms.

**How to add them.** New rows in `setting_rule` with the permission `staff.content.write`. `write_setting` already works without a store (`owner_id` null). Needed: one `save_content` and one step function that ask `souqak.staff_allowed`, the stamp and history triggers, and `who.staff(headers)` with `staffPermits` on the server. `bothLanguages` and `productCards` in `settings-shared.ts` are ready for it.

## Must be joined
| With | What |
|---|---|
| Kind `staff` | In `backend/base` and merged here. Shape: `souqak.staff(user_id, active, permissions)`, `souqak.staff_allowed(name)`, `staffActions`, `staffPermits(granted, name)` |
| Files, `handoffs/backend-files.md` on `origin/backend/files` | Purpose `store-picture` is closed until I give it a gate `souqak.<name>(owner_id, parent, step)`. Plan: the parent is the file's own id, because the purpose allows one file per parent. `public` when the id is in the live page or on a published branch, `read` with `vendor.store.read`, `add` with `vendor.store.write`, `change` never. Save then calls `souqak.attach_files`. File ids look like `f-<uuid>` |
| Applications, piece 14 | Call `souqak.begin_store_page(store, page)` in the approval. It reserves the link and answers `taken` |
| Orders and fulfilment | `souqak.shipping_options(store, country, city, grams, subtotal)`. They also read `confirm_first` and `notify_customer` |
| Messages, people lists | `souqak.store_of_handle(link)` gives the store |
| Investor | Reads `souqak.store_investment` where `takes_offers` |
| Catalogue | `store_label` in `public_catalog` is not the published store name yet |
| Reviews, product options | `rating` is null. Categories carry only id and count, no name or picture |
| Pilot list | A line in `db/pilot/migrations.json`, by the Vice Head, once the file is complete |

## Settings that need Saad
Whether a new name or logo needs approval before it is public (start: no). How long a product counts as new (start: 30 days). At most five links per store. The Advanced tab has no approved contents: I offer on/off for follow, chat, branches and share. Cairo, shown on V045, is not installed; the fonts are Alexandria, Readex Pro, Inter and Inter Tight. The screens disagree on the logo size: 3.1 MB (V006, V050) and 2 MB (V048).

## Not certain
- Cities are compared as text without marks, capitals and spaces. "Riyadh" and "الرياض" are two places. A miss gives the country price or no offer, never a free one. A shared city list would be safer.
- "Investment goal" on V052 is masked. I keep free text up to 500 characters.
- Two people at the very same moment were not tested: the embedded database has one connection.
- The newsletter box on W001 is not in my functions. I did not check who owns it.

## Limits
Work alone: no subagents, no workflows, no new threads, also when the session has them switched on. No pull request, no merge into base or main, no release. The repository is public: scan with `D:/Souqak-Setup/Gitleaks/gitleaks.exe` before each push.

## Approvals given
None.
