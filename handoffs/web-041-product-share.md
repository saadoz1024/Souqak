# WEB-041 product sharing

The Website helper owns the canonical product route, Detail share control, and focused regressions on `review/web-041-product-share` over `f224429`. The Website officer handed over the share wiring in Storefront, LocalCatalog, the catalog server, and the root shop page. Keep the root shop wiring in its own commit for checkout integration.

Reviewed reference `56b11c7` supplies the dialog, language parameter, canonical route, and Shop return. The route and share eligibility use the existing guest catalog read and trusted origin. Canonical catalog revalidation omits session credentials. The share control previews the URL, copies on explicit action, and supports manual selection if clipboard access fails.

WEB-037 remains waiting on approved alternate product media and ordering. The catalog currently supplies one approved `Product.image`. Detail continues to use that image for its inline and expanded views.

The implementation is `4e209a5`. The root shop wiring is `e474ba7`. The production build, TypeScript, and all 332 Node tests passed after rebasing. Chrome reproduced the existing retry-to-Sort focus failure at `tests/catalog-ui.spec.ts:107` in both languages and viewports on a clean build of `1a11270`. Results is tracked separately under WEB-019.

On the rebased candidate, all 14 share cases and all 10 applicable single-image cases passed across desktop (1366 × 900) and phone (390 × 844). The combined suites reported 18 passed, two existing touch-only skips, and two baseline failures on desktop, and 20 passed and two baseline failures on phone. Dialog screenshots for both languages are in the ignored `test-results/web041/rebased-desktop` and `test-results/web041/rebased-phone` folders. Chrome exercised the synthetic local app. Native database and hosted environments were outside these checks.
