# V035 Vendor notifications: synthetic review

Stand-alone preview of the approved Arabic Vendor notifications design (1440 x 1243). It is not part of the
application: no route, permission, data or service. Every control keeps the frame's state and
has no handler. Destinations are plain text.

## Run

From the repository root, as a production build:

    npm ci
    npx next build fixtures/v035-vendor-notifications --webpack
    npx next start fixtures/v035-vendor-notifications --hostname 127.0.0.1 --port 3135
    node fixtures/v035-vendor-notifications/check.mjs <folder outside Git>

Open `http://127.0.0.1:3135/ar` or `/en`.

## The existing mount is a different screen (read-only investigation)

`/vendor/home?tab=notifications` lists activity records (title, date, read or unread, search,
filter, detail drawer). The frame is a notification **preferences** screen. Replacing the tab
with this design would remove the list. Which screen lives where needs an owner decision.

- Demo gate (`lib/demo-policy.ts`): needs `demo.vendor.home.read` and every Vendor list grant,
  including `demo.vendor.notifications.list`. It is all or nothing, checked on the server.
- Database path (`lib/server/dashboard-service.ts`, `dashboard.reader`): scoped, read-only,
  per-tab entitlement. No application route calls it at this base.

Missing before the preferences screen can be real: a read and a change permission for
preferences; storage per user and store for event, channel and quiet-hour settings; defaults;
delivery services for email, SMS and push; a save action (the frame has none) or saving on
each change; and the empty, loading, failed, no-access and saved states.

## Differences from the frame

- Type: the repository's Alexandria. The frame's Arabic face is unidentified and narrower and lighter.
  Sizes and colours are estimates.
- Identity and artwork are synthetic: a generic store name and mark, a generic person, and
  Lucide or locally drawn icons. No repository or design artwork is imported, so the header
  does not match the frame's brand, avatar or flag.
- Unavailable controls are dimmed, with a written reason (repository screen rule).
- The frame has no English, phone or 1366 layout: those are proposals. On phones each channel
  table row becomes a card. Between 900 and 1365 px the cards stack in one column.

- No prototype interaction was recorded or played, so hover, menu and change behavior are
  not evidenced.

## Questions about the source wording and values, copied as drawn

- The customer card's first item reads "طلب جديد" (new order) beside a message icon.
- Quiet hours run from 08:00 AM to 09:00 PM, which mutes the working day.
- "(القنوات )" has a stray space; "SMS." and "الفورية." end with full stops.
- Some events in the cards have no row in the channel table, and the reverse.
