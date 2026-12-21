# WEB-050 protected Cart

21 December 2026. API owns the protected Cart page, estimate route, native pricing adapter, the protected mode of the shared Cart, and focused fixture tests on `api/web-050-protected-cart`. Base is main `1a11270`. Windows and Mac assignments were checked before claiming. Website retains Results, and Mac Checkout owns Order Review. No tables are claimed.

The Next application mounts `/local-cart` and POST `/api/local-cart/estimate`.
Both require an explicit switch, loopback and the isolated host's trusted
server binding. The page uses the current own-basket reader and dedicated
shopper login. The estimate reuses the reviewed merchant-scoped native
reader from `f4c6f83`. An opaque page scope ties each estimate request to
the authenticated session that rendered the Cart, including across equal
basket revisions. Browser controls select lines for the estimate. Basket
quantities are read-only. Shipping, tax and final total stay unavailable
and Checkout stays disabled.

Run from the repository root with PostgreSQL 17.12 including `psql`, pg
8.23.1, Chrome and installed project dependencies.

```powershell
npm run build
$env:SOUQAK_PILOT_PG_BIN = '<PostgreSQL bin directory>'
$env:SOUQAK_CHECKOUT_PG_DEPS = '<dependency root containing pg>'
node --test tests/local-cart-browser.mjs
```

The test starts the built app on a disposable loopback port, seeds two
synthetic shoppers and opens the Cart in Chrome. It accepts an existing
directory in `SOUQAK_FIXTURE_EVIDENCE` for the four screenshots. It uses
ordered browser, HTTP and database cleanup from the `2e8dc82` rehearsal.

**Verified locally.** Native suite passed all five cases at 1366 × 900 and
390 × 844 in Arabic and English. It checked default-off routing, matching
quantities and prices, selection, stale revisions, wrong merchant and
equal-revision shopper isolation, session and grant loss, disabled checkout,
axe, no horizontal overflow and an unchanged database snapshot. PostgreSQL
exited, its listener closed and the scratch directory was removed. The
production build, TypeScript and 325 standard tests passed.

**Pending.** Independent review, manual screen approval, physical devices
and hosted acceptance are open. The normal account Cart would need an
approved request binding that supplies the current authenticated shopper,
their exact grant and their dedicated native read connection.

The targeted guest Cart and clear-basket suites passed all 18 cases on the
stable build. An earlier combined run overlapped a rebuild and produced
invalid guest Cart failures. The four editorial-store catalog cases
reproduced on the clean `1a11270` baseline, with zero products where the
tests expect five. The staged credential and customer-data scan was clean.
