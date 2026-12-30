# V058 Product Images fixture

A private, read-only copy of the reviewed Product Images appearance, in Arabic (`ar.html`) and
English (`en.html`). All data is made up. It is not part of the application or its build.

## Open

Run `npm ci` at the repository root once, so the Alexandria and Inter font packages exist, then open
either page straight from disk. Without the packages the pages fall back to system fonts.

## Check

```
node fixtures/v058-product-images/verify.mjs <private-capture-folder>
```

Needs installed Google Chrome. Keep captures out of Git.

## Behavior

All 11 buttons are disabled and the notice on the page says why. The only script cancels file drag
and drop without reading files.

## Fidelity gaps

The native frame, original fonts and artwork, and live prototype behavior remain unverified.
The fixture uses adapted English and phone layouts, and generic illustrations and icons.
