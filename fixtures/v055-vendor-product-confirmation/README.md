# V055 Vendor product delete confirmation: synthetic review

Stand-alone preview of the Arabic Vendor "delete this product?" confirmation over the Products
list (1440 x 1204). It is not part of the application: no route, permission, data or service.

It is one dialog state. The product details drawer, publish success and attribute creation pop-ups
are separate screens and are not built here.

## Run

    npm ci
    npx next dev fixtures/v055-vendor-product-confirmation --webpack --hostname 127.0.0.1 --port 3155
    node fixtures/v055-vendor-product-confirmation/check.mjs <folder outside Git>

Open `http://127.0.0.1:3155/ar` or `/en`. The check needs installed Google Chrome.

## What works

The dialog opens on load with focus on "No, keep this". That button and Escape only close it; focus
then goes to the first row's menu button, which opens it again. Tab stays inside the dialog. The
language link switches between `/ar` and `/en` once the dialog is closed.

Delete is focusable, marked unavailable, has no handler and shows why. Every other control is
disabled and sidebar destinations are plain text. There is no form, request or stored state.
All products, numbers and codes are made up; product pictures are a generic icon.

## Differences from the design

- Type: Souqak's Alexandria. The design's Arabic face is unidentified.
- Sizes follow a 1:1 render; colours and the backdrop blur are estimates.
- Delete is dimmed and a "preview only" line is added, so the card is 444 px tall, not 416.
- A second preview line sits in the page heading.
- No original art. The logo is the brand name as text, the language link is a plain locale name
  with a generic globe, and the trash, sidebar, header and product glyphs are Lucide icons. The
  design's logo, flag, avatar, cart and bell badges, product pictures and trash drawing are not
  reproduced. `check.mjs` fails if any picture element, image request or CSS image appears.
- The page behind is approximate: it is blurred in the design, so its wording and columns are a
  proposal. It was not compared with the unblurred Products screen.
- The design has no English, phone or 1366 layout: those are proposals. Below 1101 px rows become
  cards; below 900 px the sidebar is hidden and there is no replacement menu.

## Source wording, copied as drawn

Only the dialog's title, message and two buttons follow the source; the language label and brand
text are generic.

- "حزف" (title and button) should read "حذف". Recommended correction, awaiting approval.
- The message says the item can be added again later. Whether deletion can be undone is not
  decided, so that promise needs confirmation before this is real.
- The dialog does not name the product being deleted.

## Prototype

No prototype behaviour was played. Closing, reopening, initial focus and the ignored backdrop
click are proposals.

## Before this could be real

A delete permission checked on the server and in the database, limited to the merchant's own
products; the product name in the dialog; a decision on undo; and loading, failed, no-access and
saved states with approved English and phone designs.
