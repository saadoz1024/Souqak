# V051 store verification, file step (synthetic review)

Arabic review screen at 1440 x 1243, with a proposed English version. It is the
second step of store verification: a file drop area, two sample PDF rows, Back
and Send request. The first step (store name, link, images, description) is a
separate screen (V050). Local review only. Nothing in the application links to
or imports this folder.

From the repository root, after `npm ci`:

```sh
npx next dev fixtures/v051-vendor-verification-documents --webpack --hostname 127.0.0.1 --port 3157
```

For the production build that was checked, use `npx next build` with the same
folder and `--webpack`, then `npx next start` with the same host and port.

Open <http://127.0.0.1:3157/ar> or <http://127.0.0.1:3157/en>. With that server
running, `node fixtures/v051-vendor-verification-documents/check.mjs <folder outside Git>`
checks layout, keyboard use, axe, unavailable actions and refused drops, and
saves captures.

## What works

The skip link, the review language link and the phone settings menu.

## What is unavailable

The drop area, delete, download, Back, Send request, search, account buttons and
every sidebar destination. There is no file input, and a dragged file is refused
so the browser does not open it. Nothing is read, uploaded, verified, stored or
sent. The file rows, sizes and 90% progress are fixed samples. There is no
permission check because there is no action or data; a mounted version needs one
on the server.

## Differences from the approved design

- Arabic wording is verbatim, including two sidebar items both named "الشحن" and
  the lead "توثيق متجرك الحصول على الموافقه". Both look like design slips and
  need the owner's decision before mounting.
- The design names no document types, so none are listed.
- The design says unlimited files up to 5 GB, while its rows show 32 KB and
  32 MB. These are sample words, not upload rules.
- The progress bar is drawn at the design's length, slightly under its "90%".
- Text uses the project's Alexandria. The design's Arabic face was not identified.
- No brand or design artwork is used. The header name is a synthetic sample
  store, its mark is CSS geometry, and every icon (avatar, language, search,
  notifications, cart, sidebar, PDF) is a Lucide stand-in. Colours are
  estimates.
- Unavailable actions are slightly dimmed and a review note was added.
- English copy, the phone and 1366 layouts are local proposals. No authored
  English or phone design was available, and no prototype behaviour was checked.
- Hover, dragging, empty, loading, failed, no-access and saved states were not
  built.

## Behaviour references

Structure only. No code or assets were copied; each 21st.dev page lists MIT.

- <https://21st.dev/@emiralbayrak038/components/file-upload-dropzone>
- <https://21st.dev/@infiniterraetincelle/components/file-drop>
- <https://21st.dev/@ephraimduncan/components/file-upload-01>
