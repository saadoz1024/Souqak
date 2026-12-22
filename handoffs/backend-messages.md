# Backend piece 8: messages (send, save, read state)

Branch `backend/messages`. Status 23 December 2026: reading and design finished, **no code written yet**. Reports go to the Backend Vice Head.

## The job
`lib/server/messages.ts`, its routes under `app/api/messages`, one migration `db/migrations/2026-12-24-messages.sql`, tests. It must do:
- a conversation belongs to a subject (product question, order, quote, manufacturing request, support case) and to the two sides that may read it;
- members of a business see it with the right permission; a person who loses access stops seeing it at once;
- send once even after a double click; unread counts per person; mark as read;
- older messages page by page; a short preview for the list; new messages by simple polling, no new service;
- attachments by file id: keep the id, take the check as a parameter (piece 7 builds files).

## Next steps
1. `git fetch origin && git merge origin/backend/base`. Look for `2026-12-23-permissions.sql` (piece 4, draft on `backend/permission-list`). If it is not there yet, create a stand-in in the test setup only.
2. Write the migration, then `tests/messages.mjs`. Then the server file, the routes and `tests/messages.test.ts`.
3. Run the checks through the shared queue, each command under 100 seconds. Split slow checks into independent parts and run them side by side, but run all of them.
4. Break one check on purpose, see the test fail, put it back.
5. Scan for secrets, commit, push. First report when tables and the main path work, last report when complete.

Work alone: the brief forbids subagents and workflows. `npm ci` is done in this worktree.

## What the screens need
| Screen | What a person sees | Subject |
|---|---|---|
| V036, S008, I006 | The chat: search, tabs All / Unread / Favourites with counts, unread badge, last message, "You have 4 unread messages", name, "Online now", "Typing ...", time, search in this chat, attach file / picture / link / other, send | any |
| W033, W035 | Chat with the manager, chat with the store | `store` |
| W046, W047, W048 | Contact the manager, chat with store | `order` |
| V013, V014 | Message customer. A store writes first only about an order | `order` |
| V031, V032, S015 | Message supplier, message the factory | `directory`, `quote`, `manufacturing` |
| F003 | Message trader | `manufacturing` |
| V034, I001, I005 | Message investor, message the store or its owner | `investment` |
| W051 and page footers | Help and support | `support` |

A product question is in the job, but I found no button for it in the gallery.

## Design
**Permissions**, in the migration and in `lib/membership.ts`: `business.message.read`, `business.message.send` (business), `shopper.message.read`, `shopper.message.send` (shopper).

**Who is asking.** The person is `souqak.request_user()`, the business is the setting `souqak.merchant_id`. No business means the person writes for themselves. No callable function takes a person or a business.

**Sides.** One side asks (a person or a business), the other answers (always a business). Souqak's support team is a business too: a row in `souqak.stores` with its staff as members. A boolean `by_asker` marks the side.

**Subjects.** One SQL function per kind: `messaging.<kind>_subject(ref text, person text, business text) RETURNS messaging.subject`, a composite of `asker_person, asker_business, answerer, contact, title_ar, title_en`. A small dispatcher finds it by name. No function or no row means "missing". So another piece adds one function and replaces nothing. The check is live at every send.
- `contact` is `open` (start and continue), `reply` (only an existing conversation continues) or `closed`.
- `product`: the slug, because shoppers never see product ids. Published is open, unpublished is reply, inactive store is closed.
- `store`: the store id, for shoppers. Open while the store has a published product.
- `directory`: the public id in `directory.profiles`, for businesses. Open only while active and listed, so withdrawn consent stops contact.

**Tables** in a new schema `messaging`, row security on, no table grants, functions only:
- `conversations`: subject kind and id, titles as they were at the start, the sides, `last_number`, `activity` (from a sequence, orders the list and marks its pages). Unique per subject and sides with `NULLS NOT DISTINCT`.
- `messages`: key `(conversation_id, number)`, side, sender, request key, body up to 4000 characters, time. Unique `(conversation_id, sender, request_key)`.
- `attachments`: position 1 to 10, a file id or a link, exactly one. Index on the file id.
- `readers`: per conversation, side and person: `read_number`, `favorite`, `typing_at`.
- `presence`: person, business or null, `seen_at`.

