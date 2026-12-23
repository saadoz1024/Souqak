# Backend piece 8: messages (send, save, read state)

- Status: complete on 23 December. Tested on embedded PostgreSQL. Not released, not joined
- Branch: `backend/messages`, with `backend/base` at `a4f82862` merged in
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
`db/migrations/2026-12-24-21-messages.sql` (schema `messaging`), `lib/server/messages.ts`, `app/api/messages/route.ts`, `app/api/messages/[conversation]/route.ts`, `tests/messages.mjs`, `tests/messages.test.ts`, `tests/messages-native.mjs` (GitHub), four names in `lib/membership.ts`: `business.message.read`, `business.message.send`, `shopper.message.read`, `shopper.message.send`.

## Addresses
Add `?business=<store id>` when a member acts for a business. Without it a person acts for themselves. 404 without a database. **With one, every method of both routes answers 503 `messages_closed` unless the server has `SOUQAK_MESSAGES=1`** (`messagesOpen`), before anybody is identified. Not the same as 409 `closed`, one conversation in which nobody can write.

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
- 201 sent, 200 already sent, 400 with a code for each field, 403 `denied`, 404 `missing`, 409 `closed` or `conflict`, 503 `unavailable` or `unconfirmed`. After `unconfirmed` the page looks first; sending the same key again is safe.
- Polling: my suggestion is every 4 seconds in an open chat and every 20 to 30 in the side menu. The menu must ask more often than every 45 seconds, otherwise "online" goes out.

## How another piece adds its subject
One function in its own migration that runs after mine. Nothing here changes. The contract is at the top of my migration, and `messaging.sample_subject` in `tests/messages.mjs` is a working example.
```sql
CREATE FUNCTION messaging.order_subject(ref text, person text, business text) RETURNS messaging.subject ...;
REVOKE ALL ON FUNCTION messaging.order_subject(text, text, text) FROM PUBLIC;
```
It is called with the side that wants to talk, and at every message with the side that asked. So it must answer for the customer and for the store. My test fails when the `REVOKE` is forgotten.

Ready: `product` (by slug), `store` (by store id), `directory` (by public id, for businesses). Shoppers reach only stores in `souqak.open_shops`: any other store answers `missing` to a new question, and its old conversations are closed.

Answers are those of `lib/server/route.ts`: `{ result }` or `{ error }`, 401 `signed_out`, 413 for a body over 64 KB.

Each new message is told to the other side by a trigger (`<kind of store>.message.new`, or `shop.message.new` to a person), saved with the message.

## To join
| Piece | What |
|---|---|
| Vice Head | Pin `2026-12-24-21-messages.sql` in `db/pilot/migrations.json`, SHA-256 (LF) `c3c7747819dd4078a309fe73363779904a436580719ab9044b0155418d878380` |
| 13 notifications | A `conversation` line in `subjectChecks` (`lib/server/notifications.ts`): today opening a message notice answers `missing`. `vendor.message.new` says "a customer", also when a vendor gets an answer from a supplier |
| 6 quotes (in base), 5 orders, 12, 18 | `quote`, `order`, `manufacturing`, `investment` subjects |
| 9 profile, 19 store settings | Replace `messaging.name_of(person, business)`. It is called for many rows in a search: keep it `plpgsql` |
| 17 customers | A blocked customer: `contact` = `closed` in `product_subject` and `store_subject` |
| 19 store link | `store_subject` takes the store id. If pages know only the link, look it up there |
| Frontend | A page that opens a message file names the same business as for messages |

## Next step
Nothing is open in this piece. Run `tests/messages-native.mjs` on GitHub when a pull request exists.

## Decisions
- Support cases and disputes stay in piece 14, by order of the Vice Head. There is no `support` subject here.
- A shopper may write first to a product or a store, a business to a listed supplier or factory. A store writes first to a person only about a record they share, such as an order.
- A draft, an unknown record and somebody else's conversation all give the same answer, `missing`.
- An unpublished product keeps its conversations but starts none. A supplier that takes back its listing closes them.
- Messages are never changed or deleted, so they are the history.
- Unread is counted from counters (`asked`, `read_asked`), never by reading the messages. A function that writes messages must keep them.
- "Attach a link" puts the link in the text. Files are the only attachments.
- A file waits for the virus scan: the message shows its name and state as piece 7 gives them, never the content.

## Checked
| Check | Result |
|---|---|
| `messages`, `permissions`, `membership`, `notifications`, `notices` (database and unit tests) | 79 of 79 |
| `files`, `files-routes`, `product-management`, `app-database`, `quotes`, `route` | 124 of 124 |
| Type check | No errors |
| `tools/test-db.mjs migrations` | 38 apply in order. The pin check fails until the line above is added |
| Broken on purpose, then restored | `asks` answers nobody: 17 fail. Key check finds nothing: 4 fail. `is_open` not asked: 8 fail |
| `messages-native` steps, dry run on the embedded database | 5 of 5 (one connection, so no real overlap) |

## Speed
One store with 5,000 conversations of 20 messages, one chat of 20,000. Embedded database, busy PC (`dist/probe/speed.mjs`, not in Git).

| Call | Before | After |
|---|---|---|
| List | 1.7 to 2.8 s | 31 to 53 ms |
| Search with a hit | 3.6 to 8.5 s | 24 to 39 ms |
| Search with no hit | not measured | 0.26 to 0.31 s |
| Unread badge | 5.5 to 6.6 s | 8 to 9 ms |
| Open the long chat | 0.55 to 0.70 s | 4 to 6 ms |
| Search in the long chat | 0.72 to 0.90 s | 0.13 to 0.17 s |

## Not tested, and risks
- Two messages at the very same moment: only `messages-native.mjs` can show it, and it has not run on a real PostgreSQL.
- The build and a page in a browser were not run. The other embedded suites were not run.
- A search with no hit asks the name of every other side. Real names for persons (piece 9) will make it slower.
- Nothing limits how many messages a person sends in a minute, and each one tells every member who may read.
- A new member of a business starts with every old message unread, because memberships have no start date.
- Chat with a driver (W046 to W048) is not possible: a driver has no account.
- No screen in the gallery has a button for a product question, only for the store.
