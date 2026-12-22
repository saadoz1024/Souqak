# Backend stock-take, 22 December 2026

Read from `origin/main` at `d45120e6`, 784 distinct branch tips on this PC and GitHub, and the open pull requests. Reading only. No code, tests, browser or database were run.

**The short version.** Much of the server code exists, but almost none of it is connected. The app has no permanent accounts, no database driver in its package and no payment, shipping or file storage. No journey works from start to finish for a real signed-in person with saved data. The clickable demo uses sample data in the browser and does not change this.

## 1. What exists, by area

- **On main** means the server code is merged. It does not mean the screen uses it.
- **Database code** means it is written for PostgreSQL. **Sample** means invented records in memory.
- Screen numbers come from the Head's screen list (`docs/function-board/figma-audit/screens.tsv`). A screen can appear on several lines.

### Website

| Capability | State | Data | Screens | Functions | Evidence |
|---|---|---|---|---|---|
| Catalogue: browse, search, filters, offers, product page | On main | Database code | W001 W003 W005 W006 W022 W031 W033 W034 W036 W038 | WEB-007 WEB-013 WEB-017 WEB-018 WEB-020 WEB-023 WEB-024 WEB-025 WEB-026 WEB-027 WEB-028 WEB-030 WEB-035 WEB-056 WEB-057 | `app/api/catalog`, `lib/server/catalog-connection.ts`. Can run on PostgreSQL through `scripts/local-catalog.mjs` |
| Basket saved to the account, guest basket import | On main | Database code | W008 W022 W028 W036 W037 W038 | WEB-039 WEB-047 WEB-048 WEB-063 WEB-068 WEB-071 WEB-072 | `lib/server/shopper-basket.ts`, `basket-import-recovery.ts` |
| Saved products on the account | On main | Database code | W002 W010 W022 W029 W031 W034 | WEB-021 WEB-040 WEB-062 | `lib/server/local-saved-items.ts`. No route on main |
| Basket price check | On main | Database code | W036 W037 | WEB-050 WEB-073 | `lib/server/basket-price-check.ts`. PostgreSQL adapter only on branch `api/web-050-native-price-adapter` `53a96572` |
| Choose basket lines by seller | On main | Database code | W036 | WEB-049 | `lib/server/shopper-basket-selection.ts`. No route on main |
| Review the order before buying | On main | Database code | W008 W028 W036 W039 W044 | WEB-053 | `lib/server/checkout-review.ts`. Runs only from `tools/local-order-review.ts` |
| Read the result of an order attempt | On main | Sample | W043 W044 | WEB-055 | Route `local-shopper/checkout-outcome` is on main and closed. Pages are in PR #68, which conflicts |
| Order list and order details | On main | Database code | W002 W044 W046 W047 W048 | WEB-060 WEB-061 | `lib/server/shopper-order-reader.ts`. Routes on main are closed. Pages in PR #68 |
| Cancel an order | On main | Database code | W047 | WEB-065 | `local-shopper-cancellation-repository.ts`. No route on main. Sample-data route on `api/web-065-fixture-replay` `51cb9822` |
| Ask for a return | On main | Database code | W048 | WEB-066 | `local-shopper-return-repository.ts`. No route on main. Sample-data route on `api/web-066-fixture-replay` `d84c351b` |
| See the account profile | On main | Sample | W002 W045 | WEB-059 | `app/customer/test`, sample person only |
| Place an order | Built, not merged | Database code | W022 | WEB-042 WEB-074 | The SQL is on main. Its server caller `checkout-submission.ts` is only on `verify/checkout-basket-reader-23ac9b8` `2ad94d0c`. No route anywhere |
| Result pages (page 1, 2, 3) | Built, not merged | Sample | W031 W034 | WEB-019 | PR #25, conflicts with main |
| Product options, such as size and colour | Missing | None | V061 V062 W022 W036 W038 | WEB-038 WEB-078 VEN-071 | No option table. `26b8e3b3` is a test fixture only |
| Technical specifications and warnings | Missing | None | W022 W023 W025 W031 W034 | WEB-031 WEB-043 WEB-045 | No stored fields or filter |
| Product reviews | Missing | None | W024 W029 | WEB-044 WEB-083 | No server code found on main or any branch |
| Address book and delivery choice | Missing | None | W036 W039 W040 W041 W042 W050 | WEB-052 WEB-079 | No server code found on main or any branch |
| Gift choice | Missing | None | W036 | WEB-051 | Browser preview only |
| Edit the profile | Missing | None | W045 | WEB-085 | No server code found on main or any branch |
| Delivery speed filter | Missing | None | W031 W034 | WEB-029 | Needs shipping data |
| Separate shipments and refund progress | Missing | None | Not mapped | WEB-075 WEB-076 | No server code found on main or any branch |
| Store pages and home offers from stored data | Missing | None | W001 W033 W034 W035 | WEB-009 WEB-010 WEB-014 WEB-015 WEB-016 | Fixed text in the code today |
| Help topics | Missing | None | W051 | WEB-081 | Fixed demo page only |