**Numbers have no gap.** 1, 2, 3 are given while the conversation row is locked. A page that polls "after 57" can therefore never miss a message. A plain sequence could, because a lower number may commit later.

**Functions** for `sq_member` and `sq_shopper`, each answering one jsonb with `outcome`: `start_conversation`, `send_message`, `list_conversations`, `read_conversation`, `mark_conversation` (read up to a number, favourite, typing), `count_unread`. Rules:
- A send locks the membership row, so a removal and a send have a definite order. The store must be active.
- Inside the lock, first look for the same key: same words return the saved message, other words are a `conflict`. Then check `closed`, then save.
- Start creates the conversation and its first message together, and only when contact is `open`. It checks itself that the person asking is on one of the sides.
- Unread counts only the other side's messages after `read_number`. A mark never goes back.
- "Not yours" and "does not exist" give the same answer, `missing`.
- Online: used the messages in the last 45 seconds, written at most every 15. Typing: 6 seconds.

**Server.** `createMessages(resolve, origin, mayAttach?)` in the pattern of `products.ts`. The actor has `merchantId: string | null`.
- The page names the business it shows in `?business=`. The handler refuses when the session works for another one, so a switch in another tab cannot send from the wrong side.
- `GET /api/messages` lists, `POST` starts. `/api/messages/<uuid>`: `GET` reads (`before`, `after` or `find`), `POST` does `send`, `read`, `favorite`, `typing`. `/api/messages/unread` is the badge.
- Field names follow `lib/conversations-contract.ts`: `subject`, `counterparty`, `favorite`, `direction`. A message has one text, as written. Titles and names have Arabic and English.
- Without `mayAttach` a file is refused. Links are http or https without a user name.
- The other side's account id, store id and contact details never leave the server.

## Checked in the embedded database
PGlite 0.3.14 is PostgreSQL 17.5. `UNIQUE NULLS NOT DISTINCT` works with `ON CONFLICT ... DO UPDATE ... WHERE`. This expression folds Arabic marks and letter shapes, like the catalogue search:
```sql
btrim(regexp_replace(translate(regexp_replace(lower(normalize(value, NFKD)),
  '[\u0300-\u036f\u0610-\u061a\u0640\u064b-\u065f\u0670\u06d6-\u06ed]', '', 'g'), 'ٱىة', 'ايه'), '\s+', ' ', 'g'))
```

## Tests to write
Good path for person to business and business to business; another shopper and another store refused; a member without the permission refused by the server and by the database; access removed between two polls; the same key twice, and with other words; unread per person and per side; marks never go back; paging before and after; closed and reply-only subjects; a failed step leaves no empty conversation; files refused without a check; no direct table access. PGlite has one connection, so two clicks at the same instant need a `-native` file that only GitHub's machine can run.

## To join later
| Piece | What |
|---|---|
| 5, 6, 12, 14, 18 | One subject function each: `order`, `quote`, `manufacturing`, `support`, `investment` |
| 7 files | `mayAttach` on the server. `messaging.file_shared_by(file)` tells piece 7 who shared a file with the person asking. Open it only if the file's owner is among them |
| 9, 19 | Display names in `messaging.name_of`. Today: directory name, else the store label, and none for a person |
| 13 notifications | A trigger on `messaging.messages` |
| 17 customers | A blocked customer makes `product` and `store` subjects `closed` |
| Launcher | The session resolver and `globalThis.souqakMessages`. Routes answer 404 until then |

## Known limits
- Chat with the driver (W046 to W048) is not covered: a driver has no account.
- No limit on how many messages a person sends per minute.
- A new member of a business starts with all old messages unread, because memberships have no start date.
