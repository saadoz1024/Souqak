# V049 Vendor plans and payment: synthetic review

Stand-alone preview of the approved Arabic Vendor plans and payment design (1440 x 2011),
under store settings. It is not part of the application: no route, permission, data or
service. Billing, payments, plan changes, account actions, withdrawal settings and links to
other sections are all unavailable.

## Run

    npm ci
    npx next build fixtures/v049-vendor-plan-settings --webpack
    npx next start fixtures/v049-vendor-plan-settings --hostname 127.0.0.1 --port 3149
    node fixtures/v049-vendor-plan-settings/check.mjs <folder outside Git>

Open `http://127.0.0.1:3149/ar` or `/en`.

## What works

The skip link, the language link and the phone settings menu.

## Before this can be mounted

It needs a read permission and separate permissions for plan changes, payout accounts and
withdrawals, all checked on the server, plus a billing and payment service (payments are
deferred), and the empty, loading, failed, no-access and saved states.

## Differences from the design

- Banks, wallet, card, numbers, dates, amounts and references are invented. Plan names,
  features and prices are the design's wording, not approved pricing.
- No original artwork: the brand is plain text, and the header, language, card, bank and
  wallet marks are generic Lucide icons. The only packaged asset is the Alexandria font.
- One money format with a written unit replaces the riyal sign and the design's split
  figures.
- Text uses the project's Alexandria. The design's Arabic face was not identified.
- Unavailable controls are marked, with a written reason (repository screen rule).
- Colours are estimates. Muted and faded text is darker for contrast.
- English copy and the phone and 1366 layouts are proposals.

## Questions about the source

- The banner says the store is on the Enterprise plan, but the Basic card says it is the
  current plan. Both are kept as drawn.
- "المحدد أعلام", "الأدني", "أخر" and "الان" are kept as drawn.
