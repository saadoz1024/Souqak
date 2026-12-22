# Backend briefs, pieces 4b and 5 to 9

- Status: ready, not started
- Owner: Backend Vice Head
- Updated: 2026-12-23 Asia/Amman
- Source: the [stock-take](backend-stocktake-2026-12-22.md), section 3, and the Head's function board

A builder gets the common part, plus one piece. The Head opens the sessions.

| Piece | Starts when | Migration | Hours (rough) |
|---|---|---|--:|
| 4b Permission list | Piece 1 is reviewed | `2026-12-24-permissions.sql` | 2 |
| 5 Orders | 1 and 4b are merged | `2026-12-25-orders.sql` | 12 |
| 6 Quotes | 1 and 4b are merged | `2026-12-25-quotes.sql` | 10 |
| 7 Files | 1 and 4b are merged | `2026-12-25-files.sql` | 8 |
| 8 Messages | 1, 2 and 4b are merged | `2026-12-25-messages.sql` | 8 |
| 9 Addresses, profile, lists | 1, 2 and 4b are merged | `2026-12-25-personal.sql` | 7 |

Pieces 5 to 9 do not need each other. Whoever merges later may have to rename the migration, so that the new file always sorts last. The Backend Vice Head does that.

## Common part, for every builder

**Read first:** `AGENTS.md`, `PROJECT.md`, `docs/DEVELOPMENT.md`, `docs/CODE-STYLE.md`, `docs/CODE-APPROVAL.md`, `lib/server/db.ts`, `lib/server/products.ts` as the example to follow, and the evidence named in your piece.

**How to build**

1. Reach the database only through `db.query(identity, sql, values)` for one statement, or `db.transaction(identity, work)` for several. The identity comes from the checked session, never from the request.
2. In SQL, the person is `souqak.request_user()`. Never write `principal = session_user`. Never accept an account id as a parameter that decides access.
3. Writes go through `SECURITY DEFINER` functions with a fixed `search_path`. The app login gets EXECUTE on them and no direct write on tables. Switch on row rules for every new table and revoke PUBLIC.
4. Each action has its own permission, checked on the server and again in the database. Add its name through the permission table from piece 4b, not by editing a constraint. Nobody receives a new business permission automatically. List who needs it.
5. Someone else's record answers exactly like a missing one.
6. Every write that a person can repeat (double click, lost answer) carries a request key. The same key gives the same result. The same key with other content is a conflict.
7. Every record that two people can edit carries a revision. An old revision is refused and nothing is saved.
8. Money is whole halalas. Names, prices and terms that were agreed are copied into the record, so later edits never change them.
9. Without a database setting, the app behaves as before: sample data and closed routes.
10. Leave alone: `package.json`, `db/pilot/migrations.json`, `lib/dashboard-server.ts`, screens, applied migrations and other builders' files.

**Every piece proves with tests on the embedded database:** person A never reads or changes B's records, no person means nothing private, a revoked permission stops the next request, a repeated request changes nothing twice, two simultaneous writers have one winner, a failure half way leaves nothing behind, and migrations run on an empty database. All data is invented.

**Limits:** no secret, no real data, no online service, no spending, no email or SMS, no timer. The new routes stay closed by default. No pull request, merge or release: push the branch and report. No browser runs while this PC serves the demo. Keep 4 GB of memory free and run at most two test files at the same time.

**Report to the Backend Vice Head, under 200 words:** commit, what another builder calls (three lines), tests with counts, permissions added and who needs them, what was not tested, risks. If the piece grows beyond the brief, stop and say so.

## 4b. One permission list

**Why:** the allowed permission names sit in one database constraint on `souqak.memberships` and in one list in `lib/membership.ts`. Pieces 5 to 8 would all rewrite both, and the last one would erase the others. Also, a shopper can reserve and buy only with a separate grant per person and store (`inventory.basket_stock_entitlements`). No normal shopper would ever have one.

**Build**

- Table `souqak.permissions` with the name and its kind, `business` or `shopper`. Fill it with exactly today's names. A membership may hold only `business` names. Replace the constraint with a check against this table.
- `souqak.shopper_allowed(permission)`: true when `request_user()` is a known person and the name is a `shopper` permission that every confirmed account holds. It gives access to the person's **own** records only. The calling function still checks ownership.
- The same split on the server, with a test that both lists are equal.

