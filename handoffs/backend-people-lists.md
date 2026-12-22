# Backend piece 9: address book, profile, saved products, favourites, watchlist

- Status: active. Step 1 is built and tested: the address book and the delivery copy for orders. Profile and lists are next.
- Branch and worktree: `backend/people-lists`, with `backend/base` merged in up to 7557ae04.
- Reports go to the Backend Vice Head. Updated: 23 December 2026.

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
(`{ action: "edit" | "default" | "delete", revision, address? }`). Every answer is the whole book, `{ addresses: [...] }`, because a
change can also move the default of another address and raise its version.

**Rules:** the first address is the default. The default moves only when another address takes it, or to the newest one left when it is
deleted. The `key` of "add" becomes the id: the same key adds once, with other words it answers `used`, and after a deletion `missing`.
City is text, because no list of Saudi cities is decided. The building types besides "office" are the builder's choice.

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

`D:/Souqak-Setup/backend/BRIEF.md` holds the rules for all pieces: read it first. It says no subagents and no workflows, the queue
for heavy commands, the migration name, and the permissions table (`souqak.permissions`, `souqak.shopper_allowed(name)`,
`shopperActions` and `shopperPermits` in `lib/membership.ts`). That table was not in `backend/base` yet when this was written.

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

## What the code already has
- **Saved products have a home:** `souqak.shopper_items.saved`, the same row as the basket line (key: account and slug, bound to
  product and store). `shopper-basket.ts` writes it and needs the basket version. `local-saved-items.ts` only filters that read.
  A second table would make two truths.
- `shopper_items` has no date, so "newest first" is not possible yet.
- "On sale" means present in `souqak.shopper_catalog`: published, and the store is active. Archived products are never published.
- Checkout compares `shopper_baskets.revision`, so raising it for a heart would spoil an open checkout.
- **Suppliers:** `directory.profiles`, kind `supplier`, visible when `active`, `listed` and the store is active. The public id is
  `item->>'id'`. It is never the store id and can change, so keep the profile's own key inside and send out only the public id.
  `directory.snapshot` needs a read-only transaction and its own entitlement rows.
- **Investors:** no table says that a store agreed to be shown to investors. The current list is sample data in `dashboard.activity`.
  `souqak.stores` has only an id and `active`, no name.
- **Email:** `auth_private.accounts.email_key` is the SHA-256 of the trimmed, lower-case address. The address itself is stored nowhere,
  so W002 and W045 cannot show it today.
- **Contact change:** `requestContactChange(session, password, newEmail)` and `confirmContactChange(session, code)` in `auth.ts`.
  They accept email addresses only, and refuse a phone number. Confirming ends every session. An occupied address is never disclosed.
- No creation date exists for an account. `auth_private.confirm` adds the `souqak.identities` row.
- Pattern to follow: `products.ts` with functions that return `{outcome, ...}`. For the test, the lease and pool in
  `tests/app-database.mjs` run the real `db.ts` on PGlite with the app login, which is closer to real use than a stand-in.

## Proposed design (nothing here is built or tested)
**All tables:** row rules on, no direct grants, only `SECURITY DEFINER` functions. Person = `souqak.request_user()`.
Shopper functions are granted to `sq_shopper`, business functions to `sq_member`.
Permissions: `shopper.address.own`, `shopper.profile.own`, `shopper.saved.own` (shopper); `vendor.favorite.own`,
`investor.watchlist.own` (business).

1. **Addresses:** the W040 fields, plus a version and a unique index that allows one default per person. The first address becomes the
   default. Deleting the default makes the newest remaining one the default, in the same transaction. Adding takes a key, so a double
   click adds one. Postal code five digits, phone stored as `+9665########`. The phone of an address is the receiver's and needs no code.
2. **Delivery choice:** a SQL function that returns a full copy of the delivery and billing address for the current person only, and a
   server function that takes the order's open `query`, so the copy and the order are saved together. Pickup needs only billing.
   Shipping prices come from piece 11.
3. **Profile:** one row per identity, made by a trigger on `souqak.identities` and filled for existing ones, which also gives "since".
   Deleting an identity must delete the row, or older tests may break.
   Email: keep the current and the requested address. The one whose hash equals `email_key` is the confirmed one. A new address can
   then never show before its code is used, and nothing has to be written after the code.
   Phone: the same rules as the email change (newest code only, five minutes, tied to the session, limited tries, limits imported from
   `auth.ts`) in an own table, with a simulated SMS.
   Photo: an id without a link (piece 7). Orders, products bought and total payments: passed in as a call (pieces 5 and 17).
4. **Saved products:** the existing row. Lock the basket row, do not raise its version, add a `saved_at` column. Match by product id, so
   a changed slug cannot save one product twice.
5. **Favourite suppliers and watchlist:** key = person, business, target, so a person in two businesses keeps them apart. Adding a
   supplier must not open one that the person may not see in the directory.
6. **Lists:** page and size (10 or 20 on the screens) with the total, and a count of saved things that are hidden now.
7. **History:** who, when, which fields changed. Not the old values: they are personal data.
8. **Routes:** closed with 404 without a database, as the products route. Check first that piece 20 does not use the same paths under
   `app/api/account`.

## For the Backend Vice Head
1. The existing contact-change code cannot confirm a phone number. Point 3 above adds that without touching `auth.ts`.
2. The sign-in route must pass the typed email once, so that the profile can keep it. The database accepts it only when the hash matches.
3. The watchlist needs the store's consent from piece 18. Until then one small function decides, and it can only check `active`.
4. Store names for the watchlist come from the store settings piece.
5. `PROJECT.md` calls the repository private. The brief says it is public. The older text needs fixing.
6. For Saad, as settings: most addresses per person (proposed 20), and favourites per business or per person across businesses.

## Next step
1. Run `git fetch origin && git merge origin/backend/base`, and look for `2026-12-23-permissions.sql`.
2. Check `node_modules`: `npm ci` was started through the queue and may be incomplete. Run it again if `node_modules/.bin/tsc` is missing.
3. Write the migration and `addresses.ts` with the delivery choice first, because piece 5 waits for it. Test, push, send the first report.
4. Then the profile, then the lists. Break one check on purpose, see the test fail, and put it back.

## Not tested or not certain
- Nothing was run: no type check, no database, no test. Everything above comes from reading.
- That a save during an open checkout leaves the stock hold valid must be proven by a test.
- `node tools/test-db.mjs migrations` should fail for any new migration until the Vice Head adds its line to `db/pilot/migrations.json`.
- No other piece had pushed work when this was written, so names for joining are proposals.
