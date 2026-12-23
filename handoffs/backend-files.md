# Backend piece 7: file upload, private storage, opening with permission

- Status: active, called back on 23 December 2026. The tables and the server part are proved on the embedded database: see "Checked"
- Owner session: backend builder for piece 7. Reports go to the Backend Vice Head, who calls it back
- Branch: `backend/files`, `backend/base` joined at `e8e8509b`, and piece 4 at `03da7680`
- Running version: none, not released
- Updated: 23 December 2026

## Goal
Upload with a size limit and allowed types checked by content; private storage outside the web root behind a small interface; a private file opens only with permission, through the server; product pictures are public only while the product is published; replace and delete leave a history line; no half file stays behind. Functions WEB-037, VEN-019, VEN-068, SUP-018, and the older SUP-011, FAC-012, ACC-010, ACC-011.

## Files and tables in use
`db/migrations/2026-12-24-12-shared-files.sql`, five names in `lib/membership.ts`, `lib/server/files.ts`, `file-store.ts`, `file-content.ts` and `simulated-file-store.ts` there, `app/api/files/...`, `tests/files.mjs`, `tests/files-routes.mjs`, `tests/files.test.ts`, `tests/file-samples.ts`. Tables `souqak.file_purposes`, `souqak.files`, `souqak.file_leftovers`, `souqak.file_history`.

## The interface for the other pieces
A file belongs to one store or to one person, as its purpose says. Every function takes the store first: null for a personal purpose, because the person is always `souqak.request_user()`. A file starts as a draft that only its uploader sees, for 7 days, or directly at a record.

1. Say who may, in your own migration. Your function alone decides. `parent` is the ID of your record: look it up, and answer false when it does not belong to `store_id`. `store_id` is null for a personal purpose.
   - `read`: may this person see the files of the record?
   - `add`: may they add one? With `parent` null: may they prepare a draft at all?
   - `change` (replace, reorder, delete): false once the record is sent.
   - `public`: asked only for purposes with `public = true`, for guests too. True only while everyone may see the record.
   - Any other step: false.
   - For `add` and `change` read your record `FOR SHARE` (so the function is `VOLATILE`), never for `read` and `public`. Every function of yours that sends or deletes the record locks its row `FOR UPDATE` before it touches the files. Otherwise a file can still change after sending.
```sql
CREATE FUNCTION souqak.<piece>_files(store_id text, parent text, step text) RETURNS boolean ...
UPDATE souqak.file_purposes SET gate = 'souqak.<piece>_files',
  read_permissions = '{...}', write_permissions = '{...}' WHERE name = '<purpose>';
```
2. When your record is saved, in the same transaction. Null means done; `missing`, `refused`, `too_many` or `full` mean nothing moved, so do not save the record.
```sql
refusal := souqak.attach_files(store_id, '<purpose>', record_id, file_ids);
```
3. `souqak.files_of(store_id, purpose, record_id)` returns the list as JSON. `souqak.delete_files_of(...)` removes the files with your record.
4. Approval of an application: `souqak.hand_over_files(ids, store_id, purpose, parent)` turns files at a person's record into files of the store. Save the person's active membership FIRST: files of anyone who is not an active member of that store are `missing`, so a wrong ID never opens a stranger's file. Suggested parents: `documents` for `store-document`, `logo` and `cover` for `store-picture`.
5. Another kind of upload box is one INSERT into `souqak.file_purposes` in your own migration.

These four check no permission; your function does. No app role can call them.

| Purpose | Owner | Types | Each | Files | Starts |
|---|---|---|---|---|---|
| `product-picture` | store | JPG PNG, from 600 x 600 | 10 MB | 8 | works, parent is the product ID |
| `store-document` | store | PDF JPG PNG | 32 MB | 5 GB together | drafts and the one record `documents`: members with `business.document.read` / `.write` |
| `manufacturing-attachment` | store | PDF JPG PNG | 25 MB | 20, 5 GB per store | drafts work, the requests need the gate of their piece: members with `supplier.attachment.read` / `.write` |
| `quote-attachment` | store | PDF JPG PNG | 10 MB | 10 | closed until piece 6 |
| `store-picture` | store | JPG PNG GIF | 3.1 MB | 1 | closed until piece 19b, public through its gate |
| `application-document` | person | PDF JPG PNG | 32 MB | 5 GB together, 5 GB per person | drafts work, the rest needs the gate of piece 14 |
| `application-picture` | person | JPG PNG GIF | 3.1 MB | 2, 50 MB per person | the same |
| `message-attachment` | person | PDF JPG PNG GIF | 10 MB | 10, 1 GB per person | closed until piece 8 |
| `catalogue-picture` | person | JPG PNG GIF | 3.1 MB | 1 | closed until piece 10. Souqak's staff have no store |

