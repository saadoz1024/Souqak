# Backend piece 13: notifications

- Status: complete. Part 1 (telling people) is joined into `backend/base`. Part 2 (reading and settings) is built, pushed and waiting to be joined
- Owner session: backend builder for piece 13. Reports go to the Backend Vice Head
- Branch: `backend/notifications`, part 2 at `e838cc6d`, with `backend/base` merged in up to `63a598e9`
- Running version: none, not released
- Updated: 23 December 2026

## Goal
The right people are told once, in Arabic and English. Each person sees their own list behind the bell, marks notices as read, opens the subject while they may still see it, and chooses what they receive. Email, SMS and push are simulated.

## Built
Files: `db/migrations/2026-12-23-shared-notifications.sql`, `lib/server/notifications.ts`, `app/api/notifications/**`, `tests/notifications.mjs`, `tests/notifications.test.ts`.

### Telling (for other pieces)
From your own database function (`SECURITY DEFINER`, same owner), after it has checked the permission:

```sql
PERFORM souqak.notify('shop.order.shipped', order_id, person => shopper_id,
    vals => jsonb_build_object('number', order_number));
PERFORM souqak.notify('vendor.order.new', order_id, business => store_id,
    permission => 'vendor.order.read', vals => jsonb_build_object('number', order_number));
```

The kinds are the 84 rows of `souqak.notification_kinds`. `step` is needed only when the same kind can happen again to the same subject.

### Routes
| Route | What |
|---|---|
| `GET /api/notifications` | list: `topic`, `state` (`unread`, `read`), `since`, `before`, `size` (20, at most 50) |
| `GET /api/notifications/unread` | the number on the bell |
| `POST /api/notifications/read` | `{ ids }`, or `{ through, topic? }` |
| `GET`, `POST /api/notifications/settings` | POST: `revision`, `quiet`, `quietFrom`, `quietTo`, `choices: { "<kind>": { on, email, sms, push } }` |
| `GET /api/notifications/[id]` | `{ type, id }` of the subject. It does not mark as read |

`?business=<id>` chooses the bell of a business. It shows the notices whose permission the person still holds there, and their own `account.` notices. Without it: the bell of the shop.

### Opening a subject
| Type | Checked by |
|---|---|
| account | own account |
| application | `readApplication`, the newest application only |
| order | `readOrder`, or `readStoreOrder` for a vendor |
| product | `readProduct`, only in a business bell |
| support-request | `service_private.read_case` |
| return, purchase, payout, conversation, quote, manufacturing, review, offer, invitation, team, store, report | answer `missing`: not built |

A piece that becomes ready adds one line to `subjectChecks` in `lib/server/notifications.ts`. No notice has a file as its subject, so piece 7 has no check.

## Must be joined
- `db/pilot/migrations.json`: the checksum of `2026-12-23-shared-notifications.sql` changed. At `e838cc6d` it is `0df1cfe991558d41ebdc4d5a0c4184176808e785b6ebbce8d4a02c3d0f787304`.
- Nothing in the base calls `souqak.notify` yet. Orders, applications, listing review and support each have to add their calls, or no notice appears.
- Low stock (S001, S009), for piece 4, which owns the limit of each product:
  `PERFORM souqak.notify('vendor.stock.low', product_id, business => store_id, permission => 'vendor.catalog.read', vals => jsonb_build_object('count', left), step => <what makes this crossing new>);`
  A supplier: `supplier.stock.low` with `supplier.catalog.read`.
- Supplier orders have no check yet, so a `supplier.order.new` notice opens as `missing`.
- `vendor.team.invite` can choose receivers now that it is in `souqak.permissions`. The team piece has to call `notify`.
- Piece 20 planned to call it from TypeScript. That is not possible: a trigger on its `auth_private.history` can do it.
- A real sender needs the address from the profile piece. Accounts keep only a digest of it.
- There are no notices for Souqak staff. No kind and no bell for them.

## For Saad
- W009, who may send offers to shoppers: nothing sends offers. Who may?
- V035 draws switches for payments. They are fixed on. Is that right?
- Quiet hours start switched off, from 22:00 to 07:00 when switched on.
- Offers start in the bell only, without email or SMS.
- V035, V043: real email and SMS stay simulated.
- I001 shows a payment to an investor. There is no such kind, because investment is introductions only.

## Decisions of the builder, not of Saad
- Money kinds are always in the bell; email, SMS and push can be switched off. Safety kinds are always in the bell and by email. Only safety ignores quiet hours, which follow Riyadh time.
- A notice holds no name and no typed words, only an order number, amount, count or percentage.
- No route and no TypeScript can tell anybody anything: only a database function can.

## Checked at `e838cc6d`
| Check | Result |
|---|---|
| `tests/notifications.mjs`, embedded database | 15 of 15, counting the parent |
| The same with the permission filter of the bell removed on purpose | the business case fails |
| `tests/*.test.ts` | 526 of 527 pass, none fails |
| permissions, account-store, product-management, files, files-routes, orders, applications | 158 of 158 |
| addresses, listing-review, shared-connection, sign-in, account-routes, supplier-products, inventory, stock-reservation | 85 of 85 |
| app-database, shopper-basket, basket-price-inventory, checkout-review, web-049, team-grant-change | 37 pass, 1 skipped by the suite itself |
| Type check | clean |
| `tools/test-db.mjs migrations` | fails on the old pin, until the Vice Head pins the file |

Not checked: a real PostgreSQL server, two transactions at the same moment, speed with many notices, a build of the app, and how the texts read to an Arabic speaker.

## Approvals given
None. Nobody has approved a grant, a database change on test, or a release.

## Next step
None for the builder, unless the Vice Head or a review sends something back.
