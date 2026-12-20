# Merchant store handover

- Status: checked locally
- Branch: `feature/merchant-store-handover`
- Updated: 2026-12-20

The first slice lets a signed-in synthetic recipient accept an outstanding invitation to a prebuilt store and read that store's identity with its catalog-read grant. The server binds each configured store to its own repository and checks the proof against the current locked team state. Repeating an accepted proof returns 403 without creating a second membership.

The request handler accepts the recipient's bearer session and a plain-text proof in POST. GET returns only the store identifier when the current team membership grants `vendor.catalog.read`. Both use the existing `team_private.state` table.

The dashboard's demo session is separate from `SessionResolver`. Mounting this handler in Next.js still requires a trusted identity resolver, a dedicated team database pool, and a server-configured set of prebuilt stores.

Run `node tools/test-local.mjs integration` with the existing optional PGlite test dependency to exercise a synthetic recipient, store binding, loss of inviter authority, expiration, retry, repository reopen and membership revocation.

Windows and Node 24.10.0 passed typecheck, 314 unit tests, four tracker tests, 34 embedded integration tests and the production build. An isolated native PostgreSQL 17.12 fixture ran the same handover assertions with two concurrent backend connections. One acceptance committed and the other was rejected. The fresh repository read exactly one recipient membership and one acceptance event.

Independent review and the GitHub checks are pending. The handler was exercised with synthetic requests before deployment or Next.js route mounting.
