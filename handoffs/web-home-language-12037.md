# Home language selector · original node 1:12037

- Status: checked locally and ready for GitHub review
- Branch: `website/home-language-12037`
- Base: `540ec27cfbfba3cabe8d93e56b821ab134629c9c` (merged #57)
- Updated: 2026-12-21, Asia/Amman

Header owns the language controls in `components/storefront.tsx`, the dedicated picker component and stylesheet, and its focused browser spec. The picker uses the existing browser locale preference. Database tables involved are none.

The private owner archive matches the retained layer audit by embedded canvas SHA-256. Home frame `1:12037` contains overlay `1:12130` and popup `1:12131`, with heading, search and language options under `1:12132`. Frontend's W010 Saved products label remains a source discrepancy. The Saved products panel and Go to favourites action remain held.

Reviewed [21st.dev Language Selector Dropdown](https://21st.dev/%40samsiavoshian2009/components/language-selector-dropdown) for language rows and [21st.dev Combobox](https://21st.dev/%40murad-sinatra/components/combobox) for filtering and an empty result. The implementation uses Souqak's header and tokens with native HTML controls.

## Delivered state

The header chevron opens the search and options. The existing one-click locale control remains alongside it. The popup marks the current language and offers Arabic and English, the two storefront locales. Applying a choice updates page language, direction and the existing `souqak-lang` cookie. Search stays in memory. The archive's additional locale rows and row flag artwork are outside this adaptation.

## Verification

- Opened the production build on disposable headless Chrome at 1366 × 900 and 390 × 844. All 32 focused cases passed, 16 per viewport. The language cases covered Arabic RTL and English LTR, search by localized name, no results, touch target size, popup and viewport fit, scoped axe, Escape, focus return, outside clicks, cookie persistence, no browser errors and no HTTP writes. Regression cases covered the existing guest Profile, Notifications and device Basket, basket clearing, browsing and header navigation.
- The picker opened on `/`, `/search?q=iphone`, `/?product=iphone` and `/product/iphone`. With local opt-ins off, `GET /demo/registration`, `GET /demo/sign-in`, `GET /demo/recovery`, `GET /local-cart` and `POST /api/local-cart/estimate` returned HTTP 404.
- Reviewed all four captures under the ignored `test-results/home-language-{desktop,phone}` folders. Each language case produces `home-language-{ar,en}.png`.
- Production build, TypeScript, 419 project tests, four tracker tests and the local Render and Hostinger production gate checks passed. Whitespace and staged credential and customer-data scans were clean.
- Native Figma render comparison is pending because the screenshot tool reached its Starter plan call limit. The retained action index includes the Home logo link but records no locale-row destinations or selection behavior for this frame. Search, selection and dismissal therefore use the storefront's supported locales and normal browser controls. Physical devices, other browser engines, screen readers and hosted acceptance were not tested.
