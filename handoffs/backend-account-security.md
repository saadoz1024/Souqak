# Backend piece 20: password change, two-step sign-in, sessions

- Status: complete and pushed, not joined into `backend/base`, not released
- Owner session: backend builder for piece 20. Reports go to the Backend Vice Head
- Branch: `backend/account-security`, with `backend/base` (`a4f82862`) merged in
- Updated: 23 December 2026

## Goal
- Change the password after giving the old one, and end all other sessions.
- Two-step sign-in with an authenticator app and one-time recovery codes. The database alone must not reveal them. Turning it off needs the password and a code.
- A list of the person's own sessions with device and last use. End one or all.
- Limits on wrong tries, without telling a stranger whether an account exists, and without letting a stranger lock an owner out.
- Sensitive steps (email, phone, payout) ask for the password again.
- Each of these leaves a history line and, where it matters, a notice through `souqak.notify`.

Screens: V044 is the security settings page. W011 to W015 are sign-in and recovery, W045 the profile.

## Checks, on the final code with `a4f82862`
| Check | Result |
|---|---|
| `permissions`, `account-security`, `account-security-routes`, `sign-in`, `account-routes`, `account-store` | 109 of 109 |
| `notices`, `notifications`, `app-database` | 29 of 29 |
| Unit tests and `pilot-migrations.test.mjs` | 571 passed, 0 failed, of 572 |
| Type check | passed |
| Broken on purpose (no holding of a new session; a new password clears only one key) | 10 tests failed, then restored |
| Build, the other embedded suites, a real PostgreSQL server, a browser, a real authenticator app | NOT RUN |

## Files
| File | Holds |
|---|---|
| `db/migrations/2026-12-24-09-account-security.sql` | five permissions, `history`, `two_step`, four columns on `sessions`, one on `budgets`, three triggers, the functions |
| `lib/server/two-step.ts` | authenticator codes, sealing, recovery codes, the server key. No database |
| `lib/server/security.ts` | the rules and limits |
| `lib/server/security-http.ts`, eight files under `app/api/account/security` | the routes |
| `lib/membership.ts` | five names in `shopperActions` |

Changed in piece 2's files (piece 2 is not working now, so this is the record of the change):
- `lib/server/request.ts`: `createAccounts(database, settings, { security, rememberEmail })` instead of `{ auth, rememberEmail }`. `Accounts` has `security`. `authFor(headers)` is `security.authFor(headers)`. `accounts()` builds `createAccountSecurity({ database, key: readTwoStepKey(process.env.SOUQAK_TWO_STEP_KEY), deliver, contactInbox })` in place of the store and `createStoredAuth`.
- `lib/server/account.ts`: `readTexts` is exported.
- `tests/sign-in.mjs`: builds `createAccountSecurity` instead of `createStoredAuth`.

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

Errors: 400 `invalid` with `fields`, 401 `signed_out`, 403 `denied`, 403 `wrong` with `field`, 409 `on` or `off`, 429 `too_many` with `retryAfterMs`, 503 `unavailable` or `unconfirmed`. A 401 never removes the cookie.

## How it works, where that is not obvious
- A trigger on `sessions` holds a new session while two-step is on: its version is `-1 - version`, which no reader accepts. `finish_sign_in` updates that row, because an insert would be held again.
- `auth_private.caller(...)` locks the account, then checks the named person, the open session and the permission. It has no grant.
- A trigger on `history` calls `souqak.notify` with the account as subject and the line's id as step. A sign-in is told only from a browser and system the account has not used before.
- Reading a session is read-only. `note_use` writes the last use afterwards and its trouble is only logged.
- A try is counted before the check and given back unless the answer was wrong. A refused try is never given back.
- `security.ts` recognises the names that `auth.ts` gives its tries (`signIn:<address>:<caller>`, `requestContactChange:<account>`, `from:` before them). If they are renamed, the longer limit stops. The route suite would show it.
- Limits in 15 minutes: 10 wrong passwords at sign-in for one address and one caller (or signed-in browser), 10 inside a session, 5 wrong codes, 50 from one network address. There is no long limit for the whole account at sign-in, on purpose: strangers could fill it. `auth.ts` keeps 50 a minute for all new browsers together.
- A new password clears the wrong passwords of every caller, not the wrong codes.
- `withPassword(person, session, { password, step }, caller, work)` is for the pieces with phone and payout. In their SQL they ask `souqak.password_confirmed(step)`.

## Must be joined
- Pieces with phone and payout: `withPassword` and `souqak.password_confirmed`.
- `db/pilot/migrations.json` needs a line for my migration. Until then `node tools/test-db.mjs migrations` refuses it.

## Settings and open choices
- `SOUQAK_TWO_STEP_KEY`, 64 hexadecimal characters from a random source. Without it two-step cannot be turned on (`available: false`). The owner must keep a copy: if it is lost, everyone with two-step needs a recovery by staff.
- Turning two-step on leaves the other sessions open. The page offers to end them.
- A person who loses phone and codes needs a staff procedure (piece 14).

## To report to the screens
- V044 also shows API keys and the place of a sign-in. Keys stay unavailable by the function board's own rule. A place cannot be known without an outside service.
- W013 shows five digits, `auth.ts` sends 64 characters. W014 promises 8 characters, the server asks for 12.
- "Remember me" (W011) can last 8 hours at most.
- No QR library: the server gives the link and the secret, the screen draws the picture.
- There is no notice for blocked tries, only the history line.