**Done means:** nobody's access changed. Prove it by comparing the result of every existing gate before and after. Existing database tests pass unchanged.

**Files:** `lib/membership.ts`, one migration, tests. The purchase functions change in piece 5, not here.

## 5. One order record, place an order, simulated payment

**Functions:** WEB-042, WEB-054 (simulated only), WEB-074. **Branch:** `backend/orders`.

**Why:** orders sit in four tables that do not know each other: `souqak.orders`, `dashboard.activity`, `inventory.checkout_orders`, `aftercare_private.orders`. The shopper, vendor and supplier cannot see the same order.

**Read:** `2026-12-21-synthetic-checkout.sql`, `2026-12-15-stock-reservation.sql`, `lib/server/checkout-review.ts`, `basket-price-check.ts`, and the caller at commit `2ad94d0c`, `lib/server/checkout-submission.ts`. Reuse its input checks and outcomes. Do not merge that branch.

**Build**

- One order record: shopper, store, status, revision, delivery address copy, totals, and lines with product id, names in both languages, unit price and quantity as they were at purchase. One store per order. A basket with several stores becomes several orders.
- Place an order from the saved basket. Prices are read in the database at that moment, never taken from the browser. If a price differs from what the shopper reviewed, refuse and say so.
- Order, stock and basket change together or not at all. Keep the existing lock order, so that parallel buyers cannot block each other or oversell.
- Buying needs `shopper.checkout.submit` through `souqak.shopper_allowed`. Change the existing purchase gate to it. A revoked or unknown person is refused.
- Simulated payment: succeed, fail or be abandoned. It is marked as simulated in the data. No card field exists anywhere. Failure returns the stock once.
- An unpaid order can be expired by calling a function. The waiting time is a setting. Saad has not decided it (decision 6, recommended 15 minutes), and nothing calls the function on a timer.
- Reading: the shopper sees own orders. The vendor sees orders of the active store with an order permission, without the shopper's other orders.

**Do not build:** accept, decline, ship (11), cancel and return (15), money ledger (16). Leave the four old tables and their readers working. Write in the report how each will move over.

**Done means also:** dropping the answer after saving and repeating the request returns the same order, with one stock change and one payment. Two shoppers racing for the last unit: one wins.

**Files:** `lib/server/orders.ts`, `lib/server/checkout-submission.ts`, routes under `app/api/orders`, one migration, tests.

## 6. Quotes between a vendor and a supplier

**Functions:** VEN-030, VEN-059, SUP-004, SUP-006, SUP-007, SUP-024. **Branch:** `backend/quotes`.

**Read:** `lib/server/supplier-quote.ts` (reuse its calculation and limits), `lib/server/directories.ts`, `2026-12-13-directory-consent.sql`.

**Build**

- A vendor asks a listed supplier for a quote with products and quantities. The supplier must be visible to that vendor in the directory at that moment. Contact details are not revealed.
- The supplier prepares a draft (lines, unit prices, delivery time, expiry date), sends it, and can send a revised version. Sent versions never change. A draft is invisible to the vendor.
- The vendor accepts or rejects the **latest, unexpired** version only. A new version replaces the old offer. A second, different decision is refused.
- A supplier may also start a quote for a vendor they already have a request from (SUP-004). An empty selection is refused.
- Totals are calculated on the server. "Sent" means visible in Souqak. No email or message goes out.

**Permissions:** separate ones for asking, deciding, preparing and sending. Each side sees only its own quotes.

**Do not build:** the purchase order that follows an accepted quote. Report what it would need.

**Done means also:** accepting while the supplier sends a revision has one clear result, and the expiry is checked by the database clock.

**Files:** `lib/server/quotes.ts`, routes under `app/api/quotes`, one migration, tests.

## 7. File upload, private storage on this PC, opening with permission

**Functions:** WEB-037, VEN-019, VEN-068, SUP-018. Keep ACC-010 and ACC-011 true. **Branch:** `backend/files`.

**Read:** `lib/server/documents.ts`, `document-service.ts`, `document-metadata-read.ts` and the three `document-*` migrations. Extend that model. Do not start a second one.

**Build**

