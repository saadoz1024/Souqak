# Backend piece 13: notifications

- Status: active, at rest until the builder is called back. Part 1 (telling people) is built and pushed. Part 2 (reading and settings) is designed, nothing of it is written
- Owner session: backend builder for piece 13. Reports go to the Backend Vice Head
- Branch: `backend/notifications`, part 1 at `dbfcf274`, with `backend/base` merged in up to `7557ae04`
- Running version: none, not released
- Updated: 23 December 2026

## Goal
Something happens to an order, a quote or an account, and the right people are told once, in Arabic and English. Each person sees their own list behind the bell in all five areas, marks notices as read, opens the subject while they may still see it, and chooses what they receive. Email, SMS and push are simulated.

## Part 1, built
Files: `db/migrations/2026-12-24-notifications.sql`, `tests/notifications.mjs`, two names in `shopperActions` in `lib/membership.ts`.

How another piece tells somebody, from its own database function, after that function has checked the permission:

```sql
PERFORM souqak.notify('shop.order.shipped', order_id, person => shopper_id,
    vals => jsonb_build_object('number', order_number));
PERFORM souqak.notify('vendor.order.new', order_id, business => store_id,
    permission => 'vendor.order.read', vals => jsonb_build_object('number', order_number));
```

- No app role may execute it. The calling function needs `SECURITY DEFINER` and the same owner. A trigger function works in the same way.
- The 84 kinds are the rows of `souqak.notification_kinds`: `<area>.<thing>.<event>`. Kinds of `account` and `shop` take a person. The others take a business and a permission, and reach the active members who hold it. With `person` as well, only that member.
- `step` is needed only when the same kind can happen again to the same subject: a message id or a revision.
- A wrong call raises, so the step of the caller rolls back.
- It returns how many people were newly told. A second run of the same step returns 0.

Tables: `notification_kinds`, `notifications` (one row per person), `notification_settings`, `notification_choices`, `simulated_outbox`. Row security is on and nothing is granted.

## Part 2, the design
Put the new functions into the same migration file. No database has run it, so it may change. Each is `SECURITY DEFINER`, is granted to `sq_shopper`, checks `souqak.shopper_allowed('shopper.notification.read')` or `'.write'` first, and answers jsonb with an `outcome`, like the functions in the products migration.

**Which notices a person sees.** One small function without a grant, used by list, count, mark and open:
- no business: the bell of the shop, so every row of the person without a business
- a business: its rows whose `permission` the person still holds there, and the person's `account.` rows
- The rights are computed once: the names in the person's membership for which `souqak.allowed(business, name)` is true. None at all answers `denied`.
- `souqak.allowed` is true only for the active business. Use `who.member(headers, business)`, which sets it, and `who.person(headers)` without a business. Never `set_config`.

| Function | Takes | Answers |
|---|---|---|
| list | business, topic, state `unread` or `read`, since, `before` (id of the last one shown), size 20, at most 50 | items, next, unread. An item has id, kind, topic, important, title and text in ar and en, at, read. Never the subject id |
| count | business | unread, for the number on the bell |
| mark | business, `ids` (1 to 100) or `through` (the newest id on the screen) with an optional topic | marked, unread. `through` leaves a notice unread that arrived after the screen was loaded. No visible id is `missing` |
| open | id, business | `{ type, id }` of the subject. It changes nothing: the board says that opening does not change the read state (VEN-031, SUP-013, INV-002, FAC-004) |
| settings | nothing | revision, quiet hours, and every kind with area, topic, title, important, fixed, on, email, sms, push |
| change settings | the revision the person saw, quiet hours, choices per kind | the new settings. `stale` with the revision, or errors per field: `locked`, `unknown`, `invalid`. One history line: who, when, what |

**Server**, `lib/server/notifications.ts`: `createNotifications(who, origin, canSee)`.
- `canSee` is a record of subject type to `(person, id) => Promise<boolean>`, one from each piece. Open asks the database first and then this check. An unknown type, somebody else's notice, a withdrawn right and a subject that is gone all answer the same `missing`.
- `shopperPermits(accountId, name)` before each call.
- Use `stop`, `readJson`, `send`, `failed` and `Result` from `lib/server/route.ts` of piece 2. It is on `backend/sign-in` and comes with `backend/base`. Write no copy.

