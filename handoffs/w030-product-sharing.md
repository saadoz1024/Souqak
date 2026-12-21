# W030 product sharing overlay

21 December 2026. Website UI owns W030 on `website/w030-product-sharing`. The claim covers `components/product-share.tsx`, its CSS module and `tests/product-share.spec.ts`.

The corrected private Figma archive and indexed canvas produced the same SHA-256. Frame `1:14218` shows a 480 px centered overlay, Close, a product link with adjacent Copy, a divider, and six destinations in a two-column grid. Detail frame `1:12564` shows Share at `1:12675`. The prototype connection and destination actions lack verification. Figma MCP reached its Starter plan limit before providing a native render. The [21st.dev Share Link example](https://21st.dev/%40shadcn/components/dialog) uses a labeled readonly input beside Copy. The implementation uses the existing native dialog, storefront tokens and Lucide icons.

The synthetic fixture mounts the overlay from `/?product=iphone` and `/product/iphone?lang=ar` or `?lang=en`. The six destinations show a localized unavailable state because direct sharing has no verified destination contract. WEB-041 on main has no operating-system share-sheet action. The destination labels render without the original brand marks. Arabic and English use the storefront fonts, and the Close target meets the 44 px minimum.

W024 is held pending product-matched source. Design System owns W025. GitHub coordinates remote PR readiness and merge.

## Verification

Chrome captures are in the ignored `test-results/w030-desktop` and `test-results/w030-phone` directories. The focused suite covers Arabic and English at 1366 × 900 and 390 × 844, real and denied clipboard access, keyboard focus and dismissal, dialog accessibility, and canonical reopening and return to Shop. Session-only `cup`, `draft-demo`, `inactive-demo` and `missing-demo` canonical requests return 404 in the synthetic fixture. The session-only cup detail has no Share entry. Overlay interactions recorded zero external requests. Hosted preview and native Figma rendering remain unverified.
