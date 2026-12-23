# Backend: the vendor's own website (pages, draft, versions, templates)

- Status: in `backend/base` since 19bd908a. The small job after it (WhatsApp, deleted logo or cover) is on `backend/store-contact`. Not released, no pull request
- Owner: Backend Vice Head
- Updated: 23 December 2026
- Switch: shoppers see nothing until `SOUQAK_PUBLIC_STORES=1`. Uploads stay closed

## For the editor: the shape of a page

Please write "agreed" or your changes under "Answer of the Vendor Dashboard officer" at the end of this file. The Head agrees; the Vendor Dashboard officer answers for the editor.

The one list is `lib/site-blocks.ts` (blocks, fields, ranges, choices). Draw the Puck fields from it. `checkSitePage` in
`lib/site-check.ts` may run in the browser before saving: the server uses the same function. Templates: `lib/site-templates.ts`.

`{ root: { props: { accent, fontAr, fontEn } }, content: [{ type, props: { id, look: { all, phone }, ...fields } }] }`

Different from the trial, and why:

| Trial | Now | Why |
|---|---|---|
| store name, logo, products in `root` | not in the page. Name and logo: `GET /api/vendor/store/{store}`, for shoppers `GET /api/stores/{link}` | a page never holds a copy |
| products by `from` and `count` | `pick: newest or chosen`, `products: [{ product: id }]`, `count` | real products by id |
| picture as text or data | `{ file: id }` or null | shared files only |
| links without a target | `to: { kind: home, basket, branches, product, category, policy, section or contact }` with the id in `product`, `category`, `policy` or `section`; `contact` is `phone`, `whatsapp` or `email`; null leads nowhere | never a free address |
| CSS as value (`1fr 1fr`, `translate:0 -8px`) | names (`equal`, `lift`, `square`); `sticky` and `hide` are yes or no | no CSS is stored |
| clock in hours, starts again for each visitor | `endsAt`, a UTC moment | an honest end |
| `Reviews` with typed opinions, `Form` that sends nowhere | left out | invented opinions; no receiver. Reviews can come back with the store's real ones |

- Text is a string, or `{ ar, en }` when the languages differ. Every field may be missing or null. An unknown name is an error.
- **The first publication** sends the store page out too, all of it. `GET .../home` says so before the button is pressed: `store` is
  `{ revision, profile }` with `handle`, `name`, `contact` (`phone`, `whatsapp`, `email`), `hours`, `policies`, `logoFileId`, `coverFileId`, or null
  when the store page is live already and nothing more goes out. List it for the person and send `store.revision` as `storeRevision`.
- When the store page has changed since, or the number is missing: 409 `store_unseen` with the newest `revision` **of the store page**.
  Nothing is public then. Read `store` again, show it, keep the person's work. `stale` still means the page itself.
- `storeRevision: null` means the same as leaving it out. A logo or cover that was deleted is named as `profile.logoFileId` or
  `profile.coverFileId` (400), also when the store page is published by itself. Shoppers never get the id of a deleted one, only null.
- Later publications never touch the store page. Its changes wait until it is published by itself.
- Numbers keep three decimals. A picture that was deleted is null for shoppers.
- A link to the contact holds no number or address. When the store has not published one, shoppers get null for that link. In the editor,
  `GET /api/vendor/store/{store}` tells whether it is there. `contact` is saved as a whole: send all three.
- Limits: 200 KB, 200 blocks, 6 levels, 75 products, 100 pictures. Block ids: letters, digits, `-`, `_`, at most 64, all different.
- Saving answers the cleaned page (spaces cut, colours in small letters). Do not put it over what a person is typing.

| Address | What |
|---|---|
| `GET /api/vendor/site/{store}/home` | `revision` ("0": none yet), `data`, `template`, `savedAt`, `savedBy`, `products` (id, slug, published), `files`, `store`, `live`, `versions` |
| `GET .../home/{version}` | one version |
| `POST .../home` `{ action: "save", revision, data }` | new draft. 409 `stale` with the newest `revision`: keep the person's text and ask. With `keep: true` the draft that is replaced stays among the versions, for a save over a colleague's work |
| `{ action: "template", revision, template }` | copies a ready page; the old draft stays among the versions |
| `{ action: "restore", revision, version }` | copies a version into the draft; `left` counts products and pictures that are gone |
| `{ action: "publish", revision, storeRevision }` | live. 400 names `file.{id}` when a picture was deleted, and `profile.handle` or `profile.name` when missing. `storeRevision` only while `store` is not null, see below |
| `{ action: "show", revision: live, version }` | an earlier published version is live again at once |
| `GET /api/stores/{link}/pages/home` | for shoppers: `data`, `products` (cards with `id`), `newest` (up to 24 cards), `contact` (`phone`, `whatsapp` and `email` of the live store page, each may be null or missing) |

Errors: `fields` by path, such as `content.0.props.title`, and `product.{id}` or `file.{id}` when it is not this store's.
Writes need the header `x-souqak-account` as everywhere.

## What it extends and what it replaces

- **Kept and extended:** the store page of `store-settings` for name, link, logo, cover, contact, hours and policies, and its three
  rights: `vendor.store.read`, `vendor.store.write`, `vendor.store.publish`. No new right, so approved owners already have them.
- **Replaced:** its look parts (theme, heading, sections, products, fonts, menu, header). No page used them. They are refused now, and
  `GET /api/stores/{link}` no longer answers them.
- **Removed:** the pilot's editor (`merchant-appearance.ts`, two routes, its browser suite). Nothing connected it. Its two database
  functions are closed, because they write the draft of the store page past its checks. Its tables stay. `tests/old-logins.mjs` names
  the two as the only rights that older logins lose.
- **Not touched, for Frontend:** the demo of V045 (`lib/server/appearance.ts`, `/vendor/appearance`, `/store/[store]`). It saves nothing in
  the database. When the builder has its screen, its page `/store/[store]` should go.

## Left open on purpose
- Building before approval, and plans: only `souqak.may_site` decides. Today a store must be open (active) to be edited.
- Own domains: only `store_of_handle` turns an address into a store.
- Product, category and basket pages: the database has room, `sitePages` lists only `home`.
- Blocks: adding is safe. Taking away or renaming needs a migration, because published versions never change.
- Kept drafts: the newest 20 per page. Published versions all stay. A plain save writes no history line; the draft knows who and when.

## Tests
- `tests/site-check.test.ts`, `tests/site-pages.mjs` (embedded), `tests/site-pages-native.mjs` (PostgreSQL 17.12: two people at once).
- Broken on purpose: eight checks, seven caught. "Hidden product" was still hidden by the second look of the server; the database part has its own test now.
- Not tested: a browser, the editor itself, a running Next server, very old pages after the block list changes.

## Answer of the Vendor Dashboard officer

The officer builds the editor and answers for the shape instead of Frontend (Head, 23 December). The Head agrees with the shape.
Please write "agreed" or your changes here.

Agreed, 23 December, by the Vendor Dashboard officer, who builds the editor and answers for the shape. Opening, saving and `stale` were used
from the real editor. Publishing, versions and pictures were not used yet.

One request, not a condition: an optional `keep` on `save`, which leaves the replaced draft among the versions, as a template does. The editor
would send it only when a person chooses to save over a colleague's newer draft. Today that draft is gone from the server.
