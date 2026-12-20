# Merchant stock API

Updated 21 December 2026, Amman. API owns the inventory route, HTTP handler,
and focused contract tests on `backend/merchant-stock-pilot`. The branch now
includes main `224b49f` with the editor from PR #16. The route, handler and
test match the independently reviewed API revision `d861613` byte for byte.
The PostgreSQL bootstrap in PR #17 has a separate owner.

The route matches PR #16's `GET /api/vendor/inventory` and JSON `POST` with
`expectedRevision`, `onHand`, and `X-Session-Instance`. Successful requests
return the bilingual product name, count and revision. A stale save returns
409. The handler returns the new revision only after `inventory.adjust`
confirms the write. Requests carry no store or product selector. The installed
resolver supplies the merchant session, actor generation, instance and product
binding. The inventory service checks the live team and the database checks
separate read and adjustment grants for the resolved account and store.

The application returns 404 until startup supplies `souqakMerchantInventory`.
The existing `/api/dashboard/session` creates a demo fixture and cannot supply
merchant authority. A later startup binding needs a verified merchant cookie
mapped to the durable account, an `X-Session-Instance` tied to the active actor
generation and selected product, and the product ID and bilingual name scoped
to that merchant. It also needs separate team and inventory leases. PR #17's
fixture roles are `NOLOGIN`, and its database revokes public `CONNECT`. The
rehearsal enabled login and granted `CONNECT` to four scoped roles only in the
disposable cluster. Its synthetic sessions exist only in the test harness.

## Verification

The production Next.js route passed a native PostgreSQL 17.12 rehearsal using
PR #17 at `80c2140`. HTTP checks covered the disabled route, absent and revoked
sessions, cross-origin writes, mismatched instances, client-supplied merchant
fields, separate adjustment permission and cross-store reads and writes. A
confirmed save changed Cedar from 7 at revision 1 to 9 at revision 2, a stale
save returned 409, and a fresh read returned 9 at revision 2. Dune retained 13
at revision 1. A subsequent membership revocation denied reads and writes,
and an unavailable inventory connection returned 503 without stock data.

TypeScript, the production build, 311 application and preview tests, four
tracker tests and Git whitespace checks passed after the merge from main.
The production build returned 404 with `Cache-Control: no-store` for stock GET
and POST when started without a binding.

The editor client and API handler also composed over loopback HTTP using a
synthetic bootstrap, the real actor resolver, and an in-memory inventory
adapter. The demo identity was denied. The trusted flow loaded and saved
stock, mapped a stale revision to a conflict, and refused the first product's
instance after switching products and rotating the actor generation.

## Local editor rehearsal

Branch `backend/merchant-stock-rehearsal` starts at the PR #18 merge on main
(`3b426b729b1e31c96805c40f4f3228a75941e4eb`). That merge has the same
tree as the local rehearsal's original base, `28a92ef`. Replaying the
rehearsal produced the same tree as the tested commit
`662e46ef53481fdbcfcc0cdf95178f8737482b98`
(`afaf8f01398d93d23e53ae3b06d4096d05ae70a5`) before this handoff update.
The handoff is the sole file that differs from the tested tree, so the
native run below is reused for the draft review.

The loopback Vendor page uses the installed inventory handler to
bootstrap the editor. The stock read returns the session instance alongside
the selected product. Refresh and save send that instance back. The cookie
for the dashboard sample cannot authorize either operation in the rehearsal.

With Node 24 and dependencies installed (`npm.cmd ci --include=dev`), run
`npm.cmd run build` from a clean shell. Set
`SOUQAK_REHEARSAL_PG_BIN` to the absolute path of the native PostgreSQL 17
bin directory and `SOUQAK_REHEARSAL_PG_DEPS` to an absolute path containing a
local installation of the Node `pg` package. Run
`node --test tests/merchant-stock-rehearsal.mjs`. The runner initializes a
new temporary cluster and empty database, applies the inventory prerequisites,
starts the built Next.js application on loopback, and cleans up its own
processes and database. The test owns all synthetic sessions. Team and
inventory connections use separate scoped logins.

Native PostgreSQL 17.12 and production Next.js exercised default closure,
Vendor page rendering, the editor client's fresh load and save/reopen,
stale revisions, durable membership revocation, and cross-store refusal.
The rehearsal paused a write after SQL applied it and before commit, switched
to another product in the same store, and verified that the old transaction
rolled back. Both product quantities and revisions were verified afterward.

The React editor's rendered HTML and client transport were checked over HTTP.
Browser hydration, interactions and responsive checks require a verified
Souqak test profile and remain pending. Pilot activation is a separate
owner decision.
