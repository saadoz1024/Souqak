# Backend piece 7: file upload, private storage, opening with permission

- Status: active. The tables and database functions are finished and tested, with personal files and the virus scan state. The server file, the simulated storage and the routes are not written yet
- Owner session: backend builder for piece 7. Reports go to the Backend Vice Head
- Branch: `backend/files`, `backend/base` joined at `7557ae04`
- Running version: none, not released
- Updated: 23 December 2026

## Goal
Upload with a size limit and allowed types checked by content; private storage outside the web root behind a small interface; a private file opens only with permission, through the server; product pictures are public only while the product is published; replace and delete leave a history line; no half file stays behind. Functions WEB-037, VEN-019, VEN-068, SUP-018, and the older SUP-011, FAC-012, ACC-010, ACC-011.

## Files and tables in use
`db/migrations/2026-12-23-shared-files.sql`, `tests/files.mjs`, five names in `lib/membership.ts`. Still to write: `lib/server/files.ts`, `lib/server/file-store.ts`, `app/api/files/...`, `tests/files.test.ts`. Tables `souqak.file_purposes`, `souqak.files`, `souqak.file_leftovers`, `souqak.file_history`.

## The interface for the other pieces
A file belongs to one store or to one person, as its purpose says. Every function takes the store first: null for a personal purpose, because the person is always `souqak.request_user()`. A file starts as a draft that only its uploader sees, for 7 days, or directly at a record.

1. Say who may, in your own migration. `step` is `read`, `add` or `change` (replace, reorder, delete). `parent` is the ID of your record, null for a draft (may this person prepare one at all?). `store_id` is null for a personal purpose, so look your record up. Your function alone decides; answer false for `change` once the record is sent.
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
4. Approval of an application: `souqak.hand_over_files(ids, store_id, purpose, parent)` turns files at a person's record into files of the store. Save the person's membership FIRST: files of anyone who is not a member of that store are `missing`, so a wrong ID never opens a stranger's file. Suggested parents: `documents` for `store-document`, `logo` and `cover` for `store-picture`.
5. Another kind of upload box is one INSERT into `souqak.file_purposes` in your own migration.

These four check no permission; your function does. No app role can call them.

| Purpose | Owner | Types | Each | Files | Starts |
|---|---|---|---|---|---|
| `product-picture` | store | JPG PNG, from 600 x 600 | 10 MB | 8 | works, parent is the product ID |
| `store-document` | store | PDF JPG PNG | 32 MB | 5 GB together | members with `business.document.read` / `.write` |
| `manufacturing-attachment` | store | PDF JPG PNG | 25 MB | 20 | members with `supplier.attachment.read` / `.write` |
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
- Editing the pictures of a published product also needs `vendor.catalog.publish`, as in piece 4.
- A click key (UUID from the browser) makes a double click save one file. Versions make the second editor `stale`.
- The history shows people only to members of the owning store. Others who may read see their own lines.

## Next step: the server part
Not started. The Head's rules: no real storage and no real scanner is chosen, so the upload route on a server answers `closed`; nothing in the settings can switch the simulated ones on. Invented files exist only in the embedded test database and in a test's own temporary folder, which the test removes.

1. `lib/server/file-store.ts`: `FileStore` = `put(key, content)` whole or nothing, `get(key)` with size and stream or null, `delete(key)` also when it is gone. `VirusScanner` = `scan(content)` gives `clean` or `refused`. `fileServices()` returns null until both are chosen. `createSimulatedFileStore(folder)` refuses a folder outside the system's temporary folder, writes `<key>.part` with `wx`, syncs, renames, and deletes both names. `createSimulatedVirusScanner()` finds no real virus; it refuses content with an invented marker (not the EICAR text, which could alarm the PC's own protection). `scanWaitingFiles(query, services)` for the scanner's own login.
2. `lib/server/files.ts`: `createFiles({ who, guest, origin }, services)`; the route calls `app()` and `fileServices()`. `?as={store}` names the store the person acts for: `who.member(headers, as)`, without it `who.person(headers)`. In `/of/{store}/` it defaults to that store. Server check: any one of the purpose's names, with `permits`, `shopperPermits`, or for a staff name `who.staff(headers)` (use `staffPermits` when it is in the base). For replace and delete take the write names from `souqak.file_limits(purpose)`.
3. Addresses:
   - `/api/files/of/{store}/{purpose}/{parent}` and, for a personal purpose, `/api/files/mine/{purpose}/{parent}`. Without `{parent}`: drafts. `POST`: the raw file as body, headers `x-file-name` (percent-encoded), `x-upload-key` (UUID) and the length. `GET`: list, limits, history, and whether uploads are open or closed. `PUT { files: [{ id, revision }] }`: the whole order, drafts included; the first picture is the main one.
   - `GET /api/files/{id}` opens, first as a guest, then as the person. `PUT { draft, revision }` replaces. `DELETE ?revision=`.
