# Merchant store handover

- Status: checked locally
- Branch: `feature/merchant-store-handover`
- Updated: 2026-12-20

The first slice lets a signed-in synthetic recipient accept an outstanding invitation to a prebuilt store and read that store's identity with its catalog-read grant. The server binds each configured store to its own repository and checks the proof against the current locked team state. Repeating an accepted proof returns 403 without creating a second membership.

The request handler accepts the recipient's bearer session and a plain-text proof in POST. GET returns only the store identifier when the current team membership grants `vendor.catalog.read`. Both use the existing `team_private.state` table.

The dashboard's demo session is separate from `SessionResolver`. The account prototype stores identity and sessions in process memory. Hosted handover needs a durable resolver that returns the same account IDs used by team membership, a dedicated team database pool, and a server-configured set of prebuilt stores.

Run `node tools/test-local.mjs integration` with the existing optional PGlite test dependency to exercise a synthetic recipient, store binding, loss of inviter authority, expiration, retry, repository reopen and membership revocation.

Windows and Node 24.10.0 passed typecheck, 314 unit tests, four tracker tests, 34 embedded integration tests and the production build. An isolated native PostgreSQL 17.12 fixture ran the same handover assertions with two concurrent backend connections. One acceptance committed and the other was rejected. The fresh repository read exactly one recipient membership and one acceptance event.

Independent review and GitHub verification passed on PR #14 at `11206196ab89c5bc2638a2eb8fca79176e1a46ec`.

The local `follow-up/merchant-handover-entrypoint` branch starts at the pinned PR #14 head. It owns the Next.js route and its isolated HTTP test. The test uses the existing team-state migration in a fresh fixture database.

`/api/vendor/handover/[store]` returns 404 unless the server supplies the handover handler. The HTTP test runs a production build behind the existing protected preview gate on loopback. Its fixture supplies synthetic sessions, keeps the Basic gate credential separate from the recipient credential, and opens a dedicated native PostgreSQL pool. Set `SOUQAK_HANDOVER_TEST_PG_BIN` to a PostgreSQL 17 bin directory with `initdb`, `postgres` and `pg_ctl`, make `pg` 8.23.1 available locally, run `npm run build`, then run `node --test tests/merchant-handover-http.mjs`.

The built app passed the loopback HTTP test with PostgreSQL 17.12. It checked the disabled route, both credential checks, origin and store isolation, a single persisted acceptance across concurrent requests, replay denial and membership revocation. Typecheck and the local unit, tracker and embedded suites passed.

Fixture sign-in is process-local. Hosted identity, recovery across app restarts, and the merchant-facing invitation and store screens remain pending.

## Local startup follow-up

`follow-up/merchant-handover-local-startup` starts at PR #14's pinned head `282da8ed1ede3588370b9d28e2e9507c26deefe2`. This branch owns `tools/local-handover-preview.mjs` and the related HTTP fixture. It uses the existing `team_private.state` migration in a dedicated synthetic database.

The launcher requires `SOUQAK_PREVIEW_MODE=local-handover`, the existing gate credential, and `SOUQAK_LOCAL_HANDOVER` with the isolated database port and password, configured store slugs, and expiring session digests bound to existing synthetic account UUIDs. It validates the fixture role and every store before listening on loopback. The test creates this configuration in memory and provisions the team state. Run the build and HTTP test with the dependencies described above to exercise the launcher. Clients in this fixture use the Basic gate and send the synthetic bearer separately as `x-souqak-handover-session`.

`createAuth` assigns account UUIDs at registration and keeps accounts and sessions in process memory. `team_private.state` stores the UUID in its membership and invitation payloads. The merchant-boundaries migration also maps database login roles to user IDs, which gives no browser session source. The loopback launcher reuses `SessionResolver` with trusted synthetic bindings so it can recover the same account IDs after restarting. Hosted account and session issuance, revocation and recovery still require persistent identity wiring.

The production build passed the loopback HTTP suite against native PostgreSQL 17.12. The suite denied missing configuration and missing stores at startup, rejected absent, expired and duplicate recipient credentials, and accepted exactly one concurrent invitation request. A second launcher process preserved the recipient's store grant, rejected replay and cross-store access, and enforced membership removal. Typecheck, 314 unit tests, four tracker tests and 34 embedded integration tests passed. This follow-up is local pending PR review and Head approval.

## ACC-005 proof consumption after restart

Branch `verify/acc-005-proof-restart` starts at merged ACC-004 revision `444cdb984b83135771f86f589935e4a8d7df2506`. This local check owns `tests/merchant-handover-http.mjs` and this handoff. It uses the existing migration in a disposable loopback cluster.

The protected HTTP check passed on Windows with Node 24.10.0, `pg` 8.23.1 and PostgreSQL 17.12. A synthetic manager issued a proof through ACC-004. The test stopped both the app and PostgreSQL before accepting the proof, then reused the same database files and synthetic session bindings. Two concurrent ACC-005 requests returned 204 and 403. A later replay returned 403. A fresh database pool read exactly one recipient membership with the issued catalog grant and one acceptance audit event. The team advanced from revision 4 to 5, and the recipient could read the store identity over HTTP.

To reproduce, run `npm ci`, make `pg` 8.23.1 available locally, set `SOUQAK_HANDOVER_TEST_PG_BIN` to the PostgreSQL 17 bin directory, and run `npm run build` followed by `node --test tests/merchant-handover-http.mjs`. The HTTP test creates its own cluster and credentials. Hosted identity and delivery were outside this local check.
