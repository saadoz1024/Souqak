# V050 Vendor store verification, step 1: synthetic review

Stand-alone preview of the Arabic Vendor "store verification" details step (1440 x 1243): store
name, store link, logo and cover boxes, short description and Next. It is not part of the
application: no route, permission, data, upload or service.

This is not V051, the following step (document upload list, Back and Send request).

## Run

    npm ci
    npx next build fixtures/v050-vendor-store-verification --webpack
    npx next start fixtures/v050-vendor-store-verification --hostname 127.0.0.1 --port 3150
    node fixtures/v050-vendor-store-verification/check.mjs <folder outside Git>

Open `http://127.0.0.1:3150/ar` or `/en`. The check needs installed Google Chrome. It also fails
if the page shows or requests any image, or draws anything other than a Lucide icon.

## What is inactive

Fields are read-only. The two upload boxes and Next are focusable, marked unavailable and have no
handler; there is no file input or form. Dropped files are refused so the browser does not open
them. Sidebar destinations are plain text and header controls are disabled. Only the language
link (between `/ar` and `/en`) and the phone settings menu work.

## Differences from the design

- Type: Souqak's Alexandria. The design's Arabic face is unidentified.
- Sizes follow the 1:1 render; colours are estimates. No inspect values or asset export.
- Original-free: logo, language, search, account, notification and cart marks are local CSS
  geometry and Lucide icons (ISC). The logo box reads "Logo"; the account mark is a generic
  person. No image file is imported, served or inlined. The dashed border pattern differs.
- Added: a written "preview only" line and a dimmed Next button (repository screen rule).
- The design has no English, phone or 1366 layout: those are proposals.

## Source wording, copied as drawn

- The sidebar lists "الشحن" (Shipping) twice with the same icon.
- "توثيق متجرك الحصول على الموافقه" is missing a word and uses "ه" for "ة".
- The two size limits are worded differently ("الحد" and "الحد الأقصى").
- "yourplatform.com/yourstore" is a placeholder address.

## Before this could be real

A permission to submit verification, checked on the server; storage per merchant; file type and
size validation and safe storage for the two images; a unique store link rule; error, loading,
failed, no-access and saved states; and approved English and phone designs.
