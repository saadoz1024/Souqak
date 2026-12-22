# Backend piece 19b: store settings and stored content

- Status: active. Read and designed on 23 December 2026. NOTHING IS BUILT: no migration, module, route or test exists yet.
- Branch: `backend/store-settings`, made from `backend/base` at `ee2dca56`. Reports go to the Backend Vice Head.
- Running version: none.

## Goal
Store profile, branches, store menu, fonts, help topics, and the stored content of the home and store pages.
Functions VEN-002, VEN-038, VEN-067, VEN-082, VEN-083, VEN-084, WEB-009, WEB-010, WEB-014, WEB-015, WEB-016, WEB-081.
Screens V006, V007, V037 to V048, V050 to V052, W001, W033 to W035, W051. Every field they show has a place.

Done means: name, logo and cover by file id, contact, opening hours, branches with address and hours, shipping zones and prices,
tax number and policies are kept. Draft and publish go where the look already has them. The public store page and store list read only
published data. The home page's categories, banners, offers and featured stores have a start and an end, edited by Souqak staff.
Help topics exist in both languages with search.

## Files and tables that are mine
`lib/server/store-settings.ts`, `lib/server/content.ts`, their routes, `db/migrations/2026-12-24-store-settings.sql` (ONE file, content tables
included), `tests/store-settings.mjs` and `tests/content.mjs` (PGlite), `tests/store-settings.test.ts` and `tests/content.test.ts`,
new lines in `lib/membership.ts`.

## Rules that are easy to miss
- Permissions: `INSERT INTO souqak.permissions (name, kind) VALUES (...)`. Never touch `memberships_permissions_check`. The table arrives in
  `backend/base` as `2026-12-23-permissions.sql`. Until then a stand-in may exist in the TEST setup only. The Vice Head says when to merge.
- Souqak staff, agreed with the Vice Head on 23 December: the same file brings kind `staff`, the table `souqak.staff` (user_id, active,
  permissions) and `souqak.staff_allowed(name)`; `lib/membership.ts` gets `staffActions` and `staffPermits(granted, name)`. My migration
  inserts its own name, for example `('staff.content.write', 'staff')`.
- The person in SQL is `souqak.request_user()`, never a parameter.
- Do the work alone: the brief allows no subagents and no workflows, also when the session has them switched on.
- Keep each command short. Split slow suites into independent parts and run them side by side, but skip no check. Heavy commands use the queue.
- `node_modules` is not installed in this worktree yet. PGlite is a listed development dependency, so `npm ci` is enough.

## What exists, and how to build on it
- Draft and publish live in `appearance_private`: `drafts` (one row per store, `revision`, `layout`) and `published_versions` (one row per
  store and revision). `access_draft` and `publish_draft` guard them for the old pilot, with their own entitlements. Restore exists only in
  memory, in `lib/server/appearance.ts`.
- `layout` holds `theme`, `heading`, `sections`, `products` and may be 4096 bytes at most.
- `lib/server/appearance.ts` cannot be imported by the Node tests (`server-only`, imports without `.ts`). `lib/appearance.ts` can.
- `souqak.may_change_catalog(store, permission)` locks membership and store, then asks `souqak.allowed`. It suits every write here.
- `lib/server/products.ts` is the pattern: validate, one SQL function that answers `{outcome, ...}`, codes to HTTP status, a handler factory
  that is closed (404) until a launcher supplies it. `tests/product-management.mjs` has the PGlite setup with `as()` and `actor()`.
- No older server code for these functions was found. The board names a store profile commit `55dc1d7`; it is not in this repository.

## What the screens show
| Screen | Fields | Place |
|---|---|---|
| V006, V048, V050 | store name, link `platform/yourstore`, description, logo, cover | page document, `profile` |
| V007, V048 | country, city, postal code, building type (house, apartment, office), building number, full address | `store_locations`, main address |
| V037 | carrier name in both languages, status (active, inactive, needs setup), on/off, tracking, automatic cost, barcode, last update | `store_carriers` |
| V037 cards | average cost, average time, orders today | orders pieces. Only "active companies" is mine |
| V038 | choice of carrier: SMSA, DHL, Aramex, Saudi Post, custom | list in code |
| V039 | API key, secret key, account number, account name (optional), connection test | number and name in `store_carriers`; the keys: see decision 6 |
| V040, V042 | custom carrier: name, phone and email (optional), flat price / by zone / free from an amount, customer chooses or merchant assigns, internal notes | `store_carriers` |
| V041 | company, account number, connected, time of the last test | `store_carriers` |
| V043 | free from amount, maximum weight in kg (optional), zones (city, country, price, active), confirm before shipping, notify customer, delivery days from-to | `store_shipping`, `store_zones` |
| V044 | password, two-step, sessions, keys, alerts | the account security piece, not here |
| V045 | dashboard colour (7 presets or custom hex), font, text size small/medium/large | `workspace_looks`, per person and store |
| V046 | themes Default, Blue, Green, Yellow, each with a price (free), current theme | page document, `theme` |
| V047 | tabs Customization, Fonts, Advanced (contents not designed), save, view store | page document |
| V051 | uploaded documents | files and applications pieces |
| V052 | investment share 1 to 49 percent, goal, target amount (optional), receive offers on/off | `store_investment`, private |
| W001 | hero, category tiles, picture offers, store cards (name, text, logo, product count, rating, browse, invest), today's offers with countdown, banners, tiles, best this month, exclusive offer, more products | `content_items` by slot |
| W033 | cover text, logo, name, product count, rating, follow, chat, branches, share, new arrivals, the store's categories | published page, plus joins below |
| W034 | collection title and text, products of the store | categories piece, public catalogue |
| W035 | branch name, hours today, open today, address, phone, directions, search | `store_locations`, published ones only |
| W051 | help topics (title, text, icon), search, "view all", write to us, call us with hours | `help_topics`, `help_articles`, two content slots |