## The virus scan
- Each file has `scan`: `waiting`, `clean` or `refused`. A new or replaced content starts as `waiting`. `open_file` gives the content key only when it is `clean`; before that a reader gets the name, size and state. Guests see nothing. A waiting file can be attached, a refused one cannot. A refusal is final.
- Only `souqak.set_scan_result(content_key, result)` changes it, and `souqak.next_file_scans(most)` says what to scan. No role of the app may call them. They need a role of their own, `sq_scanner`, never a member of `sq_app` nor the other way round, with exactly the grants written at the top of the migration. It is not created yet, because no scanner is chosen: a required new role would break every other suite.
- The result belongs to the content key, so a replacement during a scan waits for its own scan.

## How the database part works
- `begin_upload` checks and notes the storage key as a leftover; the server stores the whole content; `finish_upload` checks again and makes the file. A row in `souqak.files` therefore always has whole content. If the server dies in between, `next_file_cleaning` hands the key out for deletion after 10 minutes, and `file_cleaned` forgets it once the storage has deleted it.
- `open_file` answers `missing` for everything the person may not read, otherwise `ok`, `waiting` or `refused`, with the names for the server check.
- Editing the pictures of a published product also needs the right to publish, as in piece 4. A supplier uses `supplier.catalog.*`, a vendor `vendor.catalog.*`; the kind of the store decides which counts.
- While Souqak approves products, any change of the pictures (add, replace, reorder, remove) makes a published product wait again, and gives a waiting one a new revision, so a decision about the old pictures is `stale`. Screens must read the product again after a change of its pictures. Changing the pictures of a waiting product needs the right to publish.
- A click key (UUID from the browser) makes a double click save one file. Versions make the second editor `stale`.
- The history shows people only to members of the owning store. Others who may read see their own lines.

## The server part
The addresses, headers and answers for Frontend are at the top of `lib/server/files.ts`. Beside the usual codes:

| Answer | Meaning |
|---|---|
| 503 `closed` | no storage and no scanner is chosen. The list says it before, with `open: false` |
| 503 `busy`, `Retry-After` | too much is being uploaded at once, by this person (10 files or 128 MB under way, on all servers together) or by everybody on this server. Send files one after the other |
| 503 `unconfirmed` | saved or not, nobody knows. Send it again with the same `x-upload-key`: that never makes a second file |
| 400 `invalid`, `fields.file` | `required`, `too_large`, `incomplete`, `wrong_type`, `broken`, `too_many_pixels`, `too_small` |
| 409 `waiting`, `refused` | with `file` beside it: name, size and state, never the content |
| 409 | `stale` (with `revision`), `too_many`, `full`, `key_used`, `expired` |

- `fileServices()` in `file-store.ts` returns null in code, so no setting opens the upload. The simulated storage and scanner are in a file of their own, and a unit test fails when anything in `app`, `components` or `lib` imports it.
- A public picture is answered before the check of the host, because the request of `next/image` inside the server has no headers at all (`fetchInternalImage` in Next.js 16.5.1).
- When the storage fails, the key stays noted and the content goes with a later cleaning: a slow storage may still take it after it said no.
- An upload is held in memory: 64 MB per person and 256 MB in all, 5 minutes for the body.
- Joined with `lib/server/route.ts` and `App` from `lib/server/request.ts`. It opens by itself when `app()` answers.

## Next step
1. Join together with piece 4 (`backend/product-editing`): `product_files` and `product_pictures` use its `souqak.open_shops` and `souqak.catalog_allowed`. Pictures are public only for a store that sells to the public. Without this, a published supplier product would show its pictures to everyone.
2. The build has not run.
3. Pictures for traders: a trader from another store who may see a supplier's product does not see its pictures. Open on purpose. Piece 6 decides which products a trader may see, and the rule follows that.
4. Break rules of the server part on purpose in copies and see the tests fail.
5. `node tools/test-db.mjs migrations` once `db/pilot/migrations.json` has the new checksum.
6. In the running app, when signing in is joined: a 12 MB upload must arrive whole. Next.js 16.5 cuts a body at 10 MB when `proxy.ts` runs for the address; its matcher is only `/demo/help-center`.
7. The older document files, which no other piece owns: `document-service.ts` line 16 expects one login per person (`session_user::text = $1`) and a connection per account; use `db.transaction({ personId, businessId }, work, { readOnly: true })` and compare `souqak.shopper_id()`. `document-metadata-read.ts` then needs no pool per account. `document-repository.ts` needs no change.

