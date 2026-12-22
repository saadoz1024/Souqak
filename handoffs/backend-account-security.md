# Backend piece 20: password change, two-step sign-in, sessions

- Status: active. Read and designed. Nothing is built yet
- Owner session: backend builder for piece 20. Reports go to the Backend Vice Head
- Branch: `backend/account-security`, level with `backend/base` at `7557ae04`
- Running version: none, not released
- Updated: 23 December 2026

## Goal
- Change the password after giving the old one, and end all other sessions.
- Two-step sign-in with an authenticator app and one-time recovery codes. The database alone must not reveal them. Turning it off needs the password and a code.
- A list of the person's own sessions with device and last use. End one or all.
- Limits on wrong tries per account and per address, without telling a stranger whether an account exists.
- Sensitive steps (email, phone, payout) ask for the password again.
- Each of these leaves a history line and a notice.
- The platform's own crypto. No new dependency.

Screens: V044 is the security settings page. W011 to W015 are sign-in and recovery, W045 the profile. V050 to V052, named in the assignment, are store verification and the investment profile.

## Split with piece 2 (`backend/sign-in`)
Agreed with piece 2 on 23 December, and the Vice Head accepted it.
- After `auth.signIn` says ok, its route calls `auth.resolve(session)`. An answer means signed in: `{ result: { next: "done" } }`. Null means that a code is still needed: the same cookie, `{ result: { next: "code" } }`.
- I offer one function, `authFor(headers: Headers): StoredAuth`: its own type with the same answers. Behind it come the history, the notices, the device, the last use and the longer limit. Piece 2 takes it as a parameter and passes `() => auth` until we join.
- Piece 2 builds the cookie, `app()`, register, confirm, sign in, sign out, recovery, email change and "who am I".
- I build everything under `app/api/account/security/`.
- Piece 2 is adding `hashPassword`, `passwordMatches` and `validPassword` to `auth.ts` in its first step.
- I also asked for `sessionToken(headers)`, `sessionCookie(token | null)`, the caller's network address, and the shared file for origin, methods and JSON body. Their names are not confirmed. Take all of them as parameters until they exist.
- I asked that every reader of `auth_private.sessions` keeps `s.version = a.version` and that sessions are written only by `create_session`. Its migration will grant its functions by name, so my helpers stay closed.

Check when piece 2 has pushed: no route may clear the cookie because `resolve` answers null. That would lose a sign-in that waits for its code.

## Files, all still to be written
`db/migrations/2026-12-24-account-security.sql`, `lib/server/security.ts`, `lib/server/security-http.ts`, routes under `app/api/account/security/`, `tests/security.test.ts`, `tests/account-security.mjs`, and one line per permission in `shopperActions` in `lib/membership.ts`.

## Database
Permissions, kind `shopper`: `shopper.security.read`, `shopper.password.change`, `shopper.two-step.change`, `shopper.session.end`, `shopper.password.confirm`.

Tables in `auth_private`, row security on, nothing granted:
- `history`: id, account_id, event, at, device, detail, xact (`xid8`, default `pg_current_xact_id()`). Events: signed_in, tries_blocked, password_changed, password_reset, email_changed, two_step_on, two_step_off, recovery_code_used, recovery_codes_renewed, sessions_ended, password_confirmed.
- `two_step`: account_id, secret (sealed bytes), on_since, setup_expires, last_step, recovery_codes (keyed hashes).
- `sessions` gets four columns with defaults: id (uuid), device (`nullif(current_setting('souqak.device', true), '')`), started_at, used_at.

Triggers:
- Before insert on `sessions`: when two-step is on, `version := -1 - version`. No reader accepts such a held session, so a right password alone opens nothing, whoever calls. Otherwise it writes `signed_in`.
- After update of `hash` or `email_key` on `accounts`: writes `password_changed` (a person is named), `password_reset` (nobody is named) or `email_changed`. A new password also deletes an unfinished two-step setup and the budget `wrong:signIn:<email_key>`. Otherwise a person who has just recovered stays blocked.

Granted to `sq_accounts`, if that role exists:

| Function | Does |
|---|---|
| `open_session(key)` | answers like `session(key)` and notes the last use, at most every 5 minutes |
| `written_now()` | history lines of this transaction, for the notices |
| `security_page(session, time)` | last password change, two-step state, codes left, live sessions, latest history |
| `change_password(session, new_session, version, salt, hash, n, r, p, time)` | raises the version, clears an open recovery and email change, deletes the other sessions, gives this one a new key. Refuses when `version` is no longer current |
| `begin_two_step`, `own_two_step`, `confirm_two_step` | keep a sealed secret for 10 minutes, hand it out for checking, turn it on only if it is still the one that was checked |
| `end_two_step`, `renew_recovery_codes` | use one code, then turn off or replace the codes |
| `held_two_step(session, after)`, `finish_sign_in(held, new_session, step, recovery, after, expires)` | the second step, within 10 minutes. It updates the held row and does not insert, because an insert would be held again |
| `end_sessions(session, one / others / all, id, time)` | ends own sessions, held ones too |
| `confirm_step(session, email / phone / payout, time)` | notes that the password was given for this step |
| `give_back(keys)`, `tries_spent(kind, owner, limit)` | return a counted try, write one `tries_blocked` line per window |

