# Sample API: no invented figures once accounts are stored

- Status: active. Waiting for an independent review, then the Backend vice head's one reading.
- Owner: thread `mcp:launch:965e83a0e8ca8ebcd0e048f547ee76fbfd044553d36704fafec92ab595e70d2c`. Reports to the Backend vice head `mcp:launch:602df76166f1de7a3c40512bf38f329f5196ff4c28766a71d6bed5ba647e349e`.
- Branch: `fix/sample-dashboard-api`, from main after PR 231. A repair, no function ID.
- Updated: 29 December 2026

## Goal
With the accounts' database on (`SOUQAK_DATABASE_URL`), `POST /api/dashboard` gives nobody the invented figures, and `/dashboards` does not call itself sample data. Without it the demo stays as it is.

## Who asked the route
Only `components/dashboards/session.ts`, through `Workspace`, when that draws a sample dashboard. With the database no page draws one any more. All commands of the route, publishing included, work on invented records in memory. None is stored.

## Agreed with the Backend vice head, 29 December
- 404 before the session and the body are looked at. A request from another origin is still refused with 403 first.
- `databaseMode()` in `lib/dashboard-server.ts` is another switch, the local catalogue. With it alone the sample dashboards are still drawn, so it does not close the route. Publishing stays refused there with 403.
- `/api/dashboard/session` is unchanged. It gives no figures, and the staging guide expects 204 from it.
- `/dashboards` reads the setting at every visit. Before, the page was built once.

## Checks
- `tests/dashboard-session.test.ts`: both switches, no session opened, nothing published while closed.
- `tests/supplier-investor-sample-routes-native.mjs`: the built app over HTTP, database on and off.
- `tools/checks/supplier-investor-sample-routes.mjs`: Chrome, by hand, 390 and 1366 px, Arabic and English.
- On main's code the same request, with a demo session and the database setting, got 200 and the invented investor home.

## Known, not changed here
- With the accounts' database but without the local catalogue switch, the storefront still shows the sample catalogue. By reading. The vice head takes it to Head.
- The header of `/dashboards` still reads "Local preview" with a database.
- The previews behind a flag and the language button: deferred by Head.

## Limits
No change to access, rights, SQL, sign-in or switches. Not tried on staging. No release. This handoff grants no authority.

## Next step
Review, the vice head's PASS, then merge on green checks.
