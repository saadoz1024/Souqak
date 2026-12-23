# Backend piece 19b: store settings and stored content

**Closed since 23 December 2026:** The public store pages, the store items of the home content and the public store pictures answer 503 `stores_closed` until the server has `SOUQAK_PUBLIC_STORES=1` (`lib/server/access-switches.ts`). The functions ask too, not only the routes. It needs the owner's own yes.

- Status: built. Settings, store pages, pictures, home content, help topics and the two checkout functions of piece 5.
- Branch: `backend/store-settings`, with `backend/base` a4f82862 merged. Reports go to the Backend Vice Head.
- Running version: none, not released.
- Updated: 23 December 2026

## Goal
Store profile, branches, store menu, fonts, help topics, and the stored content of the home and store pages.
Functions VEN-002, VEN-038, VEN-067, VEN-082, VEN-083, VEN-084, WEB-009, WEB-010, WEB-014, WEB-015, WEB-016, WEB-081.
Screens V006, V007, V037 to V048, V050 to V052, W001, W033 to W035, W051. The function board is not in this repository tree.

## Files that are mine
| File | Content |
|---|---|
| `db/migrations/2026-12-24-22-store-settings.sql` | One file for the whole piece |
| `lib/server/settings-shared.ts` | Field rules, the database call. Request checks come from `route.ts` |
| `lib/server/store-settings.ts`, `lib/server/content.ts` | Store settings and public store pages; home content and help |
| `app/api/vendor/store/[store]/[[...path]]`, `app/api/stores`, `app/api/staff/content`, `app/api/content` | Routes. All answer 404 without a database |
| `tests/store-settings.mjs`, `tests/store-shipping.mjs`, `tests/content.mjs`, `tests/store-settings.test.ts`, `tests/fixtures/settings-database.mjs` | Tests |
| `lib/membership.ts` | Eight names in `privateActions`, `staff.content.write` in `staffActions` |

## Next step
Nothing to build. The Vice Head joins: add the migration to `db/pilot/migrations.json` (SHA-256 with LF line ends `abb014fc8711408ec122d6ed1405303430c28ba1c4a0aa4ae16be8cd5fe56bcb`).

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

## Pictures and content
- Gate `souqak.settings_files` for `store-picture`. The record is `logo` or `cover` (from an approval) or the file's own id (added later). Public only while the live page or a published branch names the file, and the store sells to the public. A public picture cannot be replaced or deleted.
- New purpose `content-picture` (a person's, gate `souqak.content_files`), for Souqak's staff.
- Home: `souqak.content_items` by slot; help: `help_topics`, `help_articles`, contacts as items of slot `help-email` / `help-phone`. Edited with `staff.content.write`, both languages for every title. Visitors see only published items inside their time that lead to something public.
- Addresses: `/api/staff/content/{items|topics|articles}` (with `/{id}` and `action` edit, publish, unpublish, delete); public `/api/content/home`, `/help`, `/help/{topic}`, `/search?q=`.

## Checked
At 0ce68d68, all on PGlite, through `check.sh`.

| Check | Result |
|---|---|
| Type check | Clean |
| Embedded suites, four shards | 121, 132, 76 and 119 pass, 0 fail |
| Unit tests, two halves | 305 and 304 pass, 1 skipped |
| Migrations and runner tests | Fail until the pilot list has this migration. With the line added for the run and removed again: 38 applied, 26 of 26 |
| Deliberate breaks: publish asking only the read right; save of content without the staff check | The refusal test failed both times |
| Build, running app, native PostgreSQL, two connections at once | NOT run |

## Must be joined
| With | What |
|---|---|
| Applications, piece 14 | In `service_private.create_business`, after `hand_over_files`, call `souqak.begin_store_page(a.link, page)` with `page` = `{"profile": {"handle": a.link, "name": {...}, "logoFileId": ..., "coverFileId": ...}}` from the application. It answers null or `taken` / `too_many`, writes a draft only and nothing public. Not joined: that file is piece 14's. The application has one language of the name, which `profile.name` accepts (`ar` or `en`, the other empty) |
| Supplier and factory profiles, piece 14 item 4 | NOT BUILT. `directory.profiles` wants name and city in both languages, a product list, category, rating and minimum order (supplier), capabilities, lead days and minimum units (factory). The store page has none of these |
| Orders, piece 5 and shipping, piece 11 | `order_store_name` and `delivery_quote` are replaced here (the old one is `delivery_quote_without_settings`). Zones set the standard price and refuse places without one; `days_to` sets the standard day. Free delivery from an amount, the weight limit and carrier prices need the basket, which `delivery_quote` is not given, so checkout does NOT apply them. A later migration of piece 11 that replaces `delivery_quote` overrides this |
| Messages, people lists | `souqak.store_of_handle(link)` gives the store |
| Investor | Reads `souqak.store_investment` where `takes_offers` |
| Catalogue | `store_label` in `public_catalog` is not the published store name yet |
| Reviews, product options | `rating` is null. Categories carry only id and count |
| Pilot list | A line in `db/pilot/migrations.json`, by the Vice Head |

## Settings that need Saad
Whether a new name or logo needs approval before it is public (start: no). How long a product counts as new (start: 30 days). At most five links per store. The Advanced tab has no approved contents: I offer on/off for follow, chat, branches and share. Cairo, shown on V045, is not installed; the fonts are Alexandria, Readex Pro, Inter and Inter Tight. The screens disagree on the logo size: 3.1 MB (V006, V050) and 2 MB (V048).

## Not certain
- Cities are compared as text without marks, capitals and spaces. "Riyadh" and "الرياض" are two places. A miss gives the country price or no offer, never a free one. A shared city list would be safer.
- "Investment goal" on V052 is masked. I keep free text up to 500 characters.
- Two people at the very same moment were not tested: the embedded database has one connection.
- The newsletter box on W001 is not in my functions. I did not check who owns it.

## Limits
At most two sonnet helpers, no workflows, no new threads. No pull request, no merge into base or main, no release. The repository is public: scan with `D:/Souqak-Setup/Gitleaks/gitleaks.exe` before each push.

## Approvals given
None.
