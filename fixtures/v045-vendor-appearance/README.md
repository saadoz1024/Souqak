# V045 vendor Appearance overview (synthetic review)

Arabic review screen at 1440 x 900, with a proposed English version. Local
review only. Nothing in the application links to or imports this folder.

From the repository root, after `npm ci`:

```sh
npx next dev fixtures/v045-vendor-appearance --webpack --hostname 127.0.0.1 --port 3145
```

Open <http://127.0.0.1:3145/ar> or <http://127.0.0.1:3145/en>. With that server
running, `node fixtures/v045-vendor-appearance/check.mjs <folder outside Git>`
checks layout, keyboard use, ARIA, axe and unavailable actions, and saves
captures. Pass an origin as a second argument to use another port.

A production build and replay of the same checks:

```sh
npx next build fixtures/v045-vendor-appearance --webpack
npx next start fixtures/v045-vendor-appearance --hostname 127.0.0.1 --port 3145
```

## What works

The skip link, the language link and the phone settings menu.

## What is unavailable

Accent colour, custom colour, font, font size, search, account buttons and every
sidebar destination. There is no Save, publish or generation action, no live
theme effect, and nothing is stored or sent. Values are sample display values.
A visible note gives the reason, and each unavailable control points to it.
Sidebar destinations are announced as unavailable links.
There is no permission check because there is no action or data.

## The existing `/vendor/appearance` route is a different screen

It edits storefront layout: theme, heading, section order and products. This
design sets the dashboard's accent colour, font and font size, so neither the
screen nor its data matches.

The route exists only when `SOUQAK_LOCAL_APPEARANCE=1`, a trusted origin is
configured and neither gated-origin nor database mode is active. It reads from
an in-memory store scoped to the dashboard session, and needs a `read` grant on
a store owned by that session.

## Before this screen could be mounted

- An owner decision on where dashboard preferences live, and whether they are
  per person or per store.
- Its own read and change permissions checked on the server, with validated
  storage. The storefront appearance grants do not cover it.
- All five states, approved English and phone layouts, and a route and menu
  entry.

## Differences from the approved design

- Unavailable controls are dimmed and a read-only note is added.
- Text uses the project's Alexandria. The design's Arabic face was not
  identified, so glyph shapes and widths differ.
- No design artwork is used. The wordmark is text, the avatar is a generic
  person icon, and the other icons, including the language globe, are Lucide
  stand-ins. Some greys and borders are estimates.
- The design marks the chosen swatch only with a ring in the custom color,
  which is below 3:1 on white. The ring is kept and a check on a white disc is
  added inside the chosen swatch, so the choice does not depend on color.
- In forced-colors mode the color samples keep their own colors. Their border,
  ring and check use system colors, and other controls follow the system.
- English copy, the phone and 1366 layouts, and focus styles are local
  proposals. The design has no prototype links or other states.
- Loading, empty, failed, no-access and saved states were not built.
