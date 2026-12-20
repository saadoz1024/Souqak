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
