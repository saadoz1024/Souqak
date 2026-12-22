# Backend coordination

- Status: active, reporting to the Head
- Owner: Backend Vice Head, thread `mcp:launch:602df76166f1de7a3c40512bf38f329f5196ff4c28766a71d6bed5ba647e349e`
- Head: `mcp:launch:e2f7630467ba2e538093f1b99a92bd1f3a82b9213acbe637b87d701f00ff1958` · Quality: `mcp:launch:434907f426e1ab94fbd32b06979496f02ca4fce071720cf0a24688e9420a4254` · Frontend: `mcp:launch:c7c91fabf074ddcb281c48c111eab27627cf28685923a5b8aa5312ead8553c67`
- Branch and worktree: `coordination/vice-backend`. Its commits are local, not pushed, because the repository is public
- Updated: 2026-12-23 01:32 Asia/Amman
- Read with this: `D:/Souqak-Setup/backend/BRIEF.md`, the rules that all builders follow. I may change it
- Only when needed: [review of piece 1](backend-review-piece-1.md), [stock-take with the piece list](backend-stocktake-2026-12-22.md), [older briefs](backend-wave-2-briefs.md), [older records](backend-history.md)

## Saad's rule of 23 December, 01:14 (from the Head at 01:20)

It replaces Max and Ultracode, for everybody.

1. Opus 5.6 at Medium effort, Ultracode off, **no workflows**. At most two helpers at once per session, always Sonnet 5.6 Medium.
2. All of Souqak has 12 places for long-running sessions. **Backend has 4: me and three builders.**
3. The Head told every builder to finish the piece in its hands, test, push, write its handoff and end. Do not wake or start a builder above the three. Join finished work as before.
4. The others come back one by one when a place is free. My order is below; I sent it to the Head at 01:32.

## backend/base

Worktree `C:/Users/saado/.t3/worktrees/Souqak/backend-base`, mine.

- **Pushed: `657c7631`**, with `lib/server/route.ts`. All eight check parts passed on that exact version.
- **Local, not pushed: `bedd14df`.** It joins piece 1 `2b3f29d0`, sign-in `b68853bd`, notifications `7f69efa6`, address book `1c073063` (without the profile, as its builder asked), applications `e5420a65` and files `6ea68777`. 30 migrations. I renamed the notifications migration to `2026-12-23-shared-notifications.sql`, so that pieces before it by name can add their kinds, and gave `sq_app` CONNECT in `db/pilot/roles.sql`.
- **Its checks started at 01:26**, results in `D:/Souqak-Setup/backend/join-logs/*.exit` (each must begin with 0). If parts are missing, run the check again with the command below.
- When all eight pass: `sh D:/Souqak-Setup/backend/scan.sh <worktree> origin/backend/base HEAD`, push, then tell the Frontend Vice Head (sign-in and own businesses are in) and the builders who are at work.

**Tools, all in `D:/Souqak-Setup/backend`:**

| Command | What it does |
|---|---|
| `SLOT_FIRST=0 sh check.sh <worktree> <log folder>` | All checks of a join in eight parts, side by side through the queue, about 5 minutes. Run it in the background and do not touch the worktree meanwhile |
| `slot.sh` | The queue: two heavy jobs at once, first come first served since 01:22. `SLOT_FIRST=0` goes first, only for joins |
| `sh state.sh` | Every backend worktree with unsaved and unpushed work, 25 seconds |
| `sh scan.sh <worktree> <from> <to>` | Looks for secrets in the added lines |
| `node pin-migrations.mjs` | Rewrites the entries of the pilot list that are not on main. Run it after each join |
| `join-attributes` | `git -c core.attributesFile=D:/Souqak-Setup/backend/join-attributes merge ...` keeps the lines of both sides in `lib/membership.ts` |
| `findings/` | What the readers found, one file per piece, outside Git |
| `review/` | Copies of five pieces for the readers. May be deleted when the findings are settled |

## Pull requests

