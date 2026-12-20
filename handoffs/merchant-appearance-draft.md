# Merchant appearance draft

VEN-039 / L3 is on `backend/merchant-appearance-draft`, based on
`e2414e7` after PR #17 and the stock rehearsal merged. API owns the draft
route, synthetic binding, additive `appearance_private` migration and
manifest entry, and focused PostgreSQL and HTTP verification.

## API

The loopback fixture explicitly installs a trusted session resolver and
account-scoped database connection and sets `SOUQAK_LOCAL_APPEARANCE_DRAFT=1`.
The session supplies the account, selected merchant, team membership version,
and existing appearance source. The dashboard demo continues to use its
original cookie and in-memory state.

- `GET /api/vendor/appearance/{merchant}/draft` reopens the latest draft.
  A merchant with no draft gets `{ "revision": 0, "draft": null }`.
- `POST` on the same route saves `{ "revision": number, "draft": Layout }`
  with a trusted bearer session and exact loopback Origin. A stale save
  returns 409. Reload before retrying a save whose response was lost.
- `GET` with `?preview=<saved revision>` returns the matching stored layout
  and its existing fixture shop as JSON. An empty draft returns 404 and a
  superseded revision returns 409. The browser preview and publishing are
  separate steps.

The migration grants no merchant entitlements. Reopening and previewing
require `appearance.read`; saving requires `appearance.save`. The database
gate binds both to the login, active store, active membership, and live team
membership version. It compares the revision atomically when saving and
exposes only the guarded function to the existing member role.
The launcher now runs saves in an account-scoped transaction. If the
session expires while PostgreSQL is processing the save, the transaction
rolls back before the API returns 403. The smoke test holds a draft row
lock, waits for a save to block, expires that session, and checks both the
HTTP denial and the stored layout and revision.

## Replay

Build with `npm.cmd run build`. Point `SOUQAK_PILOT_PG_BIN` at an absolute
path to PostgreSQL 17 binaries and `SOUQAK_APPEARANCE_PG_DEPS` at an
absolute directory with a local installation of the Node `pg` package.
Run `node --test tests/merchant-appearance-smoke.mjs`. The harness starts
fresh loopback PostgreSQL and production Next.js processes, uses the
pilot's Cedar and Dune stores with the existing Living and Market layout
sources, and stops and removes its temporary cluster after the run.

Run `node --test tests/merchant-pilot-db.mjs` for the bootstrap and upgrade
check. It applies the appearance migration to a disposable pilot after
editing and restarting its existing team and stock fixtures.

## Verification

The production HTTP smoke passed with native PostgreSQL 17.12. It covered
default closure, dashboard-cookie refusal, cross-store and direct SQL
denial, separate read and save grants, oversized and invalid layouts,
concurrent edits, stale previews, missing and revoked memberships, and
durable data after restarting PostgreSQL and the application. The demo
appearance state stayed intact throughout the durable flow.

The PostgreSQL bootstrap and upgrade suite, inventory production smoke,
typecheck, production build, 311 application tests, and four tracker tests
passed. Secret and customer-data scan clean. Browser and hosted checks were
outside this server slice.