### Vendor

| Capability | State | Data | Screens | Functions | Evidence |
|---|---|---|---|---|---|
| Home numbers and order list | On main | Database code | V010 V011 V012 V016 V053 | VEN-003 VEN-004 VEN-005 | `lib/server/dashboard-repository.ts`. The app itself uses sample data |
| See and publish products | On main | Database code | V015 V054 V055 V056 V060 | VEN-013 VEN-014 VEN-015 | `souqak.publish_product`. The app publishes one sample product |
| See and correct stock | On main | Database code | V059 | VEN-054 | `app/api/vendor/inventory`, answers 404 until a launcher supplies the database |
| Hold and release stock for an order | On main | Database code | Not mapped | VEN-051 VEN-052 | `lib/server/stock-reservation.ts`. Nothing in the app calls it |
| Store look: edit, draft, publish, restore | On main | Database code | V048 | VEN-039 VEN-074 VEN-075 VEN-076 VEN-077 VEN-078 VEN-079 VEN-080 VEN-081 | `app/api/vendor/appearance`, `merchant-appearance.ts`. Draft and publish are saved, off by default |
| Find and compare suppliers | On main | Database code | V030 V031 V032 | VEN-026 VEN-027 VEN-028 | `lib/server/directories.ts`. The app uses sample data |
| Customer list and history | Built, not merged | Sample | V013 V014 | VEN-008 VEN-009 | `t3/vendor-d-auth-alignment-86c190d` `4069a3e1` |
| Block a customer, preview only | Built, not merged | Sample | V014 V015 | VEN-011 | Same branch `4069a3e1` |
| Sales and payment summary | Built, not merged | Sample | V010 V053 | VEN-007 | `t3/vendor-d-database-resume-6c65b58a` `5f8b0a24`. No database source connected |
| Read plan and invoices | Built, not merged | Sample | V049 | VEN-040 | Same branch `5f8b0a24` |
| Digital orders and best sellers | Built, not merged | Sample | V021 V022 V023 | VEN-023 VEN-024 | Same branch `5f8b0a24` |
| Product statistics | Built, not merged | Sample | V054 | VEN-062 | Same branch `5f8b0a24` |
| See return requests | Built, not merged | Sample | Not mapped | VEN-053 | `verify/ven-053-retained-candidates` `24d2bfc4`. Approving a return is missing |
| Create and edit a product | Missing | None | V054 V057 V059 V060 V061 V062 | VEN-017 VEN-018 VEN-020 VEN-060 | PR #72 is a price preview screen only |
| Unpublish, archive, delete a product | Missing | None | V054 V055 | VEN-049 VEN-050 VEN-061 | No server code found on main or any branch |
| Categories, brands, tags, attributes | Missing | None | V024 V025 V026 V027 V028 V029 | VEN-021 VEN-022 | No server code found on main or any branch |
| Accept, decline and ship order lines | Missing | None | V012 | VEN-055 VEN-056 | No server code found on main or any branch |
| Stock count correction and returned units | Missing | None | Not mapped | VEN-057 VEN-058 | Written plan in `backend.md`, no code |
| Store profile, branches, other settings | Missing | None | V006 V007 V043 V046 V047 V048 V050 V051 V052 | VEN-002 VEN-038 VEN-067 | No server code found on main or any branch |
| Store application and setup progress | Missing | None | V001 V002 V003 V004 V005 V006 V007 V008 V009 V010 V016 V017 V053 | VEN-001 VEN-006 | Screens only, PR #44 conflicts |
| Coupons | Missing | None | V016 | VEN-072 VEN-073 | No server code found on main or any branch |
| Ask for and accept a supplier quote | Missing | None | V031 V032 | VEN-030 VEN-059 | No server code found on main or any branch |
| Favourite suppliers | Missing | None | V030 V031 | VEN-029 | Browser only |
| Export customers and products | Missing | None | V013 V056 | VEN-012 VEN-070 | No server code found on main or any branch |
| Investment visibility and enquiries | Missing | None | V033 V034 | VEN-047 VEN-048 VEN-069 | No server code found on main or any branch |
| Change plan or billing method | Missing | None | V049 | VEN-066 | No server code found on main or any branch |
| Store menu, fonts, advanced look | Missing | None | Not mapped | VEN-082 VEN-083 VEN-084 | `lib/server/appearance.ts` accepts theme, text, sections and products only |
| Health of digital code providers | Missing | None | V021 V022 V023 | VEN-025 | No server code found on main or any branch |