- Upload of PDF, JPEG and PNG up to 5 MB, the limits the database already has. Check the real content, not the name or the type the browser states. Strip location and camera data from product pictures.
- Storage behind a small interface (put, open, remove), with a folder on this PC as the only implementation. The folder comes from a setting and lies outside the repository and the public web folder. The stored name is random. The person's file name is only a label.
- A file belongs to one product, business application or manufacturing request. Opening goes through the server, which checks the permission every time. No permanent public link to a private file.
- Pictures of published products of active stores may be opened by guests. Everything else needs a signed-in person with permission. This follows the approved guest catalogue rule and nothing more.
- Order of a product's pictures, one main picture, replace, and withdraw. A withdrawn file stays closed after a restart.
- A file half written, or without a database row, is never served.

**Security points to test:** path tricks in names, a web page disguised as a picture, a file larger than stated, a compressed picture that explodes in memory, response headers that stop the browser from running content.

**Known limit:** there is no virus scanner. Existing data has a `scan` state. Do not mark a file as clean without a scan. Agree with the Backend Vice Head how a private file is shown until a scanner is chosen.

**Files:** `lib/server/files.ts`, routes under `app/api/files`, one migration, tests. If an image library is needed, ask first: only one person changes `package.json`.

## 8. Messages: send, save, read state

**Functions:** VEN-010, VEN-033, SUP-028, INV-019, INV-021, WEB-082. **Branch:** `backend/messages`.

**Read:** `lib/server/local-conversations.ts`, `local-conversations-authority.ts`, `local-conversation-reconnect.ts`, `lib/conversations-contract.ts`. Keep the contract's shape where it fits. Real messages have one text, not an Arabic and an English one.

**Build**

- Conversations with named participants, each one a person acting for themselves or for a business. Only participants read or write. A person who leaves the business loses access at the next request.
- Who may start one: a shopper with an active store, a vendor and a supplier who see each other in the directory, an investor with a store that currently consents. The database checks the relationship at the start and again at each send. Withdrawn consent stops new messages and keeps the old ones readable.
- A vendor may answer a shopper but may start only when the shopper has an order with that store. Until piece 5 is merged, refuse that start.
- Send with a request key, list in pages, continue after the last message seen, and save read state per person.
- Plain text with a length limit. Links stay text. Phone numbers and email addresses of the other side are not exposed by the system.
- A limit on messages per person per minute.

**Do not build:** files in messages, email or SMS copies, live push.

**Done means also:** two people sending at once appear in the same order for both, and a lost answer followed by a retry stores one message.

**Files:** `lib/server/messages.ts`, routes under `app/api/messages`, one migration, tests.

## 9. Addresses, profile, saved products, watchlist, favourites

**Functions:** WEB-052, WEB-079, WEB-085, WEB-040, INV-018, VEN-029. **Branch:** `backend/personal-records`.

**Read:** `lib/server/shopper-basket.ts` and `local-saved-items.ts` (saved products already live in the basket tables: reuse them), `lib/demo-investor.ts` for the watchlist shape, `lib/server/directories.ts`.

**Build**

- Address book: add, edit, delete, one default for delivery and one for billing. Saudi address fields, with validation messages per field. Deleting the default leaves no hidden default.
- Give piece 5 one function that returns an own address as a copy for an order. A later edit or deletion never changes an order.
- Profile: display name and language. Email, phone and password are refused here, because they need the verified flows in `auth.ts`.
- Saved products: a route to add, remove and list. A product that is no longer public shows as unavailable, without its data.
- Investor watchlist: add, remove, list. When a store withdraws consent, its figures disappear from the next read and the entry says "no longer available". It must never look like zero performance.
- Vendor's favourite suppliers, separate from shopper favourites. They belong to the business, not to the person.

**Guests:** this piece stores nothing for guests.

**Files:** `lib/server/addresses.ts`, `profile.ts`, `lists.ts`, routes under `app/api/account`, one migration, tests.

## Points for the Head before the wave starts

1. **Shopper permission.** Recommended: every confirmed account holds the shopper permissions for its own basket, orders, addresses and messages. Today's code wants a grant per person and store. This is an access rule, so it needs a recorded yes before piece 4b is merged.
2. **Uploads and messages.** The function board says actual uploads (VEN-068) and actual messages (WEB-082, SUP-028, INV-021) need separate approval. Pieces 7 and 8 store invented data on this PC only, with closed routes. Please confirm that this is covered.
3. **Virus scanning** for uploaded files has no provider. Needed before any real file.
