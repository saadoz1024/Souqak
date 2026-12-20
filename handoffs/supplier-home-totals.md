# SUP-009 Supplier Home totals

The Supplier Dashboard Officer owns the amount formatter, its focused regression, and the Supplier Home browser checks on branch `fix/sup-009-total-precision` from `444cdb9`. Integrations owns the reader, migration, and persistent binding.

Scope is exact optional integer-halalas display in the existing Supplier Home markup and locales. Review goes through Frontend and Head.

## Patch

- `components/dashboards/supplier-home-amount.ts` and `supplier-home.tsx` pass the exact SAR decimal string from `halalasToSar` to the existing locale and fraction rules. Both rows and the drawer display the full maximum, including the final halala. Currency suffixes, amount markup, and count formatting follow the existing display.
- `tests/supplier-home-amount.test.ts` reproduces the loss of the second fractional digit with the old floating-point conversion.
- `tests/supplier-home.spec.ts` injects synthetic amounts only into the authorized Supplier Home response. It covers maximum, ordinary, zero, and omitted totals through Orders and Overview rows and drawers. It also checks the omitted order's quantity, drawer language switching, reading order, horizontal fit, Escape focus, order-status navigation, and a fractional product amount.

## Verification

- Local Chrome ran against the production build. All 16 Supplier Home and quote preview checks passed across Arabic and English at 1366 × 900 and 390 × 844. Maximum rows and drawers were captured under the ignored `test-results/desktop` and `test-results/phone` folders. The maximum wraps in some views and remains readable in the existing layout. The quote preview used its local synthetic switch.
- TypeScript, 332 Node checks, four track-board tests, the production build, and both loopback production smoke checks passed. The focused regression failed with the previous conversion as expected.
- Manual review in the dedicated browser profile, independent review, and hosted verification are pending. The persistent order reader and its gate are outside this patch.