### Supplier

| Capability | State | Data | Screens | Functions | Evidence |
|---|---|---|---|---|---|
| Home, quotes, orders, products lists | On main | Database code | S001 S002 S003 S009 S010 | SUP-001 SUP-003 SUP-008 SUP-012 | `dashboard-repository.ts`. The app uses sample data |
| Calculate a quote | On main | Sample | S004 S007 | SUP-005 | `app/api/supplier/quote-preview`, saves nothing |
| Find factories | On main | Database code | S014 S015 | SUP-014 SUP-015 | `directories.ts`. The app uses sample data |
| Exact order quantities and totals | Built, not merged | Database code | S010 S011 | SUP-009 | `integrations/sup-009-authenticated-route` `ea61c66a`. Its SQL is on main. PR #26 fixes the screen totals |
| Wallet balance, history, payout preview | Built, not merged | Sample | S001 S012 S013 | SUP-002 SUP-021 SUP-022 | `verify/sup-021-022-closed` `8f7aa220`. No data source connected |
| Prepare, send and revise a quote | Missing | None | S003 S004 S005 S006 S007 | SUP-004 SUP-006 SUP-007 SUP-024 | No server code found on main or any branch |
| Change or reject an order, notes, timeline | Missing | None | S011 | SUP-010 SUP-026 SUP-027 | No server code found on main or any branch |
| Send a manufacturing request | Missing | None | S015 S016 S018 | SUP-016 SUP-017 SUP-019 SUP-020 | Browser drafts only |
| Confirm a received batch | Missing | None | Not mapped | SUP-025 | No server code found on main or any branch |
| Export orders | Missing | None | S010 | SUP-030 | No server code found on main or any branch |

### Factory

| Capability | State | Data | Screens | Functions | Evidence |
|---|---|---|---|---|---|
| Home, requests, quotes, products lists | On main | Database code | F001 F002 F003 | FAC-001 FAC-002 FAC-003 FAC-007 FAC-008 FAC-009 FAC-010 | `dashboard-repository.ts`. The app uses sample data |
| Request specifications and timeline | On main | Sample | F003 | FAC-011 | `lib/demo-policy.ts` |
| Send a quote | Missing | None | F003 | FAC-013 | Browser draft only |
| Reject a request | Missing | None | F003 | FAC-017 | No server code found on main or any branch |
| Plan production, record progress, hand over | Missing | None | Not mapped | FAC-015 FAC-016 | No server code found on main or any branch |
| Revenue and most requested products | Missing | None | F001 | FAC-005 FAC-006 | No server code found on main or any branch |

### Investor

| Capability | State | Data | Screens | Functions | Evidence |
|---|---|---|---|---|---|
| Home, stores, opportunities | On main | Database code | I001 I003 | INV-001 INV-003 INV-006 INV-007 | `dashboard-repository.ts`. The app uses sample data |
| Compare stores, growth, products, trends | On main | Sample | I001 I002 I005 | INV-004 INV-009 INV-010 INV-011 INV-012 INV-013 INV-014 | `lib/demo-investor.ts`, invented figures |
| Read the watchlist | On main | Sample | I003 I005 | INV-017 | `app/api/local-investor/watchlist` |
| Save the watchlist, explain a removed store | Missing | None | I003 | INV-018 | No server code found on main or any branch |
| Figures from real orders, with store consent | Missing | None | I001 | INV-005 | Ranking and all comparison figures need this source |
| Plan limits | Missing | None | I004 | INV-008 | No server code found on main or any branch |
| Full report and export | Missing | None | I002 I005 | INV-020 INV-022 | PR #22 is the report screen only |

### Shared: accounts

