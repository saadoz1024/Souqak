# Backend piece 7: file upload, private storage, opening with permission

- Status: active. The table and its database functions work and are tested. The server file, the store and the routes are not written yet
- Owner session: backend builder for piece 7. Reports go to the Backend Vice Head
- Branch: `backend/files`, from `backend/base` at `ee2dca56`
- Running version: none, not released
- Updated: 23 December 2026

## Goal
Upload with a size limit and allowed types checked by content; private storage outside the web root behind a small interface; a private file opens only with permission, through the server; product pictures are public only while the product is published; replace and delete leave a history line; no half file stays behind. Functions WEB-037, VEN-019, VEN-068, SUP-018, and the older SUP-011, FAC-012, ACC-010, ACC-011.

## Files and tables in use
`db/migrations/2026-12-24-files.sql`, `tests/files.mjs`, four names in `lib/membership.ts`. Still to write: `lib/server/files.ts`, `lib/server/file-store.ts`, `app/api/files/...`. Tables `souqak.file_purposes`, `souqak.files`, `souqak.file_leftovers`, `souqak.file_history`.

## The interface for pieces 8, 12, 14 and others (stable)
A file has an owning business, a purpose and a parent (the ID of your record). It can be uploaded before the record exists: then it is a draft that only its uploader sees, for 7 days.

1. Say who may, in your own migration. `step` is `read`, `add` or `change` (replace, reorder, delete). `parent` is null for a draft. Your function alone decides; answer false for `change` once the record is sent.
```sql
CREATE FUNCTION souqak.<piece>_files(owner_id text, parent text, step text) RETURNS boolean ...
UPDATE souqak.file_purposes SET gate = 'souqak.<piece>_files',
  read_permissions = '{...}', write_permissions = '{...}' WHERE name = '<purpose>';
```
2. When your record is saved, in the same transaction. Null means done; `missing`, `too_many` or `full` mean nothing moved, so do not save the record.
```sql
refusal := souqak.attach_files(owner_id, '<purpose>', record_id, file_ids);
```
3. `souqak.files_of(owner_id, purpose, record_id)` returns the list as JSON for your own answer. `souqak.delete_files_of(...)` removes the files with your record.

- These three check no permission. Your function does. The app login cannot call them.
- The owner must be a row in `souqak.stores`. Piece 14: create the store inactive when the application starts.
- Without a gate, members of the owning business who hold one of the names may act.

| Purpose | Types | Each | Files | Starts |
|---|---|---|---|---|
| `product-picture` | JPG PNG, from 600 x 600 | 10 MB | 8 | works, parent is the product ID |
| `application-document` | PDF JPG PNG | 32 MB | no limit, 5 GB together | members with `vendor.document.read` / `.write` |
| `manufacturing-attachment` | PDF JPG PNG | 25 MB | 20 | members with `supplier.attachment.read` / `.write` |
| `message-attachment` | PDF JPG PNG GIF | 10 MB | 10 | closed until piece 8 sets its gate |
| `quote-attachment` | PDF JPG PNG | 10 MB | 10 | closed until piece 6 |
| `store-picture`, `catalogue-picture` | JPG PNG GIF | 3.1 MB | 1 | closed until the store settings and piece 10 |

## Planned addresses (not written yet)
- `POST /api/files/of/{store}/{purpose}/{parent}`: the raw file as body, name and click key in headers. Without `{parent}`: a draft. `GET`: list, limits, history. `PUT { files: [{ id, revision }] }`: the whole order, drafts included; the first picture is the main one.
- `GET /api/files/{id}` opens. `PUT { draft, revision }` replaces. `DELETE` with the revision.

## How the database part works
- `begin_upload` checks and notes the storage key as a leftover; the server stores the whole content; `finish_upload` checks again and makes the file. A row in `souqak.files` therefore always has whole content. If the server dies in between, `next_file_cleaning` hands the key out for deletion after 10 minutes, and `file_cleaned` forgets it once the store has deleted it.
- `open_file` answers `missing` for everything the person may not open. It returns the storage key to the server only.
- Editing the pictures of a published product also needs `vendor.catalog.publish`, as in piece 4.
- A click key (UUID from the browser) makes a double click save one file. Versions make the second editor `stale`.

## Decisions, and options rejected
- Settings in a table, one line per purpose, so no piece overwrites another's.
- Replace takes over the content of a draft, so there is one upload path only.
- No list of files in the store is ever needed, so an online store can take the folder's place.
- No timer: cleaning runs after uploads, replacements and deletions.

## Approvals given
None.

## Next step
1. `lib/server/file-store.ts`: `put(key, content)` whole or nothing, `get(key)` with size and stream, `delete(key)` also when it is gone. `createSimulatedFileStore(folder)`: refuse a folder inside the app, write `<key>.part` with `wx`, sync, rename; delete both names.
2. `lib/server/files.ts`: limits from `souqak.file_limits`; the server check (any of the names, with `permits`, later `shopperPermits`); read the body in memory with a limit on the bytes held at once and on the time; check the content; store; finish; on any failure delete and forget. Take the store from the session, never from a header.
3. Content check: JPEG, PNG and GIF with width and height, at most about 50 megapixels; PDF with header and end mark. An `.ai` file is accepted when it is PDF inside, which is Illustrator's default. Clean control and bidi characters from names. Add the right ending when the name does not fit the content, so that nobody downloads a disguised program.
4. Answers: `nosniff`, a closed content policy, private files `no-store`, public pictures `no-cache` with an ETag, PDF as a download with the Arabic name.
5. Routes that stay 404 until a launcher sets `globalThis.souqakFiles`. Unit tests, and a test that kills a step in the middle and finds nothing left. Break one check on purpose, then restore it.
6. The older document files, which no other piece owns: `document-service.ts` line 16 expects one login per person (`session_user::text = $1`) and a connection per account; use `db.transaction({ personId, businessId }, work, { readOnly: true })` and compare `souqak.shopper_id()`. `document-metadata-read.ts` then needs no pool per account. `document-repository.ts` needs no change.
7. Merge `backend/base` when `2026-12-23-permissions.sql` is there and remove the stand-in in `tests/files.mjs`. Then run the other embedded suites.

## Checked
| Check | Result |
|---|---|
| `tests/files.mjs` on PGlite, all migrations in order | 8 of 8, counting the parent |
| `tests/membership.test.ts` | 16 of 16 |

## Not tested or not certain
- On this branch every other embedded suite fails until the permissions migration arrives, because this migration writes to `souqak.permissions`. Only `tests/files.mjs` has a stand-in.
- Two uploads at the very same moment, and the lock order, need the native PostgreSQL on GitHub.
- No type check, build or other unit test was run for this commit. No server code exists yet.
- Location data inside phone photos is not removed. It would become public with a product picture.

## Waiting on
- Catalogue: an uploaded picture does not show in the shop yet. `lib/catalog.ts` accepts only `/design/<slug>.webp`, and the view `souqak.public_catalog` builds that address. `souqak.product_pictures(slug)` gives the pictures of a published product, main one first.
- Owner, settings with a starting value: 600 x 600 read as the smallest size; V048 says 2 MB and JPG or PNG where V006 and V050 say 3.1 MB and GIF too (3.1 MB used); V008 and V051 promise 5 GB per application; 20 files per manufacturing request, and 10 files of 10 MB per message, are the builder's choice because the screens name no number; drafts live 7 days.
- Vice Head: the line in `db/pilot/migrations.json`, once the piece is complete.

## Limits
PGlite only, through `D:/Souqak-Setup/backend/slot.sh`. No subagents, workflows, browser, pull request, merge or release.
