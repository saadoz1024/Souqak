# Backend coordination

- Status: active, reporting to the Head
- Owner: Backend Vice Head, thread `mcp:launch:602df76166f1de7a3c40512bf38f329f5196ff4c28766a71d6bed5ba647e349e`
- Head: `mcp:launch:e2f7630467ba2e538093f1b99a92bd1f3a82b9213acbe637b87d701f00ff1958` · Quality: `mcp:launch:434907f426e1ab94fbd32b06979496f02ca4fce071720cf0a24688e9420a4254` · Frontend: `mcp:launch:c7c91fabf074ddcb281c48c111eab27627cf28685923a5b8aa5312ead8553c67`
- Branch and worktree: `coordination/vice-backend`. Its commits are local, not pushed, because the repository is public
- Updated: 2026-12-23, sixth session
- Read with this: `D:/Souqak-Setup/backend/BRIEF.md`, the rules that all builders follow. I may change it
- Only when needed: [review of piece 1](backend-review-piece-1.md), [stock-take with the piece list](backend-stocktake-2026-12-22.md), [older briefs](backend-wave-2-briefs.md), [older records](backend-history.md)

## Saad's rule of 23 December, 01:14 (from the Head at 01:20)

It replaces Max and Ultracode, for everybody.

1. Opus 5.6 at Medium effort, Ultracode off, **no workflows**. At most two helpers at once per session, always Sonnet 5.6 Medium.
2. All of Souqak has 12 places for long-running sessions.
3. **At work now: 19a, 11, 16, 17 and 6** (options in quotes, messages about a quote), all Sonnet 5.6 Medium. No place is free. 12 is complete. 2 waits for Saad, all others are complete. Up to five builders (Head, 02:31). Orders of 11, 15, 16, 17 and 18: `D:/Souqak-Setup/backend/orders/`.
4. The demo is out (main `5648151f`, Head 02:31): two heavy backend jobs at once.
5. Nothing goes to main. 174 is merged (main `d5871e00`), the Head has the report with the PostgreSQL result (about 02:45). Next report: when 3 is ready for main, or the findings of 9 and 14 are all joined.

## backend/base

Worktree `C:/Users/saado/.t3/worktrees/Souqak/backend-base`, mine.

- **Pushed: `88da0d74`**, all nine check parts passed (1,207 passed, 1 skipped), scan clean. New, asked by Frontend: `SOUQAK_SIMULATED_PAYMENT`, `payment_closed`, `lines` instead of `slugs`, `souqak.is_ticked`. 176 ran it as `eb160edd`: all six checks green. Piece 11 is told to keep `is_ticked` in its `checkout_quote`: **check at its join**. Worktree `backend-checkout` is no longer needed; its `node_modules` is a junction to `backend-base`: remove the junction with `rmdir` first.
- **Pushed: `82eca2c4`**, all nine check parts passed (1,204 passed, 1 skipped), scan clean. 176 ran it as `df266f90`: all six checks green. Told: Frontend. On top of `c3741a59`: a V056 test, piece 12 (`3f8e5fdc`, read in full, no blocker) and `messaging.manufacturing_subject` (ref = the id of the factory's copy; the factory may start only when the supplier's public profile went with the request). Pinned, scan done.
- **Pushed: `c3741a59`**, all nine check parts passed (1,173 passed, 1 skipped), scan clean. New: piece 8 (`d5512cab`), `conversation` in `subjectChecks`, names of stores in chats, the corrected pilot upgrade test. 176 ran it as `07596a30`: all jobs green. Told: Frontend, 6, Head.
- **Pushed: `7ad9c6a2`**, all nine check parts passed (1,145 passed, 1 skipped), scan clean. New: main `491e136b`, V056, pieces 10, 19b and 20, `begin_store_page` at the approval, links checked on both sides (at most 40 characters). 176 ran it as `abafed5c`: `database-native (2)` FAILED, only `merchant-pilot-db.mjs` (its `SELECT *` before and after an upgrade saw the new columns `option_id`, `published_at`, `published_by`; the data was intact). Corrected in the next push. Told: 8, 12, 19a, Frontend.
- **Pushed: `a4f82862`**, all nine check parts passed (1,032 passed, 1 skipped), scan clean. New: piece 6 (`600a894c`). 176 runs it as `0e8bde7f`, all six checks green, the first real run of `quotes-native.mjs`. Told: 10, 20, 8, 19b, 12, Frontend. I read its change of `souqak.product_files`: only `read` is wider, for a person with `vendor.quote.request` in an open vendor store, and only for published products of open, listed suppliers. Sound; it is still new access, so name it in the release request.
- Before it `d0ee6f04`, all nine check parts passed on that exact version (998 passed, 1 skipped), scan clean. New: pieces 13 (`21434d38`) and 14 (`721b1166`), both complete, point A (`f9f2cb48`), and my correction of piece 14's team trigger: it had deleted the stock rows of members whose team record never named the stock right. All six checks green on 176 as `92499d73`. Told: 6, 10, 20, 8, 19b, Frontend.
- Before it `dafc74f9`, all nine check parts passed (990 passed, 1 skipped). New: upgrade of an old pilot database (`29ced3a4`), routes of options and categories, faster filter facts (`5bc67345`). All six checks green on 176 as `bc8e1c77`, with the new native upgrade suite.
- Before it `7fe5c8ac`, all nine check parts passed on that exact version (980 passed, 1 skipped), scan clean. New: followed stores, search words, interests, favourite factories and supplier products (`0313ef85`). Piece 9 is complete. Told: 6, 10, Frontend. 3, 13 and 14 merge it by themselves. Its run on 176 was replaced by the next push; both native parts were green.
- Before it `66490777`, all nine check parts passed on that exact version (975 passed, 1 skipped), scan clean. New: saved products, favourite suppliers, watchlist (`03647458`), product details and guest reads (`95cc68c2`), files of applications and cases (`82ac7702`). Told: 9, 10, 14, Frontend; 3 and 13 merge it by themselves.
- Before it `926972b5`, all nine check parts passed on that exact version (959 passed, 1 skipped). New: main with 177, reading and settings of notifications (`9ea22ce3`), routes of support, disputes and staff product approval, team members into memberships (`9955b867`), my repair of `read_case` in `notifications.ts`. Told: 3, 13, 14, Frontend. 9 and 10 merge it by themselves.
- Before it `7a43854b`, all eight check parts passed on that exact version (870 passed, 1 skipped), scan clean. New: categories, brands, attributes and product options in the database (`81bc2956`), and the email in the profile after a sign-in (`7d660e10`). Told: 2, 10, Frontend.
- Before it `738e205a`, all eight check parts passed on that exact version (843 passed, 1 skipped), scan clean. New: the profile, phone codes and corrected address book of piece 9 (`cd596fe1`). Piece 9 is told.
- Before it `63a598e9`, all eight check parts passed on that exact version (815 passed, 1 skipped), scan clean. New: JIT off in `lib/server/db.ts`, and the findings of piece 14 (`c4f5a623`).
- Before it `98b141a2`, all eight check parts passed on that exact version (807 passed, 1 skipped). New: piece 1 complete (stock and documents on the shared connection).
- Before it `18619e7e`, all eight check parts passed on that exact version (802 passed, 1 skipped). New: group 2 of piece 1 (`fea320e4`). Piece 1 is told.
- Before it `627e6cbc`, all eight check parts passed on that exact version (796 passed, 1 skipped). New: main with 174, and `tests/two-at-once-native.mjs`.
- Before it `e63cc99f`, all eight check parts passed on that exact version (794 passed, 1 skipped), scan clean. New: pieces 4 and 7 complete (`03da7680`, `ea139ace`): supplier products, their pictures, Souqak's approval as a switch that is OFF, changed pictures wait again. Told: 1, 2, 4, 7, Frontend.
- Before it `6301833f`, all eight check parts passed on that exact version, scan clean. New: the basket (piece 1, `49063f00`) and F3 to F10 of sign-in (piece 2, `5f02f4fd`).
- Before it `da2d7cb7`, all eight check parts passed on that exact version (750 passed, 1 skipped), scan clean. New: F1 and F2 of sign-in (`f1da1a42`, migration `2026-12-24-sign-in-codes.sql`). `confirm(code, password)` of stored accounts needs the password.
- Before it `e8e8509b`, all eight check parts passed on that exact version (745 passed, 1 skipped), scan clean. New: F3 and F7 to F11 of files (`509e4538`).
- Before it `ff63e4d7`, all eight check parts passed on that exact version (736 passed, 1 skipped), scan clean. New: server part and five routes of orders (`ff5912b0`). An order that ended unpaid no longer keeps a product.
- Before it `2bc8e5e1`, all eight check parts passed on that exact version (one unit test skipped), scan clean. New: `product_is_ordered` of piece 4 (`e74115b6`), and the server part, routes and corrected file right of piece 7 (`e78c7c25`). Uploads stay closed in code.
- Before it `e82499e6`, all eight check parts passed on that exact version, scan clean. It holds everything of `c90d49fe` (product list V056, test people for Frontend: `openTestPeople({ origin })` in `tests/fixtures/test-people.mjs`) and the orders of piece 5 (`d98b9133`), tables and functions. The Head and piece 5 are told.
- It joins piece 1 `2b3f29d0`, sign-in `b68853bd`, notifications `7f69efa6`, address book `1c073063` (without the profile, as its builder asked), applications `e5420a65` and files `6ea68777`. I renamed the notifications migration to `2026-12-23-shared-notifications.sql`, so that pieces before it by name can add their kinds, and gave `sq_app` CONNECT in `db/pilot/roles.sql`.
- Not tried: the test people with a running Next server. The database lives in memory, so Next must start in the same process.
- The first check, on `bedd14df`, failed: joining `lib/membership.ts` line by line had put `shopper.address.own` into the staff list and so closed the address book. Corrected. **After every merge of that file, read the three lists and run `tests/permissions.mjs` first.**
- `tools/test-db.mjs` now also looks into `tests/fixtures`. The suites of pieces 5, 10, 19b and 20 are found without a change; piece 5 can skip that step.

**Tools, all in `D:/Souqak-Setup/backend`:**

| Command | What it does |
|---|---|
| `SLOT_FIRST=0 sh check.sh <worktree> <log folder>` | All checks of a join in eight parts, side by side through the queue, 2 to 5 minutes. Run it in the background and do not touch the worktree meanwhile |
| `slot.sh` | The queue: two heavy jobs at once, first come first served. `SLOT_FIRST=0` goes first, only for joins. Since 04:30 a running job shows a sign of life in `beats/`, and the place of a killed job opens after a minute (tested in a separate folder and seen with real jobs on both places at 04:32; the old file is `slot-before-beats.sh`). Jobs that started with the old file still hold for 8 minutes |
| `sh state.sh` | Every backend worktree with unsaved and unpushed work, 25 seconds |
| `sh scan.sh <worktree> <from> <to>` | Looks for secrets in the added lines |
| `node pin-migrations.mjs` | Rewrites the entries of the pilot list that are not on main. Run it after each join |
| `join-attributes` | `git -c core.attributesFile=D:/Souqak-Setup/backend/join-attributes merge ...` keeps the lines of both sides in `lib/membership.ts`, sometimes in the wrong list |
| `findings/` | What the readers found, one file per piece, with a test (`-try.mjs`) and its output (`-try.log`), outside Git |
| `review/` | Copies of five pieces for the readers. May be deleted when the findings are settled |

## Now

**Newest, 23 December, fifteenth session. STOPPED by Saad's order to all sessions (seen in the Head's thread). This part wins over everything below.** Start nothing until Saad says go on.

| Piece | State |
|---|---|
| Services | **92f7e303, bbf2a74b** on `backend/services` (worktree `backend-services`). `2027-01-06-services.sql`, `lib/server/services.ts`, switch `SOUQAK_SERVICES`. Reading only |
| Affiliates | **4acea620**, same branch. `2027-01-07-affiliates.sql`, `lib/server/affiliates.ts`, switch `SOUQAK_AFFILIATES`. Keeps the percentage only (5 to 30); figures are zeros with `counting: false`, `link` is null because no public address opens a store |
| Ended invitations, promised to Design Review | **7d654ea6** on `backend/invitations` (worktree `backend-invitations`). `2027-01-08-ended-invitations.sql`: `expired` per invitation, `store.name` is never null |
| Booking | **df27f5d5** on `backend/booking` (worktree `backend-booking`, contains `backend/services`). `2027-01-09-booking.sql`, `lib/server/bookings.ts`, switch `SOUQAK_BOOKING`. Asking for a time works; confirm and cancel answer 409 `undecided` |
| Money rule 15e10a22, waybill 6897da73 | Unchanged, now pushed too. No answer from Code Review seen, and none on the three corrected tests in `backend/base` |

All five branches are pushed. Not joined: `backend/base` is still 1bc8b5bf. **None of the new pieces is with Code Review yet.**

**Checked:** own tests of each piece, types, migrations, switches, wrong-account, gitleaks and scan green. 15 deliberate breaks, all caught (`logs-breaks-*`). `tests/services-native.mjs` 5 of 5 on a real PostgreSQL: one time asked for by two at once, a double click, two commissions at once.
**Full check on 4acea620** (`logs-services-full-1`): 8 of 9 parts green. db4 failed only on the list in `tests/applications.mjs` of functions that the app may call; the new names were added (bbf2a74b, df27f5d5) and that file is 30 of 30. The nine parts were NOT run again on the final commits.
**Not run:** full check on invitations and booking, `migrations-native`, `pilot-upgrade-native` and the other native suites on any of them, the real Mailpit, speed.

**Shapes:** services and affiliates agreed with Design Review unchanged. Booking and the invitation fields are agreed too, unchanged. Promised: send Design Review the commit when each piece (money rule, parcels, services, affiliates, invitations, booking) is in `backend/base`. Design Review has the texts (thread messages of 23 December).

**Next, when Saad says go on**
1. Read the answers of Code Review (money, waybill, three tests). Send Code Review the four new pieces, with the changed list in `tests/applications.mjs` named.
2. Join in `backend-base`: money, waybill, services, invitations, booking, and main from part 14 on. `lib/membership.ts`, `access-switches.ts`, `tests/applications.mjs` and `db/pilot/migrations.json` may collide (`pin-migrations.mjs`). Full check, native suites, push, tell Frontend, Design Review, GitHub & Deployment.
3. The one report on services and affiliates, the real Mailpit once, then speed (measure first).

**Two saved orders of the Head (stop order received directly, 23 December)**
- **Names need only one language.** Not started. The fields are in `D:/Souqak-Setup/plan/connect/orders/D-product-form.md` (group D). `eitherLanguage` in `lib/field-rules.ts` already does it for the store's settings; the shop shows the language that exists, and nothing is copied silently into the other one. The new services tables ask for both languages (`souqak.both_languages`): ask the Head whether the order covers them too before the join.
- **Design Review's answers:** services, affiliates, booking and invitations agreed, no field to change. The same booking `key` with other content is `reused`, a waiting booking holds its time (`free: false`), no confirm or cancel button, no price. No real public address of a store is known (`/store/{store}` opens demo names only): keep `link` null, do not build `/ref/{code}`; ask the website builder's session later.