4. Upload: closed check, person, input, permission, `begin_upload`, read in memory (limit on the bytes held at once in all and per person, and on the time), check the content, store, `finish_upload`. On any failure delete the content and call `file_cleaned`. After an unknown commit (`isCommitUnknown`) delete nothing and answer `unknown`: cleaning settles it.
5. Content check: JPEG (walk the segments to the size), PNG, GIF, at most 50 megapixels; PDF with header and end mark. Phone photos often carry extra data after the end, so do not refuse that. An `.ai` file is accepted when it is PDF inside. Clean control and bidi characters from names. Add the right ending when the name does not fit the content.
6. Answers: `nosniff`, a closed content policy, private files `no-store`, public pictures `no-cache` with an ETag, PDF as a download with the Arabic name. `waiting` and `refused`: 409 with name, size and state.
7. Tests: `tests/files.test.ts` with fakes, and one run through the handler, PGlite and the simulated storage in a temporary folder, with a step killed in the middle and nothing left. Break one check on purpose.
8. In the running app: a 12 MB upload must arrive whole. Next.js 16.5 cuts a body at 10 MB when `proxy.ts` runs for the address; its matcher is only `/demo/help-center`.
9. The older document files, which no other piece owns: `document-service.ts` line 16 expects one login per person (`session_user::text = $1`) and a connection per account; use `db.transaction({ personId, businessId }, work, { readOnly: true })` and compare `souqak.shopper_id()`. `document-metadata-read.ts` then needs no pool per account. `document-repository.ts` needs no change.

## Uploaded pictures in the shop, to join with piece 10
| Where | Today | Change |
|---|---|---|
| View `souqak.public_catalog`, column `image` | `'/design/' \|\| slug \|\| '.webp'` | `CREATE OR REPLACE VIEW` with the same columns and `security_barrier`. The address `'/api/files/' \|\| f.id` of the first row of `souqak.files` with this `merchant_id`, `product-picture`, `parent_id = p.id` and `scan = 'clean'`, by `position, id`; without one, the old address. The view runs as its owner, so no grant is needed |
| `lib/catalog.ts`, `isProduct` | accepts only `/design/<slug>.webp` | also `/api/files/f-<uuid>`. `search-field.tsx`, `use-results.ts`, `local-catalog.tsx` and `publicCatalog` all use it |
| `tests/catalog-upgrade.mjs` line 114 | compares the text of the view | the new text |
| Product page, W022 and W027 | one picture | `souqak.product_pictures(slug)` as a guest: ID, width and height, main picture first |

A new product without a picture has no `/design` file either, so it needs a placeholder picture. Pictures are sent in their original size, up to 10 MB. Piece 10 should show small copies, for example with `next/image` and `images.localPatterns`.

## Decisions, and options rejected
- Settings in a table, one line per purpose, so no piece overwrites another's.
- The gate gets no person ID for a personal purpose, so it cannot trust one by mistake.
- Replace takes over the content of a draft, so there is one upload path only.
- No list of files in the storage is ever needed, so an online storage can take the folder's place.
- No timer: cleaning runs after uploads, replacements and deletions.

## Approvals given
None.

## Checked
| Check | Result |
|---|---|
| `tests/files.mjs` on PGlite, all migrations in order | 15 of 15, counting the parent |
| 13 rules broken on purpose in copies | all 13 noticed |
| `permissions`, `product-management`, `persistent-catalog-db` | 20 of 20 |
| `tests/membership.test.ts`, `tests/products.test.ts` | 22 of 22 |

## Not tested or not certain
- The other embedded suites have not run with this migration, nor has `tools/test-db.mjs migrations`, which fails until the line in `db/pilot/migrations.json` exists.
- Two uploads at the very same moment, and the lock order, need the native PostgreSQL on GitHub.
- No type check or build was run. No server code exists yet.
- Location data inside phone photos is not removed. It would become public with a product picture.
- A refused content stays stored, closed, until its file is deleted or replaced.

## Waiting on
- Owner, settings with a starting value: 600 x 600 read as the smallest size; V048 says 2 MB and JPG or PNG where V006 and V050 say 3.1 MB and GIF too (3.1 MB used); V008 and V051 promise 5 GB per application; 20 files per manufacturing request, 10 files of 10 MB per message, 1 GB of message files and 50 MB of application pictures per person are the builder's choice, because the screens name no number; drafts live 7 days.
- Owner: the storage and the virus scanner. Uploads stay closed until both are chosen.
- Vice Head: the line in `db/pilot/migrations.json`, and the role `sq_scanner` when a scanner is chosen.

## Limits
PGlite only, through `D:/Souqak-Setup/backend/slot.sh`, one combined run instead of many small ones: the queue is long. No subagents, workflows, browser, pull request, merge or release.
