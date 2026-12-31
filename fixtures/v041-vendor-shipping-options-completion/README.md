# V041 vendor shipping company connected (synthetic review)

Arabic review screen at 1440 x 1263, with a proposed English version. Local
review only. Nothing in the application links to or imports this folder.

From the repository root, after `npm ci`:

```sh
npx next build fixtures/v041-vendor-shipping-options-completion --webpack
npx next start fixtures/v041-vendor-shipping-options-completion --hostname 127.0.0.1 --port 3141
```

Open <http://127.0.0.1:3141/ar> or <http://127.0.0.1:3141/en>. With that server
running, `node fixtures/v041-vendor-shipping-options-completion/check.mjs <folder outside Git>`
checks layout, keyboard use, axe and unavailable actions, and saves captures.

## What works

The skip link, the language link and the phone settings menu.

## What is unavailable

Both completion buttons, search, account buttons and every sidebar and
breadcrumb destination. Nothing is connected, stored or sent. The company name
"Qafilo" is invented, and the account number and test time are sample values. There is
no permission check because there is no action or data; a mounted version needs
one on the server.

## Differences from the approved design

- The shipping company and marketplace names are invented.
- The logo, language control, search, bell, cart and profile picture are Lucide
  icons. No brand or design artwork is imported.
- The hand-and-gem and truck artwork are icon stand-ins.
- Text uses the project's Alexandria. The design's Arabic face was not identified.
- Icons are Lucide stand-ins and colours are estimates.
- English copy, the phone and 1366 layouts and the review note are local
  proposals.
- Loading, empty, failed, no-access and other connection states were not built.
