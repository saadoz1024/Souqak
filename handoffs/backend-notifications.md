# Backend piece 13: notifications

- Status: complete. Parts 1 and 2 are in `backend/base` (`926972b5`). The support test, the notice triggers and the speed work are pushed and waiting to be joined
- Owner session: backend builder for piece 13. Reports go to the Backend Vice Head
- Branch: `backend/notifications`, with `backend/base` merged in up to `926972b5`
- Running version: none, not released
- Updated: 23 December 2026

## Goal
The right people are told once, in Arabic and English. Each person sees their own list behind the bell, marks notices as read, opens the subject while they may still see it, and chooses what they receive. Email, SMS and push are simulated.

## Built
Files: `db/migrations/2026-12-24-04-shared-notifications.sql`, `lib/server/notifications.ts`, `app/api/notifications/**`, `tests/notifications.mjs`, `tests/notifications.test.ts`.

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

## Who is told
`db/migrations/2026-12-24-23-notices.sql` holds triggers on the tables of the other pieces. No file of theirs changed. Proven in `tests/notices.mjs`.

| Step | Kinds |
|---|---|
| Order paid, payment failed | `shop.order.placed`, `vendor.order.new`, `shop.payment.failed` |
| A payment came after its order had ended (simulated) | `shop.payment.late` to the buyer |
| A store's part accepted, shipped, completed, cancelled | `shop.order.*` to the buyer, `vendor.order.*` to members with `vendor.order.read` |
| Application sent, more asked, approved, refused | `account.application.*` |
| Support answered or closed | `account.support.replied` to the customer, or to whoever opened a store's case while still a member |
| Team invited, changed, removed, joined | `account.team.*`; `vendor.team.joined` to members with `vendor.setup.read` |

No function moves an order part yet. The test updates the part, as `2026-12-24-16-orders.sql` says to.

A store's support notice also shows in the bell of the shop, where it opens as `missing`. From the bell of the business it opens.

## Missing, not built
- **Product approved or refused:** no kind. It needs `vendor.product.approved` and `.refused` (and the supplier's), and someone to write the texts.
- **Disputes:** no kind, and the support texts speak of a support request. It needs kinds for an answer and a decision, for both sides, and a `subjectChecks` entry.
- **Money:** `shop.payment.received` is not sent (it would double "order received"). No money reaches a store, so no `vendor.payment.*`, payout or refund notice.
- **Low stock (S001, S009):** no product has a limit yet (piece 4). Then:
  `PERFORM souqak.notify('vendor.stock.low', product_id, business => store_id, permission => 'vendor.catalog.read', vals => jsonb_build_object('count', left), step => <what makes this crossing new>);` A supplier: `supplier.stock.low`, `supplier.catalog.read`.
- **Staff:** no kind and no bell at all. Staff are not told of: a sent application, a product waiting for approval, a new support case or dispute, a new message on a case, a case assigned to them.
- **Not built by their pieces:** returns, quotes, purchases, messages, manufacturing, reviews, offers, investors, payouts. Their kinds wait, and their subjects open as `missing`, as do team, invitation and supplier orders.
- A new sign-in, a changed password, address or phone (`account.*` of pieces 2 and 20) have kinds and no trigger. This round did not name them.

## Speed
20,000 notices for one person, embedded database, in the bell of the shop and of a business:

| Call | Before | Now |
|---|---|---|
| First page | 115 to 1,000 ms | under 40 ms; once 320 ms before the database had statistics |
| Topic with no match | up to 670 ms | under 35 ms |
| Unread count, mark one | under 15 ms | under 20 ms |
| Mark all 20,000 | 920 to 2,000 ms | 200 to 600 ms, the shared PC varies |

The texts are written for the page only; the person is looked up once per statement; `notifications` keeps half of each page free and no index names `read_at`, so marking rewrites no index (the table is about twice the size). Faster marking of everything would need another way of keeping read state.

## Must be joined
- `db/pilot/migrations.json`: `2026-12-24-04-shared-notifications.sql` changed, and `2026-12-24-23-notices.sql` is new. LF checksums: `23f3cbbd0481c0e594c0b67fe83603fae89438b4277204b40727679e42e2a68d` and `6a8249981705871a35cc09c12dd76fa7be9665c9593ad7c33e75258973f93040`.
- A real sender needs the address from the profile piece. Accounts keep only a digest of it.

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

## Checked
| Check | Result |
|---|---|
| At `125fda2d`: 25 database suites and `tests/*.test.ts` | none fails, 1 skipped by its own suite |
| After the speed change: notifications, notices, permissions, orders, applications, support | 79 of 79 |
| The support test with the schema name removed on purpose | fails |

Not checked: a real PostgreSQL server, two transactions at the same moment, a build of the app, the Arabic texts with a reader.

## Approvals given
None. Nobody has approved a grant, a database change on test, or a release.

## Next step
None for the builder, unless the Vice Head or a review sends something back.
