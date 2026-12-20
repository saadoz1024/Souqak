# Merchant stock API

Updated 20 December 2026, Amman. API owns the inventory route, HTTP handler,
and focused contract tests on `backend/merchant-stock-pilot` from main `2da4fd5`.
The editor in PR #16 and the PostgreSQL bootstrap in PR #17 have separate owners.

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
tracker tests and Git whitespace checks passed. Gitleaks and manual customer
data review were clean. Independent review should replay the HTTP rehearsal and
check that a future launcher binds the instance to the verified merchant and
product, with separate least-privilege pools. Browser composition with PR #16,
hosted identity and database startup remain unverified.