- Helpers without a grant: lock the account row first, then check the live session, `souqak.request_user()` and `souqak.shopper_allowed(name)`. Using a code is one statement: the time step must be above `last_step`, or the recovery hash is removed.
- `souqak.password_confirmed(step)` is true only inside the transaction in which this person gave the password for that step. The pieces for phone and payout call it in their own SQL.

## Server
- `createAccountSecurity({ database, key, notify, clock, ... })` holds one long-lived `createStoredAuth` over a wrapped store. The wrapper runs `createSession`, `reset` and `applyChange` in one transaction with the device and the notices. If a notice fails, everything rolls back. `authFor` hands the device over with `AsyncLocalStorage`.
- My own steps take a `Person` from `lib/server/request.ts` and use its `transaction`. The second step has no person yet and uses `appDatabase()` without one.
- Limits per 15 minutes: 10 wrong passwords, 5 wrong codes, 50 per address. The try is counted before the check and given back unless the answer was wrong. For sign-in the key is the hash of the typed address, account or not, and the bookkeeping runs after the answer.
- Codes: SHA-1, 30 seconds, 6 digits, one step either way, each works once. Secret of 20 bytes, sealed with AES-256-GCM, account id as extra data. Ten recovery codes of 10 characters from `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`, kept as HMAC. Both keys come through HKDF from one server key outside the database. Typed codes may contain spaces, hyphens and Arabic digits.
- `withPassword(person, session, password, step, caller, work)` is for the pieces with phone and payout.
- The device is kept as a short code such as `chrome/windows`, never the raw browser text.

## Addresses
- `GET /api/account/security`
- `POST /api/account/security/code`: the second step
- `POST /api/account/security/password`
- `POST /api/account/security/two-step`: begin, confirm, off, codes
- `POST /api/account/security/sessions`: one, others, all

400 with fields, 401 signed out, 403 wrong, 404 closed or missing, 409 already on or off, 429 with `Retry-After`, 503 unavailable. Handlers are `createX(resolve, origin)` as in `lib/server/products.ts`, and the route file calls `app()`. Never clear the cookie on a 401: after a double click the first answer has already set the new one. When `isCommitUnknown(error)`, set no cookie and answer "check before you try again".

## Facts checked, do not look them up again
- `sessions.version` has no check, so a negative value can be stored. All four readers compare it with the account's version. `end_session` deletes by key, so signing out works for a held session.
- `create_session` inserts four values without a column list. Added columns with defaults do not disturb it.
- `claim` never changes an existing hash, so the trigger on `accounts` meets confirmed accounts only.
- An email change and a reset delete every session of the account.
- `tests/account-store.mjs` truncates `accounts`, `sessions` and `budgets` without CASCADE. A foreign key to them breaks it. Link to `souqak.identities`, which it truncates with CASCADE.
- Piece 13 (`backend/notifications`): `souqak.notify(kind, subject, person => ..., step => ...)`, no values for the account kinds, and no signed-in person needed. It drops a second notice with the same person, kind, subject and step, so pass the id of the history line as `step`.
- Its kinds: `account.password.changed`, `account.email.changed`, `account.phone.changed`, `account.sign-in.new`, `account.two-step.on`, `account.two-step.off`. None for ended sessions, blocked tries or recovery codes.

## Next step
Write the code from this design. Do not read everything again first.
1. The migration and the five names in `lib/membership.ts`. `tests/permissions.mjs` compares them.
2. `tests/account-security.mjs` on the embedded database. Copy the roles, template and app login from `tests/account-store.mjs`. Push.
3. `lib/server/security.ts`, then its cases in the same suite. Push and send the first report.
4. HTTP file, routes, `tests/security.test.ts` with the published RFC 6238 values. Push.
5. Break one check on purpose, see the test fail, put it back. Then type check, unit tests, the embedded suites in parts at the same time, and the build.
6. Read piece 2's branch, join what is there, final report.

Cases to prove: password change ends the others and keeps this one; two-step on, code once only, recovery code once only, off needs both; a held session opens nothing; sessions list and end; limits per account and address with the same answer for an unknown address; another person and a missing permission refused; double click; a failing notice leaves nothing behind; `password_confirmed` true only in its own transaction; the app login reads no table.

## Open choices, with my recommendation
- Notice for a sign-in: only for a device code that this account has not used before, because piece 13's text says "a new device". Another computer with the same browser and system then goes unnoticed, but it is in the list and in the history.
- Turning two-step on leaves the other sessions open. The page offers to end them.
- The server key is a setting, `SOUQAK_TWO_STEP_KEY`, 32 random bytes. Without it two-step cannot be turned on, and a waiting code step answers "unavailable".

## Not tested
Nothing has been run on this branch: no type check, unit test, database test or build. Two requests at the very same moment need a real PostgreSQL server, which may not run on the builder's PC.

## To report
- V044 also shows API keys and the place of a sign-in. Keys stay unavailable by the function board's own rule. A place cannot be known without an outside service.
- W013 shows a code of five digits, but `auth.ts` sends 64 characters. W014 promises 8 characters, but the server asks for 12.
- "Remember me" (W011) can last 8 hours at most, the length of a session today.
- No QR library: the server gives the link and the secret, and the screen draws the picture.
- The owner must set the server key and keep a copy. If it is lost, everyone with two-step needs a recovery by staff.
- A person who loses phone and codes needs a staff procedure (piece 14).
- Somebody who knows an address can block its sign-in for 15 minutes with wrong passwords. Recovery by email lifts it.
- `db/pilot/migrations.json` needs a line for my migration once it is final.