| Capability | State | Data | Screens | Functions | Evidence |
|---|---|---|---|---|---|
| Register, sign in, recover, sign out | On main | Sample | V004 W002 W004 W011 W012 W013 W014 W015 W016 W017 W018 W019 W020 W021 W045 | WEB-001 WEB-002 WEB-003 WEB-004 WEB-005 WEB-012 ACC-001 ACC-014 | `lib/server/auth.ts`. Kept in memory, lost at every restart |
| Choose the active business | On main | Sample | V017 | ACC-002 ACC-017 | `lib/server/actor.ts` |
| Change email or phone | On main | Sample | W045 | ACC-003 | `lib/server/auth.ts` |
| Permanent accounts and sessions | Missing | None | All | None on the board | No account, password or session table in `db/migrations` |
| Password change, two-step sign-in, sessions, keys | Missing | None | V044 V045 V046 V047 | VEN-041 VEN-042 VEN-043 VEN-044 | No server code found on main or any branch |

### Shared: permissions

| Capability | State | Data | Screens | Functions | Evidence |
|---|---|---|---|---|---|
| Permission checks on server and in database | On main | Database code | All | None on the board | `lib/membership.ts`, row rules in `db/migrations` |
| Team: invite, accept, change, remove, history | On main | Database code | Not mapped | ACC-004 ACC-005 ACC-006 ACC-007 ACC-008 ACC-009 | `team-repository.ts`, `app/api/vendor/handover`. Answers 404 until a launcher supplies the database |
| Consent to be listed in directories | On main | Database code | Not mapped | ACC-012 ACC-013 | `directory-consent.sql`, `directory-reconsent.sql` |
| Souqak staff: applications, listings, support, disputes | Missing | None | Not mapped | OPS-001 OPS-002 OPS-003 OPS-004 OPS-009 | A listing reviewer candidate exists on the Mac only, see section 5 |

### Shared: payments

| Capability | State | Data | Screens | Functions | Evidence |
|---|---|---|---|---|---|
| Pay for an order, saved methods | Missing | None | W041 W042 W049 | WEB-054 WEB-080 | No provider code, no simulated step |
| Money ledger, wallets, withdrawals, matching | Missing | None | S013 V018 V019 V020 | VEN-045 VEN-046 VEN-063 SUP-029 OPS-005 OPS-008 | No server code found on main or any branch |

### Shared: shipping

| Capability | State | Data | Screens | Functions | Evidence |
|---|---|---|---|---|---|
| Services, prices, custom carrier | Missing | None | V037 V038 V039 V041 V043 | VEN-035 VEN-036 VEN-065 | No server code found on main or any branch |
| Tracking | Missing | None | V037 V040 V042 | VEN-037 | No server code found on main or any branch |

### Shared: chat

| Capability | State | Data | Screens | Functions | Evidence |
|---|---|---|---|---|---|
| Read conversations, continue after reconnecting | On main | Sample | F003 I006 S008 V036 | VEN-032 SUP-023 INV-015 INV-016 FAC-014 ACC-015 | `app/api/local-conversations`, fixed sample threads |
| Send and save messages | Missing | None | I005 I006 S008 V014 V036 W033 W047 W048 | VEN-010 VEN-033 SUP-028 INV-019 INV-021 WEB-082 | No server code found on main or any branch |

### Shared: notifications

| Capability | State | Data | Screens | Functions | Evidence |
|---|---|---|---|---|---|
| Read notification lists | On main | Database code | F001 I001 S001 V035 | VEN-031 SUP-013 INV-002 FAC-004 | `dashboard-repository.ts`. The app uses sample data |
| Open a notification from the header | Built, not merged | Sample | Not mapped | ACC-018 | `api/acc-018-notification-dispatch` `5264bf45` |
| Saved read state and preferences | Missing | None | V035 W002 W008 W009 W010 | ACC-016 VEN-034 VEN-064 WEB-011 | No server code found on main or any branch |
| Send email and SMS | Missing | None | All | None on the board | Only a local test inbox |

### Shared: files

| Capability | State | Data | Screens | Functions | Evidence |
|---|---|---|---|---|---|
| File details and withdrawal | On main | Database code | F003 S011 | SUP-011 FAC-012 ACC-010 ACC-011 | `document-service.ts`. No file is stored or opened |
| Upload, store and open images and documents | Missing | None | S017 V008 V051 V058 W022 W027 | WEB-037 VEN-019 VEN-068 SUP-018 | No server code found on main or any branch |

### Shared: foundation

