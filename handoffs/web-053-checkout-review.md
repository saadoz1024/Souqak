# WEB-053 protected synthetic checkout review

- Status: isolated WEB-053 loopback mount in progress on `mac/checkout-web-053-review`. Both machines were checked for overlapping work. Windows Cart and aftercare are separate.
- Base: remote `main` at `2588b69c36bb29ee7b9eee61e21e23330b643b62` (tree `8ada014515c0a20c5c2c98cdd4c6ea591022f286`)
- Files: `lib/server/checkout-review.ts`, `tests/checkout-review.mjs` and this handoff

## Source and scope

The available checkout contract is `db/migrations/2026-12-21-synthetic-checkout.sql` (blob `b6cec5b40eda55039ada3ac326a051b2862b9d21`) and its local pilot fixture `tests/merchant-pilot-db.mjs` (blob `52377d9f1db8ceaf1d29e29caa7f60a41ae6a6ef`). The granted read entry point is `lib/server/shopper-basket-reader.ts` (blob `509ae1662c0fd9b2f97dd42b556b7740ebb10818`). The separate authorized WEB-053 draft and M2 acceptance document were unavailable in the checked refs. The implementation follows the portable scope in the task brief.

## Behavior

A protected synthetic composition explicitly enables the review and supplies the existing session resolver, shopper grant authority, dedicated read pool and a trusted account-scoped store selection. The review returns persisted quantity lines for that store at the expected basket revision. A reused slug retains the original product identity and has a null unit amount and subtotal. Unquoted shipping, tax and the final total are explicitly unavailable. The subtotal uses only prices from the granted basket read. Authorization is checked again after the transaction settles.

The only entry point is the server module. The storefront, database grants and migrations were untouched. Payments, delivery, submission, the WEB-050 pricing adapter and ACC-011 were outside this change.

## Evidence

- Apple Silicon Mac, Node 24.14.1 and disposable PGlite 0.3.14. `node --test tests/checkout-review.mjs` passed five scenarios (six reported including the parent). The fixture applies the tracked migrations and exercises the inherited read-only transaction, equal-revision account and store isolation, stale and malformed revisions, a misbound shopper principal, and access changes during commit. It checks saved-only exclusions, reused slugs, unavailable charges and read-only query verbs.
- `npm test` passed 325/325. `npm run typecheck` and `npm run build` passed.
- `node tools/test-local.mjs integration` passed 24/25 on both the branch and an archive of the pinned base. The stock-reservation fixture reached the checkout migration before creating `inventory.basket_stock_entitlements` (SQLSTATE `42P01`).
- Staged whitespace check and a credential-pattern and fixture-data review passed.

## Mount readiness on 21 December

- Inspected exact candidate `74a4e9f8afe9629cdc12afbd2f8b2ddc2864d88b`, tree `857e0dec3c2ba2d13362cafaedcea973d3de2372`. The approved demo cart dialog renders browser-local estimates and disables Checkout. The server composition reads the current persisted basket under `shopper.basket.own`. Its inputs are the shopper session, a trusted store selection and a basket revision.
- The API officer's M2 proposal calls for a saved draft UUID, `readOwn(session, id)`, historical prices and `shopper.order-draft.read.own`. No approved review screen, own-draft read service, corresponding permission grant or app binding for that service is present in the Mac candidate. Obtain the approved screen reference and the versioned read-only draft composition with the verified shopper-session and dedicated database principal binding. An independent review can then compare the mount to the M2 acceptance source.
- On the pinned tree, the checkout PGlite fixture passed 6/6 including its parent. Existing WEB-049 and WEB-050 cart checks passed 8/8 in headless Chrome with temporary synthetic browser state, in Arabic and English at 390 × 844 and 1366 × 900. They checked local selection, keyboard focus, unavailable charges and disabled checkout. The loopback server was stopped afterward.
- The Mac native PostgreSQL shared-memory blocker remains recorded for PC. Native checkout review, mounted own-draft HTTP/browser behavior and hosted behavior were not exercised in this pass.

## Saved draft reader contract

This worktree owns the unmounted test fixture in `tests/fixtures/order-draft-reader-v1.ts`
and its focused `tests/order-draft-reader-v1.test.ts` coverage. The available
migration defines `inventory.checkout_orders` for submitted orders. The stored
lines contain identity and quantity, and the only granted checkout function
submits the basket. The read contract requires an approved persisted draft schema
with immutable line identity and historical amounts, an own-only database read
primitive for the dedicated shopper login, and a trusted server grant binding
for `shopper.order-draft.read.own`.

The default-off `readOwn(session, draftId)` fixture binds the trusted shopper
session and the proposed permission to a dedicated read-only transaction. It
checks the database principal through `souqak.shopper_id()` before calling the
injected storage fixture. An own snapshot returns a versioned projection of its
original identity and amounts. Missing and foreign records produce the same
response.

Node 24.14.1 passed all 5 contract scenarios and all 6 existing PGlite checkout
checks in the combined focused run. `npm test` passed 330/330 and
`npm run typecheck` passed. The contract suite uses an injected storage reader
and a modeled principal, grant and transaction. The existing PGlite suite covers
the separate basket checkout reader against the tracked migrations. Native
PostgreSQL, a persisted own-draft read, and an application mount remain open.

## Mounted loopback review

The chosen review frame and a trusted app request binding were unavailable on
the reviewed Mac tree. The isolated Node fixture uses the existing storefront
Cart frame and control styles, the local synthetic Auth resolver and loopback
request boundary, and the reviewed `readOwn` draft fixture. Its dedicated
principal and draft storage are modeled server-side. The normal Next.js build
contains no Order Review route.

Start with Node 24 from the repository root.

```sh
SOUQAK_WEB053_LOOPBACK=1 node tools/local-order-review.ts
```

Open http://127.0.0.1:4373/en or http://127.0.0.1:4373/ar. Choose shopper A,
then Review order. The saved draft displays original quantities and amounts;
the unquoted shipping, tax and total are unavailable. Open an older revision
to see the unavailable state. Switch to shopper B and open the same review URL
to verify refusal. The launcher rejects production and defaults to off.

```sh
node --test tests/order-review-loopback.mjs tests/order-draft-reader-v1.test.ts tests/checkout-review.mjs
```

All 13 focused checks, 330 standard tests, TypeScript and the production build
passed. Chrome opened the review in Arabic and English at 390 × 844 and
1366 × 900. Keyboard activation, exact subtotal, browser Back and reload,
wrong-shopper and missing parity, stale refusal, and the disabled order action
passed. Native PostgreSQL for the mount, hosted behavior and owner screen
acceptance are open.

The Windows WEB-051/052/054 patch targets the separate guest-only Cart preview
at `ca88f2d97aa93d9af60decb8f9d8b97f48ccd603`. Its referenced preimage and
portable patch were absent on Mac. Keep the guest candidate separate.
The Windows artifact is
`D:/Souqak-Setup/Parallel-1215/Frontend/WEB-051-052-054-website-pro-1215/evidence/WEB-051-052-054.patch`
with result tree `6a9c7d25f130a1849ce344d1b5a37868fa97c5f4`.

The pinned branch's full integration run reproduced its recorded stock
reservation migration-order failure (SQLSTATE `42P01`). The unrelated
test-only correction is already on `main` at `259427f`.

The portable checkout patch reconstructed the committed tree on its pinned
base. Applying that patch to an isolated archive of Mac `origin/main` at
`1a11270` passed all 34 integration checks, with the mainline fixture fix.