## Design
1. **One page document, the existing draft system.** `layout` gets more top-level keys: `fonts {ar,en}`, `menu [{label, to:{kind,id}}]`,
   `header` (switches), `profile {handle, name, description, logoFileId, coverFileId, contact, hours, policies}`. A save sends only the parts it
   changes; the others stay. The migration raises the size limit on `drafts` and `published_versions`, and adds `live`, `published_at` and
   `published_by` to `published_versions`, with one live version per store. Restore makes an earlier version live and leaves the draft alone.
   `access_draft` replaces the whole layout today, so an old pilot save would drop the new parts: make it merge.
2. **Store link.** `store_handles` (handle is the key, with its store). Taken at publish, never given to another store, so old links keep
   working. Site paths such as `api`, `vendor`, `about`, `search` are refused. The answer for the field is `taken`.
3. **Menu targets are a kind plus an id** (home, section, category, product, branches, policy). No free address, so an unsafe one cannot be saved.
4. **Tables with their own version:** `store_locations` (also map position, picture, phone, hours, one main address, one dispatch point,
   `published` with its own permission), `store_zones`, `store_shipping`, `store_carriers`, `store_business` (tax number: 15 digits, starts and
   ends with 3; private), `store_investment`, `workspace_looks`.
5. **Shipping price** for checkout, `souqak.shipping_options(store, country, city, grams, subtotal)`: the active zone of the city, else of the
   country. No zone or too heavy gives NO option, never a free one. Flat carriers use their price, others the zone's price. Free from the
   store's or the carrier's amount. No carrier for customers to choose: one option at the zone's price.
6. **Carriers are simulated** (`SimulatedCarrier`). API key and secret key are refused with `not_supported` and never stored.
7. **Names:** one language may be empty, because the vendor forms show one box. The public page then shows the other. Staff content needs both.
8. **Opening hours:** per weekday a list of from-to in Asia/Riyadh. Closing at or before opening means the next day. The answer adds today and open now.
9. **Home content:** one table `content_items` with a `slot` (hero, categories, pictures, stores, today, feature, tiles, month, exclusive, more,
   help-email, help-phone), eyebrow, title, text, button, picture file id, target, product list, position, start, end, published, version.
   The public answer leaves out what is unpublished, outside its time, or has no published product or store behind it (WEB-009, WEB-010).
10. **Help:** topics and articles in both languages. Search ignores Arabic marks and letter forms, like `normalize` in `lib/catalog.ts`.
11. **New arrivals:** by the first `publish` line in `product_history`, one store only, by category, in pages.
12. **History:** one table and one trigger for all tables of this piece. For the page document it notes which parts changed, not their text.

Rejected: a second draft system; one generic JSON table for everything (money and links need real columns); free web addresses in the menu.

## Permissions to add
Business: `vendor.store.read`, `vendor.store.write`, `vendor.store.publish` (also publishes a branch), `vendor.locations.write`,
`vendor.shipping.write`, `vendor.tax.write`, `vendor.investment.write`, `vendor.workspace.look`. Staff: `staff.content.write`.

## Must be joined
| With | What |
|---|---|
| Applications and staff | Giving and withdrawing staff rights. The check itself comes with `backend/base`, see the rules above |
| Files | The file ids must exist, belong to the store and be pictures. The screens disagree on the limit: 3.1 MB (V006, V050) and 2 MB (V048) |
| Product options | Category name, text and picture on W033 and W034 |
| Coupons and reviews | Store rating. Until then the answer is empty, never invented |
| Orders, fulfilment | They call `shipping_options` and read confirm-before-shipping and notify-customer |
| Investor | Reads `store_investment` |
| Messages, people lists | Chat with the store, follow a store |

## Settings that need Saad
Does a new name or logo need Souqak's approval before it is public (start: no). How long a product counts as new (start: 30 days). The
Advanced tab has no approved contents: my proposal is only on/off for the controls W033 shows. Cairo, shown on V045, is not installed; the
installed fonts are Alexandria and Readex Pro for Arabic, and Inter and Inter Tight for English.

## Tests to write
Good path; another store refused; a member without the permission refused by server AND database; edit conflict; double click; nothing left
when a step fails; public answers never show a draft, an unpublished branch, the tax number or the investment figures; start and end of content;
empty offers left out; restore; a link cannot be taken from another store; no zone is never free. Break one check on purpose, see it fail, restore it.

## Next step
Run `npm ci` through the queue, then write the migration with the page document, `store_handles` and `store_locations` first, and prove it in
`tests/store-settings.mjs`. Send the first report when the tables and the main path work.

## Not certain
- The names of the size constraints on `drafts` and `published_versions` were not looked up.
- "Investment goal" on V052 is masked, so it is unknown whether it is free text or a choice.
- The newsletter box on W001 is not in my functions. I did not check who owns it.
