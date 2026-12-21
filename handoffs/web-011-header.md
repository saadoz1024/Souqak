# WEB-011 guest storefront header

- Status: verified on the mounted storefront, pending GitHub checks and merge
- Branch: `website/web-011-header`
- Base: `83ddf08`
- Updated: 2026-12-21, Asia/Amman

## Scope

Mount the archived guest Profile and Notifications disclosures alongside the existing device Basket on the public storefront. Profile shows guest status and Notifications explains guest availability. The disclosures require no account projection or service call. Basket continues to use the existing public catalog and device storage.

## File claim

The claim covers the two `components/guest-header-panels` files, the corresponding browser spec, and the header actions and obsolete Notifications copy in `components/storefront.tsx`. Website owns the WEB-041 detail props, share eligibility, navigation and dialog hunks. Frontend owns WEB-019 Results.

## Source

The archived Figma audit maps W002, W008 and W009 to WEB-011. The Dec15-D header handoff records the guest behavior and the exact storefront preimage, which matches the current base. Live Figma metadata was unavailable because the tool reached the Starter plan limit.

The Dec15-D source used the cached 21st.dev Checkout Cart as a layout reference. The implementation uses the existing Souqak Basket and design tokens and imports no third-party component source. The header claim excludes Website’s #50, #67, #74 and WEB-043 and Frontend’s #25 Results work.

## Verification

The archive placed popovers over the header in the current Chrome build. The mounted version explicitly selects the native popover anchor and uses the invoking button's position as a fallback. The phone dismissal test clicks the stripe gutter outside the controls.

- Mounted locally: 36 Chrome cases passed, 18 each at 1366 × 900 and 390 × 844, covering Arabic RTL and English LTR. They exercised switching panels, keyboard dismissal and focus, outside clicks, guest-only content, accessibility and viewport placement, and existing Basket, Saved and catalog journeys. Screenshots are under `test-results/web011-delivery-desktop` and `test-results/web011-delivery-phone`.
- Checked in code: production build, standalone TypeScript, 331 Node tests and the final diff scan.
- Main refresh: the storefront files and affected browser specs stayed byte-identical through the merges of #71, #69 and #54. A broader production Chrome run on the #71 base passed 46 of 50 cases, including all eight WEB-011 cases. All four Results retry-to-sort focus cases also failed on the clean `aec073c` baseline. The Results case remains with Frontend.
- The production build and 38 focused headless Chrome cases passed on the #69 base, including all eight WEB-011 cases, in both languages and viewport sizes. #54 added an unmounted server adapter and related tests. Results are under `test-results/web011-ready`. Scan clean for secrets and customer data.
- Merge policy: the owner’s latest decision is to merge once GitHub checks pass on the current PR head. Independent review is optional under that decision, which supersedes the older requirement in `PROJECT.md` and `docs/CODE-APPROVAL.md`.
- Other browser engines and hosted acceptance were not run.