## Uploaded pictures in the shop, to join with piece 10
| Where | Today | Change |
|---|---|---|
| View `souqak.public_catalog`, column `image` | `'/design/' \|\| slug \|\| '.webp'` | `CREATE OR REPLACE VIEW` with the same columns and `security_barrier`. The address `'/api/files/' \|\| f.id` of the first row of `souqak.files` with this `merchant_id`, `product-picture`, `parent_id = p.id` and `scan = 'clean'`, by `position, id`; without one, the old address. The view runs as its owner, so no grant is needed |
| `lib/catalog.ts`, `isProduct` | accepts only `/design/<slug>.webp` | also `/api/files/f-<uuid>`. `search-field.tsx`, `use-results.ts`, `local-catalog.tsx` and `publicCatalog` all use it |
| `tests/catalog-upgrade.mjs` line 114 | compares the text of the view | the new text |
| Product page, W022 and W027 | one picture | `souqak.product_pictures(slug)` as a guest: ID, width and height, main picture first |

A new product without a picture has no `/design` file either, so it needs a placeholder picture. Pictures are sent in their original size, up to 10 MB. Piece 10 should show small copies, for example with `next/image` and `images.localPatterns`. `next/image` keeps its small copies for a while, so a picture could stay visible after its product is unpublished: check `images.minimumCacheTTL` when joining.

## Decisions, and options rejected
- Settings in a table, one line per purpose, so no piece overwrites another's.
- The gate gets no person ID for a personal purpose, so it cannot trust one by mistake.
- Replace takes over the content of a draft, so there is one upload path only.
- No list of files in the storage is ever needed, so an online storage can take the folder's place.
- No timer: cleaning runs after uploads, replacements and deletions.

## Approvals given
None.

## Checked
All on PGlite, at `674f28d5`. Later commits here change only this handoff.

| Check | Result |
|---|---|
| `tests/files.mjs` | 28 of 28 |
| `tests/listing-review.mjs`, of piece 4 | 11 of 11 |
| `tests/files-routes.mjs`: handler, real transactions, PGlite, simulated storage | 14 of 14 |
| `tests/files.test.ts`, the server part with fakes | 11 of 11 |
| Type check | no errors |
| Each correction taken out of a scratch copy | the test of that correction fails |
| Build | NOT RUN |

## Not tested or not certain
- Two steps at the very same moment, and the lock order, need the native PostgreSQL on GitHub. F1 is tested with a gate, and F8 with a trigger, that does what the other tab would do.
- The Vice Head's joining checks passed with commit `509e4538`. With the later rule on supplier pictures the other embedded suites and `tools/test-db.mjs migrations` have not run.
- Nothing was opened in the running app.
- Two uploads to one product at the same moment take turns through a lock on the product. That needs two connections to test.
- OPEN, before Souqak's approval is switched on: its staff cannot open the pictures of a waiting product, because only members of the store may read them. Somebody must decide and build that right.
- Location data inside phone photos is not removed. It would become public with a product picture.
- A refused content stays stored, closed, until its file is deleted or replaced.
- Four people with slow connections can fill the 256 MB for uploads for 5 minutes. Others then get `busy`.

## Waiting on
- Owner, settings with a starting value: 600 x 600 read as the smallest size; V048 says 2 MB and JPG or PNG where V006 and V050 say 3.1 MB and GIF too (3.1 MB used); V008 and V051 promise 5 GB per application; 20 files per manufacturing request, 10 files of 10 MB per message, 1 GB of message files, 5 GB of manufacturing files per store, 10 uploads or 128 MB under way per person, and 50 MB of application pictures per person are the builder's choice, because the screens name no number; drafts live 7 days.
- Owner: the storage and the virus scanner. Uploads stay closed until both are chosen.
- Vice Head: the new checksum in `db/pilot/migrations.json` (the corrections changed the migration), and the role `sq_scanner` when a scanner is chosen.

## Limits
PGlite only, through `D:/Souqak-Setup/backend/slot.sh`, one combined run instead of many small ones: the queue is long. No subagents, workflows, browser, pull request, merge or release.