**For the Head and Saad**
- Owners of stores that exist already get none of the new rights (`vendor.service.read`, `vendor.affiliate.*`, `vendor.booking.*`); new owners do, no staff role does. Giving them is an access change that needs Saad's yes, like 2027-01-03.
- Open: who enters providers and times; who is a marketer and does each get an own link (the picture has one per store); who confirms a booking and what cancelling means; who pays commission and when. A waiting request holds its time until that is decided.

**Tools:** `node D:/Souqak-Setup/backend/breaks.mjs <worktree> <breaks.json> <new log folder>` tries deliberate breaks in copies. The copies (`logs-breaks-*/copies`) are ours and may go, but each holds a junction to the shared `node_modules`: remove the junction first, never delete through it.

**Older: 23 December, fourteenth session.**


| Piece | State |
|---|---|
| Join: drills, registering, rights of older owners | **Done, pushed: `backend/base` = 1bc8b5bf.** Code Review PASS on the three. All nine parts of the full check, 22 native suites, both drills, gitleaks green; some only on a second run after three older tests were corrected (`logs-join-reg-*`). Those test commits (75b0cf23, 2c503422, 1bc8b5bf) are shown to Code Review, no answer yet. Told: Frontend, Design Review, GitHub & Deployment. main from part 14 on is not joined |
| Only the owner takes money out | **15e10a22** on `backend/owner-team-rights` (worktree `backend-site-pages`), tests green, with Code Review. Nobody withdraws or changes the account while the one owner is not clear; the 403 says `several_owners`, `no_owner`, `no_record` or `owner_not_active`, the wallet the same in `withdrawClosed` |
| Waybill | **6897da73** on `backend/waybill` (worktree `backend-waybill`, on e4bf1300), tests green, with Code Review. `GET /api/vendor/parcels/{store}?product=&page=&size=` is what the page prints; `stage`, `product`, `counts` on the order list. Shape agreed with Design Review |
| Services, affiliates, booking, speed | Not started. The four pictures are read: `C:/Users/saado/Desktop/Souqak/figma screens` (private) |

**Next**
1. PASS on 15e10a22 and 6897da73: bring `backend/base` into each branch or merge both in `backend-base` (only `db/pilot/migrations.json` can collide: `pin-migrations.mjs`), full check and native suites, push, send Design Review both commits (promised).
2. Small piece, promised to Design Review: the list of invitations also returns ended ones with `expired: true`, only for the account with that confirmed address.
   In the same piece, asked by Design Review: `store.name` in `GET /api/account/invitations` is `souqak.stores.label` and may be null. Look whether `souqak.order_store_name` fits (it gives Arabic and English), and make the type `string | null` if it can stay empty. Their page shows "a store on Souqak" for null today.
   The shapes for services, affiliates and booking as Design Review has them: `D:/Souqak-Setup/plan/five-screens/plan.md`. Read it before point 3.
3. Services, affiliates, booking, speed. Agree on the shape with Design Review first. No payout, no message, behind a switch that is off; who confirms a booking, who pays commission and when, who may list a model: open with Saad.

Run the native suites BEFORE Code Review when a migration changes old rows. A native result counts by its line `exit N`, never by the end of a pipe.

**The failing fetch in registering:** cause still not found, the log names it when it happens again.

**Older, end of the thirteenth session:**

| Piece | State |
|---|---|
| main joined | Done, pushed: `backend/base` = e4bf1300 (main 859d6406; tree the same as 0b0c69cf) |
| Database drills | **Code Review PASS on 1dfc0666** (`backend/database-drills`, worktree `backend-database`). Ready for the next join. No hosted and no large database was tried |
| Registering | **7a144076** on `backend/registering` (worktree `backend-opening`), committed BEFORE its tests ended. It repairs both points of the second round of Code Review (ISSUES on 4744cf70): the four routes stand in the list of `tests/wrong-account.mjs`, and a refused try costs no other limit anything (`giveBack` in the account store, `spend` in `auth.ts`; the wait is the longest of the full limits). The full check on 4744cf70 (`logs-registering-2`) was green except `wrong-account`. Real Mailpit tried once on that text: good |
| Owners of older stores | **b34c6ca1** on `backend/owner-team-rights` (worktree `backend-site-pages`): `2027-01-03-owner-team-rights.sql`, 5 of 5, three deliberate breaks caught. Not with Code Review yet |
| Only the owner takes money out | **7bb436e9**, the commit after it: `2027-01-04-owner-takes-money.sql`, `tests/owner-takes-money.mjs` 9 of 9. `money`, `money-routes` and `vendor-team` were red only from the test rows, repaired, second run not read yet |

**First, in this order**
1. **Last round read, all green.** On 7a144076: registration 14 of 14, account-store 47 of 47, wrong-account 2 of 2, types. On 7bb436e9: owner-takes-money 9 of 9, vendor-team 18 of 18, money 16 of 16, money-routes 8 of 8, types. Not run on these commits: the full check, the native suites, the real Mailpit, gitleaks.
2. Registering: send the difference `4744cf70..HEAD` to Code Review (mcp:launch:22509c02dd49cfe79ae17bbaca0c3e306fa2c71b4efa58939f1e75240a7d4bbb), with the answer on the failing fetch below.
3. Money: the tests must be seen to fail without the change. Breaks still to make, in a copy: the gate in `money.acting_store`, the refusals in `change_person`, `add_person` and `accept_invitation`, the trigger `keep_owner_only`. Also run `money-native` (its rows changed) and `vendor-team-native`.
4. Join into `backend/base`, in `backend-base`: drills 1dfc0666 (PASS), registering after its PASS. The one full check there. Push.
5. Bring that base into `backend/owner-team-rights`. Then the drills know the two new migrations: add the changed rows to `rowChanges` in `tests/fixtures/drill-rows.mjs` if they name some. Full check, native, gitleaks, then both commits to Code Review as an access change (`docs/CODE-APPROVAL.md`).
6. The one report to the Head (mcp:launch:e2f7630467ba2e538093f1b99a92bd1f3a82b9213acbe637b87d701f00ff1958), short, done / not done.
7. Waybill, services, affiliates, booking, speed. Design Review (mcp:launch:10053aa6dfd31e3249b0911dd68373dafb2eb51b7c2e386abf3b19bed775c913) agrees on the shape first; it has the shape of the money rule (`ownerOnly`, `owner_only`). Who confirms a booking, who pays commission and when: open with Saad, no rule of ours.

**The failing fetch:** cause NOT found. 6,000 fast tries and four whole runs of the old code under load did not repeat it. The log now names the network cause, so the next one explains itself. The answer is read to its end now and no longer cut off, which was the suspicion, not a proof.

**Clean up:** `C:/Users/saado/AppData/Local/Temp/claude/f44ee8532e750ff6/e9742080-d5e5-4400-acaa-bd03dfa594b2/scratchpad/m` holds nine copies of our own code for the breaks. In each, `node_modules` is a link to the one of `backend-base`: remove the links first with `cmd /c rmdir`, never `rm -rf` through them.

**Condition before the first release that contains the staff page:** both migrations go with it, because the owners of older stores are refused without the first. They change existing access, so **Saad himself must say yes**. Never on a hosted database before that. Afterwards read `SELECT merchant_id, kind, reason FROM team_private.store_owners WHERE reason IS NOT NULL` and give Saad the list: those stores were left as they are, somebody has to name their owner, and until then nobody can withdraw there.

**Money rule:** decided by the Head until Saad says otherwise. The bank account has no right of its own, it asks for the same one, so it is closed too, also for suppliers. To open it again `team_private.owner_only()` answers an empty list; nobody's stored rights were changed.

**For Saad, before short codes are ever switched on for customers:** five callers together can keep one address from confirming for a day. The long code has no such limit.

**Older, earlier in the thirteenth session:**

| Piece | State |
|---|---|
| main joined | **Done, pushed: `backend/base` = e4bf1300**, with main 859d6406 (parts 2 to 13). The tree is the same as 0b0c69cf, whose full check was green, so nothing ran again |
| Registering | **4744cf70** on `backend/registering` (worktree `backend-opening`), with Code Review, second round. Its tests 13 of 13, real Mailpit tried once and good. Full check: `logs-registering-2`. Join after PASS and green. Switch stays off |
| Database drills | Code Review **PASS on e0b54e85**. Their four small notes: done in **1dfc0666**, native 3 of 3, clean. Left: the difference to Code Review. No hosted and no large database was tried |
| Owners of older stores | **b34c6ca1** on `backend/owner-team-rights` (worktree `backend-site-pages`, on e4bf1300). New migration `2027-01-03-owner-team-rights.sql`, 5 of 5 tests. After the drills are joined: bring the base in, add the changed rows to `rowChanges` in `tests/fixtures/drill-rows.mjs`, full check, native, Code Review |
| Only the owner takes money out | Head's decision until Saad says otherwise. Not committed yet, in `backend-site-pages` on top of the owner rights (now b34c6ca1): `2027-01-04-owner-takes-money.sql`, `tests/owner-takes-money.mjs`. The bank account asks for the same right, so it is closed too, also for suppliers. To open it again: `team_private.owner_only()` answers an empty list. Left: tests, breaks, commit, full check, Code Review. Design Review has the shape (`ownerOnly`, `owner_only`) |
| Next | Waybill, services, affiliates, booking, speed. Design Review (mcp:launch:10053aa6dfd31e3249b0911dd68373dafb2eb51b7c2e386abf3b19bed775c913) first agrees on the shape. Who confirms a booking, who pays commission and when: open with Saad, no rule of ours |

**Condition before the first release that contains the staff page:** `2027-01-03-owner-team-rights.sql` goes with it, because the owners of older stores are refused without it. It changes existing access, so **Saad's own yes** is needed. Before: read `SELECT merchant_id, reason FROM team_private.store_owners WHERE reason IS NOT NULL` after the migration and give Saad that list; those stores were left as they are and somebody has to decide their owner. Never run on a hosted database until then.

**Registering, worth knowing:** giving a mail back only after a failed delivery would show who has an account, so the mailbox is asked before anything is counted (503 `mail_unavailable`). New answers for the screens: 429 `too_many` with `retryAfterMs` when the mails are used up, 503 `mail_unavailable`. Digits: 8 to 12.

**Older, twelfth session:**

