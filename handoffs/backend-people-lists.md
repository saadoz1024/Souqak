# Backend piece 9: address book, profile, saved products, favourites, watchlist

- Status: active. The address book with the delivery copy is done and accepted by the Vice Head. The profile has its SQL, but no server
  code and no test yet. The lists are designed only.
- Branch and worktree: `backend/people-lists`, with `backend/base` merged in up to 7557ae04. Base has moved on since.
- Commits: `1c073063` is finished work and can be joined. The commit after it adds the untested profile SQL.
- Reports go to the Backend Vice Head, `mcp:launch:602df76166f1de7a3c40512bf38f329f5196ff4c28766a71d6bed5ba647e349e`.
- Rules for all pieces: `D:/Souqak-Setup/backend/BRIEF.md`. It changes during the day, so read it again first. Updated: 23 December 2026.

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
1. `git fetch origin && git merge origin/backend/base`. It brings Souqak staff and soon `lib/server/route.ts` from piece 2 (`stop`,
   `readJson`, `send`, `failed`). **Asked by the Vice Head:** put that file in the place of `reply`, `readJson` and the origin checks in
   `lib/server/own-records.ts`. `createRoute`, `call` and the field checks may stay on top. Answers are `{ result }` or
   `{ error, fields | revision | field }`. "Saved or not, nobody knows" is called `unconfirmed`.
2. Write `lib/server/profile.ts`, its routes and tests (below). Push. Tell piece 2 that `rememberEmail` exists, and in which file:
   `mcp:launch:8c25533d83ca5c786eae1d3a475c5bba8f1a293110a8dc1e836e0494ee895b0e`.
3. Write `lib/server/lists.ts`, its SQL, routes and tests (below). Push.
4. Break checks on purpose, run every suite, update this file, send the last report (under 200 words).

## Profile: the SQL is in the migration, the rest is to be written
SQL functions, all for `sq_shopper`: `read_profile()`, `change_profile(revision, fields)`, `remember_email(address)`,
`request_phone_code(key, phone, digest, lifetime_ms, sends, window_ms)`, `forget_phone_code(key)`, `confirm_phone(key, digest, tries)`.
They apply to an empty database. **None of them has been called by a test.**

What `profile.ts` must do:
- `readProfile`, and `editProfile(shopper, revision, input)` that changes only the given fields. `fullName` (200, empty is `required`),
  `country` (two capital letters that `Intl.DisplayNames` knows), `language` (`ar`, `en`), `birthDate` (a real day from 1900-01-01 to today
  in Riyadh, or null). `phone`: null removes it, the same number is fine, another one answers `confirm_first`. `email` is `not_supported`.
- `requestPhoneCode(shopper, sendSms, key, phone)`: six digits from `randomInt`, digest = SHA-256 of `account:key:code`. Send only when the
  database answers `send: true`. When sending fails, call `forget_phone_code` and answer `unavailable`. Limits: `limits.contactChangeMs` and
  `limits.attempts` from `auth.ts` for the code, and `limits.attempts` messages an hour per person and per number.
- `confirmPhone(shopper, key, code)`: Arabic digits are fine. Answers `expired` or `invalid` on `code`. A repeat after success is `ok`.
- `sendSms` is a small interface with a **simulated** sender whose name says so. It keeps messages in memory and logs no number or code.
- `rememberEmail(person: Person, email: string): Promise<unknown>`, agreed with piece 2: it gets the trimmed, lower-case address after every
  sign-in and after a confirmed change, and must be safe to call every time. The SQL compares the hash and ignores a foreign address.
- `call` in `own-records.ts` still needs the outcome `wait` (429 with `retryAfterMs`) and the field errors `confirm_first`, `unchanged`, `expired`.
- Orders, products bought and total payments: a function passed in by pieces 5 and 17. Until then the profile answers null for them.
- Photo: piece 7 attaches files to a record (`souqak.attach_files`, header of its migration `2026-12-23-shared-files.sql`). When it is in base:
  add a purpose `profile-picture` for a person, a gate `souqak.profile_files` and the call. Until then a photo is `not_supported`.
- Routes: `GET` and `POST /api/account/profile`, `POST /api/account/profile/phone`.

The person contract has no session, so a phone code is tied to the `key` that only the asking browser knows, and to the account.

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
| `node tools/test-db.mjs migrations` | applies all. The pilot list check fails until the Vice Head adds the line |

## Not tested or not certain
- Two people saving at the very same moment. The embedded database has one connection, so the locks need a run on GitHub's PostgreSQL.
- The routes with a real session, and `npm run build` with the new routes.
- That a save during an open checkout leaves the stock hold valid.

## For the Vice Head and Saad
- Settings to decide: most addresses per person (20), code messages per hour (5), favourites per business or per person across businesses.
- The older wave brief wanted a second default for billing, favourites that belong to the business, and unavailable products shown in the list.
  The accepted design here differs on all three.
- `PROJECT.md` calls the repository private. The brief says it is public.