**Routes**: `GET /api/notifications`, `GET /api/notifications/unread`, `POST /api/notifications/read`, `GET` and `POST /api/notifications/settings`, `GET /api/notifications/[id]`. `?business=` chooses the bell. `app()` null answers 404.

**Tests to write**: the good path; another person; another store; a member without the permission; a right that is withdrawn; marking twice; `through` with a later notice; paging with equal times; the settings conflict; a fixed kind refused by the database; the closed routes; the handler in `tests/notifications.test.ts`; one break on purpose.

## Subject types that need a check
`account` (2 and 20), `invitation` and `team` (team), `application` and `support-request` (14), `order`, `purchase`, `return` and `payout` (orders and what follows it), `product` and `offer` (4, 10, 19), `review` (19), `conversation` (8), `quote` (9), `manufacturing` (12), `store` and `report` (investors).

## Decisions of the builder, not of Saad
- Money kinds are always in the bell; the person may switch off their email, SMS and push. Safety kinds are always in the bell and always go by email. Only safety ignores the quiet hours.
- Quiet hours follow the clock of Riyadh. The copy waits until they end. The bell shows the notice at once.
- A notice holds no name of a store, product or person, and no words that somebody typed. The values are an order number, an amount, a count or a percentage.
- The starting email, SMS and push choices follow the grid on V035.
- `notify` in TypeScript was removed: with the right to call it, any route could have told any person anything from the list.

## Must be joined
- `db/pilot/migrations.json` needs `2026-12-24-notifications.sql`. At `dbfcf274` the checksum is `06060543cc6c9b67cdc0b65492e119c029b09e70e5b8f20c259e325320edf9de`. Part 2 changes it.
- Six pieces sort before `2026-12-24-notifications.sql`: account-security, applications, coupons-reviews, listing-review, manufacturing, messages. Their plpgsql functions may call `souqak.notify`, because the name is looked up when they run. A `LANGUAGE sql` function there would fail, and so would a new row in `notification_kinds`. I proposed the name `2026-12-23-shared-notifications.sql` to the Backend Vice Head, as for the files of piece 7. Not answered yet. The content stays the same.
- Piece 20 planned to call it from TypeScript. A trigger on its `auth_private.history` can do it, with the id of the line as `step`.
- `vendor.team.invite` is not in `souqak.permissions` yet, so it cannot choose the receivers.
- A real sender needs the address from the profile piece. Accounts keep only a digest of it.

## For Saad
- V035 draws switches for payments. They are fixed on, by the rule for this piece. Is that right?
- Quiet hours start switched off, from 22:00 to 07:00 when switched on.
- Offers start in the bell only, without email or SMS.
- I001 shows a payment to an investor. There is no such kind, because investment is introductions only.

## Checked at `dbfcf274`
| Check | Result |
|---|---|
| `tests/notifications.mjs`, embedded database, one shared app login | 10 of 10, counting the parent |
| The same with the grant put back on purpose | the new case fails, the others pass |
| The eight other embedded suites that apply every migration | 92 of 92 |
| `tests/permissions.mjs`, all migrations in order as the pilot owner, type check | passed at `277b7be7` (8 of 8, 25 files, clean). WAITING in the queue for `dbfcf274` |
| Pilot list in `tools/test-db.mjs migrations` | fails until the Vice Head adds the file |

Not checked: a real PostgreSQL server, two transactions at the same moment, and how the texts read to an Arabic speaker.

## Approvals given
None. Nobody has approved a grant, a database change on test, or a release.

## Next step
1. `git fetch origin && git merge origin/backend/base`. It was at `88a5486c` and had the kind `staff` in the permission table.
2. Write the functions of part 2 with their cases in `tests/notifications.mjs`. Push.
3. When `lib/server/route.ts` is in the base: the server file, the routes and `tests/notifications.test.ts`. Push.
4. Break one check on purpose, run the checks below, and send the last report, under 200 words.

Checks, through the queue and in the background, because the wait is longer than the tests: `node --test tests/notifications.mjs`, `node --test tests/permissions.mjs`, `node --test tests/*.test.ts`, `node tools/test-db.mjs migrations`, `npx tsc --noEmit`, and the embedded suites that apply every migration (account-store, product-management, inventory, stock-reservation, shopper-basket, basket-price-inventory, checkout-review, web-049-signed-in-selection).

Slow here: `git log --all`, and any search through the whole folder. Use `git grep`.
