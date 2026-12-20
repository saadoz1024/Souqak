# Merchant store

- Status: active
- Branch: `ci/merchant-store-pr-checks`
- Updated: 2026-12-20

## Goal

Deliver one editable merchant store on the protected preview. Start by checking every pull request to `main`.

## Files and tables in use

The first change adds `.github/workflows/pr-checks.yml`. It uses the lockfile and the existing typecheck, unit, tracker, and build commands with Node 24.10.0 as documented in `docs/TEST-PREVIEW.md`. The workflow commit is `a8a71ebad2b512d39c8360ff0a7e9cd3687e00af`. No database changes are in this pull request.

On that commit, Windows with Node 24.10.0 passed `npm ci --include=dev`, typecheck, 307 unit tests, four tracker tests, and the production build. The GitHub runner and independent review are pending.

## Next step

Independently review the CI pull request and check the GitHub run. Then wire one server-side invite acceptance slice using `lib/server/team-repository.ts` and `team_private.state`. Bind the repository to the target store on the server and resolve the recipient through `SessionResolver`. The existing engine checks the intended account and current inviter grant and consumes the proof when it writes the membership. Use the durable membership projection and `createActorResolver` for store selection. Exercise the intended recipient, repeat acceptance, a repository reopened after acceptance, and a denied read of a second store using synthetic accounts.

`lib/server/dashboard-service.ts` already shows how to recheck the selected membership against durable team state. The dashboard and vendor appearance routes currently use the in-memory demo path. The actual application wiring needs an identity resolver and database connection. Keep screen implementation gated on owner approval.
