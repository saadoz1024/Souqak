# Backend piece 20: password change, two-step sign-in, sessions

- Status: handed off. All parts are written and pushed. Most tests have not run on the final code
- Owner session: backend builder for piece 20. Reports go to the Backend Vice Head. **No report has been sent yet**
- Branch: `backend/account-security`, with `backend/sign-in` (`b68853bd`) and `backend/base` (`88a5486c`) merged in
- Running version: none, not released
- Updated: 23 December 2026, about 01:30. Stopped on the Head's order to wrap up, not because of a problem

## Goal
- Change the password after giving the old one, and end all other sessions.
- Two-step sign-in with an authenticator app and one-time recovery codes. The database alone must not reveal them. Turning it off needs the password and a code.
- A list of the person's own sessions with device and last use. End one or all.
- Limits on wrong tries per account and per address, without telling a stranger whether an account exists.
- Sensitive steps (email, phone, payout) ask for the password again.
- Each of these leaves a history line and, where it matters, a notice.
- The platform's own crypto. No new dependency.

Screens: V044 is the security settings page. W011 to W015 are sign-in and recovery, W045 the profile.

## What ran and what did not
| Check | Result |
|---|---|
| `tests/account-security.mjs` at `81b4d818` | 16 of 16 on the embedded database, about 10 seconds. The migration and this suite have CHANGED since: notices by trigger, shared fixture, new cases |
| `tests/two-step.test.ts` | 8 of 8, with the published values of RFC 6238 |
| Syntax of the test files, loading of the server files | passed |
| `tests/account-security.mjs` as it is now (17 cases) | NOT RUN |
| `tests/account-security-routes.mjs` (20 cases) | NEVER RUN |
| `tests/sign-in.mjs` after my change in three places | NOT RUN |
| `tests/account-store.mjs`, `tests/permissions.mjs`, the other embedded suites | NOT RUN on this branch |
| Type check, unit tests, build | NOT RUN |
| Broken on purpose | NOT DONE |

## Files
| File | Holds |
|---|---|
| `db/migrations/2026-12-24-account-security.sql` | five permissions, `history`, `two_step`, four columns on `sessions`, one on `budgets`, three triggers, the functions |
| `lib/server/two-step.ts` | authenticator codes, reading a typed code, sealing, recovery codes, the server key. No database |
| `lib/server/security.ts` | `createAccountSecurity({ database, key, deliver, contactInbox, clock, background })` with the rules and limits |
| `lib/server/security-http.ts` and eight files under `app/api/account/security` | the routes |
| `lib/membership.ts` | five names in `shopperActions` |
| `tests/fixtures/security-database.mjs` | the embedded database for both suites, with stand-ins for the notices and for a payout piece |

Files of piece 2 that I changed for the join:
- `lib/server/request.ts`: `createAccounts(database, settings, { security, rememberEmail })` instead of `{ auth, ... }`. `Accounts` has `security`. `accounts()` builds it and reads `SOUQAK_TWO_STEP_KEY`.
- `lib/server/account.ts`: `readTexts` is exported.
- `tests/sign-in.mjs`: builds `createAccountSecurity` instead of `createStoredAuth`, in three places.

Piece 2 does not know the exact lines yet. Tell it to merge this branch.

## Addresses, for the screens
| Address | Body | Answer in `result` |
|---|---|---|
| `GET /api/account/security` | | `passwordChangedAt`, `twoStep { on, since, recoveryCodesLeft, available }`, `sessions [{ id, device, current, startedAt, usedAt }]`, `history [{ id, event, detail, device, at }]` |
| `POST .../code` | `code` | `next: "done"`, new cookie. The second step after `next: "code"` |
| `POST .../password` | `password`, `newPassword` | `next: "done"`, new cookie |
| `POST .../two-step` | `password` | `secret`, `link`, `expiresAt` |
| `POST .../two-step/confirm` | `code` | `recoveryCodes`, readable only once |
| `POST .../two-step/off` | `password`, `code` | `next: "done"` |
| `POST .../two-step/recovery-codes` | `password`, `code` | `recoveryCodes` |
| `POST .../sessions` | `end`: a session id, `"others"` or `"all"` | `ended`, and `next: "sign-in"` when this session ended too |

