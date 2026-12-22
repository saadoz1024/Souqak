# Backend coordination

- Status: active, reporting to the Head
- Owner: Backend Vice Head, thread `mcp:launch:602df76166f1de7a3c40512bf38f329f5196ff4c28766a71d6bed5ba647e349e`
- Head: thread `mcp:launch:e2f7630467ba2e538093f1b99a92bd1f3a82b9213acbe637b87d701f00ff1958`
- Quality Vice Head: thread `mcp:launch:434907f426e1ab94fbd32b06979496f02ca4fce071720cf0a24688e9420a4254`
- Branch and worktree: `coordination/vice-backend`, find it with `git worktree list`. Its commits are local, not pushed.
- Updated: 2026-12-23 01:05 Asia/Amman
- Read with this: `D:/Souqak-Setup/backend/BRIEF.md`, the rules that all builders follow. I may change it.
- Only when needed: [review of piece 1](backend-review-piece-1.md), [stock-take with the piece list and Saad's open decisions](backend-stocktake-2026-12-22.md), [my detailed briefs for pieces 5 to 9](backend-wave-2-briefs.md). Not needed: [older records](backend-history.md).

## Order from the Head, 23 December 2026, about 00:25

It replaces the plan in waves. Saad wants the whole app finished, with many sessions at once.

1. Finish pieces 1 to 4 with the findings of the review.
2. Join every proven branch into `backend/base` soon and often, run the tests, push, and tell the builders who wait for it.
3. Launch pieces 11 and 16 when piece 5's tables are joined, then 15 and 17, then 18. Way: `t3_thread_launch`, worktree from `backend/base`, `claudeAgent`, `claude-opus-5-6`, options `effort: max` and `ultracode: true`.
4. Check every piece for access faults with a Workflow (readers plus one sceptic) before its pull request.
5. Open pull requests to main in small groups, piece 3 first. Merging follows `docs/CODE-APPROVAL.md` and needs Quality's review and the Head's order.
6. Report once per group of pull requests. The limit of two helpers no longer holds; the PC is the limit.

## backend/base

Worktree `C:/Users/saado/.t3/worktrees/Souqak/backend-base`, mine. Packages are installed there.

- Joined: piece 1 up to `25661f75`, piece 2 `69487d36`, piece 3 `8fdf0a19`, piece 4 `8b2853d7`, permission table with staff `a00ed522`, the pilot list, the roles `sq_app` and `sq_accounts` in `db/pilot/roles.sql`, and `lib/server/request.ts` (types only, `app()` closed).
- Checked on 23 December at 01:04 at `88a5486c`: 24 migrations applied and the pilot list matches, 112 of 112 embedded database tests, 467 of 468 unit tests (one older skip), type check clean, secret scan clean.
- Pushed at `88a5486c`. Only piece 14 knows that staff is in. **Tell the others with the next push, together with `route.ts`.**

**How to join a branch:** merge it in the worktree, then `node D:/Souqak-Setup/backend/pin-migrations.mjs`, which rewrites only the entries that are not on main. Then, through `D:/Souqak-Setup/backend/slot.sh`: `node tools/test-db.mjs migrations`, `node tools/test-db.mjs embedded --shard=1/2` and `--shard=2/2`, `npm run typecheck`, `npm test`. Scan the difference, push, tell the builders. Expect conflicts in `lib/membership.ts`: keep the lines of both sides.

## Pull requests

| Number | What | State |
|---|---|---|
| [174](https://github.com/saadoz1024/Souqak/pull/174) | Piece 3: database tests on every pull request, at `8fdf0a19` | All four checks passed. Quality has the review as its first job after its own restart. Do not move the branch until its result is here |

## The builders

Worktrees are under `C:/Users/saado/.t3/worktrees/Souqak/`. All branches start with `backend/`.

| Piece | Thread | Branch, commit | State and next step |
|---|---|---|---|
| 1 | `mcp:launch:dc8603185fd9ba1c00768edf1b06c5fec18aeeb6b05b71edd90b2541b681430b` | `app-database-connection` `25661f75` | Its corrections are nearly finished, two last points sent at 00:58. Then restarts itself for `shared-connection`: all older server files on the one connection |
| 2 | `mcp:launch:8c25533d83ca5c786eae1d3a475c5bba8f1a293110a8dc1e836e0494ee895b0e` | `sign-in`, new | Accounts accepted, every line read. Builds `app()`, own businesses and sign-in for pages first, then the rest |
| 3 | `mcp:launch:19eacba7c04ca570efa0fb18b59beeb6a81942ed32d40b747d1ae7dc8ac887a3` | `native-suites-on-github` `fa39175d` | Part B: twelve older suites run on GitHub, two tests stop pinning the length of the list |
| 4 | `mcp:launch:55a9ac68d5cd455a8e9dd68758ccb683be996846d7c362981959e498520ed28c` | `product-editing` `da951b69` | `a00ed522` (staff) read and joined. Order now: product list V056, `souqak.product_is_ordered`, routes on `request.ts`, the store's name for a first product, report, last the listing review |
| 5 Orders | `mcp:launch:24a5404eb47d65e210d7403ecffdee40194f632b16b3dd9e221fffe198809d6b` | `orders` `7579c02a` | Design only, accepted. Restarted. 11 and 16 wait for its tables |
| 6 Quotes | `mcp:launch:488f421edc4eaad38ff74c0bb8dc58288e95a78b2184cb9b48452d834df15bbb` | `quotes` `b7ef525b` | First half of the design read, nothing wrong found. No code yet |
| 7 Files | `mcp:launch:fd118478791d954e021b67e10d4382b36367fde59eac16adbb5d3f762fc9bbc6` | `files` `6d5f7cbc` | Changing its tables to personal files with a scan state, then the server part. I have not read them yet |
| 8 Messages | `mcp:launch:b8c338d14f86471ed28941c54c934f65b0ab308411255514ee8dedf016909434` | `messages` `bf8ee388` | First half of the design read, nothing wrong found once `support` is left out. Writing the migration |
| 9 Addresses, profile, lists | `mcp:launch:829dbcdd4fe15d9e0f404192cf01a7b7e8194e0dc5f3fa5a29aec93d8339708a` | `people-lists` `8a4f8ac0` | Address book read and right, one change ordered. Profile and saved lists next |
| 10 Product options | `mcp:launch:4224d90b668cb0ace4ab71f77e2ab8d83480020c62af1412397b1b366f8e1355` | `product-options` `f5a8b377` | First half of the design read, nothing wrong found. Migration next |
| 12 Manufacturing | `mcp:launch:4a900372c4258e592a5232c4b983cda0a8c907818a89232615ea315e0043838a` | `manufacturing` `6777b1a8` | Design only. Restarted |
| 13 Notifications | `mcp:launch:42d6d9c4bf89f45a2eba2e16f6cf61ea71295d49f247ae269dd52b8dfa210d10` | `notifications` `277b7be7` | `souqak.notify` read and right, one change ordered. List, read state and settings next |
| 14 Applications, staff | `mcp:launch:5bef67fb2153c473f41a9e37a5a8af7bc24e89a87644d4875f212ba7bf4df401` | `applications-staff` `164c2171` | Applying, approval and staff rights read and right, four small changes ordered. Support and disputes next |
| 19a Coupons, reviews | `mcp:launch:32fc1ed17d7b72dc34fc5a76576d0764a074a46a247e29798ee14efe73ce22f0` | `coupons-reviews` `38bcb064` | Design only. Restarted |
| 19b Store settings | `mcp:launch:ed32cdddb8799d22baaafc1080d9e0d2e20ab2525b9dd8af62f6af2084e45541` | `store-settings` `42da7176` | At work. Not read yet |
| 20 Account security | `mcp:launch:a9a116567dfe59403d0ef6a695a4125f682258e83e8c0acf4af24438e61d0c4b` | `account-security` `a768596a` | First half of the design read, nothing wrong found. Split with piece 2 agreed |

A builder that sends "RESTART ME" gets `t3_thread_send` on its own thread with `freshContext: true` and a message that names its job, branch, handoff and the brief.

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

## First real page

| Need | Owner | State |
|---|---|---|
| A person's own businesses and rights: `who.businesses(headers)`, `souqak.my_memberships()` | Piece 2 | Ordered 00:56. Names agreed with Frontend |
| Sign-in for pages: cookie, `POST /api/account/sign-in` and `sign-out`, `GET /api/account` | Piece 2 | Same |
| The vendor's product list with search, filter, pages and counts (V056): `listProducts` | Piece 4 | Ordered 00:56, first in its list |

Join both at once when they are pushed. They decide when the first real page works.

## Next steps, in order

1. Look at the messages and new commits since this handoff. Answer the builders first.
   - **First join: `lib/server/route.ts` of piece 2**, ordered alone and at once at 01:05, with `send(result)`. Pieces 4, 9 and 14 each had a copy of the request checks, and 9 answered in another form. After the push tell every builder: merge `backend/base`, use `route.ts`, staff is in. The brief already says it.
2. Join piece 1's final version as soon as it is reported (its ten corrections, `request_user()` in PL/pgSQL, three lines in the header). I read its unsaved `db.ts` and migration at 00:57 and found nothing wrong; read only what changed since. With it, add to `db/pilot/roles.sql` after the REVOKE: `GRANT CONNECT ON DATABASE souqak_merchant_pilot TO sq_app;`.
3. Join piece 2's `app()` with sign-in and piece 4's product list, then tell the Frontend Vice Head.
4. Read piece 7 when it has pushed the tables with personal files, not at `6d5f7cbc`, and join it before the other new pieces. Pass its interface to 6, 8, 10, 12, 14 and 19b.
5. Join these when their small changes are pushed. I have read them, so read only the difference:
   - Piece 13 (`souqak.notify`, many pieces call it): read at `277b7be7` without the list of texts and the tests. Ordered: no app role may call `notify`, only database functions of the pieces.
   - Piece 9 (address book, piece 5 needs it): read at `8a4f8ac0`, of the tests only the names. Ordered: answers through `route.ts`.
   - Piece 14 (applications, staff): migration, `service.ts` and `staff.ts` read at `164c2171`; not read: `applications.ts`, the routes, the tests. Ordered: no `set_config` in `setup_progress`, no own `own_staff_rights`, the right asked before the lock too, `route.ts`.
6. Pull request 174: when Quality has reviewed it, ask the Head for the merge. All four checks must be green.
7. Second group of pull requests: native suites (3 part B), then piece 1, 2, the permission table and 4. Before each: a Workflow with readers and one sceptic, up to date with main, secret scan, exact version checked.
8. Launch 11 and 16 as soon as piece 5's tables are joined, then 15 and 17, then 18.

## Limits

- No native PostgreSQL and no browser on this PC, at least 4 GB of memory free, heavy commands only through `slot.sh`.
- No spending, no release, no merge without the Head's order. The repository is public: nothing private in commits or pull requests.
- The model rule lives only in the memory file, never in a commit.

## Answers from the Head, 23 December, about 00:53

The queued "Fresh start from Head" message holds the same answers. Everything it asks for is ordered; do not send it out again.

1. Every confirmed account may buy and manage its own records: build it this way. **It needs Saad's own recorded yes before it reaches main.** The Head asks Saad. The Head's message is not that yes.
2. Invented files and messages: only in the embedded database and in a test's own temporary folder. Pieces 7 and 8 are told, the brief says it.
3. No virus scanner is chosen. Real uploads stay closed, with the state "waiting for the scan". Piece 7 is told.
4. Public repository: the Head asks Saad. Until then no secret, no picture, no customer data.
5. Making the database checks required needs Saad's yes. Until then nobody merges before all four checks are green. **Say so in each request for a merge.**
6. Souqak's approval before a product is published: a setting for staff, start value off. Piece 4 builds tables and functions, piece 14 the staff routes. Both are told.
7. Piece 21, connecting pages and dashboards, belongs to the Frontend Vice Head: `mcp:launch:c7c91fabf074ddcb281c48c111eab27627cf28685923a5b8aa5312ead8553c67`. Its three needs come before the later pieces and have owners, see "First real page".

Restart yourself past 300,000 tokens: save this file, then `t3_thread_send` on the own thread with `freshContext: true`. No need to ask the Head.

## Not tested

- Pieces 1, 2 and 4 have not run on a real PostgreSQL server in their present form. GitHub does that only in a pull request to main.
- No route is open and nobody can sign in yet: `app()` returns null until piece 2 is joined.
