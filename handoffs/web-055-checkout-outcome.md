# WEB-055 own-account checkout outcome

Implementation branch `implementation/web-055-own-checkout-outcome`, 21 December 2026.

The outcome service reads the recorded attempt selected by the existing J1 session, shopper membership and attempt grant. It reads confirmation evidence only for an owned confirmed attempt with a recorded order link. The confirmation must match the account, tenant, attempt and order. The response contains only the outcome. A missing attempt or missing or mismatched confirmation returns unavailable. Denied reads return generic 404, including exact expiry and revocation during a pending read. Responses are private, no-store.

The binding is in the existing opt-in synthetic HTTP fixture. The Next.js outcome route uses closed dependencies. The tracked checkout schema has no approved shopper attempt and confirmation read primitive or trusted application binding.

## Prerequisites

The outcome commit is based on `47eed2fe972928118c6757d85f7f8f8fdc2e38a2` (tree `d3926b6d5748d9b5ccd83b79697ae5bf5e35a611`, matching Mac `3b4bdb5706aef72eae64620a6a69dbc42cdc6535`). Its parent `0538baeeb64c5a82f5eedb6d1f52601061276c0b` pins the WEB-061 replay. `81f906ae700097a1922abd866cbbe96dccbde1e6` supplies the J1 identity, shopper authority, read wrapper and existing bilingual outcome screen. `5b41690`, `3f8caf3` and `1d84aa1` supply the WEB-060 fixture history and loopback. Those prerequisites are in the base history. The implementation commit is a separate delta.

## Verification

```powershell
$env:SOUQAK_WEB060_LOOPBACK = '1'
node --test tests/customer-test.test.ts tests/customer-test-shopper.test.ts tests/local-shopper-orders.test.ts tests/local-shopper-orders-j1-fixture.test.ts
```

The opt-in loopback passed 41 of 41 checks on Windows Node 24.10.0. `npm test` passed 325 with the opt-in test skipped, and `npm run typecheck` passed with lockfile dependencies. The mounted Next development server served both language pages and returned the generic 404 with `private, no-store` from the unbound API route. The positive outcome path uses synthetic records. Browser interaction, native database and hosted behavior remain unverified.

## Reconciled with main, 22 December 2026

Current main is merged into the pull request branch. Main's customer test keeps its recovery and profile flows, and this change adds only the shopper resolver to it. A password reset now also ends the shopper session. `CT-SHOP-01e` covers that case.

The three `/local-shopper` pages now return 404 unless `SOUQAK_LOCAL_SHOPPER=1` and the request is a trusted loopback request matching `SOUQAK_DASHBOARD_ORIGIN`. The browser checks run with both set. `LS-B00` also covers the default-off state.

Check results for the final head are in the pull request. Native database and hosted behavior remain unverified.