| Capability | State | Data | Screens | Functions | Evidence |
|---|---|---|---|---|---|
| Backup and restore rehearsal | On main | Database code | Not mapped | OPS-006 | `tests/recovery-rehearsal.mjs`, Mac only |
| App connected to a database | Missing | None | All | None on the board | `pg` is not in `package.json`. Database code expects one database login per person, which cannot serve public customers |
| One order record used by everyone | Missing | None | All | None on the board | Orders sit in four unrelated tables: `souqak.orders`, `dashboard.activity`, `inventory.checkout_orders`, `aftercare_private.orders` |
| Database tests on every pull request | Missing | None | All | None on the board | `pr-checks.yml` runs the unit tests only |

## 2. Counts

Each line in section 1 is one server capability. "On main" is split by what the code can use.

| Area | On main | of which database code | of which sample data only | Built, not merged | Missing | Total |
|---|--:|--:|--:|--:|--:|--:|
| Website | 11 | 9 | 2 | 2 | 10 | 23 |
| Vendor | 6 | 6 | 0 | 7 | 15 | 28 |
| Supplier | 3 | 2 | 1 | 2 | 5 | 10 |
| Factory | 2 | 1 | 1 | 0 | 4 | 6 |
| Investor | 3 | 1 | 2 | 0 | 4 | 7 |
| Shared: accounts | 3 | 0 | 3 | 0 | 2 | 5 |
| Shared: permissions | 3 | 3 | 0 | 0 | 1 | 4 |
| Shared: payments | 0 | 0 | 0 | 0 | 2 | 2 |
| Shared: shipping | 0 | 0 | 0 | 0 | 2 | 2 |
| Shared: chat | 1 | 0 | 1 | 0 | 1 | 2 |
| Shared: notifications | 1 | 1 | 0 | 1 | 2 | 4 |
| Shared: files | 1 | 1 | 0 | 0 | 1 | 2 |
| Shared: foundation | 1 | 1 | 0 | 0 | 3 | 4 |
| **All** | 35 | 25 | 10 | 12 | 52 | 99 |

The same count by function on the Head's board (265): 117 on main, 17 built and not merged, 113 missing, 16 need no server, 2 optional AI. Every function is placed once.

## 3. Order of work

Hours are my rough judgement for one builder, including tests and fixes after review. They are not based on measured times. Waiting for decisions and outside providers is not included.

| # | Piece | Hours | Files it owns | Must come first | When |
|--:|---|--:|---|---|---|
| 1 | One safe database connection for the whole app, with the signed-in person set per request | 10 | `lib/server/db.ts`, one migration | Nothing | Now |
| 2 | Permanent accounts, sessions and recovery | 10 | `lib/server/account-store.ts`, one migration | Nothing. Joins 1 at the end | Now |
| 3 | Database tests on every pull request, `pg` added to the app | 3 | `pr-checks.yml`, `package.json`, lock file | Nothing | Now |
| 4 | Create, edit, unpublish and archive a product | 8 | `lib/server/products.ts`, one migration | Nothing. Joins 1 at the end | Now |
| 5 | One order record, place an order, simulated payment step | 12 | `lib/server/orders.ts`, `checkout-submission.ts`, one migration | 1 | Second |
| 6 | Quotes between vendor and supplier: draft, send, revise, accept | 10 | `lib/server/quotes.ts`, one migration | 1 | Second |
| 7 | File upload, private storage on this PC, opening with permission | 8 | `lib/server/files.ts`, one migration | 1 | Second |
| 8 | Messages: send, save, read state | 8 | `lib/server/messages.ts`, one migration | 1, 2 | Second |
| 9 | Address book, profile, saved products, watchlist, favourites | 7 | `lib/server/addresses.ts`, `profile.ts`, `lists.ts`, one migration | 1, 2 | Second |
| 10 | Product options, specifications, categories, brands | 10 | `lib/server/product-options.ts`, `taxonomy.ts`, one migration | 4, decision 6 | Third |
| 11 | Vendor and supplier accept, decline and ship. Simulated shipping and tracking | 10 | `lib/server/fulfilment.ts`, `shipping.ts`, one migration | 5 | Third |
| 12 | Manufacturing: request, factory quote, reject, schedule, hand over, receive | 12 | `lib/server/manufacturing.ts`, one migration | 1, 7 | Third |
| 13 | Notifications: saved, read state, preferences, header link | 6 | `lib/server/notifications.ts`, one migration | 1, 2 | Third |
| 14 | Store application, documents, staff review, support, disputes | 12 | `lib/server/applications.ts`, `staff.ts`, one migration | 2, 7 | Third |
| 15 | Cancel, return, approve, simulated refund, restock | 8 | `lib/server/returns.ts`, one migration | 5, 11, decision 6 | Fourth |
| 16 | Simulated money ledger, wallets, withdrawals, plans and invoices | 10 | `lib/server/ledger.ts`, one migration | 5 | Fourth |
| 17 | Customers, sales, statistics and exports from the order record | 8 | `lib/server/reports.ts`. Reuse branches `4069a3e1` and `5f8b0a24` | 5, 16 | Fourth |
| 18 | Investor figures with store consent, enquiries, plan limits, report | 10 | `lib/server/investor.ts`, one migration | 17, decision 7 | Fourth |
| 19 | Coupons, reviews, store profile, branches, menu, fonts, help topics | 12 | `lib/server/store-settings.ts`, `coupons.ts`, `reviews.ts`, one migration | 4, 5 | Fourth |
| 20 | Password change, two-step sign-in, sessions | 6 | `lib/server/security.ts`, one migration | 2 | Fourth |
| 21 | Connect the screens area by area, replacing sample data | 20 | `app/api/<area>`, `lib/dashboard-server.ts`. One builder per area | Each area after its pieces | As each area is ready |
| 22 | Independent check of the five journeys on the real database | 10 | Tests only | 21 | Last |

