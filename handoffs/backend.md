# Backend coordination

- Status: active, reporting to the Head
- Owner: Backend Vice Head
- Branch and worktree: locate `coordination/vice-backend` with `git worktree list`.
- E6 base: `dd92ead`, including main at `5f478e3`.
- Updated: 2026-12-23 Asia/Amman
- Scope: Local basket pricing and separate inventory verification. Earlier dashboard, preview, database and policy checks follow.

## Current status

### Backend stock-take, 22 December 2026

Status: finished, reported to the Head. Reading only, on Saad's order to prepare the backend while the demo finishes. See the [stock-take](backend-stocktake-2026-12-22.md) against main `d45120e6`: 99 server capabilities, 35 on main, 12 built and not merged, 52 missing. No journey runs end to end with real accounts and saved data.

Accepted by the Head. Saad's eight decisions are listed in its section 4 and block none of the first four pieces.

### Pieces 1 to 4, 23 December 2026

Status: building. The Head opened four sessions and the Backend Vice Head leads them. No pull request is open and nothing is merged.

| Piece | Branch | State |
|---|---|---|
| 1 Database connection | `backend/app-database-connection` | Interface pushed at `8d603045` and reviewed. Full database tests outstanding |
| 2 Accounts and sessions | `backend/permanent-accounts` | Draft written, joining piece 1 |
| 3 Database tests on pull requests, `pg` | `backend/pr-database-tests` | `pg` pushed at `d5b6565b`. Test job outstanding |
| 4 Products | `backend/product-editing` | Draft written, joining piece 1 |

Agreed between them:

- Migration order: `2026-12-22-app-connection.sql`, `2026-12-23-accounts.sql`, `2026-12-23-product-management.sql`. Only the Backend Vice Head adds lines to `db/pilot/migrations.json`, one per pull request.
- In SQL the person is `souqak.request_user()`. In the server every statement goes through `db.query` or `db.transaction` in `lib/server/db.ts`.
- Confirming an account writes its `souqak.identities` row without a database login. The app login belongs to `sq_app`, which also gets `sq_accounts`.
- Merge order: 3, 1, 2, 4.

Findings sent to piece 2, to check in its result: the answer time may reveal whether an address has an account, a clock stepping back stops every sign-in, and clean-up runs on nearly every request. Finding sent to piece 4: a new product may show the store id as the store's name.

The [briefs for pieces 5 to 9](backend-wave-2-briefs.md) are ready, with a small shared step 4b first. Three points in it need the Head: the shopper permission rule, storing invented files and messages locally, and virus scanning.

`PROJECT.md` still says the repository is private. GitHub shows it as public on 23 December 2026. The Head decides who corrects the text.

Next step: read each finished piece in full, run its tests, open its pull request and ask Quality for the review. Report to the Head once, when all four are ready for review.

### Embedded database baseline, 22 December 2026

Head passed on Saad's updated machine policy, which replaces the earlier Windows hold. Both computers may be used, with at least 4 GB of Windows RAM kept free and substantial jobs coordinated with Frontend and Quality. Native database replay and host changes stay out of scope.

Backend ran the nine embedded PGlite suites serially on Windows at public main `7366b997c9bc302ffc4663593e43740fe087656a`, Node 24.10.0 and PGlite 0.3.14. All 46 tests passed with 0 failures and 0 skips. Pull request CI does not run these files. The lowest free RAM was 6.7 GB. PGlite was copied from an existing local install and matched four other local copies, one with the expected npm integrity in its install record. The published tarball was not downloaded. Native PostgreSQL locking, mounted pages and hosted behavior were not tested. [Outputs](/D:/Souqak-Setup/backend-pglite-7366b997/out/summary.json)

ACC-018 correction: the `o3` mismatch recorded below is fixed at local commit `5264bf45`. Head records an independent pass of 19 focused and 332 unit checks. It is not on main. The approved header and trusted assignment binding remain open.

### Quiet PC window, 22 December 2026

The Head opened a quiet Windows PC window for the full browser suite run by Quality. Backend had no active officer, helper or heavy process and sent BACKEND CLEAR to the Quality vice head. Quality released the window after the suite ended at 12:30. Normal PC work may resume under the existing staffing limits.

### Owner staffing decision, 21 December 2026