| Piece | State |
|---|---|
| Staff and users | **Done: `backend/base` = 0b0c69cf, pushed.** Code Review PASS on 22f88409. Full check 1,454 passed, 0 failed, 1 skipped; 22 native suites green, 112 passed (two of them on a second run, `logs-native-staff-join-2`). Told: Design Review, Frontend |
| Database 1 and 2 | **Done, e0b54e85** on `backend/database-drills` (worktree `backend-database`, local, holds `backend/staff`). Migrations 2 passed, backup and restore 1 passed, both with the migrations up to 2027-01-02. Steps: `docs/operations/backup-restore.md`. Left: give the branch to Code Review (nobody else has read it), then join into `backend/base` |
| Folders `catalog-...` | Cause found: `tests/persistent-catalog-db.mjs` never deleted its folder, also when green. Repaired in b7548419 (four tests, also after a failure), in main since part 9. Runs from part 9 on leave none. The 116 old ones wait for Saad. A run that is killed from outside can still leave one |
| main | Parts 9 to 12 are merged (#188 to #191), main = 80ad779b. **Migrations up to 2026-12-24-18 are frozen: only add new ones.** Part 13 is next. `backend/base` does not have this main yet: join it with the next piece |
| Registering | 758b9388 on `backend/registering` (worktree `backend-opening`, on 22f88409), local, no migration. With Code Review. Full check: `logs-registering-1`. Routes `register`, `register/confirm`, `recovery`, `recovery/reset` under `/api/account`; off without `SOUQAK_REGISTRATION=1` and `SOUQAK_LOCAL_MAILBOX`. Not tried with the real Mailpit, only with a small server that takes the same call |
| Next, nothing started | Waybill: `souqak.list_store_orders(wanted, page, size)` in 2026-12-24-16-orders.sql has no filters yet; `stages` in `lib/server/fulfilment.ts` has `ready_to_ship`; the export in 2026-12-25-reports.sql is the nearest example of filters. Add filters `product` and `stage=ready_to_ship` on the store's order list. Then services, affiliates, booking, speed |

**Registering: Code Review answered ISSUES on 758b9388. First job of the next session, a new commit in `backend-opening`, then its tests, the full check whole in a new log folder, and the difference to Code Review:**
1. Short codes: at least 8 digits (`readCodeRules`), and a limit per address and day, as `recoveryDay`. Today 100 guesses an hour go on for ever, and a staff invitation goes to whoever confirmed the address.
2. The mail limit may not be silent: answer 429 `too_many` with the wait, the same for new and taken addresses. One caller gets a smaller share, for example 3 an hour, so that one stranger cannot use up all 10.
3. Start the delivery after the answer. A mail that was not delivered must not use up one of the 10.
4. `tests/registration.mjs` failed once in two runs there ("only a few mails", 9 instead of 10, TypeError of fetch): perhaps a kept connection that the test server had closed. Find the cause, do not just repeat.
5. From Quality, checked in the next commit: with the mails used up, status, body and `Retry-After` must be the same with and without an account, also for the share per caller: add a test that compares them. And name the cause of point 4.
Right already: passwords, loopback only, log, long code for recovery. The old test page `lib/customer-test/http.ts:177` has a fixed 12.

**Nothing of ours was running at the restart.**

**From Code Review on staff, open, not blocking:** owners of existing stores get only `vendor.team.invite` by the migration, not `.read` and `.manage` · a store without a team record cannot take anybody (only stores made without an approval) · a database that ran the earlier text of 2027-01-02 must be rebuilt.

**For Saad, through the Head:** the code for a new account: long, for a link in the mail (default), or digits, now possible from 6 · shortest password, 12 now.

**Older, eleventh session:**

**Newest, 23 December, eleventh session. This part wins over everything below. A fresh session reads only this part, "Left, in order" points 5 to 9 and the conditions of the eighth session, and "Limits".**

**Order of the Head:** 1 public profile, 2 enquiries closed, 3 staff, 4 (helper) database 2, 5 registering, then waybill, services, affiliates, booking, then speed. One report when 1 to 3 are done. New migrations only, nothing into main by us, at most two sonnet helpers. A supplier or factory that changes its public name after the approval: no decision, the Head asks Saad; change nothing, each change stays in the history with who and when.

**Done**
- **1 and 2: `backend/base` = fd3214f4, pushed.** Public profile (051481af, 53aa9401) and no enquiry of an investor while messages are off (0f2d2dfd). Code Review PASS, full check 1,436 passed, 0 failed, 1 skipped. Told: Supplier, Frontend, Quality.
- **Cuts for main, on GitHub, Code Review PASS, told to GitHub & Deployment:** `save/exact3-23-investors` d56859b6 (closed enquiries), `save/exact3-9-...` 79eba5ce, `-10-...` 8d122fff, `-11-...` fea42e3e (one coupon case waits for part 12, agreed by the Head). exact2-12 is unchanged. Part 8 is in main (a5894517) and joined as 1bd36fb9 in the worktree `backend-base`, **local, not pushed**: outside `tools/demo` the same as fd3214f4, types and migrations green. It goes out with the staff join.

**In hand**
| Piece | State |
|---|---|
| Staff and users | 55d61a53, branch `backend/staff`, worktree `backend-site-pages`, on fd3214f4, local. Migration `2027-01-02-team-people.sql`. vendor-team 18, native 7, 13 breaks caught. Started at the end of this session: full check `logs-staff-1` (only types and migrations were done, both green) and all native suites `logs-native-staff-all`, both in the tools folder. The restart may have stopped them: look at the `.exit` files and start only the missing parts again, in new log folders. Do not change the worktree before they end. Code Review and Design Review have the commit, no answer yet. After PASS and green: join, push, tell Design Review (mcp:launch:10053aa6dfd31e3249b0911dd68373dafb2eb51b7c2e386abf3b19bed775c913) and Frontend the commit, then the one report to the Head |
| Database 2, backup and restore | A sonnet helper in `backend-database`, started by this session, not finished: `tests/backup-restore-native.mjs` and `tests/zz-break-backup.mjs` (its own throwaway for breaks, never commit it) lie there without a commit; `docs/operations/backup-restore.md` was not there. It may end with this session: then a new sonnet helper goes on from these files, with the order in `handoffs/backend-database-drills.md`: compare rows by content, sequences, owners, rights, row rules, triggers, functions; behaviour on the copy; a write after the backup is not in it; times and size; eight breaks |
| Review of the finished drill of database 1 | Done by reading, abe6d0a2 is sound. The removed GRANT was a leftover break, right to remove. To add once staff is joined: merge `backend/base` there, and rows for `team_private.state`, so that 2027-01-01 and 2027-01-02 meet old rows |

**Learned:** whoever changes `souqak.memberships` of a store takes those rows FOR UPDATE first and the store lock after it. `may_change_store` holds the own membership while it waits for the store, the other order is a deadlock (`team_private.lock_team`).

**For Saad, through the Head:** the rights of the six roles (starting values, no role takes money out); whether an invited person can also decline.

**Older, tenth session:**

**Newest, 23 December, tenth session. This part wins over everything below. A fresh session reads only this part, "Left, in order" points 5 to 9 and the conditions of the eighth session, and "Limits".**

**Order of the Head:** public profile, staff and users, registering, then waybill, services, affiliates, booking. New migrations only, nothing into main by us, at most two sonnet helpers.

**Done**
- **Proof of the closed switches:** `save/exact2-8` to `exact2-23` on GitHub. GitHub & Deployment compared them and goes on with part 8. Parts up to 7 are in main (56227c8e).
- **`backend/base` = 635a1cd9, pushed:** opening a store, plan step, documents, stock, kept drafts, main with part 7. PASS from Code Review. Full check on 184a08e1: 1423 passed, 0 failed, 1 skipped; 635a1cd9 differs only under `tools/demo`. 20 native suites green (11 on 15cc30f4, 9 on 184a08e1); `merchant-pilot-db` was red only from a connection timeout, 11 of 11 alone.
- Told: Frontend, Vendor, Website UI, Supplier, Quality, and the report of points 1 and 2 to the Head.
- In a join with main: `lib/server/merchant-appearance.ts` and its two routes stay deleted here (removed in a1b5e870), main still has them.

**In hand**
| Piece | State |
|---|---|
| Public profile of supplier and factory | 05ef8836, branch `backend/public-profile`, worktree `backend-opening`, local. Migration `2027-01-01-business-profile.sql`. Its tests 12 of 12, native 3 of 3, seven rules broken on purpose all caught. Full check stopped on purpose after 4 of 9 parts (types, migrations, db1, db2 green), because the commit must change: run it whole on the new one. Code Review: ISSUES, see below. After both are good: join into `backend/base`, push, tell the Supplier officer (mcp:launch:4f8522d0063be69fd2c1b59a00e1d6ded3022f13e5c1f7032062541a3011c266, has the shape already) and Frontend |
| Database point 1, migrations | Done by the helper, not read by me and not reviewed: abe6d0a2 on `backend/database-drills` (worktree `backend-database`, local). `tests/migrations-native.mjs` 2 passed, 0 failed, 39 s: 55 migrations on an empty and on a filled database. 105 of 166 tables have no rows in it. The helper removed a `GRANT SELECT ON souqak.stores TO sq_guest` from the drill rows, a break that was left in: look at it |
| Database point 2, backup and restore | Not started: suite and document do not exist. Starting points in `handoffs/backend-database-drills.md` there. A new sonnet helper can do it |
| Staff and users | Shape agreed with Design Review (mcp:launch:10053aa6dfd31e3249b0911dd68373dafb2eb51b7c2e386abf3b19bed775c913), see below. Not started in code when this was written |

**Staff, what I promised Design Review**
- `GET|POST /api/vendor/team/{store}`, `POST /api/vendor/team/{store}/{person}` with edit, rights, stop, start, remove, renew. Rights `vendor.team.read`, `.invite`, `.manage`.
- `id` is a team record, not the account. Name, email, phone are what the store typed, never the person's own profile. The email cannot be edited. `revision` per person.
- An invitation waits 14 days by the digest of the email; the person accepts it themselves at `GET|POST /api/account/invitations`. The answer never says whether the email has an account. Nothing is sent.
- `lastSignInAt` comes from `auth_private.history` (`signed_in`), only after the person joined.
- Six roles: manager, orders, products, support, accountant, assistant. Their rights are our starting values, Saad decides.
- Answers: 409 taken, stale, last_owner, expired; 403 beyond, own.
- Waybill: filters `product` and `stage=ready_to_ship` on the store's order list. Affiliate: `rate` 5 to 30, figures, no payout. Services and booking behind a switch that is off. Coupon without an end: noted, not promised.

**Public profile: Code Review answered ISSUES on 05ef8836.** Rights, locks, reach, trigger and `directory.project` pass. Not repaired yet. Do it in `backend-opening` as a new commit, before the join; the migration is applied nowhere, so it may still change (then `pin-migrations.mjs`):
1. `list_business_profile` copies an old rating that the owner never saw. Always write null.
2. The backfill leaves old listings up on the curator's yes. Add `UPDATE directory.profiles SET listed = false WHERE listed;` to the migration, as 2026-12-14 did. The last test in `tests/business-profile.mjs` expects the opposite and must change.
3. `label()` lets invisible and turned-around text through (U+200B, U+202E). Ask for one visible character like `visible` in `lib/server/messages.ts`, refuse `\p{Bidi_Control}` like `lib/server/appearance.ts`. Test both.
Then: its tests, the native test, the full check, the new commit to Code Review (reads only the difference), a copy of the result to Quality.
- To know: a business approved before the migration gets a draft but not the new rights (no step adds them; the same with every new right). `vendor-home.tsx` lines 339, 404 and 468 expect the rating as a number. A vendor whose store Souqak stopped still reads the supplier list.
- Ask the Head: after the approval a supplier may change its public name and list it without Souqak looking again. No decision is recorded that I know of.

**Then, also urgent: enquiries closed while messages are off** (GitHub & Deployment, order of the Head; they do not merge part 23 without it). Not started, only read.
- `sendEnquiry` in `lib/server/investor.ts` does not ask `SOUQAK_MESSAGES`. Let it ask `messagesOpen(process.env)` from `lib/server/messages.ts` before anything else and answer 503 `messages_closed` (add that code to `statuses` in `lib/server/route.ts`). My reading: only sending is closed; reading, declining and withdrawing old ones stay. Look whether the import makes a circle.
- Test: refused for every value but "1", the function and the route, and the database never asked. `tests/investors.mjs` then needs the switch on.
- Twice: a new cut `save/exact3-23-investors`, one commit on `origin/save/exact2-22-returns`, nothing overwritten; and the same change in `backend/base`. Send GitHub & Deployment (mcp:launch:c298d865136f354bc7eec9d4cab561d82822a2220a73825624ba3e60cc14c511) the exact commit; Code Review reads it first.

**Staff, design read against the code (new migration, sorts after 2027-01-01)**
- `team_private.state` stays the source of memberships: its triggers `copy_team` (nobody gives a right they do not hold) and `tell_team` go on. New functions write its payload: revision + 1 and one more event `{action, merchantId, actor, target, at}`, because the length of `events` must equal the revision. A new `membershipVersion` with each change.
- New table `team_private.people`: id, store, account or null, name, email, email_key (sha256 of the address after `normalizeEmail`), phone, role, permissions, state invited|active|inactive, what it starts as, invited_by, expires_at, joined_at, revision, key. Unique in a store: email_key, account, key. A trigger on the team record adds a line for members who have none (the owner: name and phone from the approved application, email null; tell Design Review that the owner's email can be null).
- Stop takes the person out of the team record and keeps the rights in `people`; start puts them back and answers `beyond` when the giver no longer holds them. Changing the role sets the rights of that role.
- Accepting: the giver is the inviter. `copy_team` finds the giver only in `pending`; teach it one line: `giver := CASE WHEN step ? 'inviter' THEN step->>'inviter' WHEN ...`. Only an account with this confirmed email (`auth_private.accounts`, `confirm_digest IS NULL`). New shopper right, for example `shopper.invitation.own`.
- `vendor.team.invite` becomes a name in `souqak.permissions`: `tests/permissions.mjs` lists it as `serverOnly`, `tests/applications.mjs` line 162 expects it only in the team record.
- New codes `last_owner`, `expired` in `lib/server/service.ts`.
- Locks always in this order: `may_change_store`, the team record, the person. Native test: two changes at once, stop against accept.

**Later questions for Saad, sent to the Head:** a plan chosen before the approval starts on the day of the approval; whether small changes of a public profile may stay visible without a new yes.

**Older, ninth session:**

**Newest, 23 December, ninth session. This part wins over everything below. A fresh session reads only this part, "Left, in order" points 5 to 9 and the conditions of the eighth session, and "Limits".**

**Orders of the Head today:** opening a store, then the plan step (both approved), then full check of everything together after Code Review, merge, and one report. Then database 1 to 3, registering, V057, gaps. Closing a store by the vendor stays out. At least one document per kind is fine as a start. No pull requests from us. At most four test databases for us and helpers.

**One line of local commits, not pushed, not merged.** Newest: **a7265dda, branch `backend/store-opening`, worktree `backend-site-pages`.** Scan clean from 23f2f4ef.

| Commit | What |
|---|---|
| ca6503a3, b28da140, a70c8a13 | `keep`, stock without options, required documents |
| 40012ca6 | Repairs the migration of a70c8a13: the real owner may not make temporary functions |
| 253837b1 | Opening a store, shipping ready, plan step before the approval |
| 15cc30f4 | A staff decision stays valid when only the plan changed (Website UI officer) |
| 7f08f455 | Test only: `tests/product-stock-native.mjs`, two people count the same stock |
| a7265dda | `open` true or false in the website's read and publish answers (Vendor Dashboard officer) |

`backend/opening` (worktree `backend-opening`) stands at 7f08f455: do not touch that worktree while the native suites run there, then fast-forward it.

Tests:
- Full check of 253837b1: all nine parts green, 1422 passed, 0 failed, 1 skipped. Later commits have no full check: the check of the join covers them.
- a7265dda: `store-opening` 11, `site-pages` 21, types and migrations green.
- On PostgreSQL 17: `store-opening-native` 3 and `product-stock-native` 5 passed, each run alone.
- 19 native suites on 15cc30f4: running when this was written, detached, logs and `.exit` files in `logs-native-opening` of the tools folder. If they stopped, start the missing ones again on a7265dda with a new log folder: `native.sh <worktree> <new folder> <suite ...>`; both new suites are in its list now. `site-pages-native` must run again on a7265dda.

- **One native suite is red: `merchant-pilot-db`** (9 passed, 2 failed, one of them the parent test), at "shopper order write is denied and rolls back the reservation". The message is `connection to server ... timeout expired` from psql, so probably the busy computer, as in the seventh session. Not proven: run it again alone on the newest commit. If it fails again, compare with `backend/base` before the merge. The Head was told "7 finished, all green" before this one ended.

**Next, in order**
1. Native results. Send them to Code Review (mcp:launch:22509c02dd49cfe79ae17bbaca0c3e306fa2c71b4efa58939f1e75240a7d4bbb), together with a7265dda, which it does not know yet. It reads the parts for main first; no verdict on this line yet.
2. Vendor officer (mcp:launch:fd8789b0ee2c161007ac507bc09f611f1d3de34a5ec6017ab3213ab7992f2c90): `open` is in GET site/{store}/home and in the answer of publish, as asked. Not in the answer of `show`: read again after it. Told; they still want the commit when it is in `backend/base`.
3. After Code Review: merge the line into `backend/base` (`--no-ff`), full check there, push. Then tell Vendor, Website UI (mcp:launch:cb9ca29966bdf15fb1c0a853fa5914d3765b2784272d838d77a15a20603a2524, wants the commit), Supplier and Frontend. Then the one report to the Head.
4. main is at 8f0050b6 (pull request 184, part 5): join it into `backend/base` as described below.
5. Then database point 3 and the rest of the Head's order.

**New order, passed on by the Head as Saad's own, 23 December: five more vendor screens with their functions.** Not started. First finish the piece in hand (steps 1 to 4 above), then this. The Head did not say whether it goes before database point 3 and registering: ask in one line.
- Pictures: `C:/Users/saado/Desktop/Souqak/figma screens`. Private, never in Git.
- The Design Review officer builds the pages (branch `app/five-screens`) and sends us the exact list. Answer them directly. Tell the Head only when 1 is ready or something blocks.
- Every function has its own permission, checked on the server and in the database. No store reaches another's data. New migrations only, nothing into main: Saad's yes covers parts 2 to 23 only.
1. **Staff and users, FIRST:** list with search, role filter and pages; add; change role; switch active or not; last sign-in; permissions per role. Read `lib/server/team.ts`, `team-repository.ts`, `lib/membership.ts` and the team tables first (`copy_team` in the applications migration copies rights to `souqak.memberships`), and say what is missing.
2. **Waybill to print** for an order that is ready to ship, reached from the product panel.
3. **Services directory:** affiliate programme, marketing companies, models, influencers, with details and featured ones.
4. **Affiliates:** commission 5 to 30 %, referral link, orders and sales that came through it, commission owed. Discount codes: the coupons that exist.
5. **Booking a model:** free times; one time booked only once, also with two people at the same moment (prove it with a native test); waits for the model's confirmation.
- **Not decided:** paying commission, paying for a booking, messages to people, who may list a model. Build no payout and send nothing. Keep them behind a switch that is off, and send the questions to the officer for their list.

**For the Head, in the report:** a plan chosen before the approval starts on the day of the approval, not of the opening. No money moves today; Saad decides before real payments.

**For new migrations:** always run `node tools/test-db.mjs migrations`, the embedded suites do not know the limits of the real owner. A text that is replaced inside a function must stay on one line, because files here have CRLF.

**`backend/base` = be3765d3, pushed:** main 18cf05f5 (parts 2 and 3 are in) is joined. Outside `tools/demo` it is the same as c2ab15b3, which passed the full check; types, migrations and the 50 demo tests are green. Main to base is now 309 files. A conflict in such a join: when main equals the part (`git diff <save/exact-n> origin/main -- . ':!tools/demo'` is empty) and part 23 equals the base, our side is right.

**Helper** (database 1 and 2), worktree `backend-database`: at the last look three files not committed (`tests/migrations-native.mjs`, `tests/fixtures/drill-fill.mjs`, `drill-rows.mjs`). It ends with this session: read `handoffs/backend-database-drills.md` there, or continue from the files with a new "sonnet" helper. Do not start over.

**Older, eighth session:**

**Newest, 23 December, eighth session. This part wins over everything below. A fresh session reads only this part and "Limits".**

**Decided since the last session**
- The Head passed on Saad's yes to parts 2 to 23 in main. GitHub & Deployment opens all those pull requests from the `save/exact-<n>-<name>` copies. We open none. We do not copy the parts up to today's main any more. Answer their questions first when a part is stuck.
- After each merge: take main into `backend/base` and check that the difference shrank by that part.
- A migration that reached main never changes. All new work is a NEW migration file, dated after the website part. No pull request for the website part or anything newer.

**Done**
- `backend/base` = c2ab15b3, pushed: join of 23f2f4ef. Full check there: 1409 passed, 0 failed, 1 skipped. The Vendor Dashboard officer is told.

**Built, local commits, not pushed, not merged, one on the other** (scan clean from 23f2f4ef; Code Review asked for all three, no answer yet)

| Commit | Branch, worktree | What | Tests so far |
|---|---|---|---|
| ca6503a3 | `backend/keep-draft`, `backend-site-pages` | `keep: true` on `save`. Migration `2026-12-29-keep-draft.sql` | site-pages 21 of 21. Full check: all nine parts green, 1410 passed, 0 failed, 1 skipped. Native suites not run |
| b28da140 | `backend/opening`, `backend-opening` | Stock of a product without options. Migration `2026-12-30-product-stock.sql` | product-options 20 of 20, six neighbours green. Full check not run |
| a70c8a13 | the same | Nothing is sent or approved while a document is missing. Migration `2026-12-31-required-documents.sql` | applications 30 of 30 and 7 of 7, notices 4 of 4 (run before the last edit of the server file), types. Full check not run |

- Stock: the fault was true. `POST /api/vendor/product-options/{store}/{product}` `{ action: "stock", fields: [{ onHand, stockRevision }] }` without `id` is the product itself, first time `stockRevision: "0"`. The answer has `stock: { onHand, held, stockRevision }`, null when the options are counted. Right `vendor.stock.write` or `supplier.stock.write`. No file of parts 2 to 23 is changed; the parts have the fault as before, not worse. Tell the Supplier officer and Frontend when it is in `backend/base`.
- Documents: before this, the code asked for NO document. Now: settings `service_private.document_rules` (at least 1 for each of the four kinds, our starting value, not Saad's) and `service_private.document_types` (list by name, empty, Saad decides). `GET /api/applications` answers `documentsAsked` and `uploadsOpen`. While uploads are closed, sending without the document answers 409 `uploads_closed`. So today nobody can send an application. A document is an id or `{ id, type }`.
- `node_modules` of `backend-opening`, `backend-site-pages` and `backend-database` is a junction to `backend-base`: remove it with `rmdir` before the worktree goes.

**A helper is at work** (database points 1 and 2): worktree `backend-database`, branch `backend/database-drills` from 23f2f4ef. Order: every migration on an empty PostgreSQL 17 and on filled tables; `tests/backup-restore-native.mjs` and `docs/operations/backup-restore.md`. At the last look two new files, no commit. If its report is not in this session, read its commits and `handoffs/backend-database-drills.md` there. If neither exists, start a new "sonnet" helper with the same order.

**Left, in order**
1. Answer of Code Review. Native suites. Full check and native suites of a70c8a13. Then normal merge into `backend/base`, full check there, push, tell Vendor Dashboard (`keep`), Supplier officer and Frontend (stock).
2. **Opening a store** (Head, front of the backend part), new migration `2026-12-31-store-opening.sql`, not started. The design, read against the code:
   - `souqak.stores.is_open boolean NOT NULL DEFAULT true`. Approval (`create_business`) sets it false for a vendor and leaves `opened_at` empty until the opening. So stores in tests, and stores from before, count as open; only approval makes a store, and a test must prove that such a store is closed. Say this to the Head.
   - The view `souqak.open_shops` also asks `is_open`. Every reader for guests and shoppers goes through it: products, store page, website, basket, orders. `souqak.investor_listed` reads `stores` directly and needs it too. Publishing and saving go on as before.
   - New right `vendor.store.open` (business), also in `lib/membership.ts`.
   - `GET /api/vendor/opening/{store}` (right `vendor.setup.read`): `{ open, openedAt, missing: ["application","website","product","shipping","plan"] }`. `POST { action: "open" }`: refused with the same list. A second click changes nothing.
   - Conditions: an approved application; `appearance_private.site_live` has the page home; one published product; shipping ready; `money.subscriptions` has a plan that has not ended.
   - Lock the store row (after the right was checked) before `may_change_store`, otherwise two openings can wait for each other.
   - No way back to "not open" was ordered: ask the Head.
3. **Shipping ready:** true when the store has an active row in `souqak.store_zones` for the country SA. Checkout takes only addresses in SA, and carriers do not count in `delivery_quote`. Put it into `service_private.setup_progress`, and drop the parameter `shipping` of `readSetup`. Then tell the Website UI officer the shape of 2 and 3 (not told yet).
4. **Plan before approval:** proposal sent to the Head, do not build before the answer.
5. Registering an account: routes local, behind a switch that is off, Mailpit as the only receiver, code length and password length as settings. No mail company, no real mail.
6. The first product step (V057) as drawn: agree the smallest shape with Frontend.
7. The gaps from `plan/missing-tabs/table.md`: the supplier's category right, saving the public profile of supplier and factory and the factory settings, customer lists for supplier and factory. Factory products wait for Saad's picture. Every new address gets its permission, on the server and in the database.
8. Database point 3, speed: about 100,000 products, 20,000 orders, 2,000 stores from a script; the ten slowest calls that pages use, before and after.
9. The Supplier officer's list for the two first ways (for planning; the Head decides the order; not checked by us except stock): basket address `api/shopper/basket` is only on the app branches; the store's order list has no search by number or customer and no period (V011); a pickup order needs an address and keeps no branch (W039); search engine texts, readable link and shipping price per product (V059); cost price and suggested price (V061); shipping on or off for the whole store, own delivery (V043); order as a gift (W036, W037); product picture on an order line (W044, W046, W047, V012). The officer is told that the stock fault was true and is repaired in b28da140, not merged.
   Corrected by the officer later the same day, also only for planning: options and values are wanted in Arabic and English, the screen has one box each (V062, the same question as V057); the search has no delivery speed, "available in stores", recommended, trending, flash sales or number of ratings (W031); vendor products have no minimum order (V061); "running low" has no server part (W028).
- One report to the Head after the database part, one after the backend part. The database part may run beside the backend part. The rest of the Supplier officer's list: `plan/connect/pages.md` next to the tools folder.

**Conditions before uploads open** (list, uploads stay closed)
- Saad chooses a storage and a virus scanner.
- A picture or file that the scanner refuses must count as deleted everywhere: website, store page (`souqak.store_picture`, `public_site_page`, `publish_site_page`). Today only the applications look at `scan`.
- An application can be approved while its document still waits for the scan, although staff cannot open it then. Decide it before uploads open.

**How:** heavy commands through `slot.sh`; independent suites side by side; at most four databases at once; stop under 5 GB free on C or D (last look: C 11, D 8.5). Tools: `check.sh`, `native.sh`, `scan.sh`, `pin-migrations.mjs` after each new migration.

**Before this session, seventh session, older:**

**Newest, 23 December, seventh session. This part wins over everything below. A fresh session reads only this part and "Limits".**

**The website pages are in `backend/base`:** join 19bd908a, same files as the reviewed 97540fa4 (`save/site-pages`). No pull request, nothing released or connected, uploads and public pages off.
- Code Review: PASS on 97540fa4. Its three findings are repaired: the first publication needs the number of the store page that was seen (`store_unseen`), a deleted picture stops a publication, numbers keep three decimals.
- Full check on the join: 1407 passed, 0 failed, 1 skipped. 18 suites on PostgreSQL 17.12 on 97540fa4: 94 passed, 0 failed.
- Not tested: 11 native suites that cannot run on Windows, 2 suites that need the built app, a browser, the editor, a running Next server.
- Tools: `check.sh` for the full check, `native.sh <worktree> <new log folder>` for the native suites (it uses a PostgreSQL folder that has `psql`).

**Small job from the Head, running:** `backend/store-contact` 23f2f4ef from 19bd908a (worktree `backend-site-pages`), on GitHub as `save/store-contact`.
- Done: `storeRevision: null` means not given; a deleted logo or cover stops both publications and is null for shoppers; WhatsApp number in the store page and as a contact link (Head decided). Nine rules broken on purpose, all caught.

- Code Review: PASS on 23f2f4ef. Full check there: 1409 passed, 0 failed, 1 skipped. Vendor Dashboard officer: the shape is agreed.
- Native suites on 23f2f4ef: all 18 green, 94 passed, 0 failed. Ten of them needed a second run, because the computer was full the first time.

**Left, in order**
0. **Start here. Every condition is met, the merge is not done yet:** normal merge (`--no-ff`) of 23f2f4ef in the worktree `backend-base` into `backend/base`, full check there (`SLOT_FIRST=0`), push. Then tell the Vendor Dashboard officer, and report to the Head, with these two open points: a picture that the scanner refuses must count as deleted once there is a scanner; the officer asks for an optional `keep` on `save`, which leaves the replaced draft among the versions.

**Order of the Head, 23 December ("a big jump in the backend and the database, in parallel").** Saad wants the work. This is not the yes to parts 2 to 23 in main, and not to a server or release. All local, invented data only, no pull request.
1. Database: an empty PostgreSQL 17 through every migration in order, then the same on a copy that already holds data. Report what only works on an empty database.
2. Database: backup and restore, really done. Dump, restore into a new database, compare counts, rights and row rules, run one access suite on the copy. Write the steps so that somebody else can repeat them. A condition before any database is connected.
3. Database: speed with about 100,000 products, 20,000 orders and 2,000 stores from a script. The ten slowest calls that pages use, repaired with an index or a better query, before and after.
4. Backend: the gaps in `plan/missing-tabs/table.md` next to the tools folder: the supplier's category right, saving the public profile of supplier and factory and the factory settings, customer lists for supplier and factory. Factory products wait for Saad's picture. Every new address gets its permission, on the server and in the database.
5. Backend: what the Supplier officer's list of missing page connections shows. It comes to this session and to Frontend.
6. Bring the exact copies of parts 2 to 23 up to today's main, so that part 2 can start the minute Saad says yes.

**How:** heavy suites in independent groups side by side, at most four databases at once, none skipped. Disk C had 12 GB and D 8.5 GB: remove own test databases after each run, stop under 5 GB. At most two helpers, model "sonnet". One short report after the database part, one after the backend part.

**Known for the database part** (read, nothing built yet)
- `tests/pilot-upgrade-native.mjs` already takes a pilot database with rows through the newer migrations on real PostgreSQL and compares roles, rights, owners and row rules with a new one. It starts from the 21 entries of main, with few rows. Its functions `contents` and `access` fit points 1 and 2 as they are.
- `tests/recovery-rehearsal.mjs` is an old rehearsal of backup and restore: three old files only, macOS paths, a socket folder, so it does not run on Windows. `docs/operations/hosting.md` names it.
- `pg_dump`, `pg_dumpall`, `pg_restore`, `psql` and `pgbench` 17.12 are in the same folder that `native.sh` uses. Roles are not in `pg_dump`: they need `pg_dumpall --roles-only`, or `db/pilot/roles.sql` and `app-roles.sql`.
- A suite that runs out of time leaves its `souqak-*` folder in the temporary folder of the user. Four of ours were removed. Hundreds of others there belong to other sessions: do not touch them, and do not measure them with `du` (it hangs).
- `main` was still 288da2dd at the last look: only 16 changed files under `tools/demo` since the start of the parts.

**Closed:** pull requests, releases, connected database, uploads, public pages. No own pages, collections or domains: they are planned with Saad first.

**Before this session, sixth session, older:**

**Newest, 23 December, sixth session. This part wins over everything below. A fresh session reads only this part and "Limits".**

**Job from the Head:** the backend for the vendor's own website builder. Full order: the seven points are answered in `handoffs/backend-site-pages.md` on branch `backend/site-pages` (worktree `backend-site-pages`, `node_modules` is a junction to `backend-base`: remove it with `rmdir` before the worktree goes).

**State:** built, one local commit `a1b5e870` on `backend/base` b7548419. Scan clean (own scan; Gitleaks not run yet). Not pushed.
- Green: `site-check.test.ts` and `site-pages.mjs` 27, `site-pages-native.mjs` 7 on PostgreSQL 17.12, `store-settings` both files 31, types.
- Changed but **not run yet**: `app-database.mjs`, `applications.mjs`, `merchant-pilot-db.mjs`, `wrong-account.mjs`. `access-switches.test.ts` passed.

**Left, in order**
1. Full check: `check.sh <worktree> <tools folder>/logs-site-pages` from the tools folder. Nine parts, they queue by themselves: run it in the background.
2. The native suites with `SOUQAK_PG_BIN`. The PostgreSQL 17.12 folder is inside the packages of the folder `ft-pr180`, next to the tools folder: `node_modules/@embedded-postgres/windows-x64/native/bin`. At least `app-database-native`, `pilot-upgrade-native`, `merchant-pilot-db`, `store`- and file-related ones, in separate runs. Some may never have run on Windows: compare a failure with `backend/base` before calling it ours.
3. A last look at the diff (one Sonnet reader is allowed). Points to look at: the pilot editor is removed, and `souqak.settings_files`, `public_store` and `save_store_page` are replaced in the new migration.
4. If a file changes: commit again, `pin-migrations.mjs` when the migration changed, checks again.
5. Gitleaks, then push as `save/site-pages`. No pull request, nothing into `backend/base` without the Head, no release.
6. Report once to the Head: commit, what is extended and replaced and why, numbers for passed, failed and not tested, and that the shape waits for Frontend's answer in the file. Questions for Saad only if needed: typed customer opinions were left out, the countdown has a real end.

**Still waiting:** Saad's own yes for parts 2 to 23. No pull request for them before it.

**Before this session, fifth session, older:**

**Newest, 23 December, fifth session. This part wins over everything below. A fresh session reads only this part and "Limits".**

From now on no folder paths of this PC and no thread numbers in new text here (order of the Head). "Tools folder" is the backend folder outside the repository, named in the older text below.

**State**
- **180 is merged** (main `288da2dd`, from `76b333b9`). Nothing released, no database connected.
- **The parts stay where they are.** Their start `96ddd0e3` is inside main. Main has 16 more changed files, all under `tools/demo`; no part touches one, and part 23 merges into main without a conflict. So the green checks and the saved commits stay valid. When a pull request is opened, merge main into that part first.
- **No pull request for parts 2 to 23** before Saad's own yes about confirmed accounts.
- Commits of the parts: the table in the older text below.

**Point 1, full checks of 18 to 23**
- 18, 19, 20, 21, 22 and 23: green in all nine check parts. So all parts 2 to 23 are green.
- Part 23 together with the new main (branch `backend/try-23-on-main`, trial only): green in all nine check parts too.

**Point 2, exact commits on GitHub**
- Parts 2 to 23 are saved as `save/exact-<n>-<name>`, each the same commit as here, no workflow started. The six swapped copies are untouched. Tool: `order/save-exact.sh <n> ...`; it refuses a name that exists.
- Before it: Gitleaks on exactly the 21 commits, no leaks; every added line of every commit looked through: no private path, no customer data, only made-up numbers and addresses. The owner's first name is in three SQL comments (parts 8 and 10). The same lines are already public in the base.

**Point 3, lines for Saad:** written for 9 to 23 in `plans/parts-for-saad.md` of the tools folder, checked against the code. Worth knowing: when Souqak approves a store, its owner gets every right of that kind at once. The home page and help texts have no switch: what staff publish there, guests see.

**Point 4, browser round**
- A real PostgreSQL 17 for Windows is on this PC after all (from the test of 180), so the limit "no native PostgreSQL" below is out of date.
- `round/round.mjs` in the tools folder: real Chrome, the built app of part 23 with main, Frontend's sign-in screen, four made-up people. Worktree `backend-round`, nothing in it is to be committed.
- No part has a web address for the basket: Frontend writes it (known). The round uses a temporary one.
- **43 of 43 passed, 21 seconds:** wrong and right password, address, basket with two stores, checkout, two presses make one order, simulated payment, stock, another person and another store see nothing, no phone number for the store, cancel one store's part, ship, receive, return of 2 pieces, refund, notices, ledger adds up to zero, sign-out, old cookie dead, clean log.
- Not covered: there are no screens yet for address, basket, checkout, orders and returns, so those steps called the addresses from the open page. No phone size, no English, no other browser.
- Before a new round: build in `backend-round` again (its build folder is deleted).

**Small items:** the plan table (section 8) and a reading order for the reviewers of part 3 are done.

**Next:** wait for Saad's own yes, then the pull request of part 2. A fault in the base from Quality or Frontend goes first.

**Before this session, older:**

**Newest, 23 December, end of the fourth session. This part wins over everything below. A fresh session reads only this part and "Limits".**

**State**
- **180 = `96ddd0e3`: leave it alone, the Head merges it.** No pull request for any part before 180 is merged and Saad has given their own yes.
- **`backend/base` = `b7548419`**, green on GitHub as `40e95b20` in 176, Frontend told. New since `31968732`: four tests remove their temporary folder, also after a failure (proved for `persistent-catalog-db.mjs`; the other three need a real PostgreSQL and passed on GitHub or are not run there: not looked up). The old `catalog-...` folders stay until Saad answers the Head.
- **All parts are cut, one local commit each, each on the one before.** Worktree `backend-main-<n>`, branch `backend/main-<n>-<name>`.

| Part | Commit | Lines without tests | Full check, nine parts |
|---|---|---|---|
| 2 to 8 | `41bd01af` `0e79ee68` `542ce122` `00ed3672` `2bf46a0f` `942bb12c` | as before | green |
| 9 tables of coupons, reviews, orders | `d26bdcd1` | 2,385 | green |
| 10 tables of categories and options | `119c7d13` | 1,637 | green |
| 11 options, categories, search: server | `887f0c2a` | 776 | green |
| 12 orders, basket and checkout with options | `9288e93d` | 1,180 | green |
| 13 the bell | `5ed65756` | 310 | green |
| 14 coupons and reviews: server | `d8f9297c` | 634 | green |
| 15 quotes | `a79cdce4` | 1,513 | green |
| 16 manufacturing | `f92cc2fd` | 1,564 | green |
| 17 messages | `7e0fd92b` | 982 | green |
| 18 store pages, settings, home content, help | `ea6b1e51` | 2,210 | **not run** |
| 19 fulfilment and notices of real steps | `1fc33825` | 1,298 | **not run** |
| 20 money | `c8bf5d31` | 1,781 | **not run** |
| 21 reports, customers, exports, visits | `4f5c507f` | 1,757 | **not run** |
| 22 cancelling and returns | `8ec0414b` | 904 | **not run** |
| 23 investors, last | `30457b7d` | 1,497 | **not run** |

For 9, 10, 12 and 15 to 23 also: own suites green, types green, main's database with rows ok, list of rights ok (`on-main.mjs`, 5 of 5). 11, 13 and 14 have no migration, there only suites and types.

**The one comparison (part 23 against `b7548419`)**
- Database: `node order/same-database.mjs <worktree 23> <worktree backend-base>`: 4,785 lines each (columns, functions, checks, triggers, indexes, views, row rules, rights, rows written by the migrations), **no difference**.
- Files, without `handoffs/`: four differ, all for one reason. Files are applied by name, and the investors come after the returns:
  1. the investors' migration is called `2026-12-27-investors.sql`, not `2026-12-26-investors.sql`, and holds the real percent of returned pieces at once;
  2. `2026-12-26-returns.sql` no longer holds that function;
  3. `db/pilot/migrations.json` follows; 4. one comment in `lib/server/investor.ts` names the file.
- 23 files `handoffs/backend-*.md` of the base are in no part (22 was my miscount). **Head: they stay out of main.** Looked through, nothing changed: no secret, email address, phone number, server address or customer data; 23 folder paths of this PC in 15 files, the first name of the owner 21 times in 14 files, two thread numbers (`backend-people-lists.md`, `backend-product-options.md`). The Head knows, and decides whether anything is changed.

**Saved copies on GitHub:** `save/main-2-...` to `save/main-8-...`, after Gitleaks, no workflow starts for them. The exact commits hold a few lines that are not in the public base (test stand-ins, the older basket form of part 3), so they stay local by the Head's rule: in the copies `order/save-parts.mjs` puts the base's file instead and writes the difference to `own-lines/<name>.patch`. For 9 to 23 not done yet. The script stops at part 23, because its migration has no file of that name in the base: that file and its pin stay local, tell the Head.

**Answers of the Head, 23 December**
- The **exact commits** of all parts may go up under `save/`, after Gitleaks on exactly those commits and a look for private paths, names, addresses and real customer data. The repository is public. This replaces the copies with swapped files.
- Demo release 2 is running; the Head merges 180 after it is live. Parts 2 to 23 wait for Saad's own yes about confirmed accounts. No pull request before.

**Next, in this order (order of the Head)**
1. Full checks of 18 to 23, one after the other: `sh D:/Souqak-Setup/backend/check.sh <worktree> D:/Souqak-Setup/backend/logs-main-<n>`. Look at the free space of C: and D: before each and stop under 5 GB (at 08:44: C: 16, D: 8.8).
2. The exact commits of parts 2 to 23 under `save/`, scanned as above. The six swapped copies `save/main-2-...` to `save/main-8-...` are there already: use new names for the exact ones, no force-push, and ask the Head before deleting the swapped ones.
3. Three plain lines for Saad for each of parts 9 to 23 in `plans/parts-for-saad.md`, first the parts that a shopper and a store notice. Read the rights in each part's `INSERT INTO souqak.permissions` and the switches in `lib/server/access-switches.ts`. Payment is simulated and closed (`lib/server/simulated-payment.ts`).
4. The browser round with made-up accounts and real sign-in: sign-in, address, basket, checkout, order, return.
5. Small: the last row of the table in section 8 of `plans/to-main.md` becomes parts 12 to 23 as above; a short reading order for the reviewers of part 3 with 4 (it keeps its 2,988 lines).
6. One report to the Head. A fault in the base from Quality or Frontend goes first, and the parts follow it.

**Tools in `D:/Souqak-Setup/backend/order/`:** `part.sh <n> <name> <branch before> <base> <tests>` cuts a part again from scratch and prints RED when it must not be committed; `cut-part-<n>.mjs` the cutters; `cut-lib.mjs` with `bellServer` (the bell without subjects of later parts); `commit-part.sh`; `not-in-base.mjs`. After a change in one part, rebase each later one: `git rebase --onto <new branch before> HEAD~1`.
The scan of part 18 shows two lines with `not-a-real-key`: a test that proves that keys are refused.

**Before this session, older:**

**Newest, 23 December, third restart. This part wins over everything below. A fresh session reads only this part and "Limits".**

**State**
- **180 = `96ddd0e3`: leave it alone, the Head merges it.** Nothing of the later parts is pushed.
- **`backend/base` = `31968732`: 176 is all green on GitHub** as `924d6901`. Told: Frontend and Quality, with the exact commit.
- To the Head a base commit is "done" only when GitHub is green on it.

**Parts, one local commit each, each on the one before.** Worktree `backend-main-<n>`, branch `backend/main-<n>-<name>`, `node_modules` is a junction to `backend-base`.
| Part | Commit | Full check (nine parts) | On main's database, rights |
|---|---|---|---|
| 2 notice tables | `41bd01af` | green, `logs-main-2` | ok |
| 3 with 4 accounts | `0e79ee68` | green, `logs-main-3b` | ok |
| 5 products | `542ce122` | green, `logs-main-5` | ok |
| 6 files | `00ed3672` | green, `logs-main-6` | ok |
| 7 applications | `2bf46a0f` | green, `logs-main-7` | ok |
| 8 people lists | `942bb12c` | **not run.** Its own suites and types passed | ok |

The logs name older commits: I had folded part 3 into part 2's commit by mistake and rebuilt the chain with the same trees. The contents that were tested are the contents of these commits.

**Next, in this order**
1. The full check of 8, in the background: `sh D:/Souqak-Setup/backend/check.sh <worktree 8> D:/Souqak-Setup/backend/logs-main-8`.
2. The parts after 8 as in **section 8 of `D:/Souqak-Setup/backend/plans/to-main.md`** (new cut, with reasons): tables of coupons, reviews and orders together (migrations 15 and 16, no route); tables of options (17); options server; options in orders with basket, checkout and orders server (18); coupons and reviews server; then the rest, investors last. The Head has not seen this cut yet: say it in the report.
   - Tables 15 and 16: `tests/coupons.mjs` up to "the app login reaches neither" needs only the database, the blocks after it need `lib/server/coupons.ts`. `tests/supplier-products.mjs` of the base drives orders by SQL and comes back whole here. `tests/support.mjs` loses its stand-in tables here.
   - Take `applicationsTest(base, { options: true })` once the options are in, and the base's own file with the store settings.
   - The investor part brings `app/api/investor/watchlist` and the lines that part 8 takes out of `lists.mjs`, `lists.test.ts`, `people-lists-native.mjs`. The base's `tests/old-logins.mjs` and `tests/access-switches.test.ts` come with the last part; until then `on-main.mjs` checks the rights.
3. Three lines for Saad for each part in `plans/parts-for-saad.md`. Written: 2 to 8.
4. Then one browser round with made-up accounts and real sign-in: sign-in, address, basket, checkout, order, return.
5. Commit and keep this file current after each part. Report to the Head once, when all parts are cut or something blocks.

**Tools in `D:/Souqak-Setup/backend/order/`**
- `new-part.sh <n-name> <branch before>`: worktree and junction. `cut-part-<n>.mjs <base>`: cuts it. `cut-lib.mjs`: shared helpers (`take`, `edit`, `swap`, `cut`, `membership`, `applicationsTest`, `wrongAccountTest`). Then `node ../pin-migrations.mjs`.
- `try.sh <worktree> <test files>`: the part's own suites through the queue. `commit-part.sh <worktree> <message>`: local commit, size, scan.
- `on-main.mjs <worktree>`: main's migrations with rows, then the part: rows kept, same rights and structure as a new database, old logins get only named exceptions. Embedded PostgreSQL, a few seconds.
- After `git reset --hard` to the part before, never `commit --amend`: that was the mistake above.

**Not tested here:** real PostgreSQL (`*-native.mjs`, the pilot upgrade) runs only on GitHub, so for these parts not before their pull requests.

**Rule of the Head for every part:** never an older version of a protection that the base already has. Join two parts if needed and note it in `to-main.md`. Tell the Head when one is much larger than 2,500 lines without tests (part 3 with 4 has 2,988).

**Before this restart, older:**

**Newest, 23 December, second restart. This part wins over everything below. A fresh session reads only this part and "Limits".**

**State**
- **180 = `96ddd0e3`: every PASS, leave it alone, the Head merges it.** The one report after point 2 is sent; the Head answered (orders below).
- **`backend/base` = `31968732`, pushed**, all nine check parts green (`logs-team-ceiling-2`), scan clean. 176 runs it as `924d6901`: **look at the result.** Green: send Frontend `31968732` and the investors' fields (`weeks`, months with `from`/`to`, `weeksLeftOut`, `too_few_orders`; `from`/`to` as input answer 400; `fixed_periods_only` is gone) and `shop.payment.late`. To the Head only if it is not green.
- 176 was red on `ec576007` (`database-app`, `merchant-appearance-smoke.mjs`): the new guard blamed the last person of a team when the database owner corrected the record by hand. Fixed in `31968732`: the guard counts only when the revision rises, which every change by a person does.
- Investors, late payment, team ceiling: done. The two investor gaps are a fixed condition in `plans/to-main.md` section 7 and in `values-for-saad.md`. **Do not build them now.**

**Orders of the Head (newest)**
1. Parts 2 and following, locally, suites on each part alone. No push, no pull request before 180 is merged and Saad has given their own yes. The investor part goes last.
2. For each part three plain lines for Saad in `D:/Souqak-Setup/backend/plans/parts-for-saad.md`: what a person can do afterwards, who gets a new right, what stays switched off.
3. Then one browser round with made-up accounts and real sign-in: sign-in, address, basket, checkout, order, return.
4. Commit and keep this file current after each part. Report once, when all parts are cut or something blocks.

**Parts, each a local branch on top of the one before, `node_modules` is a junction to `backend-base`**
| Part | Branch, worktree | State |
|---|---|---|
| 2 notice tables | `backend/main-2-notice-tables`, `backend-main-2`, on `96ddd0e3` | **Done**, all nine check parts green (`logs-main-2`), scan clean, lines for Saad written. Cutter: `order/cut-part-2.mjs <base>` |
| 3 with 4: accounts, sign-in, security, basket | `backend/main-3-accounts`, `backend-main-3` | **WIP commit, does not run yet**, see below |
| 5 to 16, investors last | | not started |

**Part 3, what is left** (files are already taken from the base; write the edits as `order/cut-part-3.mjs`):
- `lib/server/request.ts`: take out the import of `profile.ts` and `rememberEmail` in `accounts()`; the optional `parts.rememberEmail` stays, part 8 wires it.
- `lib/server/shopper-basket.ts` and `tests/shared-basket.mjs`: the base's version knows product options. Use `75a4ea45` for the file (before options) and the test as in `cd75d3dd`. It imports `wrong` and `FieldError` from `own-records.ts`: bring that file if it stands alone.
- `lib/server/route.ts`: without the four `_closed` codes, they come with their switches.
- `tests/account-routes.mjs`: without the profile import and its check. `tests/sign-in.mjs`: the test "from sign-in to a saved product" goes to part 5.
- `tests/fixtures/test-people.mjs` belongs to `tests/test-people.mjs` and products: move it to part 5.
- `tests/merchant-pilot-db.mjs`: without `option_id`, `published_at`, `published_by`.
- `lib/membership.ts`: add `shopper.basket.own` and the five names of file 09; `tests/membership.test.ts` to match. Then pin, scan, full check.

**Learned:** after a new rule in the database, search the native suites for owners that write the table by hand; this PC cannot run them. `check.sh` runs its parts side by side through the queue, two at a time.

**Worktrees.** `backend-base` holds the base, `backend-pr174` the branch of 176. `backend-next` and `backend-order-try` are joined and free. Before removing a worktree with a junction, take `node_modules` away first with `rmdir`. Delete no branch.

**Older, about 07:10.**

**Decisions of the Head, about 07:00, and the order for the next session. This block wins over the numbered list below.**
1. GitHub results: **both are fully green**, 176 on `f615c89c` (holds `90502b91`) and 180 on `96ddd0e3`. Nothing more to look at. Then the three switches: correct the failures below, full check, push.
2. **The direct access goes away:** the about 250 new functions of parts 2 to 16 are granted to the app's own connection only, as in 180. Only what is new against main; what an old login can do on main today stays exactly as it is. One shared way to give the right. One test that reads the list of all functions from the database and fails when a new one can be called by an old login or by everybody; exceptions are named in the test with their reason. The app's connection has no more than it needs. Full check, 176 green. **Then report once to the Head.**
3. Investors' figures: only weeks or months with enough orders, never a single day of a small store. The number is a setting and goes on the list for Saad (`plans/values-for-saad.md`).
4. Late payment, simulation only.
5. Parts 2 and following locally. No push and no pull request before 180 is merged and Saad has given their own yes.
6. One browser round with real sign-in. **Do not merge 180.** Its reviews by Code Review and Functional are open.

**Full check of the switches branch FAILED** (`logs-switches-3`; it ran on `24fa8f38`, `a8ab45a1` differs only in a test label and the message). Green: types, migrations, db2, unit1, unit2, runner. Nothing pushed. To correct:
- `db3`, `tests/files.mjs`, 7 tests and their parent: seen for the first one, the test pins the keys of `open_file`, and I added `store`. The reason of the other six was not read; they may only follow from the first. `store` reaches the server only (`show()` and the refusals send `opened.file`). Either name the new key in the test with that reason, or find the owner without changing the answer. Do not loosen the check.
- `db1`, `tests/shared-connection.mjs`, my old-login test: in the base the old login gets `[]` from `souqak.documents`, on 180 it gets `d1`. Reason not known. Find out whether a later migration took from old logins something they can do on main: that would break decision 2, and is not to be hidden by changing the test.
- `db4`, `tests/account-store.mjs` stopped as a whole file; the log is in `db4.log`. Reason not known; run it alone first.

Order of the Head at the fresh start (five points, then one round of the main routes in a browser with made-up accounts and real sign-in). Nothing of parts 2 to 16 goes to main before 180 is merged and Saad has given their own yes. Independent test parts at the same time, long ones in the background, never more than the queue allows.

1. **Wrong person's write: done.** `backend/base` = `90502b91`, pushed, nine check parts passed (1,364 passed, 1 skipped), scan clean. 176 runs it as `f615c89c`: the app and both native jobs are green, `database` and `verify` were still open. Look once; Frontend was told that I write again only if it fails. A planted unsafe route made `tests/wrong-account.mjs` fail, so a new route cannot be left out.
2. **Pull request 180: pushed** as `96ddd0e3`, text corrected, scan clean. 16 rights moved from `sq_member` to `sq_app`. The full run (617 passed, 1 skipped) was on `8abcd4e8`; `96ddd0e3` differs only in a test label, and that suite and the types ran again. **Open:** its GitHub checks; the review of `6abff852..96ddd0e3` by Code Review and by Functional, both asked. No merge by me. The report to the Head is sent.
   - Old logins keep two new rights, each a yes-or-no about the person itself: `staff_allowed`, `shopper_allowed`.
   - `bound_ids` shows only the own store's documents, also unscanned ones. It never listed those of all stores: that sentence was my mistake and is corrected with Quality.
   - Lists of rights: `node D:/Souqak-Setup/backend/order/rights.mjs <worktree> [last file]`, results in `r-*.txt` beside it.
   - For the Head, reported: in the base the later parts grant about 250 functions to `sq_guest`, `sq_member` and `sq_shopper`. An old personal login could call them directly, past the server switches. Not changed, waits for the Head's answer.
3. **Three switches: built, not pushed.** Worktree `backend-switches` (`node_modules` is a junction), branch `backend/more-switches`: `76caba06` the switches, `a8ab45a1` the change of 180 for the base, list pinned. Types and the touched suites passed on `76caba06`.
   - `SOUQAK_INVESTOR_FIGURES`: list, store, comparison and file answer 503 `investors_closed`.
   - `SOUQAK_RETURN_PHOTOS`: a store gets `pictures: []` and `hiddenPictures: <number>`, the file itself is 404. The buyer always sees the own photos.
   - `SOUQAK_SUPPLIER_PICTURES`: `pictureId` is null for a vendor, the file is 404. The supplier always sees its own.
   - **Next:** the full check from the start in a NEW log folder (`logs-switches-3` is void, the commit changed while it ran): `sh D:/Souqak-Setup/backend/check.sh <worktree> <log folder>` in the background. Then scan from `90502b91`, fast-forward `backend/base`, push `backend/base:backend/base`, merge into `backend/two-at-once` (worktree `backend-pr174`) and push, tell Frontend the switches and fields.
   - Advice for the Head: a store with few orders shows no single day, only weeks or months with enough orders. Not built.
4. **Late payment: nothing built.** Read: `souqak.settle_simulated_payment` in `2026-12-24-16-orders.sql:984`. A late "succeeded" on an order that is over answers `conflict` and is recorded nowhere. Wanted: record it once, show it to staff, mark it to be returned, no sale and no stock. Simulation only. Look at `finish_order`, `money.events` and the staff money routes first. Part 9 is unreleased, so its file may still change.
5. **Parts 2 and following:** not started. Write into `D:/Souqak-Setup/backend/plans/to-main.md`: a lost answer to a stock change must not lead to the same change twice (`merchant-inventory.ts:106`), and a deleted permission name still works for people who hold it.

**Before this fresh start:**
**Newest. `backend/base` = `9131dee1`, pushed** (06:30): piece 15 and the store names. All nine check parts passed (1,361 passed, 1 skipped, logs in `D:/Souqak-Setup/backend/logs-store-names`), scan clean. 176 was all green on `0007b8ee` with the race of two returns; it runs `9131dee1` as `9e6dc2f2`, **result open**. Told: Frontend, Quality. **The one report to the Head is sent**; it asks for the review of 180.
176 is all green on `9131dee1` too.

**Orders of the Head, 23 December, about 06:32. In this order, all in `backend/base`, nothing pushed to main:**
1. **The wrong person's write.** Committed locally as `0f9da33b` on `backend/next-join` (worktree `backend-order-try`), **not pushed**. `accountOf` in `lib/server/request.ts` compares the header `X-Souqak-Account` with the session. A mismatch, also on a read: 409 `other_account`. A write (seen by its Origin header) without it: 400 `invalid`, `fields.account: required`. `tests/wrong-account.mjs` finds every writing route by itself: 86 methods asked, 18 routes left out with a reason, passes.
   **Next:** full check in `D:/Souqak-Setup/backend/logs-account` (parts without an `.exit` file were stopped by the restart: run them again). Type check passed. `db1` and `db2` fail only where older tests send a write without the header: `money routes` (plans, statement, staff close a request, withdrawing), the account security suites, perhaps more; `tests/test-people.mjs` sends an Origin with a GET. Add the header in the request helper of each suite, never weaken a test. Search the native suites too. Then scan, push to the base, 176, and **send Frontend the exact commit once 176 is green**: they are waiting, their basket commit needs it. They have the final shape, take out their own `otherAccount` (`e85a14a5`), and their pages send the header.
2. **Three more switches**, off, checked on the server, with tests: investor figures (list, store, compare, export), buyers' photos of returned goods for the store, supplier product pictures for traders. Pattern: `lib/server/access-switches.ts`. Investor figures: write as advice only, no single day for a small store, only a week or month with enough orders. **Then the one report to the Head.**
   What I read for point 2, nothing built:
   - `investors` (`SOUQAK_INVESTOR_FIGURES`): `closed()` at the start of `investorStores`, `investorStore`, `compareStores`, `exportReport` in `lib/server/investor.ts`. Add each new `_closed` code to `statuses` in `route.ts`.
   - Return photos (`SOUQAK_RETURN_PHOTOS`): `open_file` should also answer the owner (`saved.merchant_id`, `saved.person_id`, server only). While closed, `file()` in `lib/server/files.ts` answers missing when the purpose is `return-picture` and the reader is not that person; `box()` the same for a member. The store's return views (`listStoreReturns`, `readStoreReturn`, `changeStoreReturn` in `returns.ts`) carry `pictures` with file names: empty them and give the number that is hidden, so that a store knows photos exist.
   - Supplier pictures (`SOUQAK_SUPPLIER_PICTURES`): purpose `product-picture`, not public, owner is another store than the acting one: missing, in `file()` and `box()`; `pictureId` null for a vendor in `listProducts` of `quotes.ts`. Filtering permission names is not enough: every vendor holds `vendor.catalog.read`.
3. **Late payment:** arrives after the order is over: record it, show it to staff, mark it to be returned. Simulation only, tested.
**After point 2 and before point 4: pull request 180** (order of the Head, about 06:35; the merge also waits for the demo release, no hurry). Quality passed `6abff852`: no blocker. Quality asks for no push because the PASS is for that commit; **the Head's order goes first**: a new commit is wanted and goes back to Code Review and Functional for the difference only. Tell Quality before the push.
   - Finding: 33 rights are new. `2026-12-24-03-shared-connection.sql:6-16` grants to `sq_member`, so every old personal login in `sq_member` can read dashboard, directory and document data of its own store directly; main refused that.
   - What I found, not tried: only the app's one connection needs these rights, and it belongs to `sq_app`. So grant them to `sq_app` instead of `sq_member`, with a test that an old personal login is refused as before (`legacy_login` in `tests/fixtures/app-database.mjs`). The role must then exist before the migration: the pilot already does that (`db/pilot/app-roles.sql` runs first), but `tests/fixtures/app-database.mjs:42` and the suites and tools that apply every migration create it after or not at all. Say it in the header of migration 01 as well. Same change in the base, with the pilot list pinned again.
   - If it breaks something: change nothing and tell the Head in plain words who gets what; it becomes a question for Saad.
   - In both cases correct the text of the pull request: list the new rights and who holds them after the merge (Quality's list: `D:/Souqak-Setup/quality-pr180-20261223`).
   - The later parts grant many more functions to `sq_member`, with the same effect for old personal logins. Look at this for the whole base and tell the Head.
   - Quality asks: `document_private.metadata` also shows a store the ids of its own documents that are not scanned yet. Is that meant? Answer still open.
   - Write into `plans/to-main.md`, before the part that first uses it: (a) a lost answer to a stock change must not lead to the same change twice (`merchant-inventory.ts:106` answers an unknown COMMIT with an empty 503); (b) a permission name deleted from `souqak.permissions` by the database owner still works for people who hold it.
4. **Parts 2 and next, locally,** in the agreed order, suites run on each part alone. No push, no pull request. They wait for 180 merged AND Saad's yes that every confirmed account may buy and manage its own records.
5. Then the main routes once in a browser with made-up accounts and real sign-in: sign-in, address, basket, checkout, order, return.
180: Code's review passed on `6abff852`; Functional runs three checks, the Head merges. Questions for Saad go through the Head, one at a time, returns after the demo questions.
Later: when Frontend's pages send the store id, take the old word out.
**Store names:**
- `storeId`, `storeAr`, `storeEn` on every product of the search, `/api/catalog/products`, the cards of home and store pages (these now also have `soldOut`) and the saved products. The basket already had `merchantId`, which is the same id.
- `?store=` takes the id first, then the old word. The search answers `store: { id, ar, en }` or null.
- GET /api/catalog is unchanged: it reads only the old local preview database (`scripts/local-catalog.mjs`), whose tests run on the first migration alone. So `publicCatalogSql` and `Product` have no names.
- The old sample stores have no name in the database; their names stay in `lib/labels.ts`. `lib/filters.ts:107` compares the old word; Frontend moves it. When Frontend says its pages have moved, take the word and the old links out.
- `plans/values-for-saad.md` has the values of 15, 18 and 19a.

For the Head from 15: new access, a store sees the buyer's photos of returned goods once a scan passed (no scanner yet).

**Older, from 06:05. "Newest" above wins.**
- **`backend/base` = `33732a4e`, pushed**: `5430ad5c` plus one native test and 19a's handoff. 176 on `12bc1c39` failed in `database-native (1)`, only `people-lists-native.mjs`: since 18 an investor may watch only a store that agreed, and the test had no agreement. Only its setup is corrected. It cannot run on this PC; 176 runs it as `512ae6b3`, **look at the result**. After a rule changes, search the native suites too.
- 19a is complete, last report `e65a0fbe`. For Saad also: an accepted code stays usable for a day during a block.
- Before it `5430ad5c`, pushed, all nine check parts passed (1,349 passed, 1 skipped), scan clean. New: 18 (`31e36848`, its guest route behind the stores switch) and 19a (`0d18583c`). 176 ran it as `12bc1c39`, see above. Told: Frontend, Quality, 15.
- Before it `c230ebd3` (1,323 passed, 1 skipped): the three switches, `choose` (one function `souqak.line_word` for basket and order), piece 11 (`dba3d70a`). All six checks green on 176 as `18a2ecf5`.
- 180 unchanged, no review yet at 06:00.
- **Only 15 is at work**: thread `mcp:launch:f663faef2e366993c207faab0d0f1d67a9c2746ebe68d16e5c95c375d93170d1`, branch `backend/returns`, migration `2026-12-26-returns.sql`. **Next:** its first report (tables, points 1, 2, 4, 5), then read, join, pin, full check, push. Joins are made in worktree `backend-order-try`, branch `backend/next-join`.
- With 15 joined only Saad's own piece 2 is open. Then the one report to the Head. Joined now: 20 of 21, all except 15 (2 is joined but waits for Saad's answer); count the database parts once against the list under "Pull requests".
- For the Head from 18: new access for guests (does a store take investors, behind the stores switch) and for investors (figures of a store that agreed). For Saad: a market average needs 5 stores; every plan opens all figures; a single day of a small store can show the value of one order. From 19a: ten unknown coupon codes in 15 minutes; people of a store cannot review or vote there.
- Known, left: the old local demo check `lib/server/basket-price-check.ts` knows no options and refuses the whole basket when one appears.

State at 05:57, 23 December, before the last fresh start.

**Next, in order:** (1) When 11 reports its corrected commit (`b747c704` or newer; its report on `c1bf3d31` is the old one), read only `git diff c1bf3d31..<new>` without the merge of the base: `completed` goes to `souqak.orders` once, tested with `money.wholesale_received`. (2) In worktree `backend-order-try`, branch `backend/access-switches`: merge 11, read the three lists in `lib/membership.ts`, run `tests/permissions.mjs`, `pin-migrations.mjs`, commit, full check in the background, scan, fast-forward `backend/base`, push, merge into `backend/two-at-once` (worktree `backend-pr174`) and push. **Also in this push, before the full check (Frontend waits for the commit):** `souqak.shopper_basket_availability()` in `2026-12-24-18-options-in-orders.sql:65` must answer `choose` when `souqak.has_options(product_id)` and the basket line has no option, before the stock cases; add `choose` to the type `Availability` in `lib/server/shopper-basket.ts`, with a test (product gets options after it lies in the basket) that fails without it. Check who else reads that function or type. The word `choose` is confirmed to Frontend. Do not wait for 11 with this if 11 takes long. Quality found the same (on Frontend's `381a1800`) and asks for more: basket and order answer from ONE rule (`souqak.sale_line`, as `checkout_quote` does); count and sums of the basket must not include such a line; the public `soldOut` for guests follows the same rule, check it. Quality's script: `D:/Souqak-Setup/quality-basket-20261223/options-probe.mjs`, copy into `tests/` and run with `node --test`. Send the commit to Quality too. 180 stays as it is. (3) Tell Frontend (switch codes were announced; new: the routes of 11), 18, 19a. (4) Start 15 on the new base with `orders/piece-15.md`, Sonnet 5.6 Medium. (5) Read and join 19a, then 18.
Not built, no owner yet: a notice to a vendor when a wholesale order is accepted, declined or shipped; search does not use `souqak.delivery_days` yet.
176 on `dcfde592`: the five test jobs are green, `all-checks` was still pending at 05:57.

- **`backend/base` = `803967f7`, pushed**, all nine check parts passed (1,305 passed, 1 skipped), scan clean. New: piece 16, `storeAr`, `storeEn`, `soldOut`, the corrected money migration. 176 runs it as `dcfde592`. Told: Frontend, 11, 18.
- **Next push of the base:** branch `backend/access-switches` at `159522c2`, local, worktree `backend-order-try`: the three switches of the Head (`lib/server/access-switches.ts`: `SOUQAK_PUBLIC_STORES`, `SOUQAK_PUBLIC_SALES`, `SOUQAK_CUSTOMER_LISTS`), off unless "1", asked in the functions too. Types and the touched suites passed. Then join 11 on top, pin, full check, scan, push, 176, tell Frontend, 18, 19a.
- **11** (`c1bf3d31`) is read in full. One gap, sent back to its thread: a received wholesale order must become `completed` in `souqak.orders` too, or 16 never releases the supplier's money. Waits for its new commit.
- **19a** at work again: limit on coupon tries, no reviews of the own store's products. **18** at work: its migration is read at `37ab5af0`, sound; five points sent back (merge 16, guests' `takes_investors` behind the stores switch, more proofs). Investors seeing a store's figures with its consent is new access: name it to the Head. **15** starts after 11 is joined.
- `D:/Souqak-Setup/backend/plans/values-for-saad.md` is written, for the Head's report.
- **Part 1 is pull request [180](https://github.com/saadoz1024/Souqak/pull/180)**, `6abff852`, green, no review yet at 05:50. No push without a finding, no merge. Not watched. Made by `cut-part-1.sh` and `cut-part-1.mjs` in `D:/Souqak-Setup/backend/order/`.
- Known and small: with the stores switch turned on and off again, averages of reviews stay in product cards. A member of another store who knows the ID of a published store picture can open it while the switch is off.
- Exports, answered: customers = name, city, number of orders, spent, last order, state. Orders = number, customer's name, prices, code, state, day, products, payment method. Each is recorded in `souqak.export_log` (store, person, which, number of rows). A store's own order shows name and address for delivery, without phone; that is not behind the switch.

Part 1 differs from the base on purpose: `shopperActions` and `staffActions` are empty, the pilot runner's look at `auth_private` and two tests of the accounts come with part 3.
11 must keep `is_ticked` and `may_order_from`; stock held by accepted quotes needs sell or release. Supplier orders must reach `completed`, or 16 never releases their money.
Left from 19a: `coupon_uses.order_id` is not checked against orders.
Scratch, may be removed when nothing is open (junction `node_modules` first, with `rmdir`): worktree `backend-order-try`.

### Orders of the Head, 23 December, about 05:50, after my report (2, 5 done; 3, 6 with 19a)

1. **Pull request 180** stays as it is (`6abff852`). No push unless Code Review or Quality finds a fault, no merge.
2. **Three switches**, one for each point, off unless set, checked on the server, with a test for off. They stay closed until Saad's own yes:
   (1) public store page with rating, number of followers, reviews and buyer photos; (2) number sold and counting visits; (3) a store seeing and exporting names and cities of customers. None of them exists yet. For (3) also write down which fields leave, and whether each export is recorded.
3. **Own reviews:** a member of a store may not review its products, also not through another store of the same owner if that can be told. Saad may change it later.
4. "Verified buyer" stays unused. Buyer photos wait for the same storage and scanner conditions as other files.
5. `D:/Souqak-Setup/backend/plans/values-for-saad.md`: a short list of the starting values: value, what it means for a person, where it is changed. The IBAN field of V049 goes on it: never take a full IBAN.
6. **Limit on coupon tries now**, in the check route AND in the checkout's review.
7. Parts 2 to 16: no pull request. Go on with 11, 15, 16, 18. Report once when a piece blocks, or when everything except Saad's own piece 2 is joined.

My plan for them: 3 and 6 go to the thread of 19a (idle, knows the code) after the next push. The switches I build myself on a branch from the new base. What I read for that:
- Pattern: `messagesOpen(env)` in `lib/server/messages.ts` and `createMessages(who, origin, open = false)`, 503 `messages_closed` before anybody is identified, test in `tests/messages.test.ts`.
- (1) routes: `stores/[[...path]]`, `stores/[store]/followers`, `reviews/[product]` (GET as a guest and as a signed-in person), `content/[[...path]]` area `home` (its items carry store cards; help and search are Souqak's own texts). Also `GET /api/files/{id}`: `open(guest)` in `lib/server/files.ts` opens every public purpose, so `review-picture` and `store-picture` must stay shut while (1) is off, and product pictures must stay open. Pages can call `publicStore`, `publicStores`, `publicBranches`, `publicArrivals`, `publicHome`, `storeFollowers`, `listReviews` directly, so a check in the route alone is not enough. To look at too: the review average in `public_catalog.rating` and `storeAr`, `storeEn`, which come from the published page.
- (2) routes: `catalog/sold`, `catalog/visits`; code in `visits.ts` and `reports.ts`.
- (3) routes: `vendor/customers/[store]`, `.../[customer]`, `.../export`, and `vendor/reports/[store]/orders-export`, which also carries the customer's name. Each export is written into `souqak.export_log` (who, store, what, number of rows) by `log_export` in the same function, for customers, orders and supplier orders. Still to check: the exact columns in `exports.ts`, and whether a store's own orders (piece 5) show the name for delivery, which is another matter.

Next: 1. finish and push the join, 176, tell Frontend. 2. Report of 11, then start 15 (`orders/piece-15.md`). 3. Report of 18. 4. Findings of Quality on 180: corrections go into the base first, then part 1 is cut again.

The report of 05:40 to the Head holds the next two paragraphs. By the Head's list, which leaves out 3 and 17, database parts joined are 15 of 19, with 16 they are 16.

For the next report to the Head: guests can read the public store page and content (part 15), the number of followers (part 8), reviews with buyer photos (19a), "number sold" and can add to visit counters (17). The owner's approval for guests covers published products only. New rights that let a store see and export its customers' names and cities. Pieces joined 17 of 21, complete 16 (2 waits for Saad), database parts 16 of 19 (check this count once against the list under "Pull requests"). A supplier cannot create options: piece 6 proposes `supplier.taxonomy.write`, not built.
For Saad, new starting values: a review may be changed for 30 days, stars without words are allowed, the store answers once, five photos, the buyer's name is hidden; may a member of a store review its own products (today yes); a customer is active for 90 days after an order; one export holds 10,000 rows; one visit per caller and page in 30 minutes; quote lines with an option hold stock at acceptance, others do not.

Left over after the joins, nobody owns it yet:
- Before registration opens: a limit on guessing coupon codes, in the check route AND in the checkout's review.
- Subjects for messages: `quote` is with piece 6, `manufacturing` is done, `order` is open: an order has several stores, so its ref must name the store too. Give it to 11 or do it after 11.
- A file purpose for pictures of categories and brands (10 with 7). Suppliers cannot create attributes, so they have no options.
- Profile fields of suppliers and factories in the directory: not built.
- Checkout does not apply free delivery from an amount, the weight limit or carrier prices, because `delivery_quote` gets no basket: in the order of piece 11.
- Changes of phone number and payout should use `withPassword` and `souqak.password_confirmed` of piece 20.

The questions for Saad went to the Head in the report of 04:30. Not sent, minor: at most five links per store; "available in stores" means in stock; colour, size, print and fabric are optional in a manufacturing request.

## Pull requests

[174](https://github.com/saadoz1024/Souqak/pull/174) is merged. All four checks were green on `214f0e11`.
[176](https://github.com/saadoz1024/Souqak/pull/176) is a draft that is NEVER merged, watched. It runs `backend/two-at-once` (always the same files as the base; merge the base into it in worktree `backend-pr174` and push, that starts the run). All green on `d65b1bc1` (= `926972b5`). All green too on `56e52aad` (= `66490777`), all six checks, 23 December. It stays open for the next runs. Before: all green on `0c64681e` (= `738e205a`), 58 native tests with `people-lists-native.mjs` and `two-at-once-native.mjs`.
[177](https://github.com/saadoz1024/Souqak/pull/177) is merged at `124536e4` on the Head's order (main `75a2a4f4`). The scan's one hit there, `synthetic-config-check`, is a made-up text that was on main before.
**Standing permission from the Head, 23 December:** pull requests that change ONLY tests, checks and docs, all jobs green on the exact commit, clean scan, no weakened check: I may merge them myself and name them in the next report. Anything with a migration, route, page or server settings goes to the Head first. Required checks on main stay as they are; `all-checks` is on Saad's list.
**The Head wants in each report the line** "pieces complete: N of 21, database parts: N of 19", counted by the same list as before. Found in the Head's handoff, lines 31 and 75: it counted pieces JOINED, 8 of 21, and database parts joined, 8 of 19 (1 2 4 5 7 9 13 14; 3 and 17 have no database part). The list of 21 is 1 to 18, 19a, 19b, 20; without a database part: 3 and 17. **Now: joined 14, complete 13, database 13 of 19** (with 8). Before, with 3 and 10: joined 10 of 21, database 9 of 19. Really complete are 1, 3, 4, 5, 7, 9, 13 and 14: 8 of 21. Give both numbers.
Open from piece 3, read and not tried: a pilot database that already exists has no `sq_app` and `sq_accounts`, because `roles.sql` runs only on a new one. Order of the Head: try it on a throwaway PostgreSQL that starts with only the old migrations and then takes the new ones, before the release is planned, never on an existing pilot database. Next job of piece 3.
Quality's smaller points are in `D:/Souqak-Setup/quality-pr174-20261223/result.md`. They go to piece 3 when it comes back: one last job that needs all others, tests that no rule finds, a migration check that notices `SET ROLE`, the pilot list compared with main, the five native upgrade cases, and the dashboard and directory suites first.

## What the readers found

One independent reader each for sign-in, files, address book and applications. The second reader was stopped by the new rule, but its tests ran at 01:37 and **showed most findings to be real**. The end of each file says which. Nothing goes to main before these are settled. Each builder starts its next turn with its own file in `D:/Souqak-Setup/backend/findings/`.

| Piece | The ones that matter most |
|---|---|
| 7 Files | **Confirmed:** the right to change a file is asked while it is a draft and used after it moved into a sent record. Corrected in `2bc8e5e1` |
| 2 Sign-in | The first two are corrected in `da2d7cb7`: locking a known address out, and a stranger's password on it. Ten or more networks together can still keep out a new browser. Without `SOUQAK_ADDRESS_HEADER` nothing limits tries over many addresses. F3, the missing header, before the register and recovery routes open |
| 9 Address book, profile | The limits on phone codes are only parameters, null switches them off. A removed phone number stays in `phone_codes` |
| 14 Applications | An application in state `more` can never be closed. `unconfirmed` is never answered. Who may only read already sees the names of documents. The last holder of a right can be removed by someone who cannot give it back |

The reader who should check that all pieces fit together was stopped too. The join and its tests answer part of that; the locks between pieces are not checked.

## Order in which the builders come back

Sent to the Head at 01:30. One for each place that the Head gives back:
**2, 4, 5** · then 7, 1, 14, 9, 3, 10, 13, 6, 20, 8, 19b, 12, 19a · then the new pieces 11 and 16 (after 5), 15, 17, 18.

Reason: 2 and 4 make the first real page work, 5 opens the way for 11, 15, 16 and 17.

## The builders

Worktrees are under `C:/Users/saado/.t3/worktrees/Souqak/`, branches start with `backend/`. Each branch holds its own handoff `handoffs/backend-<name>.md` with the exact next steps. "Proven" means that its tests and the type check passed on that commit.

| Piece | Thread | Proven commit | Newest commit, not proven | Next step |
|---|---|---|---|---|
| 1 Connection | `mcp:launch:dc8603185fd9ba1c00768edf1b06c5fec18aeeb6b05b71edd90b2541b681430b` | `2b3f29d0`, joined | `49063f00`, joined: basket, group 1 complete. Sonnet 5.6 Medium | All groups complete and joined (`98b141a2`). Nothing |
| 2 Sign-in | `mcp:launch:8c25533d83ca5c786eae1d3a475c5bba8f1a293110a8dc1e836e0494ee895b0e` | `5f02f4fd`, joined | waits for Saad's answer | All findings settled. Then the question below, mailbox, register, recovery, change of email |
| 3 Checks on GitHub | `mcp:launch:19eacba7c04ca570efa0fb18b59beeb6a81942ed32d40b747d1ae7dc8ac887a3` | `124536e4`, merged as 177; `29ced3a4`, joined. Complete | none | Quality's smaller points, when a place is free |
| 4 Products | `mcp:launch:55a9ac68d5cd455a8e9dd68758ccb683be996846d7c362981959e498520ed28c` | `e74115b6`, joined | `03da7680`, joined. Complete | Its rows of Frontend's map |
| 5 Orders | `mcp:launch:24a5404eb47d65e210d7403ecffdee40194f632b16b3dd9e221fffe198809d6b` | `ff5912b0`, joined | **finished**, last report 02:10 | Nothing now. Known: a person with about 20,000 orders waits over a second for the list. The contract for 11, 15, 16 and 17 is the first section of its handoff |
| 6 Quotes | `mcp:launch:488f421edc4eaad38ff74c0bb8dc58288e95a78b2184cb9b48452d834df15bbb` | `600a894c`, joined in `a4f82862`. Complete | none | Open: no notices for quote steps (piece 13), supplier home does not show quotes, S003 to S007 draw email and phone that are not served. For Saad: may a supplier offer unasked (now only to stores that asked); may it withdraw early (yes); does accepting hold stock (no); no VAT on any quote screen |
| 7 Files | `mcp:launch:fd118478791d954e021b67e10d4382b36367fde59eac16adbb5d3f762fc9bbc6` | `509e4538`, joined | `ea139ace`, joined. Complete | Waits for Saad's answer on staff reading pictures of waiting products |
| 8 Messages | `mcp:launch:b8c338d14f86471ed28941c54c934f65b0ab308411255514ee8dedf016909434` | `d5512cab`, joined after `7ad9c6a2`. Complete | none | Nothing |
| 9 Addresses, profile, lists | `mcp:launch:829dbcdd4fe15d9e0f404192cf01a7b7e8194e0dc5f3fa5a29aec93d8339708a` | `0313ef85`, joined. Complete | none | Nothing. Its thread is at 325k: fresh context if ever needed |
| 10 Options | `mcp:launch:4224d90b668cb0ace4ab71f77e2ab8d83480020c62af1412397b1b366f8e1355` | `def249a6`, joined in `7ad9c6a2`. Complete | none | Nothing |
| 12 Manufacturing | `mcp:launch:4a900372c4258e592a5232c4b983cda0a8c907818a89232615ea315e0043838a` | `3f8e5fdc`, joined locally in `82eca2c4`. Complete | none | Nothing. Left out: notice of production progress |
| 13 Notifications | `mcp:launch:42d6d9c4bf89f45a2eba2e16f6cf61ea71295d49f247ae269dd52b8dfa210d10` | `21434d38`, joined. Complete | none | Kinds that are missing: product approval, disputes, staff, low stock |
| 14 Applications, staff | `mcp:launch:5bef67fb2153c473f41a9e37a5a8af7bc24e89a87644d4875f212ba7bf4df401` | `721b1166`, joined. Complete | none | Dashboard and appearance rows for team members are NOT built, my decision: those old tables hold samples only and have no right names |
| 19a Coupons, reviews | `mcp:launch:32fc1ed17d7b72dc34fc5a76576d0764a074a46a247e29798ee14efe73ce22f0` | `fec3c342`, joined in `4f53a10d`. Complete | none | Nothing. Its place is free |
| 19b Store settings | `mcp:launch:ed32cdddb8799d22baaafc1080d9e0d2e20ab2525b9dd8af62f6af2084e45541` | `e4d9fc06`, joined in `7ad9c6a2`. Complete | none | Nothing |
| 20 Account security | `mcp:launch:a9a116567dfe59403d0ef6a695a4125f682258e83e8c0acf4af24438e61d0c4b` | `bfdf68dd`, joined in `7ad9c6a2`. Complete | none | Nothing. `SOUQAK_TWO_STEP_KEY` is set nowhere |
| 11 Ship and track | `mcp:launch:5dedba5461207540e2947f03d9c603eaeb1e43b6e6eee865f7f9a0f5766fa41e` | none | `backend/fulfilment`, started 04:19 | `orders/piece-11.md` |
| 16 Money | `mcp:launch:3f3ec1989309529ac69b23c2e46472fec00ff3fb503650b92b58553c951533b8` | `09c45dfc`, joined locally in `e9500731` | complete, last report 05:35 | Nothing. Contract for 11, 15, 17: `handoffs/backend-money.md` |
| 17 Customers, figures | `mcp:launch:be957e661e755140c1a13556288ec3a3a1f12e987e1dd6fe898a78161b5a36a3` | none | `backend/reports`, started 04:38 | `orders/piece-17.md` |

**Question to settle before registration opens:** the screens show a code of five digits and passwords from 8 characters, `auth.ts` uses codes of 64 characters and passwords from 12. Sent to the Head at 02:22 with piece 2's recommendation: the code as a link in the mail, passwords from 12 characters, and a confirmation step on the screens. If digits must stay, 8. Reasons at the end of `findings/sign-in.md`. It is on Saad's list (Head, 02:31). Registration stays closed until Saad's own answer.

## Agreed between the pieces

The brief holds the rules on migration names, permissions, staff rights and who is asking. In addition:

- **Files (7):** a piece writes `souqak.<piece>_files(owner_id, parent, step)`, which says who may read, add or change. It sets the gate of its purpose in `souqak.file_purposes` and calls `souqak.attach_files(owner_id, purpose, record_id, file_ids)`, where null means done. This matters for 6, 8, 10, 12, 14 and 19b. Piece 12 offers `manufacturing.file_allowed(file_id)`.
- **Files without a store (7, 8, 14, later 15):** decided on 23 December at 00:52. A file belongs to a store or to a person. New purpose `application-picture`; `souqak.hand_over_files(ids, store_id, purpose_name, parent)` moves files to the new store on approval. Piece 7's migration becomes `2026-12-23-shared-files.sql`, so that it runs before all others. Pieces 7, 8 and 14 are told. Do not join `6d5f7cbc`, wait for the changed tables.
- **Coupons (19a and 5):** `souqak.use_coupon(order_id, code, lines)` inside the order's transaction, `souqak.release_coupon(order_id)` where the stock is released.
- **Orders (5 and 4):** piece 4 puts the question into `souqak.product_is_ordered(product_id)`. Piece 5 replaces only that function, so that it also knows its own order lines. Both are told.
- **Delivery choice (9 and 5):** piece 9 builds the address book first.
- **Email address (9 and 2):** the account keeps only a hash. The sign-in route hands the typed address to the profile, which accepts it only when the hash matches. Piece 2 is told and agrees the function's name with piece 9.
- **Piece 20 after the join of sign-in, tell it when it comes back:** `tries_spent` and `record_account_change` must follow the new counter names (`signIn:<address>:<caller>`), its tests pass the password to `confirm`, and its limit per account must not lock out strangers' victims again. See `findings/sign-in.md`.
- **Second sign-in step (20 and 2):** agreed between them. The database holds a session closed until the code is given; the route answers `next: "code"`.
- **Support and disputes (14 and 8):** piece 14 alone, with its own messages. Piece 8 has no subject `support`, because staff belong to no store. Both are told.
- **Options (10 with 5, 6, 19a and the basket):** the column is `option_id` everywhere, text without a link. `souqak.sale_line(product_id, option_id)` gives price and state, `souqak.move_option_stock(option_id, units, step)` moves stock. Call both from plpgsql only, because piece 10's migration runs after coupons and orders. Planned names in `handoffs/backend-product-options.md` on its branch.
- **Staff rights of the person who asks (2 and 14):** `souqak.my_staff_rights()` in piece 2's migration, used by `who.staff`.
- **Rights that later pieces add:** approval gives a new owner every business name that exists on that day. Owners from before do not get names that come later. Harmless while there are no real stores; it needs an answer before the first one.
- **Only vendors sell to the public (4):** every reader for guests and shoppers joins `souqak.open_shops`, never `souqak.stores`. Pieces 8, 10 and 19b must change to it; 10 also asks `souqak.catalog_allowed(store, step)` instead of `vendor.catalog.*`. **Tell each when it comes back.** Pictures and stock word of a supplier's product for traders (V031): piece 6.
- **Listing review (4 and 14):** `souqak.waiting_listings`, `souqak.decide_listing`, `souqak.set_listing_review`, staff names `staff.listing.review` and `staff.listing.manage`. New words or pictures on a published product need approval again, price and stock do not (confirmed again to piece 10 on 23 December).

More from the reports of this night:

- **Orders:** 11 and 15 change `status` in `souqak.shopper_order_stores`; history and restocking follow by themselves. 9, 11 and 19b replace `order_address`, `delivery_quote` and `order_store_name`. 16 and 17 skip parts that are `unpaid`. `completed` means received. 19a: `use_coupon` runs before the order row exists, so a link to `shopper_orders` must be deferred.
- **Files and applications:** save the membership before `hand_over_files`. Documents of a store go to the purpose `store-document`.
- **Open, nobody owns it:** no code copies an accepted team member into `souqak.memberships`. Found by piece 14. Give it an owner before team pages are connected.

## First real page

| Need | Owner | State |
|---|---|---|
| A person's own businesses and rights: `who.businesses(headers)` | Piece 2 | Built and tested, in `e12303c7`. Frontend is told |
| Sign-in for pages: cookie, `POST /api/account/sign-in` and `sign-out`, `GET /api/account` | Piece 2 | The same |
| The vendor's product list (V056): `listProducts` | Piece 4 | Joined in `c90d49fe`. Piece 4 sends Frontend the fields |

## Blockers before main

1. Solved in `e63cc99f`: wholesale products and their pictures do not show in the public shop. **Souqak's approval stays OFF:** staff cannot open the pictures of a waiting product, so they would approve unseen pictures. Piece 7 proposes that `staff.listing.review` may read them. That is new access and needs Saad's own yes.
2. Solved in `2bc8e5e1`: a file could change after its record was sent. Piece 7's tests fail when the correction is taken out. Two people at the same moment are still not tested on a real server.
3. The findings on sign-in, address book and applications, see "What the readers found".
4. Saad's own yes that every confirmed account may buy and manage its own records.
5. **Simulated payment:** solved in `88da0d74` on the server: open only on this computer and with `SOUQAK_SIMULATED_PAYMENT=1`. The database function itself has no such switch.
6. **A real PostgreSQL server, and two buyers at the same moment for the last item in stock** (Head, 02:13). No suite here can show it; GitHub runs a real server only in a pull request to main.

## Safe defaults until Saad decides (Head, 23 December). Not Saad's decision

A store does not see a customer's picture, phone or email · a session lasts 8 hours at most · no Google, Apple or Nafath · registration stays closed. The Head asks Saad, one question at a time. The brief says it, piece 5 is told.

## Needs that nobody covered (Frontend's map, 23 December, 01:35)

`D:/Souqak-Setup/app/map/gaps.md` lists 72, each with an owner. Accepted, with these decisions. Give each builder its rows when it is at work; none of them has them yet.

- **Supplier products** (rights, and wholesale products that would show in the public shop): piece 4 leads, piece 14 grants the rights. The second one before any supplier can publish.
- **Basket:** Frontend writes the web address and clearing the basket. Piece 1 first moves the basket code from one database login for each person to the shared connection. Piece 10 adds the chosen option to the basket table.
- **Accepted team member into `souqak.memberships`:** piece 14.
- **Digital products (V021):** a new piece after the release (Head, 23 December).

## Four points from Quality's review, order of the Head, 23 December

Conditions before accounts open to the public, none blocks the pages. First the present round, then these. The regular report with the counts and the questions for Saad went to the Head together with the answer.

| Point | Who | State |
|---|---|---|
| A. Strangers can keep a new browser out | I, **the Head said yes with three conditions** | Built in `f9f2cb48`, joined, three deliberate breaks noticed. At most 3 recovery mails in 15 minutes; after 10 requests in a day one link at a time that lives 2 hours, so about 15 to 20 mails a day at worst and always a working link. Recovery stays closed. The proposal was: `reset` in `auth.ts` also gives the browser the device mark, so the recovery mail is the way out. No table, mail or screen. Alternative: a separate mail link. The limit of 50 stays |
| B. `SOUQAK_ADDRESS_HEADER` was in no file under `deploy/` | I | **Built, not pushed**, with D: worktree `backend-proxy-frames`, branch `backend/proxy-and-frames` from main. `Caddyfile.example` replaces `X-Souqak-Address`, `compose.yaml` names it. `tests/web-edge.mjs` passes here with a real Caddy 2.11.9 (`D:/Souqak-Setup/backend/caddy/caddy.exe`, set `SOUQAK_CADDY`); with "+" in the file it fails, as it should |
| C. Search reads the whole list | Piece 10, after its present list, told | Contract with Frontend before any code or change to W031. 5,000 invented products |
| D. No other site may show the app in a frame | I | **Corrected 23 December:** only `X-Frame-Options: DENY`. A `Content-Security-Policy` in `next.config.ts` made Next drop the stricter one that a route writes itself (customer test page; later also `sandbox` of uploaded files). `web-edge.mjs` now checks that and failed on the old build. Built with B: `next.config.ts`, tested on the built app: page, refused answer, missing page, picture, gallery page. Neither the app, the gallery nor the demo uses a frame (searched) |

**B and D are done: [178](https://github.com/saadoz1024/Souqak/pull/178) is merged, main `491e136b`**, on the Head's order, head `f5e7382a`, all six jobs green, Quality passed exactly that head. Open: the live Caddy line before the first release with sign-in, with Saad's own yes (order and check in `docs/HOSTINGER-STAGING.md`). `promote.sh` stops because `compose.yaml` differs from the live one: with GitHub & Deployment.

B and D are one pull request: to the Head before any merge, exact head to Quality directly (Quality is free for our pull requests).

## Next steps, in order

1. Done 02:50: 9, 14 and Frontend are told about `63a598e9`. For the next report to the Head: the faster checkout is pushed and proven on PostgreSQL 17.12, 25 rounds take 0.7 seconds, before 28.
2. Done: 20, 8 and 19b are started with their points, everybody is told about `d0ee6f04`. Wait for their reports.
3. **At work, wait for their reports, then read, join together, check once, push, start 176:**
   - 6: see its row in the table.
   - 10: speed of `public_filter_facts` before its route opens, server files and routes, `option_id` in the basket (then adapts piece 9's `set_saved`, `list_saved`), stock holds.
   - 6, first report `7a69b1b1`: points 1 to 8 work. Its migration also replaces `souqak.product_files` of piece 7 (only 'read' wider) and adds `vendor.quote.request` to the readers of product pictures: **read this closely** at the join.
   - Per-size stock (`set_option_stock`) asks `vendor.stock.write`, which no supplier can hold: piece 10.
   - **Proven for question 6** (`findings/older-owner-try.mjs` and `.log`, real approval function, embedded database): two vendors, one approved before the options migration, one after. Both add a product. The older one is refused the category list and counting stock per size, on the server and in the database; the newer one may do both. Missing for the older one: `vendor.stock.write` and the four `vendor.taxonomy.*`, 13 rights against 18.
4. **Sent about 04:00:** the report with 11 of 21 joined, 9 complete, database 10 of 19, the example for question 6, the order asked for 178, four new questions of piece 6. **The report after it** (when a piece is complete or something needs the Head): the joins since `738e205a`; 176's result; the finding of piece 3; the line "pieces complete: N of 21, database parts: N of 19", counted by the same list as before: see "Pull requests". For Saad: what "Verified" means for a store; who may send offers to shoppers (W009); payment notices cannot be switched off (V035); quiet hours start off, 22:00 to 07:00; stock per option; each store its own category tree; a repeated SKU is refused; 500 saved per list; favourites are per person and business; new rights do not reach owners who were approved earlier.
5. **Waits for Saad, sent to the Head:** may staff with the review right see the pictures of a waiting product (if yes, piece 7 builds it); when is the approval switched on; codes and passwords of piece 2.
6. Piece 13 started at 02:52 with part 2 (Sonnet 5.6 Medium). No place is free. Next in the order: 20.
8. The next place after the release follows the order above.
9. Second group of pull requests: connection, permissions, sign-in, products, files, notifications, address book, applications. Before that: the findings settled, one fresh Sonnet reader for each, up to date with main, secret scan, all four checks green.
10. A database on this computer now needs `?sslmode=disable` in its address, and `SOUQAK_ORIGIN` is required once a database is set. Tell whoever connects a page.

## For Saad, through the Head

Still open from before: every confirmed account may buy and manage its own records (before main); the public repository; required database checks. New starting values that he should see once: 20 addresses per person; 5 phone code messages an hour; one unpaid order per person; delivery 0, 5.99 or 12.99 riyals per store; tax 0; one open application at a time with at most 100 documents; a supplier offers only to stores that asked before; draft files live 7 days; 5 GB of manufacturing files per store; at most 10 uploads or 128 MB under way per person (the last two not sent to the Head yet). Also not sent yet: what "Verified" means for a store; who may send offers to shoppers (W009); payment notices cannot be switched off (V035); quiet hours start off, 22:00 to 07:00.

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
