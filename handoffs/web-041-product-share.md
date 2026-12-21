# WEB-041 product sharing

21 December 2026. Website UI owns the guest sharing dialog, canonical product route, and focused regressions. Standalone branch `review/web-041-standalone` starts at `f922434` on `main`. Git range-diff matched both application commits, `ce43238` and `230156e`, to the private review branch at `d937f995`.

Sharing uses the existing guest catalog permission and trusted origin. It previews the canonical link with the chosen language, copies on request, and offers manual selection if clipboard access fails. A fresh browser resolves the same product and can return to Shop. Canonical local catalog revalidation omits session credentials.

The Storefront claim covers Detail sharing and canonical navigation. Commerce owns WEB-011 header behavior and can use WEB-010 as its fallback. WEB-037 remains blocked on approved alternate product images and their order.

On application head `230156e`, the production build, TypeScript, 326 Node tests, and whitespace check passed. Chrome passed 14 sharing cases and 10 single-image cases in Arabic and English at 1366 by 900 and 390 by 844. Two desktop touch-only cases were skipped. Chrome checked real clipboard copy, fresh-entry listing and language, Shop return, guest link restrictions, manual fallback, and dialog accessibility. The ignored Playwright results contain dialog screenshots. Manual screen acceptance, hosted preview, native database browsing, and the broader catalog suite were outside this run.

WEB-043 is the next scoped Website candidate. The retained bilingual missing-specifications notice and browser spec apply cleanly. Acceptance covers the Dove product in both languages and widths, preserving the existing About, brand, category, and store information.
