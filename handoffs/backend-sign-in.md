# Backend piece 2, second job: signing in for real

- Status: paused at the Head's order of 01:29, until the Vice Head calls. Nobody works on it. `app()` answers for a signed-in person. Mailbox, registration, recovery and change of email are still to do
- Branch: `backend/sign-in`, made from `backend/base`. Reports go to the Backend Vice Head
- Rules for all pieces: `D:/Souqak-Setup/backend/BRIEF.md`. No subagents, no workflows, no new threads
- Updated: 23 December 2026, about 01:32

## Goal
Cookie, sessions, routes under `app/api/account`, and `app()` in `lib/server/request.ts`, on top of `createStoredAuth`.

## Pushed
| Part | State |
|---|---|
| `lib/server/auth.ts` | Stored accounts hash with the asynchronous scrypt, four at once for the whole process, the rest wait in line. Exports `hashPassword`, `passwordMatches`, `validPassword`, `normalizeEmail`. `tests/auth-hashing.test.ts`: 4 of 4, broken on purpose in 3 ways, all caught. `tests/account-store.mjs`: 38 of 38 |
| `lib/server/route.ts` | The one file for origin, methods, JSON body and answers (`stop`, `readJson`, `answer`, `refuse`, `send`, `failed`, type `Result`). `tests/route.test.ts`: 6 of 6, broken in 11 ways, all caught. All other pieces will use it: do not change its form without telling the Vice Head |

## Pushed too: signing in, signing out, who is signed in
`tests/sign-in.mjs`: 10 of 10 on the embedded database at b68853bd, with `tests/account-store.mjs` 38 of 38 and `tests/permissions.mjs` 9 of 9.
`backend/base` had nothing new, so this is the joined tree. It has NOT been broken on purpose yet.

**Not run:** after that, four checks were added to `tests/sign-in.mjs`, and the new version has never run: a permission name that only the
database knows, staff rights in `GET /api/account`, a body that is too large, and that the profile hears nothing before the two-step code
(the old check could never fail, because `keepEmail` catches the error). Only the test changed, no server code.
- `db/migrations/2026-12-24-sign-in.sql`: `souqak.my_memberships()` (merchant_id, store_active, permissions) and `souqak.my_staff_rights()`. No parameter, only the asking person, EXECUTE for `sq_member` only.
- `lib/server/request.ts`: `createAccounts(database, settings, parts)`, `accounts()` for the account routes, `app()`, and `who.businesses(headers)`.
- `lib/server/session-cookie.ts`, `lib/server/account.ts` (sign in, sign out, who am I), three files under `app/api/account`.
- `tests/fixtures/embedded-pool.mjs`: the pool over PGlite for the real `db.ts`.
- The Vice Head adds the migration to `db/pilot/migrations.json`. Until then `node tools/test-db.mjs migrations` refuses it.

## Next, in this order (the Vice Head's order of 01:00)
1. Run `tests/sign-in.mjs` through the queue. Then break the sign-in on purpose: 38 breaks and a control are ready in `D:/Souqak-Setup/backend/break-sign-in`,
   but none has run and the runner itself is untested. All through `slot.sh`, with R the worktree:
   `node snapshot.mjs R database.tar` first (it migrates once), then `node run.mjs R <full path>/list.mjs <group>` for the groups `sql0`, `sql1`, `js0`, `js1`.
   Everything must be "caught" except the control in `js0` and `js1`.
2. Unit tests for what the database test does not reach: `SOUQAK_ORIGIN` (https, or http on this computer, nothing after the port), the cookie name on http, the network address (IPv6 counts per /64, `::ffff:` is IPv4, a missing or odd header shares one limit).
3. Mailbox: `lib/server/mailbox.ts`, `send({ to, kind, code })` with kinds confirmation, recovery, new-email. Simulated: one file per message in a folder outside Git, named by a setting, only when the origin is this computer. No mailbox: every route that sends a code answers 503 to everybody, known or not. `send` returns a promise, so the answer never waits for it.
4. Routes `register`, `confirm`, `recovery`, `new-password`, `email`, `email/confirm`, all POST under `/api/account`. Field codes: required, invalid, too_short, too_long. After a new password or a changed address the cookie is removed, because all sessions have ended.
5. Tests still missing: the same number of hashes and database statements for a known and an unknown address, no code in any answer or log, and the whole path from the register route to a store request.
6. Final report: under 200 words, form in the brief.

