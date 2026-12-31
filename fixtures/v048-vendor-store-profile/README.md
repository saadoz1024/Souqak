# V048 Vendor store profile: synthetic review

Stand-alone preview of the approved Arabic Vendor store details design (1440 x 1243). It is
not part of the application: no route, permission, data or service. Fields are read-only,
selects are disabled, buttons have no handler and destinations are plain text.

## Run

    npm ci
    npx next build fixtures/v048-vendor-store-profile --webpack
    npx next start fixtures/v048-vendor-store-profile --hostname 127.0.0.1 --port 3148
    node fixtures/v048-vendor-store-profile/check.mjs <folder outside Git>

Open `http://127.0.0.1:3148/ar` or `/en`.

## What works

The skip link, the language link and the phone settings menu.

## Before this can be mounted

No application surface reads or writes a store profile: `souqak.stores` has catalogue fields
only. It needs a read and a change permission checked on the server, storage for the address,
link and images, upload checks (type, size), a save action (the design has none) and the
empty, loading, failed, no-access and saved states.

## Differences from the design

- Store name, link and address are invented. The postal code is a zero placeholder.
- No artwork files are used. The header identity is text with a package icon, the store
  mark is fictional, the cover is drawn in CSS and the account picture is a generic icon.
  The design's flag is a globe icon.
- Text uses the project's Alexandria. The design's Arabic face was not identified.
- Icons are Lucide or drawn here, and colours are estimates.
- Unavailable selects are dimmed by the shared control, and a written reason is added
  (repository screen rule).
- English copy and the phone and 1366 layouts are proposals.

## Question about the source wording

The postal code label reads "الرمز اليربيدي" as drawn; "الرمز البريدي" looks intended.