Errors: 400 `invalid` with `fields`, 401 `signed_out`, 403 `denied`, 403 `wrong` with `field` (`password` or `code`), 409 `on` or `off`, 429 `too_many` with `retryAfterMs`, 503 `unavailable` or `unconfirmed`. A 401 never removes the cookie.

## How it works, where that is not obvious
- A trigger on `sessions` holds a new session while two-step is on: its version is `-1 - version`, which no reader accepts. So a right password alone opens nothing, whoever calls. `finish_sign_in` updates that row, because an insert would be held again.
- `auth_private.caller(...)` locks the account, then checks the named person, the open session and the permission. It has no grant. A missing permission raises `42501`, which the server answers with 403.
- A trigger on `history` calls `souqak.notify` with the account as subject and the line's id as step. It looks the function up when it runs and tells nobody while the notices piece is missing.
- A sign-in is told only from a browser and system that the account has not used before.
- A try is counted before the check and given back unless the answer was wrong. A refused try is never given back, because that would open the way for more guesses.
- A new password clears the wrong passwords but not the wrong codes. Otherwise a person who knows the password could change it again and again to guess codes.
- `security.ts` recognises the names that `auth.ts` gives its own tries (`signIn:`, `requestContactChange:`, with `from:` before them). If piece 2 renames them, the longer limit stops. The route suite would show it.
- `withPassword(person, session, { password, step }, caller, work)` is for the pieces with phone and payout. In their SQL they ask `souqak.password_confirmed(step)`, which is true only in that transaction and has no grant.
- Limits in 15 minutes: 10 wrong passwords at sign-in, 10 inside a session, 5 wrong codes, 50 from one network address.

## Next step
1. Take newer versions in: `git fetch origin`, then merge `origin/backend/base` and `origin/backend/sign-in`.
2. In one place of the queue, at the same time: `node --test tests/account-security.mjs tests/account-security-routes.mjs`. Then `tests/sign-in.mjs`, `tests/account-store.mjs` and `tests/permissions.mjs`. Cut long lines with `cut -c1-300`.
3. Type check and unit tests, then repair what fails. Send the first report.
4. Break it on purpose in a scratch copy and see a test fail each time: the holding trigger, `s.account_id = me` in `caller`, the lock, `last_step < p_step`, `array_remove`, giving a refused try back, clearing the code tries with the password, the account in the sealing, the cookie on a 401.
5. In a scratch copy, add the migration of `backend/notifications` and run both suites against the real `souqak.notify`.
6. The other embedded suites in parts, then the build. Tell piece 2 about the join. Final report.

## Must be joined
- Piece 13 (notices): its check for the subject type `account` is `(person, id) => id === person.accountId`.
- Pieces with phone and payout: `withPassword` and `souqak.password_confirmed`.
- `db/pilot/migrations.json` needs a line for my migration once it is final. Until then `node tools/test-db.mjs migrations` refuses it.

## Open choices, with my recommendation
- Turning two-step on leaves the other sessions open. The page offers to end them.
- The first secret needs the password too, so that a stolen session cannot lock the owner out.
- The server key is a setting, `SOUQAK_TWO_STEP_KEY`, 64 hexadecimal characters from a random source. Without it two-step cannot be turned on (`available: false`). A badly written key stops all routes at once, as a wrong `SOUQAK_ORIGIN` does.

## Not tested, or not certain
- Two requests at the very same moment need a real PostgreSQL server. The embedded one has a single connection, so it runs them one after another.
- No browser, no running Next server, no real authenticator app.

## To report
- V044 also shows API keys and the place of a sign-in. Keys stay unavailable by the function board's own rule. A place cannot be known without an outside service.
- W013 shows a code of five digits, but `auth.ts` sends 64 characters. W014 promises 8 characters, but the server asks for 12.
- "Remember me" (W011) can last 8 hours at most, the length of a session today.
- No QR library: the server gives the link and the secret, and the screen draws the picture. The link names no address, because the server keeps only its hash.
- The owner must set the server key and keep a copy. If it is lost, everyone with two-step needs a recovery by staff.
- A person who loses phone and codes needs a staff procedure (piece 14).
- Somebody who knows an address can block its sign-in for 15 minutes with wrong passwords. Recovery by email lifts it.
- There is no notice for blocked tries. The line is in the history only. Piece 13 could add a kind.
