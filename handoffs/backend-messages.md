# Backend piece 8: messages (send, save, read state)

- Status: built and tested on embedded PostgreSQL. Not released. Paused by the Head on 23 December until a place is free
- Branch: `backend/messages`, with `backend/base` at `7557ae04` merged in
- Reports go to the Backend Vice Head. Rules: `D:/Souqak-Setup/backend/BRIEF.md`

## What works
- A conversation belongs to one subject and exactly two sides: one asks (a person or a business), the other answers (always a business).
- Starting creates the conversation and its first message together. The same key sends once; the same key with other words is a `conflict`.
- Unread numbers, read marks and favourites belong to each person. Reading never goes back.
- Older messages by 50, conversations by 30. New messages by asking for everything after the last number.
- Search in the list (name, title, last message) and in one chat, also with Arabic marks and letter forms.
- "Online" for 45 seconds after the last request, "typing" for 6 seconds.
- Whoever loses the membership or the permission is refused at the next request. A closed business can read but not send.

## Files
`db/migrations/2026-12-24-messages.sql` (schema `messaging`), `lib/server/messages.ts`, `app/api/messages/route.ts`, `app/api/messages/[conversation]/route.ts`, `tests/messages.mjs`, `tests/messages.test.ts`, four names in `lib/membership.ts`: `business.message.read`, `business.message.send`, `shopper.message.read`, `shopper.message.send`.

## Addresses
Add `?business=<store id>` when a member acts for a business. Without it a person acts for themselves. Closed (404) until `app()` in `lib/server/request.ts` answers.

| Address | Does |
|---|---|
| `GET /api/messages` | List. `show` = `all`, `unread` or `favorite`, `find`, `before` = the `next` of the last page. Has the numbers for the tabs |
| `GET /api/messages?kind=product&id=cup` | For a button that opens a chat: the other side, the title, the conversation if there is one, `canSend` |
| `POST /api/messages` | First message: `{ subject: { kind, id }, key, text, files }` |
| `GET /api/messages/<id>` | Newest page, or `before`, `after`, `find`. Also `canSend`, `online`, `typing` |
| `POST /api/messages/<id>` | `{ key, text, files }` |
| `PATCH /api/messages/<id>` | `{ read: 12 }`, `{ favorite: true }`, `{ typing: true }` |
| `GET /api/messages/unread` | The number in the side menu |

- `key` is a UUID that the page makes for each message and keeps when it tries again.
- 201 sent, 200 already sent, 400 with a code for each field, 403 `denied`, 404 `missing`, 409 `closed` or `conflict`, 503 `unavailable` or `uncertain`. After `uncertain` the page looks first; sending the same key again is safe.
- Polling: my suggestion is every 4 seconds in an open chat and every 20 to 30 in the side menu. The menu must ask more often than every 45 seconds, otherwise "online" goes out.

## How another piece adds its subject
One function in its own migration that runs after mine. Nothing here changes. The contract is at the top of my migration, and `messaging.sample_subject` in `tests/messages.mjs` is a working example.
```sql
CREATE FUNCTION messaging.order_subject(ref text, person text, business text) RETURNS messaging.subject ...;
REVOKE ALL ON FUNCTION messaging.order_subject(text, text, text) FROM PUBLIC;
```
It is called with the side that wants to talk, and at every message with the side that asked. So it must answer for the customer and for the store. My test fails when the `REVOKE` is forgotten.

Ready: `product` (by slug), `store` (by store id), `directory` (by public id, for businesses).

## To join
| Piece | What |
|---|---|
| 5 orders, 6 quotes, 12 manufacturing, 18 investment | `order`, `quote`, `manufacturing`, `investment` subjects |
| 7 files | See the next step. A page that opens a message file must name the same business as for messages |
| 9 profile, 19 store settings | Replace `messaging.name_of(person, business)`. Today: name in the directory, else the label on a published product, and no name for a person. Until then the store sees only "customer" |
| 13 notifications | A trigger on `messaging.messages` |
| 17 customers | A blocked customer: `contact` = `closed` in `product_subject` and `store_subject` |
| 19 store link | `store_subject` takes the store id. If pages know only the link, look it up there |

## Next step
First, what was left open on 23 December:
- Run the type check.
- In a copy, break three checks one at a time and see `tests/messages.mjs` fail: `messaging.asks` answers `false` for everybody, the key check in `messaging.write` finds nothing, `is_open` is not asked.
- Make the list and its search fast (see the risks), then measure again.

Then:
1. When `2026-12-23-shared-files.sql` is in `backend/base`: merge. In my migration, turn the `DO` block around `UPDATE souqak.file_purposes` into the plain `UPDATE`. In `tests/messages.mjs`, remove `skipFiles`. Run the tests again.
2. Write `tests/messages-native.mjs` for GitHub, in the way of `tests/app-database-native.mjs`: the same key on two connections at once, 20 messages at once without a gap in the numbers, two starts at once, and a removal against a send.
3. Give the Vice Head the SHA-256 of the migration for `db/pilot/migrations.json`.

## Decisions
- Support cases and disputes stay in piece 14, by order of the Vice Head. There is no `support` subject here.
- A shopper may write first to a product or a store, a business to a listed supplier or factory. A store writes first to a person only about a record they share, such as an order.
- A draft, an unknown record and somebody else's conversation all give the same answer, `missing`.
- An unpublished product keeps its conversations but starts none. A supplier that takes back its listing closes them.
- Messages are never changed or deleted, so they are the history.
- "Attach a link" puts the link in the text. Files are the only attachments.
- A file waits for the virus scan: the message shows its name and state as piece 7 gives them, never the content.

## Checked
| Check | Result |
|---|---|
| `tests/messages.mjs`, this branch | 16 of 17, counting the parent. The files case is skipped until piece 7 is in |
| The same with piece 7's draft | 17 of 17 |
| `tests/messages.test.ts` | 8 of 8 |
| `tests/permissions.mjs` and `tests/membership.test.ts` | 25 of 25 |
| `tests/product-management.mjs` and `tests/app-database.mjs` | 19 of 19 |
| Type check | One error, in the unit test. Fixed, but **not run again** |
| Checks broken on purpose | **Not run.** Stopped when the Head ended the work |

## Not tested, and risks
- **Too slow for a very large inbox:** for a business with 5,000 conversations the list took 3.2 to 3.7 seconds and a search in it 5.9 to 6.9, on a busy PC. The database stops a statement after 5 seconds, so that search would fail. The other functions were not measured. Measure `messaging.list_conversations` and `messaging.inbox` first, before other pieces build on them. The cause is not known yet. `dist/probe/speed.mjs` in this worktree measures it (not in Git).
- The secret scan marks one line in commit `9ab41a42`: an invented message key in `tests/messages.test.ts`, not a credential. That commit was pushed before the result was read. The value is now made at run time.
- Two clicks at the very same moment. The embedded database has one connection, so this needs step 2 on GitHub. The row lock and a unique key are there for it.
- The other embedded suites, the build and a page in a browser were not run for this commit.
- Piece 7's file is still being written. I tested against its unsaved draft of 23 December, about 01:25.
- Nothing limits how many messages a person sends in a minute.
- A new member of a business starts with every old message unread, because memberships have no start date.
- Chat with a driver (W046 to W048) is not possible: a driver has no account.
- No screen in the gallery has a button for a product question, only for the store.
- `readJson` in `lib/server/messages.ts` is a copy of the one in `products.ts`, which does not export it.
