# Backend piece 9: address book, profile, saved products, favourites, watchlist

- Status: at work, 23 December 2026, after the restart. `backend/base` `ca576d50` is merged in.
- Done: the address book; the profile (its database tests run now); the findings, each with a test.
- Open: routes of the profile on `lib/server/route.ts`, `rememberEmail` with piece 2, `order_address` and `delivery_quote`, the lists, the gap rows.
- Reports go to the Backend Vice Head, `mcp:launch:602df76166f1de7a3c40512bf38f329f5196ff4c28766a71d6bed5ba647e349e`.
- Rules for all pieces: `D:/Souqak-Setup/backend/BRIEF.md`. Sonnet 5.6 Medium, no workflows, no new threads, at most two Sonnet helpers.

## Findings (D:/Souqak-Setup/backend/findings/people-lists.md)
| Finding | What was done |
|---|---|
| F1 | No limit is a parameter any more: 20 addresses, 5 tries, 5 minutes are fixed in SQL |
| F2 | Budgets: one person to one number 2 an hour and 3 a day; one person, and one number, 5 an hour and 10 a day. A refused request counts against nobody |
| F3 | Removing the phone deletes the code line; a request deletes every line that ended more than an hour ago |
| F4 | `sent` mark, set by the server. The same key sends again after 30 seconds when nothing left, and when the code ended |
| F5 | Check on the table and in the function, before anything is counted |
| F6 | The version of an address is of what an order copies. Becoming or ceasing to be the default does not raise it |
| F7 | Direction overrides are removed; a text of invisible marks only answers `required` |
| F8 | Titles say only what they show. `tests/people-lists-native.mjs` is written and **has not run** (needs PostgreSQL 17, on GitHub) |
| F9 | Holds, and belongs to the accounts piece: `auth_private.prune` should skip locked rows |
| F10 | `forget_phone_code` and the new `mark_phone_code_sent` check the permission |
| Test of 01:37 | Birth date `infinity` and a list in place of the fields are refused |

All 14 corrections were broken on purpose, one at a time, and a test caught each.

## The order
Functions WEB-021, WEB-040, WEB-052, WEB-059, WEB-062, WEB-079, WEB-085, VEN-029 and the investor's watchlist.
Screens W002, W010, W029, W036, W039 to W042, W045, W050, V030, V031, I001 to I006.

Files: `lib/server/addresses.ts`, `lib/server/profile.ts`, `lib/server/lists.ts`, their routes,
`db/migrations/2026-12-24-people-lists.sql`, tests. It must do:
1. Several addresses per person, one default, Saudi address fields as the screens show them.
2. A delivery choice for an order. The order keeps a copy of the address. Piece 5 owns orders: give it a function to call.
3. Read and edit the own profile with checks per field. A new email or phone number is confirmed first with the existing contact-change code.
4. Save and remove a product, favourite suppliers, an investor's watchlist: each once per person, with a page-by-page list
   that leaves out products no longer on sale.

## Built: address book and delivery choice
Files: `db/migrations/2026-12-24-people-lists.sql`, `lib/server/addresses.ts`, `lib/server/own-records.ts` (answers, HTTP and
input checks shared by the three parts), `app/api/account/addresses/`, `tests/addresses.test.ts`, `tests/addresses.mjs`,
`tests/fixtures/people-lists.mjs`, and `shopper.address.own` in `lib/membership.ts`. The migration grows with the next two steps
until it is merged.

**For piece 5 (orders).** Call it first, inside the order's own transaction, and save the value in the order:
```ts
const delivery = await copyDelivery({ accountId, query }, input.delivery); // query of the open transaction
if (!delivery.ok) return delivery;                                         // nothing was saved
// delivery.value = { method, speed, address: {...} | null, billing: {...} }
```
- Input: `{ method: "pickup", billing: { id, revision } }`, or
  `{ method: "shipping", speed: "standard" | "express" | "same-day", address: { id, revision }, billing: { id, revision } }`.
- Refusals: `invalid` with fields, `missing` or `stale` with `field` (`address` or `billing`), `denied`.
- From SQL: `souqak.copy_delivery(method, address_id, address_revision, billing_id, billing_revision)` answers the same as jsonb.
- The price of each speed comes from piece 11. The copy carries `region` as a code and `city` as text.

**Routes:** `GET` and `POST /api/account/addresses` (`{ key, address }`), `POST /api/account/addresses/<id>`
(`{ action: "edit" | "default" | "delete", revision, address? }`). The answer is the whole book, `{ result: { addresses: [...] } }`,
because a change can also move the default of another address and raise its version.