Total 210 builder hours. The four pieces marked Now add up to 31.

**Why piece 1 comes first.** The database identifies a person by their own database login (`session_user`, for example in `souqak.shopper_id()`). That worked for a few test people. It cannot serve public customers. Piece 1 replaces it with one limited app login and a person set by the server for each request, and must repeat the existing denial tests. Pieces 2 and 4 can start beside it because they own new files, and they join it before merging.

**Rules that keep builders apart**

- Each piece adds its own dated migration and its own files. Only piece 3 changes `package.json`.
- Two shared files cause clashes: `db/pilot/migrations.json` and `lib/dashboard-server.ts`. One person adds all lines to the first at merge time. Only piece 21 edits the second.
- Merge the pieces of one wave before starting the next.
- Starting all four first pieces together needs the Head to assign the builders, because a vice head may run only two helpers.

**Branches to reuse, not merge as they are:** `2ad94d0c` (place an order, piece 5), `53a96572` (price check, piece 1), `ea61c66a` (supplier totals, piece 21), `4069a3e1` and `5f8b0a24` (customers and reports, piece 17), `8f7aa220` (supplier wallet, piece 16), `5264bf45` (header notification, piece 13), `d84c351b` and `24d2bfc4` (returns, piece 15). PRs #25, #44, #68 and #72 conflict with main and need updating first.

## 4. Decisions only Saad can take

None of these blocks the four first pieces.

| # | Decision | My recommendation | Needed before |
|--:|---|---|---|
| 1 | Real payments: which provider, and who is the seller on paper | Stay with simulated payments. Choose the provider (Tap was preferred) once the order journey works. Sign and pay nothing now | Any real payment |
| 2 | An online database and file storage, with its monthly cost and account owner | Build on this PC first. Then approve one small test database, with the price shown | An online test |
| 3 | When real customer data may enter | Not before the final check passes. Invented people only until then | Any real user |
| 4 | Email and SMS provider account | Use the local test inbox now. Choose later | Real sign-up |
| 5 | Shipping company accounts | Simulated prices and tracking now | Real delivery |
| 6 | Order rules: how long stock is held, cancelling, returns, stock per option | Hold 15 minutes. Cancel free until the vendor accepts. Returns within 7 days, to be checked by a lawyer. Each size or colour has its own stock | Pieces 10 and 15 |
| 7 | What "investment" means | Information and introductions only. No investment money passes through Souqak | Piece 18 |
| 8 | How Souqak earns: commission, plans or both | Build both as settings, set to zero, and choose the numbers later | Real vendors |

## 5. What I could not verify

- **Nothing was run today for this report.** The newest server test record is from 22 December at main `7366b997`: 46 of 46 embedded database tests passed. `lib`, `db`, `app` and `tools` have not changed on main since then. Those tests use an embedded database, not a full PostgreSQL server.
- **Work that exists only on the Mac.** The listing reviewer candidate `32051c87` (OPS-002) is not in this repository. The board also calls OPS-001 "server only", but I found no code for it here. Both are counted as missing.
- **Whether unmerged branches still work** with today's main. I read the main server files on them and did not merge or run them. The scan covered `lib`, `db`, `app/api` and `tools`, so server code kept only inside tests is not counted.
- **The screens themselves.** The link from function to screen comes from the Head's list and was not checked in a browser.
- **The hosted previews** on Render and Hostinger were not opened.
- **The hours** in section 3 have no measured basis.
