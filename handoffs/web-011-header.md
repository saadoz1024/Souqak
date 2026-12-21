# WEB-011 guest storefront header

- Status: checked locally, ready for independent review
- Branch: `website/web-011-header`
- Base: `f922434`
- Updated: 2026-12-21, Asia/Amman

## Scope

Mount the archived guest Profile and Notifications disclosures alongside the existing device Basket on the public storefront. Profile shows guest status and Notifications explains guest availability. The disclosures require no account projection or service call. Basket continues to use the existing public catalog and device storage.

## File claim

The claim covers the two `components/guest-header-panels` files, the corresponding browser spec, and the header actions and obsolete Notifications copy in `components/storefront.tsx`. Website owns the WEB-041 detail props, share eligibility, navigation and dialog hunks. Frontend owns WEB-019 Results.

## Source

The archived Figma audit maps W002, W008 and W009 to WEB-011. The Dec15-D header handoff records the guest behavior and the exact storefront preimage, which matches the current base. Live Figma metadata was unavailable because the tool reached the Starter plan limit.

## Verification

The archive placed popovers over the header in the current Chrome build. The mounted version explicitly selects the native popover anchor and uses the invoking button's position as a fallback. The phone dismissal test clicks the stripe gutter outside the controls.

- Mounted locally: 36 Chrome cases passed, 18 each at 1366 × 900 and 390 × 844, covering Arabic RTL and English LTR. They exercised switching panels, keyboard dismissal and focus, outside clicks, guest-only content, accessibility and viewport placement, and existing Basket, Saved and catalog journeys. Screenshots are under `test-results/web011-delivery-desktop` and `test-results/web011-delivery-phone`.
- Checked in code: production build, standalone TypeScript, 331 Node tests and the final diff scan.
- Pending: independent screen and code review, other browser engines and hosted acceptance.