**Rules:** the first address is the default. The default moves only when another address takes it, or to the newest one left when it is
deleted. The `key` of "add" becomes the id: the same key adds once, with other words it answers `used`, and after a deletion `missing`.
City is text, because no list of Saudi cities is decided. The building types besides "office" are the builder's choice.

## Next step
1. Run what has not run: `node --test tests/profile.mjs` (the first call of every profile function in the migration, so expect to repair
   something) and `npx tsc --noEmit`, both through `slot.sh`, side by side. Then `tests/addresses.mjs` and `tests/permissions.mjs` again,
   because `own-records.ts` and the migration changed.
2. `git fetch origin && git merge origin/backend/base`. **Asked by the Vice Head:** when `lib/server/route.ts` is there (piece 2 has it on
   `origin/backend/sign-in`, commit bb82dca6), put `stop`, `readJson`, `send`, `failed` in the place of `reply`, `readJson` and the origin checks in
   `lib/server/own-records.ts`. `createRoute`, `call` and the field checks may stay on top. `send` knows no `too_many`: answer that one with
   `refuse(429, "too_many", { retryAfterMs }, { "Retry-After": ... })`, as `lib/server/account.ts` of piece 2 does. The unit tests then change where
   the shared file differs: a refusal has a body, broken JSON is `not_json`, a body that is too large is 413.
3. Write `lib/server/lists.ts`, its SQL, routes and tests (below). Push.
4. Break checks of the profile and the lists on purpose, run every suite, update this file, send the last report (under 200 words).

## Built: profile
Files: `lib/server/profile.ts`, `app/api/account/profile/`, `tests/profile.test.ts`, `tests/profile.mjs`, and the SQL in the migration.
- **For piece 2:** `rememberEmail(person, email)` in `lib/server/profile.ts`, made for the `rememberEmail` parameter of `createAccounts`. It gets the
  trimmed, lower-case address. The database keeps it only when its hash is the one of this account, and only the owner reads it.
- `GET /api/account/profile` answers `{ result: { profile, purchases } }`. `profile` = `revision`, `fullName`, `country`, `language`, `birthDate`,
  `phone`, `email`, `since`, null where nothing is known.
- `POST /api/account/profile` with `{ revision, profile }` changes only the given fields. An empty `birthDate` or `phone` removes it. A new number
  answers `phone: confirm_first` and saves nothing. `email` and `photo` are `not_supported`.
- `POST /api/account/profile/phone` with `{ key, phone }` asks for a code, with `{ key, code }` gives it back. `key` is a new UUID per message.
  Codes last 5 minutes and 5 tries; 5 messages an hour per person and per number, then 429 `too_many` with `retryAfterMs`.
- `purchases` is null until pieces 5 and 17 pass a `CountPurchases` function to `createProfile`: `{ orders, products, paidMinor, currency }`.
- **Changed from the accepted design:** no simulated sender that keeps messages in memory, because nobody could read a code there. The route
  passes no sender, so asking for a code answers 503 `unavailable` everywhere. To join: `createPhoneCodes(resolve, origin, (phone, code) => ...)`
  with the mailbox that piece 2 plans, which writes a file on a developer's own computer.
- Countries are the 249 of ISO 3166-1, exported as `countries` for the form. `Intl.DisplayNames` alone also accepts ZZ, EU and SU.
- Photo: piece 7 attaches files to a record (`souqak.attach_files`, header of its migration `2026-12-23-shared-files.sql`). When it is in base:
  add a purpose `profile-picture` for a person, a gate `souqak.profile_files` and the call.
- The person contract has no session, so a code is tied to the `key` that only the asking browser knows, and to the account.
- Two accounts may confirm the same number, because nobody signs in with it.

## Lists: design, accepted, nothing written
- **Saved products** stay in `souqak.shopper_items.saved`, the same row as the basket line (key: account and slug). Add `saved_at`, set by a
  trigger, because `shopper-basket.ts` writes `saved` too. Lock the basket row and do **not** raise `shopper_baskets.revision`: checkout
  compares it. Match by product id, so a changed slug cannot save one product twice. Permission `shopper.saved.own`.
- "On sale" means present in `souqak.shopper_catalog`. The list has pages (10 or 20) with the total and a count of saved things hidden now.
- **Favourite suppliers and watchlist:** key = person, business, target. Permissions `vendor.favorite.own` and `investor.watchlist.own`
  (business). The SQL takes the store from `current_setting('souqak.merchant_id', true)`, not from a parameter, and asks `souqak.allowed`.
