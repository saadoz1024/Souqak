# Protected website shopper access

Local implementation on `t3/protected-auth-registration-flows`. Integration base is `1a11270ec2af793edeeade8c70d4a0e1f1aeaedc` and the source is `829f5e2d86ff5fb17c8a8eeb6370faed9c399c57`. This branch owns the three routes under `app/(shop)/demo/`, their dedicated components and artwork, and `tests/local-shopper-access.spec.ts`. It uses the existing shop layout, logo, fonts and server-side `localReviewRequest` guard. Database tables involved are none.

| Route | Server opt-in | Local journey |
| --- | --- | --- |
| `/demo/registration` | `SOUQAK_LOCAL_REGISTRATION_DEMO=1` | W016–W020 cover email, customer selection, details, delivery and interests. Required fields and email use native validation. Date selection clears an invalid day when the month or year changes. Confirm requires exactly three interests. Skip and valid confirmation show inline demo feedback. |
| `/demo/sign-in?lang=en` | `SOUQAK_LOCAL_SIGN_IN_DEMO=1` | W011–W012 cover sample credentials, password visibility and a fixed invalid-attempt response. The recovery link appears when its route is opted in. |
| `/demo/recovery?lang=en` | `SOUQAK_LOCAL_RECOVERY_DEMO=1` | W013–W015 cover a fixed sample code, resend feedback, matching sample selections, restart and return to the opted-in sign-in demo. |

Arabic is the default without a language preference. Each screen has a language switch. Registration and sign-in can also read the existing storefront language cookie. All form state stays in React memory. Seller and investor choices, external sign-in, remember-me and registration links on the sign-in demo are disabled. W021 belongs to WEB-003. The branch needs no shared storefront changes or new permissions. A storefront header entry would be a separate integration in `components/storefront.tsx`.

## Run locally

Build with `npm run build`. In a clean PowerShell session, start the production listener with the exact loopback origin and the desired opt-ins.

```powershell
$env:SOUQAK_DASHBOARD_ORIGIN = 'http://127.0.0.1:41971'
$env:SOUQAK_LOCAL_REGISTRATION_DEMO = '1'
$env:SOUQAK_LOCAL_SIGN_IN_DEMO = '1'
$env:SOUQAK_LOCAL_RECOVERY_DEMO = '1'
npm start -- --port 41971
```

Use the same origin and flags in the Playwright shell, then run `npm run test:browser -- tests/local-shopper-access.spec.ts --project=desktop`. For phone, use a fresh production listener with its matching origin and run with `--project=phone`. The tests keep phone and desktop captures under the ignored Playwright output directory. To verify default denial, start a fresh listener with the three opt-ins unset and the origin matching its port. Each demo route should return HTTP 404.

## Verification

- **Tested live** against the local production build in Chrome at 1366 × 900 and 390 × 844. Three checks passed per viewport. Covered RTL entry, the English journeys, invalid inputs, Back, reload, local link navigation and no browser errors, writes or client persistence. Requests with a mismatched origin or a Forwarded header received HTTP 404 on every demo route. A fresh process returned 404 for all routes with all flags unset. A sign-in-only process granted access only to sign-in. A process with the Render marker set denied all three routes even with the opt-ins enabled.
- **Tested in code** with `npm run build`, `npm run typecheck`, `npm test` (325 passed) and `git diff --cached --check`.
- **Scan clean.** Reviewed staged text for credentials and customer data. Matches were synthetic `example.invalid` addresses and an all-zero phone value. Checked the 31 source WebP assets for unexpected metadata chunks.
- **Open review.** The original Figma render comparison remains unavailable under the source handoff’s screenshot quota. The full bilingual manual checklist, accessibility audit and hosted runtime are pending. Production account creation, sending, real challenge verification, external providers and live data are outside this local implementation.