## Open question: the screens and `auth.ts` disagree (found 23 December, not decided)
| Subject | Screens in `public/review-gallery/w011-w021` | `auth.ts` |
|---|---|---|
| Recovery code | W013: five digits, and "Send the code again" | 64 characters, made for a link. The code alone finds the account |
| New password | W014: 8 characters, a capital, a symbol, a number | 12 to 256 characters, no other rule |
| Registration | W016 to W021: no step that confirms the address | No sign-in before the address is confirmed |

- Five digits are only 100,000 codes, so they need the address beside the code and a few tries per code. That changes the rules and the store.
- Asking for a new confirmation code does not work today: a second `register` within the hour sends nothing.
- Settle this before step 4, because it decides the fields of those routes. No decision was found in the handoffs, `PROJECT.md` or the function board.

## Agreed with others
- **Frontend Vice Head** has these names: pages call `app()`, then `who.person`, `who.businesses`, `who.member`, `who.staff` with `await headers()`. `POST /api/account/sign-in` answers `{ result: { next: "done" } }` or `"code"`; `POST /api/account/sign-out` answers `{ next: "sign-in" }`; `GET /api/account` answers `{ accountId, businesses, staff }`. Errors: 400 `invalid` with `fields`, 401 `refused` or `signed_out`, 403 `denied`, 404 `missing`, 429 `too_many` with `retryAfterMs`, 503 `unavailable` or `unconfirmed`.
- **Piece 20 (two-step, password change, sessions):** after a right password my route asks `auth.resolve(session)`. Null means that a code is still needed: same cookie, `next: "code"`. They replace `authFor` in `createAccounts` with their own; that is one line. They build everything under `/api/account/security`. Never clear the cookie because `resolve` answers null. Every function that reads `auth_private.sessions` compares `s.version = a.version`; only `create_session` writes one. Grant new functions by name, never `ALL FUNCTIONS`, because my migration runs after theirs.
- **Piece 9 (profile):** `rememberEmail(person, email)` is theirs, a parameter of `createAccounts`. Called after a complete sign-in with the address in its hashed form, and after a confirmed change of address (the screen sends the new address again with the code). No answer from them yet.
- **Piece 14** removes its own `my_staff_rights()`. Mine stays.

## Decisions
- Settings: `SOUQAK_ORIGIN`, and `SOUQAK_ADDRESS_HEADER`, the one header in which our own proxy writes the caller's address. A wrong origin throws, so the mistake is seen at once.
- The cookie is `__Host-souqak-session` on https and `souqak-session-<port>` on this computer.
- Permission names that this server does not know yet are left out, because `permits()` refuses a whole membership because of one. Otherwise a release would lock people out.
- Signing in again in the same browser ends the session it had.

## Good to know
- The queue is `sh D:/Souqak-Setup/backend/slot.sh <command>`. It can take several minutes: run it in the background and go on. Never break files on purpose in the worktree while a queued check reads it; copy them to the scratchpad.
- On the loaded PC `tests/contact-change.test.ts` takes 30 seconds. Use `--test-timeout`, not a short limit around the whole run.
- PGlite prints one enormous line on an error: cut the output with `cut -c1-300`.

## Not tested, or not certain
- No real PostgreSQL, no browser, no running Next server. No load measurement.
- The line of waiting hashes has no limit of its own; only the limits per account and address keep it short.
- Four hashes fill the four threads that Node uses for files and DNS too, so those can wait for one hash, about 75 ms.
- `lib/server/products.ts` still has its own copy of the origin check, the body reader and the answers (piece 4).