- Suppliers: `directory.profiles`, kind `supplier`, visible when `active`, `listed` and the store is active. The public id is `item->>'id'`. It can
  change and is never the store id: keep the profile's own key inside and send out only the public id. Adding must not reveal a supplier the
  person may not see. `directory.snapshot` needs a read-only transaction and its own entitlement rows.
- Watchlist: no table says yet that a store agreed to be shown to investors (piece 18). One small function decides, and can only check `active`.
  Store names come from the store settings piece.
- No history lines for hearts: `saved_at` and `added_at` are enough.

## How things are done here
- Route files call `app()` from `lib/server/request.ts` and answer 404 when it is null. The person is resolved again after the body arrived.
  Input is checked before the permission (`docs/CODE-STYLE.md`).
- History keeps field names in the form the screens use, never values. `record_shopper_history` is a trigger for any table with `account_id`.
- Database tests: `start(t, new PGlite())` from `tests/fixtures/people-lists.mjs` runs the real `db.ts`. The test file must import PGlite itself,
  otherwise `tools/test-db.mjs` refuses it.
- The queue is slow, so run parts side by side: `SOUQAK_TEST_CONCURRENCY=1` and
  `sh D:/Souqak-Setup/backend/slot.sh node tools/test-db.mjs embedded --shard=1/4` to `4/4` in one call. `tests/account-store.mjs` alone takes 2 minutes.
- Deliberate breaks: copy `lib`, `db`, `tests/fixtures`, `package.json` and the test into `.t3/mutants` (ignored by Git, finds `node_modules`), change
  one line there, run the test.

## What the screens need (read from `public/review-gallery`, no need to read them again)
The samples show Indonesia and dollars. Souqak needs Saudi Arabia, +966 and riyals.

| Screen | Fields and actions |
|---|---|
| W040 address form | Country, first name, last name, city (list), region (list), a second box also labelled "City" whose sample is `19-A` (so a building or unit number), building type (list, sample "Office"), postal code, phone with country code, full address (several lines), switch "set as default" |
| W050 address book | Count. Per card: title (building type, or the person's name), default badge, address line, phone. Set as default, edit, delete, add |
| W039 delivery | Pickup or shipping. Standard, express or same day, each with a price. Choose an address, edit, new |
| W041, W042 payment | Billing address: choose one of the saved addresses, or new |
| W036 basket | "Ship to": city, country, district, and a change button. The form has no district field |
| W045 profile | Full name, phone, country, preferred language, birth date (year, month, day), photo, email (shown, not editable), "since" month and year, products bought, total payments, reset all, save |
| W002 account menu | Name, email, photo, number of orders |
| W029 product | Save switch, message "Added to favourites", link to the favourites |
| W010 | The gallery shows the language menu here. The board calls W010 the saved products popover |
| V030, V031 | A heart on each supplier and on the supplier's page. V031 also has a heart on each supplier product, which VEN-029 does not mention |
| I001, I003, I005 | "Stores on your investment list" with a count, a heart per store, the filter "favourite stores only" |
| I006 | "Favourites" there means conversations: piece 8, not this piece |

## Checked
| Check | Result |
|---|---|
| `tests/addresses.mjs`, embedded database through the real `db.ts` | 14 of 14, again with the profile SQL in the migration |
| `tests/addresses.test.ts` | 6 of 6 |
| `tests/permissions.mjs`, server list equals the table | 8 of 8, again with `shopper.profile.own` |
| All 14 embedded suites, at `8a4f8ac0` | 125 of 125, none skipped |
| Type check, at `8a4f8ac0` | clean |
| Ten checks of the address book broken on purpose | all 10 caught |
| `tests/profile.test.ts` with `tests/addresses.test.ts`, at `ded5bb8e` | 13 of 13 |
| `node tools/test-db.mjs migrations`, before the staff join | applies all. The pilot list check fails until the Vice Head adds the line |

## Not tested or not certain
- **`tests/profile.mjs` is written and has not run once**, so the SQL of the profile is unproven. No check of the profile was broken on purpose.
- The type check of `ded5bb8e`, and every database suite since `own-records.ts` and the migration changed and the staff join came in.
- Two people saving at the very same moment. The embedded database has one connection, so the locks need a run on GitHub's PostgreSQL.
- The routes with a real session, and `npm run build` with the new routes.
- That a save during an open checkout leaves the stock hold valid.

## For the Vice Head and Saad
- Settings to decide: most addresses per person (20), code messages per hour (5), favourites per business or per person across businesses.
- The older wave brief wanted a second default for billing, favourites that belong to the business, and unavailable products shown in the list.
  The accepted design here differs on all three.
- `PROJECT.md` calls the repository private. The brief says it is public.