Default to Claude Sonnet 5.6 Medium (`claudeAgent`, `claude-sonnet-5-6`, `effort: medium`) for authorized hands-on assignments, targeting 90% of project effort on Sonnet. Apply the setting through existing dispatches and switch current hands-on assignments at their next verified checkpoint. Codex handles coordination, decisions and final review. Existing staffing limits and approvals apply. The older Astra defaults in `PROJECT.md` and `docs/SESSIONS-AND-OFFICERS.md` predate this decision. [Souqak CEO](t3-thread://v2/9f367285-b62a-4249-a56a-a21237e63cd3/mcp:launch:e2f7630467ba2e538093f1b99a92bd1f3a82b9213acbe637b87d701f00ff1958)

### OPS-002 independent review

Backend's sixth start on 21 December completed the isolated Windows replay of Mac candidate `32051c871e7abe75a7ec3f8d8fef505ca75166a6`. T3 recorded Codex Pro 100 (`codex`), `gpt-6.2-sol` as both selected and executed, and the medium reasoning setting. The forwarded patch joined two test lines. The reviewer recovered the original patch from the upstream transfer and verified SHA-256 `8ccd57be8e79b1e99b1be69bcbab610fc967c2cc4954cd29adce2960b31f6f66`. Applying it with `git apply --index` to `259427fd0311bf68f135a5453d4f34272982f44e` produced the expected tree `4f5d5fbf5943dcdc5fb6e6d002517fc8fd516f92`. The Mac commit object was unavailable locally. [OPS-002 Sol Medium independent Windows replay](t3-thread://v2/9f367285-b62a-4249-a56a-a21237e63cd3/thread:delegated-task:command%3Amcp%3A595f5c92-9a91-42e8-b725-54a72e3d7b08%3Adelegate-task%3Asouqak-20261221-ops002-independent-sol)

Windows Node 24.10.0 passed all 7 focused tests, 9 supplemental assertions and 332 unit tests. Strict TypeScript and Git whitespace checks passed. The patch scan found no credentials or customer data. The selector defaulted off, returned a frozen locator for one exact pending match, preserved revision precision through the signed 64-bit maximum, and rejected wrong scope, stale submissions and duplicate pending rows. The in-process guest catalog retained the same list and public revision and returned 404 for the draft. Browser, database, hosted and live checks remain open.

Mounting requires a trusted session-to-operations-reviewer binding, an approved active grant tied to the current assignment, and an authoritative source binding merchant, listing and submission to the immutable revision and current pending status. The server and database must enforce that binding through the review action so reassignment, revocation and resubmission invalidate stale selections. The synthetic vendor catalog grant exercises scope enforcement only.

### ACC-008 and ACC-018 independent review

On 21 December the Head assigned two synthetic review checkpoints. Both candidate trees below are direct children of `259427fd0311bf68f135a5453d4f34272982f44e`, matching the cached `origin/main`. Both commit whitespace checks passed. Backend checked the Windows and reachable Mac inventories and started two independent, isolated Windows reviewers on Codex Pro 100 with GPT-6.3 Astra and medium reasoning. These count as the second and third backend starts today after the interrupted WEB-049 start.

- ACC-008 `14eddbd9308a0170946ed3575c5e5a8799f29878`, tree `3ef9a363b4bd9c8032c4e5457f8a0792baefd1de`, changes only `tests/merchant-handover-tab.mjs`. The reviewer is checking default-off behavior, HTTP denial, same-document clearing after synthetic team removal, continued owner access, and teardown. [ACC-008 independent protected-tab regression review](t3-thread://v2/9f367285-b62a-4249-a56a-a21237e63cd3/thread:delegated-task:command%3Amcp%3A595f5c92-9a91-42e8-b725-54a72e3d7b08%3Adelegate-task%3Asouqak-20261221-acc008-independent-astra)
- ACC-018 `b7d79cd58bba269bf2be26eab2438f93f22e16d8`, tree `bb6bffa51cc1fc52eaf8b339dbff007998c0a7a6`, adds the resolver, focused tests and API handoff. The reviewer is checking the opt-in, recipient, selected business, target grant, stale and denied command behavior, and fixture state. [ACC-018 independent notification resolver review](t3-thread://v2/9f367285-b62a-4249-a56a-a21237e63cd3/thread:delegated-task:command%3Amcp%3A595f5c92-9a91-42e8-b725-54a72e3d7b08%3Adelegate-task%3Asouqak-20261221-acc018-independent-astra)

ACC-018 independent review found one medium issue on the exact commit and tree above. For synthetic order `o3`, the merchant policy allowed the read and the resolver emitted a command, but the dashboard dispatcher returned `null`. The existing `o1` test creates a separate dashboard with independent session and grants. To close the checkpoint, align command resolution and dispatch and verify `o3` and grant revocation using the same authoritative session and current grants.

The reviewer ran 34 focused Node tests and 10 supplemental synthetic cases, including the mismatch. Six stale-command policy rechecks denied access. The reviewer confirmed default-off behavior, recipient and business scoping, notification and target grant checks, unchanged fixture state, and passing whitespace checks. Request authentication, mounted HTTP, browser, database and live behavior remain unverified for ACC-018. [Focused results](/C:/Users/saado/.t3/worktrees/Souqak/t3-4882bdcf-062ffe6995a782df/test-results/review-acc018-b7d79cd/rerun.tap) · [Independent proof output](/C:/Users/saado/.t3/worktrees/Souqak/t3-4882bdcf-062ffe6995a782df/test-results/review-acc018-b7d79cd/proof.log)

ACC-008 passed independent verification on the pinned commit and tree. The reviewer matched all 441 exported files to Git blobs and ran the fixture with Node 24.10.0, Playwright 1.66.0, PGlite 0.3.14 and headless Chrome. Default-off skipped as expected and the enabled test passed. The synthetic loopback route returned 404 unmounted and 401 without authentication. After team removal, the original browser document stayed open, received 403, and cleared the protected text. Existing and fresh member sessions received empty, `no-store` 403 responses. The owner retained a `no-store` 200 with the expected merchant ID. Normal teardown passed. Failure-path teardown was inspected without fault injection, and deployed merchant-screen clearing remains unverified. [Browser observations](/C:/Users/saado/.t3/worktrees/Souqak/t3-0bf9b120-0acb1763cef194d2/.worktrees/acc008/raw/observed.txt) · [Enabled test output](/C:/Users/saado/.t3/worktrees/Souqak/t3-0bf9b120-0acb1763cef194d2/.worktrees/acc008/raw/on.txt)

Both initial reviewer records list `gpt-6.3-astra` as the selected and executed model and `medium` reasoning. Preserve that evidence. The Head's project record documents the owner's newer Sol Medium requirement and Pro 100 default, superseding the Astra instruction in this checkout's `PROJECT.md` and `docs/SESSIONS-AND-OFFICERS.md`. Candidate branches remain local.

After both Astra reviews reached terminal status, Backend checked the active inventories on Windows and the linked Mac. Backend had zero active helpers and three starts in Amman time. Only one active delegated helper was visible team-wide. Two fresh isolated reviewers started on Codex Pro 100 with `gpt-6.2-sol` and `medium` reasoning as Backend starts four and five. Both reruns have finished.

The ACC-008 rerun passed on the pinned commit and tree with selected and executed model `gpt-6.2-sol` and `medium` reasoning. On Windows with Node 24.10.0, headless Chrome 159.0.8154.108, Playwright 1.66.0 and PGlite 0.3.16, the default-off run skipped as expected and the enabled test passed. The route returned 404 unmounted and 401 without a session. After team removal the same document cleared protected content on HTTP 403. The existing and fresh member sessions received empty `no-store` 403 responses, and the owner retained 200 with the expected store payload. Normal teardown disconnected Chrome, unmounted the handler and closed the listener and database. An injected Chrome launch failure exited 1 as expected and confirmed that the handler, listener and database were cleaned up. The deployed merchant UI, production authentication and database wiring, and other failure paths after Chrome launch remain unverified. [ACC-008 Sol Medium independent protected-tab recheck](t3-thread://v2/9f367285-b62a-4249-a56a-a21237e63cd3/thread:delegated-task:command%3Amcp%3A595f5c92-9a91-42e8-b725-54a72e3d7b08%3Adelegate-task%3Asouqak-20261221-acc008-independent-sol) · [Enabled test](/C:/Users/saado/AppData/Local/Temp/souqak-acc008-win-review-6f9cb851/enabled.tap) · [Normal teardown](/C:/Users/saado/AppData/Local/Temp/souqak-acc008-win-review-6f9cb851/exact-observed.jsonl) · [Launch failure teardown](/C:/Users/saado/AppData/Local/Temp/souqak-acc008-win-review-6f9cb851/exact-launch-failure.jsonl)

The ACC-018 rerun completed with selected and executed model `gpt-6.2-sol` and `medium` reasoning. It confirmed the same medium finding at `b7d79cd58bba269bf2be26eab2438f93f22e16d8`. The dashboard has synthetic order `o3`, but its read command allowlist accepts only `o1`. The reviewer passed 34 focused tests, 43 tests in the expanded run including those 34, and 10 supplemental cases. Six stale-command rechecks denied access in the merchant policy. ACC-018 remains open. Shared authorization and notification revocation at dispatch remain unverified, as do mounted HTTP, browser, database and live behavior. [ACC-018 Sol Medium independent notification resolver recheck](t3-thread://v2/9f367285-b62a-4249-a56a-a21237e63cd3/thread:delegated-task:command%3Amcp%3A595f5c92-9a91-42e8-b725-54a72e3d7b08%3Adelegate-task%3Asouqak-20261221-acc018-independent-sol) · [Expanded tests](/C:/Users/saado/AppData/Local/Temp/souqak-acc018-b7d79cd-review-f33cd99e/expanded-43.tap) · [Supplemental tests](/C:/Users/saado/AppData/Local/Temp/souqak-acc018-b7d79cd-review-f33cd99e/supplemental.tap)

Owner priority verified at Head entry 5266. The API officer supplied a two-file price check. Frozen local candidate `06a1caa` has the single parent `41384b7`. Quality independently passed 12/12 checks with no objection to the synthetic estimate. Apply only the candidate to that base. The coordination history is separate.

Run `node --test tests/basket-price-check.test.ts` (7/7), `node --test tests/*.test.ts` (231/231) and `node node_modules/typescript/bin/tsc --noEmit --incremental false`. With the isolated PGlite 0.3.14 fixture, `node --test tests/shopper-basket.mjs` passed 13 checks. A separate read-only SQL probe with the original 11 migrations verified two principals, selection, stale and revoked access, hidden and replaced listings, repricing to zero and up, arithmetic overflow and unchanged basket state.

The previous server-side price snapshot is optional comparison evidence. A current price alone cannot prove that a shopper previously accepted it. An unavailable or replaced selection suppresses the estimate. Inventory stays unknown. No checkout, reservations, order writes, routes, live accounts or deployment.

Separate inventory candidate `d21bb49` has the single parent `41384b7`. Permissions provided only `db/migrations/2026-12-15-inventory.sql`, `lib/server/inventory.ts`, `tests/inventory.test.ts` and `tests/inventory.mjs`. All 11 original migration blobs and their original exported bytes matched. The migration assigns no entitlements. Distinct merchant-scoped `inventory.read` and `inventory.adjust` are denied by default. Catalog permissions alone never suffice. The adjustment permission alone can change a count with a known revision but cannot read it. Only active stores and published products qualify. A missing count has revision zero and a null value. A recorded zero has a positive revision.

The project typecheck passed. With the same offline dependencies, run `node --test tests/*.test.ts` (227/227) and `node --test tests/inventory.test.ts tests/inventory.mjs tests/shopper-basket.mjs` (22/22). Quality matched all four blobs and reported 14/14 including guest denial. Additional isolated in-memory probes covered cross-merchant selection, a second account, changed membership, revocation, slug reuse and competing first and subsequent writes. Two callers using the same revision produced one success and one stale rejection each time. PGlite serialized database leases. Native PostgreSQL lock contention remains unverified here and requires coordination with Infrastructure. Neither candidate changes the running application or connects stock to estimates.

## Backend function-board queue

21 December 2026. Use original board `cf516f4` (`docs/function-board/plan.json`, WEB-049 and WEB-050). Local test base is cached `origin/main` at `2588b69c36bb29ee7b9eee61e21e23330b643b62`. The basket reader, pricing code, related tests and migrations match the `d9824e7` baseline. Both reservations below are test-only. The Database officer already owns the separate VEN-057 prerequisite rehearsal.

| Order | Reserved owner and file | Runnable checkpoint | Dependencies |
|---|---|---|---|
| 1. WEB-049 signed-in seller grouping | One Sol Medium test helper, `tests/web-049-signed-in-selection.mjs` only | Use an isolated PGlite fixture and the existing account-bound reader to seed two Cedar quantity lines, a Dune quantity line, a Cedar saved-only line and a separate shopper. Start from an explicit selection in the test. Exercise a Cedar group toggle and an individual Cedar line toggle in test-local state, then verify Dune, saved state, quantities and the second shopper's basket are unchanged. Refresh after a second session advances the revision and after slug replacement. Verify the prior selection cannot carry forward to a different listing and the unavailable line retains its original tuple. Run `node --test tests/web-049-signed-in-selection.mjs tests/shopper-basket.mjs` with the project's cached PGlite 0.3.14 and report the revision and results. | Guest demo `ed016bf` covers page-local behavior. The native rehearsal at `2ad94d0` already covers stale checkout and replay. The test covers stored listing identity through the existing reader. Distinct variants sharing a slug need a data model decision. Default selection, cross-session persistence and server selection/submission authority remain owner decisions. |
| 2. WEB-050 API and permission proof | Existing API officer as sole writer once a long-running slot opens. Authentication and Permissions reviews the result independently. Reserve `tests/basket-price-inventory.mjs` only. | Extend the existing fixture with two synthetic shoppers at the same revision and with different quantities of a common listing. Alternate A and B reads on the reused fixture connection. Revoke only A during its read, verify A receives no estimate, then verify B still receives its own line and amount with no carryover. Use a valid earlier price from B as comparison evidence on A to check that it cannot supply quantities or current prices. Assert unchanged basket and inventory rows. Run `node --test tests/basket-price-check.test.ts tests/basket-price-inventory.mjs`. | Prior `06a1caa` and the existing fixture cover arithmetic, two shoppers at different revisions, replacement, wrong principal and broad permission loss. The new case isolates equal revisions and account-specific revocation across connection reuse under `shopper.basket.own`. It can run independently of WEB-049 using the persisted basket. A selected-line estimate needs the approved selection contract. Savings need a trusted reference price. Shipping, tax and final total require an authorized quote and owner decisions. |

Both checkpoints use synthetic data and leave application routes, migrations and grants untouched. The original WEB-049 launch was stopped before the model started and produced no fixture. A separate build delivered `55c4ffc052fcbfe07e415d8ad898ba0627de65c8` (parent `2588b69c36bb29ee7b9eee61e21e23330b643b62`, tree `0c658344e777d3274e835685c46a04bd7a1739d4`). Backend verified the pinned parent and the single added file `tests/web-049-signed-in-selection.mjs`. An independent rerun at the exact commit passed 17/17 with `node --test tests/web-049-signed-in-selection.mjs tests/shopper-basket.mjs` on Node 24.10.0 and PGlite 0.3.14. Commit whitespace passed. [WEB-049 fixture handoff](/C:/Users/saado/.t3/worktrees/Souqak/t3-c7795bea-836a8dd245de5a52/handoffs/web-049-signed-in-selection.local.md)

Cedar group and line toggles in test-local state preserved Dune selection, saved-only state, quantities and both stored baskets. The reader denied guest, revoked-account and wrong database identity reads. A second session advanced revision 4 to 5 and the same listing kept its selection. Slug reuse kept the unavailable original tuple at revision 5. The explicit replacement at revision 7 did not inherit selection. This verifies the local fixture through the account-bound reader. Default selection, cross-session persistence and server selection or submission authority still need owner decisions. Distinct variants sharing one slug need a data model decision. Mounted application and native PostgreSQL remain unverified for this checkpoint.

WEB-050 API finished at test-only commit `695fafc1a8ec04b2d3b296c1b418abab7616c1ff`, tree `f3c4074e4d1dccba19be31260d97fa6aa9a49167`, on the pinned base above. Backend confirmed the single changed file and reran the focused suite (12/12) and the suite with `tests/shopper-basket.mjs` (25/25) from a disposable export on Node 24.10.0 and PGlite 0.3.14. Both shoppers reached revision 11, correcting the revision recorded in the original API evidence. A's in-flight read was denied after its permission was revoked, and the retry was denied before a new query. B still received its own 720-halalas basket total. Basket and inventory state matched the original snapshot. See the [API evidence](/C:/Users/saado/Desktop/Souqak/.worktrees/web-050-price-isolation-2588b69/handoffs/web-050-price-isolation.md) at handoff commit `9aea948`.

The independent Authentication and Permissions review found no blockers. The officer reran the exact commit (12/12 focused and 25/25 with the basket suite) and passed five supplemental checks in a disposable copy, including the literal revision and restoration of both PostgreSQL role values immediately after denial and after retry. The officer confirmed A's current price came from the catalog despite B's earlier comparison price. The review covered sequential synthetic reads on one PGlite connection. Mounted HTTP, concurrent connections, native pool reset and live permission changes remain unverified. See the [Permissions review](/C:/Users/saado/.t3/worktrees/Souqak/officers-permissions-4d1deed8a2deb4bc/handoffs/web-050-permissions-review.md).

The Database follow-up found that `695fafc` had no native price adapter and specified the native verification checkpoint. The earlier checkout rehearsal at `2ad94d0` used a dedicated PostgreSQL login and pool per shopper. The `76ebd62` rehearsal covered stock writer contention with that fixture. [Database handoff](/C:/Users/saado/.t3/worktrees/Souqak/officers-database-37be4d8fab77d69d/handoffs/merchant-pilot-database.md:1651)

The API author exercised the opt-in `createNativeBasketPriceCheck` composition on PostgreSQL 17.12 at `b90f3ee319b4977ef2c75eb7a4cc774a7469884d` (parent `695fafc`, tree `7cc1931d11594d93b7a761b9e74812d90dbf43a7`). Both synthetic shoppers reached revision 11. Revoking A after the snapshot blocked its estimate, rolled back and released the lease, and its retry acquired no lease. B still received its own 360-halalas estimate. Each dedicated pool reused its own backend PID with matching `current_user` and `session_user`. A misrouted pool was denied before pricing. Basket, item and stock rows matched the original snapshot, and the disposable cluster was removed. The author reported 34/34 focused checks, 325/325 standard Node tests, and passing build, TypeScript, whitespace and Gitleaks checks. Backend verified the commit lineage and whitespace. Independent review of `b90f3ee` remains open. Mounted HTTP, cross-account pooling and hosted PostgreSQL remain unverified. [Native pricing handoff](/C:/Users/saado/.t3/worktrees/Souqak/api-web-050-native-pric-781ab49e55716678/handoffs/web-050-native-price.md) at `53a9657`.

## VEN-057 warehouse reconciliation plan

21 December 2026, PC planning. This work is separate from the paused Vendor catalog intake. The Vendor officer's `VEN-057 stock adjustment proof audit` in `officers-vendor-10e0a9a8b0c4fed6/handoffs/vendor.md` records a scoped save, stale HTTP 409, cross-store refusal and membership revocation. The editor rehearsal did not apply the reservation migration. On cached main `d9824e7`, `POST /api/vendor/inventory` accepts `expectedRevision` and `onHand`. `inventory.stock` and the reservation operations are keyed by merchant and product. The reservation migration enforces `held <= on_hand` at that grain. Warehouse identity, hold attribution and durable reconciliation history are prerequisites for the new write contract.

### Proposed data and API contract

- Resolve the actor, active merchant and membership version from the server-installed binding. Resolve or validate the selected product and warehouse against that live scope. Recheck the selection at mutation time and enforce the exact `(merchant, warehouse, product)` tuple and current entitlement in the database. Use `inventory.adjust` for writes and propose `inventory.read` for scoped history, subject to approval of the history audience and permitted actor fields. A write-only principal receives a revision acknowledgment without before/after quantities, history or held counts. Preserve the existing default-off binding and `no-store` behavior.
- Submit the reviewed scope, expected revision, proposed on-hand count and required reason. The API and database validate the reason after trimming and reject blank, oversized or malformed values. Record a stable account ID from the authenticated context, server timestamp, scope, reason, previous and resulting quantities and both revisions. Store the audit event and revised stock in one transaction. Expose history through a bounded read for the exact tuple, most recent revision first, through the same scoped authorization boundary. Keep the history append-only to application callers and omit reason text and account details from operational error logs.
- Use a dated additive migration and define the warehouse identity, membership constraints, stock key and same-grain reservation behavior before enabling reconciliation. Reserve, release and reconcile must serialize changes on the same stock row, with a database constraint covering holds. Settle existing stock and active-hold attribution before enabling a warehouse. Keep reconciliation gated until ambiguous rows are resolved and the legacy count writer cannot update warehouse-managed stock outside the audit and hold checks. Coordinate with basket and checkout consumers before changing any aggregate availability semantics.

### Proposed acceptance checks

| Check | Expected result |
|---|---|
| Required reason | Missing, null, blank after trimming, wrong-type and over-limit reasons fail validation. Stock, revision and history stay unchanged. A valid reason is stored with its adjustment. |
| Atomic history | A synthetic actor changes 7 at revision 1 to 9 at revision 2. A fresh authorized read returns exactly one durable event with the authenticated actor, reason, server time, quantities and revisions. An uninitialized row reads as null at revision 0. Initializing it to zero records null to zero at revision 1. A forced history-write failure rolls back the count and revision. |
| Exact scope | Seed two merchants, two warehouses for one merchant, and two products in one warehouse. Reads, history, revision checks and writes affect only the selected tuple. Exercise guest, missing binding, wrong merchant, wrong warehouse/product association, revoked membership, catalog-only, read-only and write-only principals, and a selection change during the request. Denied requests expose no stock or history from the attempted scope. |
| Active holds | With four active holds in the target warehouse, a count of three fails with a distinct conflict outcome and leaves stock, revision, holds and history unchanged. Four is accepted. Holds in another warehouse affect that warehouse only. With independent database sessions, race reservation and reconciliation in both commit orders and check the final invariant and history. |
| Stale and retry | Same-revision competing writes produce one success and one stale HTTP 409 with one audit event, including concurrent initialization at revision 0. If the success response is lost, resending the unchanged expected revision returns stale, advances nothing and creates no duplicate event. A permitted reader can refresh history and revision. The client requires fresh review and confirmation before submitting against a new revision. A retry after a rolled-back write can succeed once while the revision remains current. |

### Dependencies and approval

- Database first defines stock, hold and history storage and verifies transactions under PostgreSQL concurrency. API then composes the existing merchant binding with the warehouse selector, request validation, typed outcomes and scoped history read. Permissions verifies the existing capability split and denial paths. Vendor and Quality consume the agreed contract and verify the end-to-end synthetic flow when scheduled.
- Head routes decisions on warehouse ownership and assignment, legacy stock and hold attribution, history audience and actor representation, and reason format, length and retention. An additional history or warehouse grant, or replay of the original success response using an idempotency key, requires separate approval if desired. The retry proposal uses the existing revision conflict behavior. No shared file or table claim was taken.
- Verification for this pass is limited to source and saved evidence review and handoff whitespace. The proposed behavior has not been implemented or exercised.

Database subsequently reported one native PostgreSQL 17.12 baseline test passed at `76ebd627209f77875a5f2e4003029f3cad57ca02`. Confirmed the commit owns only `tests/warehouse-reconciliation-baseline.mjs`. The officer observed both writer orders and transaction isolation. Reserve first made the adjustment stale and a refreshed count below held stock failed with `23514`. Adjustment first made the reservation unavailable without creating a hold. Warehouse attribution, cutover, audit atomicity and warehouse-level races remain pending policy and implementation.

## Earlier dashboard work

Owner entries 2587, 2610 and 2661 verified. Head selected local synthetic implementation with separate demo-only grants. The first dashboard expansion is checked against isolated `e05090c` and `493d9fa` exports. The [feature and permission matrix](../docs/DASHBOARD-DATA.md) distinguishes available fields, navigation, protected actions and open decisions. Frontend owns the UI, shell, price interaction and filters. No deployed access, route, schema, package, browser or preview changes here.

Apply only the individual patches `e437bfe` (types), `5636929` (fixtures), `52d8e2a` (server reads and tests). Frontend already integrated those as `855d6a9`, `0bdf453` and `b0284b6`. Do not reapply. The resulting dashboard policy blob is `0fa6985416127549dbf38a3f0193f99ff4c0f881`. The optional `f734141` public filter and original dashboard summaries stay separate. Never take a whole branch snapshot or the range across that patch.

Database supplied Vendor and Supplier records at `4eaf13f`, Integrations supplied Investor and Factory records at `08a723b`, API supplied listed suppliers at `ca07ae1`, and Permissions supplied denial tests at `d884a10`. Backend ran failing tests before implementation. Permissions found no blocker on the scoped read code. Infrastructure independently verified the combined files, 118/118 tests on the local base and 119/119 on the gated base. The four-role synthetic principal has separate demo grants. Distinct real user sign-ins remain untested.

For later intake only, apply `575b755` and `dab06ca` in order over the three portable patches. The [follow-up types](../lib/demo-discovery-contract.ts) cover six listed factories for Supplier and eight authorized comparison stores for Investor. Database supplied synthetic profiles at `ebc3ab8`, Integrations supplied samples at `6f218bc` and Permissions supplied denial tests at `61b35ca`. API reviewed the second delta independently and found no blocker. The comparison history begins on 2026-08-15 and ends on 2026-12-13. Seven stores have full coverage and one is unavailable across all four periods. At 30 days one fully covered store has zero orders.

Fresh Node 24 checks passed with the second set on both isolated exports, 128/128 local and 129/129 gated. Run `node --test tests/*.test.ts` on each or `node --test tests/demo-*.test.ts` for the 22 demo cases. The coordination checkout passed strict TypeScript and 143 tests including the E7 and track-board suites. No listener, browser, build or live database is needed for these checks. The follow-up has no UI verification here. Frontend is checking stale Vendor tabs after publication and mobile price selection on the first build. Keep those integration checks separate from server contract acceptance.

### F3 portable delivery

Owner entries 2115, 2151 and 2184 verified directly. The Head owns access, credentials, review branch and the single authorized free test deployment. Backend performed local checks only. Preserve the running previews. No merge, spending, live data, automatic deployments or Google Cloud actions.

Deployment hold pending verification of the complete client and server candidate. Apply only these scoped patches to the screened application at `9d74d01`. Exclude the backend-only baseline `7474195`, history and handoffs. Frontend candidate `a61a935` already contains the first two patches. Gated `cd5282c` includes the third. Check for existing changes before applying the remaining deltas.

1. `6d55c0a97f19a97a7bfc8bdd29f51d4b89b9ba95` adds passive GET on the session route and the remaining lifetime header.
2. `7025508b5366fccdb7c3f17dfa9615e445fdb406` adds an independent, opaque per-fixture tag. Successful GET and POST report it. A changed tag tells the UI to discard stale data. The tag never authorizes a request.
3. `83645e8a2fd406fc6b4b23a9a2baeb80397b6135` adds [the gated launcher](../tools/render-preview.mjs), [gate tests](../tests/render-preview.test.mjs) and [production check](../tests/render-production.mjs). It updates [dashboard session handling](../lib/dashboard-server.ts) and [lifetime tests](../tests/session-lifetime.test.ts).
4. `c44a4cd8bf3aa16e80e012f17f58323c0b8310d0` requires the previously observed `X-Session-Instance` for publication. The authenticated session must still be valid after parsing and the tag must match it before any mutation. Missing or stale tags return 403. Reads require no tag. Frontend must send the tag associated with the reviewed draft, invalidate on refusal and never replay a write. The tag alone grants no access.
5. `2d8bcf3fa49c8111dcd686cde3327ca38140c301` changes only the gated production smoke test. Verify both drafts remain unpublished after a stale confirmation, then publish once with the correct session. A failed assertion exits nonzero even when Next handles uncaught exceptions.

Use Node 24.10 or a later 24.x version. Build from screened source with `npm ci --include=dev && npm run build`. Start only with `node tools/render-preview.mjs`. Leave the existing loopback start command for local development. Use TCP health checks. No HTTP route is exempt.

| Input | Requirement |
|---|---|
| `SOUQAK_PREVIEW_MODE` | `render-free` |
| `SOUQAK_PREVIEW_ORIGIN` | `render-external` selects Render's exact HTTPS service URL, or provide the matching HTTPS URL with no trailing slash |
| `SOUQAK_PREVIEW_PASSWORD` | Secret environment variable only. Generate 32 random bytes encoded as unpadded base64url. The Basic username is `owner`. Never expose the value through public variables, command arguments, logs or the repository. |
| Platform | `RENDER=true`, `RENDER_SERVICE_TYPE=web`, matching `RENDER_EXTERNAL_HOSTNAME` and `RENDER_EXTERNAL_URL`, and a valid `PORT`. The launcher binds only its gate to `0.0.0.0`. |
| Other | `NODE_ENV` absent or `production`. Leave `SOUQAK_DASHBOARD_ORIGIN` absent for hosted startup. |

The incoming host and forwarded HTTPS protocol must match. POST requires the exact configured Origin. Basic credentials are stripped before dispatch to Next. Hosted cookies are host-only, Secure, HttpOnly, SameSite Strict and scoped to the root. Synthetic sessions live in one process for at most four hours. A cold start loses them. Passive GET never provisions or extends state. Frontend owns re-entry after a 403, expiry and replacement detection, and must never replay a write automatically.

Local evidence on the isolated source plus all three patches with Node 24.10.0 and Next 16.5.1:

```powershell
node --test tests/*.test.ts tests/*.test.mjs
npm run typecheck
npm run build
node tests/render-production.mjs
```

After the replacement-session fix, 110 application tests, strict type check and production build passed with cached dependencies. Run the smoke check only in a clean local process. It uses a temporary loopback socket and random synthetic credentials. HTML, direct links, actual framework JS, images, APIs and health requests were challenged. The two-session check confirmed 20 products for the publisher and 19 for the other session and baseline. The original race reproduced in both archived inputs. The fixed session tests passed 12/12 on the local input and 13/13 on the gated input. Quality independently confirmed the server correction on `cd5282c` plus the four server files. No live Render proxy, external authentication, combined UI recovery, browser behavior or deployed restart was tested here. Check the exact composed candidate and platform headers before acceptance.

### E7 storefront recheck

Backend checked `8b56740a1df53ba7836b52bd0529eed0731026f2` in the isolated database harness. The first rating assertion failed against the previous revision because that query ignored minimum ratings. Independent API review found no blockers on `8446b867dcde2eef07f3ad27d5d210782e8c8d45`. Follow-up `c228957c369d30eae13e2d1c75f89405febc5d16` adds explicit mixed-price sequences in both directions around equal prices.

- The SQL view yielded 19 of 22 records. The 134 comparisons run the pinned storefront query on the original fixtures and mapped SQL rows. Additional assertions exercise the three facet exclusions, hidden brands, invalid bounds, tied ordering and duplicate behavior. Search and sorting run in TypeScript. Merchandising rank still comes from the trusted public list.
- Exact brand filters differ from free text. Searching for `stud` also finds “studying” in a description. Arabic and Persian price digits and the Arabic decimal separator work. Rating parameters use the five canonical decimal strings. The searchable brand widget and the chart were outside this data check.
- [SQL uniqueness checks](../tests/e7/duplicates.sql) reject duplicate slugs even for drafts and inactive stores. The array projection rejects all visible duplicates while ignoring hidden copies. A new listing must reserve an unused slug across the entire catalog.
- Separate in-memory E1 check using the unchanged policy at `af51fd4` with a synthetic cup and the pinned query yielded 20 products for the publishing fixture and 19 for another fixture and a guest. Seven name, brand, detail, category, store and price lookups were isolated. No browser, preview or build was started. This does not prove cookie isolation or acceptance of the combined UI.
- Frontend owns the browser integration. Use the same server fixture for initial rendering and GET, fresh combined entries per request, no shared mutations and no cached private responses. The API-only cookie path in `af51fd4` cannot reach page requests. The two original snapshots lack bilingual store/category entries for the proposed `clay-house` and `kitchenware` keys. Frontend confirmed the scoped label and cookie changes are planned.

Owner decisions at 863, 876, 1186 and 1288 were verified directly. The current decision places all 15 permanent officers on Medium. This supersedes the earlier instruction to leave their settings unchanged. No session settings changed here.

### Portable dashboard adapter

Frontend received `ac2c032` with [dashboard-policy.ts](../lib/dashboard-policy.ts) and two test files. It uses the unchanged merchant, membership and storage modules from `dd92ead` and the catalog from `0b1af4b`. The Permissions officer supplied negative tests at `b3ff957`.

The server creates one fixture per isolated test session with an eligible synthetic draft. Keep that object private and resolve it on the server. Input selects an exact command only. The fixed membership covers four local examples. It cannot be selected by browser-supplied role, merchant, identity or permission fields. Only the vendor draft can change. File commands must match the known order/document or request/attachment pair and only return an ID. Investor gets a count. Frontend owns browser binding and session lifetime. The adapter contains no real sign-in, database access, downloads or route.

Owner decisions at positions 863 and 876 were verified directly. Four first screens were selected for local development. No visual implementation or frame comparison here. Frontend and Quality follow the [UI guide](../docs/UI-SKILLS.md) for Figma evidence and screen acceptance. Applied the five-file guidance patch `af322ea` as `1af980a`.

### E7 contract

Use `0c3b666` then `4cc0511` for [the typed adapter](../lib/database-contract.ts) and [unit tests](../tests/e7/adapter.test.ts). The separate integration checks at `987a2ab` and `a963406` reuse the [isolated E6 runner](../tests/e6/fixture.mjs). These changes are local to this coordination branch.

- `publicCatalogSql` reads only the guest view. It returns bigint and numeric values as text. `catalogEntries` rejects unsafe integers, ratings that cannot round-trip through the storefront number format, extra columns, malformed fields and mismatched image paths. Use only server-sourced view rows. Never pass client input or raw product records to this adapter.
- The view has no display rank. Supply a trusted public slug sequence to preserve the existing storefront order and ties. Otherwise the query returns slug order. For these fixtures `store_label` carries the storefront store slug. Arabic and English category and store names come from the pinned storefront label module.
- `merchantSql` provides prepared statements for owned catalog read and publication, order status, scoped order count and request status. Bind the ID to `$1` in an existing trusted transaction. `merchantResult` maps the corresponding rows. Neither function authenticates a caller. SQL exposes document IDs only. Tests verify known parent links as the fixture owner and compare authorized IDs separately. Generic parent lookup and file delivery are outside this mapping.
- The [E7 run](../tests/e7/run.mjs) reads five pure modules from local Git objects in memory with lazy fetching disabled. The earlier `0b1af4b` baseline passed 108 comparisons. The current revision and counts are above. It compares raw and mapped merchant results with the policy examples, including publication, cross-merchant denial, per-role grants and revocation after reconnect.
- Independent review of `987a2ab` found raw denial shapes and default order were insufficiently checked. Added direct checks of every raw private result, original ordering, separate identities and database numeric boundaries. The independent static recheck found no blockers on `a9634060667ae60e771ca1f8aac983a713a9bb62`. The storefront, real identity provider and persistent database are not connected to this adapter.

Run from this repository with Node 24.10, the pinned Git objects and the same local Docker prerequisites as E6.

```powershell
node --test tests/dashboard*.test.ts tests/merchant.test.ts tests/membership.test.ts tests/storage.test.ts
node --test tests/e7/adapter.test.ts
node tests/e7/run.mjs
if ($LASTEXITCODE) { throw 'E7 failed' }
```

### E6 database proof

E6 checked locally. The [dated migration](../db/migrations/2026-12-12-merchant-boundaries.sql) and [integration runner](../tests/e6/run.mjs) landed at `80f8033`. The reviewed code candidate is `e6a2a9eb8d5056d0b46f4c0f13bf76af964e53f3`. Use that final revision for testing. No migration was installed outside the disposable fixture.

### Repeat E6

Run from this checkout with Node 24, an already running local Windows Docker Desktop Linux engine and the cached `postgres:17.12-bookworm` image. No application or shared database is needed.

```powershell
node tests/e6/run.mjs
if ($LASTEXITCODE) { throw 'E6 failed' }
node --test
node --test .claude/skills/track-board/scripts/build.test.js
git diff --check dd92ead HEAD
```

Expect exit zero and `E6 finished`. The runner refuses a different engine endpoint, disables pulls and networking, mounts no host files or persistent volumes and sends SQL by stdin. The container uses a read-only root and memory storage. Its PostgreSQL process accepts local sockets only. The fixture commits synthetic state and reconnects twice to prove publication and revocation across transactions. The container and data disappear on exit. Do not run the SQL manually against a shared database.

### What the database enforces

- Seven tables use row-level security. Application roles cannot read identity mappings, membership grants or the underlying store table. Guest reads use a security-barrier view selecting published products of active stores and deriving the public image from the slug. Costs, private notes and storage keys stay inaccessible.
- The selected merchant is a transaction-local filter. Database `session_user` supplies identity through the protected mapping. Membership and exact permissions are checked per merchant. Direct product writes are denied. `souqak.publish_product(id)` performs a single draft transition under a non-owner writer subject to RLS. Publishing alone grants no draft read.
- A document has exactly one same-merchant parent, enforced by a check and composite foreign keys. File visibility requires the corresponding parent and file permissions. Investor access exposes only a scoped order count.
- The migration expects dedicated, unprivileged `sq_guest`, `sq_member` and `sq_publish` NOLOGIN roles. Only the migration owner may assume the writer role. The runner creates synthetic roles inside the isolated test cluster. No deployment, provisioning or shared role change is authorized.

### Evidence and limits

Database supplied constraints at `ac1971c`, Permissions supplied product cases at `7733853`, and Integrations supplied private record cases at `e9c3049`. Backend ran and extended those checks. Independent API review identified a publish-only issue, cross-kind grant coverage and product ID validation. All three were addressed. The reviewer found no remaining blockers on the final code in a static recheck. Backend verified the SQL in fresh PostgreSQL 17.12 clusters. All 13 in-memory policy regressions failed as expected. The separate Node suites passed 79 and 4 tests.

This proves SQL behavior under synthetic session identities. It does not verify Better Auth, a pooled connection identity bridge, storage delivery, real accounts, production concurrency or deployment. A shared database login cannot identify individual users under this design. Resolve that trusted identity boundary before application integration.

## Earlier reference work

Verified the owner's 2026-12-12 decision directly. Guests may browse and search published products from active stores only. The same visibility applies to detail. Drafts, private data and writes remain restricted. The Head owns project rule changes.

Use a local request handler for guest reads. A separate executable policy proposal uses trusted synthetic memberships and server-owned records. Private input can specify only action and target ID. The only mutation is publishing an owned draft in memory. The SQL checks use temporary fixtures in a rolled-back transaction. No production authorization or sign-in integration.

## A3 local guest handler

`handleCatalog(request, entries)` in `lib/catalog-handler.ts` returns a Web Response in process. No listener or external route exists here. It restricts reads before search, counting and detail lookup. It drops malformed records and ambiguous visible slugs. Private metadata is omitted even inside translations.

| Operation | Result |
|---|---|
| `GET /catalog` | `{ products, count }` with optional Arabic or English `q`, exact `category`, inclusive `minHalalas` and `maxHalalas` in integer SAR halalas |
| `GET /catalog/:slug` | `{ product }` or the same 404 for hidden and absent products |
| Other methods or invalid filters | 405 for non-GET, 400 for invalid filters |

Public fields are slug, Arabic and English name and description, category, brand, current and original price, image, rating and store.

## A4 portable projection

Frontend received **only** `d24d2cd8f6a93dc7f5cad897937f96b0aed003f1` for integration after QA. This commit changes `lib/catalog.ts` and its two test files. The existing `queryCatalog` in the storefront calls `publicCatalog(entries)` before filtering or lookup. Keep that call for server rendering and the existing GET route. No new endpoint is needed.

Only an exact `/design/<product-slug>.webp` image is allowed. Treat this directory as public and keep private files out of it. Ignore hidden rows before checking duplicate slugs. Omit every ambiguous visible slug. Input comes from trusted catalog storage. No client-supplied membership, store status or publication flag is accepted.

The API officer supplied red tests at `da2eee1`. Backend aligned the local fixtures at `6c30995` and removed duplicate handler checks at `6fce722`. Those backend commits stay out of the storefront patch.

## E5 proposed private policy

`execute(data, session, input)` in `lib/merchant.ts` applies the following rules in memory. The session identifies the authenticated user and selected merchant. Both it and the data must come from trusted server code. The caller supplies only the action and target ID, omitting the ID for metrics. Denied, missing and malformed commands return `null`.

Require one active membership for that user and merchant, an explicit permission and matching ownership from the stored row. Never combine grants across merchants. Duplicate matching memberships and ambiguous target IDs deny access.

| Permission | Local result |
|---|---|
| `vendor.catalog.read` | Owned product ID, slug and publication state |
| `vendor.catalog.publish` | Change an owned draft in an active store to published in the synthetic array only |
| `supplier.order.read` | Owned order ID and status |
| `supplier.document.read` | File ID only, also requires read access to the parent order |
| `investor.metrics.read` | Selected merchant's order count only, no write permission |
| `factory.request.read` | Owned request ID and status |
| `factory.attachment.read` | File ID only, also requires read access to the parent request |

`storageAccess` classifies metadata. Check the exact file kind, parent type, merchant, parent ID and key segments. Only a published product from an active store can have a public product image. Private files stay private. No bytes are served and no download links are issued.

## Verification

Candidate `0b0a0f8` passed 71 Node tests and 4 tracker tests. Quality independently checked that candidate. The scoped PostgreSQL fixture passed 27 private read cases, 14 publication cases, guest checks, investor write denial and rollback cleanup. Project guidance applied separately at `dced87e`. The ten files match `9d61dbc` and 20 relative links resolved.

At `6fce722`, the backend suite passed 79 tests. Strict TypeScript 5.9.3 with Node types 24.19.5 passed for all modules and tests. An isolated copy of the query, filters, data, labels and consumer test matching storefront `6472ce5` with the portable patch passed 19 tests. All 19 visible details and 38 bilingual filtered searches matched. Three hidden details and six searches for hidden names returned nothing.

Repeat on the integrated storefront checkout with Node 24. The checks below directly exercise the same projection and query used by both consumers.

```powershell
node --test tests/catalog.test.ts tests/catalog-projection.test.ts tests/public-catalog.test.ts
@'
import assert from "node:assert/strict";
import { entries } from "./lib/data.ts";
import { queryCatalog } from "./lib/public-catalog.ts";
const get = params => queryCatalog(entries, new URLSearchParams(params));
assert.equal(entries.length, 22);
assert.equal(get({}).count, 19);
for (const p of entries) {
  const visible = p.activeStore && p.published;
  assert.equal(get({ product: p.slug }).count, visible ? 1 : 0);
  for (const q of [p.name.ar, p.name.en]) {
    if (!visible) assert.equal(get({ q }).count, 0);
    else {
      const price = String(p.priceHalalas / 100);
      const result = get({ q, category: p.category, brand: p.brand, store: p.store, min: price, max: price });
      assert.ok(result.items.some(item => item.slug === p.slug));
    }
  }
}
'@ | node --input-type=module
if ($LASTEXITCODE) { throw 'Catalog verification failed' }
```

The earlier E5 checks exercised in-process authorization and temporary query predicates. Use the isolated E6 runner above for database evidence. Frontend and Quality own integrated build, HTTP and screen checks following [the UI guide](../docs/UI-SKILLS.md).