[174](https://github.com/saadoz1024/Souqak/pull/174), piece 3 at `8fdf0a19`: all four checks green, reviewed by Quality at 01:26, **no blocker**. It waits only for the Head's order to merge, asked at 01:32. Main requires only `verify`, so look at all four checks before merging.
Quality's smaller points are in `D:/Souqak-Setup/quality-pr174-20261223/result.md`. They go to piece 3 when it comes back: one last job that needs all others, tests that no rule finds, a migration check that notices `SET ROLE`, the pilot list compared with main, the five native upgrade cases, and the dashboard and directory suites first.

## What the readers found

One independent reader each for sign-in, files, address book and applications. The second check was stopped by the new rule, so **only the first finding on files is confirmed, by me**. Nothing goes to main before these are settled. Each builder starts its next turn with its own file in `D:/Souqak-Setup/backend/findings/`.

| Piece | The ones that matter most |
|---|---|
| 7 Files | **Confirmed:** the right to change a file is asked while it is a draft and used after it moved into a sent record. Sent to the builder at 01:27, before it ends |
| 2 Sign-in | Anyone can lock a known address out by five wrong tries a minute. Who registers a stranger's address first keeps their own password on it. Without `SOUQAK_ADDRESS_HEADER` nothing limits tries over many addresses. Settle all three before the register and recovery routes open |
| 9 Address book, profile | The limits on phone codes are only parameters, null switches them off. A removed phone number stays in `phone_codes` |
| 14 Applications | An application in state `more` can never be closed. `unconfirmed` is never answered. Who may only read already sees the names of documents. The last holder of a right can be removed by someone who cannot give it back |

The reader who should check that all pieces fit together was stopped too. The join and its tests answer part of that; the locks between pieces are not checked.

## Order in which the builders come back

First the three who keep working, then one for each free place. Piece names and threads are in the table below.
**2, 4, 5** · then 7, 1, 14, 9, 3, 10, 13, 6, 20, 8, 19b, 12, 19a · then the new pieces 11 and 16 (after 5), 15, 17, 18.

Reason: 2 and 4 make the first real page work, 5 opens the way for 11, 15, 16 and 17.

## The builders

Worktrees are under `C:/Users/saado/.t3/worktrees/Souqak/`. All branches start with `backend/`. Look at `state.sh` for the newest commits.

| Piece | Thread | Branch, commit | What it leaves open |
|---|---|---|---|
| 1 Connection | `mcp:launch:dc8603185fd9ba1c00768edf1b06c5fec18aeeb6b05b71edd90b2541b681430b` | `app-database-connection` `2b3f29d0`, joined. `shared-connection` | Moving all older server files to the one connection |
| 2 Sign-in | `mcp:launch:8c25533d83ca5c786eae1d3a475c5bba8f1a293110a8dc1e836e0494ee895b0e` | `sign-in` `b68853bd`, joined | Findings, then mailbox, register, confirm, recovery, change of email |
| 3 Checks on GitHub | `mcp:launch:19eacba7c04ca570efa0fb18b59beeb6a81942ed32d40b747d1ae7dc8ac887a3` | `native-suites-on-github` `c5858976` | Part B. It may move the Docker case of `merchant-pilot-db.mjs` into its own file. Then Quality's points |
| 4 Products | `mcp:launch:55a9ac68d5cd455a8e9dd68758ccb683be996846d7c362981959e498520ed28c` | `product-editing` `bf34724f` | **Product list V056 with search, filter, pages and counts**, `product_is_ordered`, routes on `route.ts`, listing review |
| 5 Orders | `mcp:launch:24a5404eb47d65e210d7403ecffdee40194f632b16b3dd9e221fffe198809d6b` | `orders` `87e68ed4` | Tables and main path tested, 10 of 10. Server code, five routes, reading functions and coupon calls are written, not tested. Join its tables next |
| 6 Quotes | `mcp:launch:488f421edc4eaad38ff74c0bb8dc58288e95a78b2184cb9b48452d834df15bbb` | `quotes` `a02da5f3` | Works, 30 tests. Files, options and store names to connect. Not read by me |
| 7 Files | `mcp:launch:fd118478791d954e021b67e10d4382b36367fde59eac16adbb5d3f762fc9bbc6` | `files` `6ea68777`, joined | The confirmed finding, then server part, simulated storage, routes |
| 8 Messages | `mcp:launch:b8c338d14f86471ed28941c54c934f65b0ab308411255514ee8dedf016909434` | `messages` | Its migration was being written. Nothing pushed but the design |
| 9 Addresses, profile, lists | `mcp:launch:829dbcdd4fe15d9e0f404192cf01a7b7e8194e0dc5f3fa5a29aec93d8339708a` | `people-lists` `f93447ae`, joined up to `1c073063` | Findings, server part and tests of the profile, saved lists, `route.ts` in place of its own copy |
| 10 Options | `mcp:launch:4224d90b668cb0ace4ab71f77e2ab8d83480020c62af1412397b1b366f8e1355` | `product-options` `e9cc4794` | Migration being tested |
| 12 Manufacturing | `mcp:launch:4a900372c4258e592a5232c4b983cda0a8c907818a89232615ea315e0043838a` | `manufacturing` `e0c5f0a6` | Works, 48 tests with a stand-in for permissions. Its last test with the real table. Files: `manufacturing.file_allowed(file_id, file_owner)`, always give the owner |
| 13 Notifications | `mcp:launch:42d6d9c4bf89f45a2eba2e16f6cf61ea71295d49f247ae269dd52b8dfa210d10` | `notifications` `7f69efa6`, joined | List, read state, opening, settings, routes: designed, not written. Tell it that its file has the new name |
| 14 Applications, staff | `mcp:launch:5bef67fb2153c473f41a9e37a5a8af7bc24e89a87644d4875f212ba7bf4df401` | `applications-staff` `e5420a65`, joined | Findings, `route.ts`, then support, disputes, staff routes of the listing review |
| 19a Coupons, reviews | `mcp:launch:32fc1ed17d7b72dc34fc5a76576d0764a074a46a247e29798ee14efe73ce22f0` | `coupons-reviews` `3b282ee8` | Being written |
| 19b Store settings | `mcp:launch:ed32cdddb8799d22baaafc1080d9e0d2e20ab2525b9dd8af62f6af2084e45541` | `store-settings` `9b35afe0` | Being tested |
| 20 Account security | `mcp:launch:a9a116567dfe59403d0ef6a695a4125f682258e83e8c0acf4af24438e61d0c4b` | `account-security` `6857c3cf` | Being written. It tells the person through a trigger on `auth_private.history`, because no app role may call `souqak.notify` |

## Agreed between the pieces

The brief holds the rules on migration names, permissions, staff rights and who is asking. In addition:

- **Files (7):** a piece writes `souqak.<piece>_files(owner_id, parent, step)`, which says who may read, add or change. It sets the gate of its purpose in `souqak.file_purposes` and calls `souqak.attach_files(owner_id, purpose, record_id, file_ids)`, where null means done. This matters for 6, 8, 10, 12, 14 and 19b. Piece 12 offers `manufacturing.file_allowed(file_id)`.
- **Files without a store (7, 8, 14, later 15):** decided on 23 December at 00:52. A file belongs to a store or to a person. New purpose `application-picture`; `souqak.hand_over_files(ids, store_id, purpose_name, parent)` moves files to the new store on approval. Piece 7's migration becomes `2026-12-23-shared-files.sql`, so that it runs before all others. Pieces 7, 8 and 14 are told. Do not join `6d5f7cbc`, wait for the changed tables.
- **Coupons (19a and 5):** `souqak.use_coupon(order_id, code, lines)` inside the order's transaction, `souqak.release_coupon(order_id)` where the stock is released.
- **Orders (5 and 4):** piece 4 puts the question into `souqak.product_is_ordered(product_id)`. Piece 5 replaces only that function, so that it also knows its own order lines. Both are told.
- **Delivery choice (9 and 5):** piece 9 builds the address book first.
- **Email address (9 and 2):** the account keeps only a hash. The sign-in route hands the typed address to the profile, which accepts it only when the hash matches. Piece 2 is told and agrees the function's name with piece 9.
- **Second sign-in step (20 and 2):** agreed between them. The database holds a session closed until the code is given; the route answers `next: "code"`.
- **Support and disputes (14 and 8):** piece 14 alone, with its own messages. Piece 8 has no subject `support`, because staff belong to no store. Both are told.
- **Options (10 with 5, 6, 19a and the basket):** the column is `option_id` everywhere, text without a link. `souqak.sale_line(product_id, option_id)` gives price and state, `souqak.move_option_stock(option_id, units, step)` moves stock. Call both from plpgsql only, because piece 10's migration runs after coupons and orders. Planned names in `handoffs/backend-product-options.md` on its branch.
- **Staff rights of the person who asks (2 and 14):** `souqak.my_staff_rights()` in piece 2's migration, used by `who.staff`.
- **Rights that later pieces add:** approval gives a new owner every business name that exists on that day. Owners from before do not get names that come later. Harmless while there are no real stores; it needs an answer before the first one.
- **Listing review (4 and 14):** `souqak.waiting_listings`, `souqak.decide_listing`, `souqak.set_listing_review`, staff names `staff.listing.review` and `staff.listing.manage`. New words or pictures on a published product need approval again, price and stock do not.

More from the reports of this night:

- **Orders:** 11 and 15 change `status` in `souqak.shopper_order_stores`; history and restocking follow by themselves. 9, 11 and 19b replace `order_address`, `delivery_quote` and `order_store_name`. 16 and 17 skip parts that are `unpaid`. `completed` means received. 19a: `use_coupon` runs before the order row exists, so a link to `shopper_orders` must be deferred.
- **Files and applications:** save the membership before `hand_over_files`. Documents of a store go to the purpose `store-document`.
- **Open, nobody owns it:** no code copies an accepted team member into `souqak.memberships`. Found by piece 14. Give it an owner before team pages are connected.

## First real page

| Need | Owner | State |
|---|---|---|
| A person's own businesses and rights: `who.businesses(headers)` | Piece 2 | Built and tested, in `bedd14df`. Frontend knows the names |
| Sign-in for pages: cookie, `POST /api/account/sign-in` and `sign-out`, `GET /api/account` | Piece 2 | The same |
| The vendor's product list (V056): `listProducts` | Piece 4 | In work, first in its list. Join it at once when it is pushed |

## Next steps, in order

1. Read the results of the check of `bedd14df`, push, tell Frontend and the builders at work.
2. Read what the Head answered: the merge of 174 and the order of the builders. Then keep exactly three builders at work: 2, 4 and 5.
3. Join piece 4's product list, the correction of piece 7, and piece 5's tables, in this order, as soon as each is pushed. Read each difference first.
4. Send piece 2 its findings with its next job.
5. Second group of pull requests: native suites, then connection, permissions, sign-in and products. Before each: its findings settled, one fresh Sonnet reader, up to date with main, secret scan, exact version checked, all four checks green.
6. When a place is free, bring back the next builder of the list, with its findings file and `backend/base`.

## For Saad, through the Head

Still open from before: every confirmed account may buy and manage its own records (before main); the public repository; required database checks. New starting values that he should see once: 20 addresses per person; 5 phone code messages an hour; one unpaid order per person; delivery 0, 5.99 or 12.99 riyals per store; tax 0; one open application at a time with at most 100 documents; a supplier offers only to stores that asked before; draft files live 7 days.

## Answers from the Head, 23 December, about 00:53

The queued "Fresh start from Head" message holds the same answers. Everything it asks for is ordered; do not send it out again.

1. Every confirmed account may buy and manage its own records: build it this way. **It needs Saad's own recorded yes before it reaches main.** The Head asks Saad. The Head's message is not that yes.
2. Invented files and messages: only in the embedded database and in a test's own temporary folder. Pieces 7 and 8 are told, the brief says it.
3. No virus scanner is chosen. Real uploads stay closed, with the state "waiting for the scan". Piece 7 is told.
4. Public repository: the Head asks Saad. Until then no secret, no picture, no customer data.
5. Making the database checks required needs Saad's yes. Until then nobody merges before all four checks are green. **Say so in each request for a merge.**
6. Souqak's approval before a product is published: a setting for staff, start value off. Piece 4 builds tables and functions, piece 14 the staff routes. Both are told.
7. Piece 21, connecting pages and dashboards, belongs to the Frontend Vice Head: `mcp:launch:c7c91fabf074ddcb281c48c111eab27627cf28685923a5b8aa5312ead8553c67`. Its three needs come before the later pieces and have owners, see "First real page".

Past the context limit: save this file, then restart this thread with `t3_thread_send` and `freshContext: true`. No need to ask the Head.

## Limits

- No native PostgreSQL and no browser on this PC, at least 4 GB of memory free, heavy commands only through `slot.sh`.
- No spending, no release, no merge without the Head's order. Nothing private in commits or pull requests.
- The model rule lives only in the memory file and here, never in a pushed commit.

## Not tested

- Pieces 1, 2, 4, 7, 9, 13 and 14 have not run on a real PostgreSQL server in their present form. GitHub does that only in a pull request to main.
- Two people at the same moment: no suite can show it on the embedded database.
- No running Next server and no page has used the sign-in yet.
