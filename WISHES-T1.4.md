# T1.4 mail, SMS and outbox: what I need changed in existing files

## First: the draft migration stops the other database tests until the role exists

Almost every database test applies all `*.sql` files in `db/migrations`, so also `DRAFT-outbox.sql`. It grants to
`sq_worker`. Without that role they end with `role "sq_worker" does not exist` (seen with `tests/notifications.mjs`).
`node tools/test-db.mjs migrations` also needs the file in `db/pilot/migrations.json`. So in one step with the join:

1. The role comes before the migrations wherever roles are made: `CREATE ROLE sq_worker NOLOGIN;`. If the worker's task
   does not do it already: `db/pilot/app-roles.sql`, `tools/local-basket-import.mjs`, `tests/fixtures/` `app-database.mjs`,
   `product-options.mjs`, `service-database.mjs`, `settings-database.mjs`, and the tests that `grep -l "CREATE ROLE sq_app" tests/*.mjs`
   finds. `tests/outbox.mjs` makes it itself.
2. `git mv db/migrations/DRAFT-outbox.sql db/migrations/2027-01-10-0X-outbox.sql`, after 2027-01-10-01.
3. At the end of `db/pilot/migrations.json`: `["2027-01-10-0X-outbox.sql", "<sha256 of the file>"]`.

## The changes, as one patch

`git apply` takes the block below. I ran it in a copy of the project: see the end. Then run
`npm install --save-exact nodemailer@11.1.0`, which also writes `package-lock.json`. nodemailer brings its own types.
Version 11.1.0 was three days old on 25 December 2026.

- `integrations.ts`: the two factories, and `integrations()`, which reads the settings once. If another task already
  added such a function, keep that one and use its name in `request.ts` and the phone route.
- `integrations.ts`, `isLocal`: `smtp://[2001:db8::1]` has no dot, so a server far away was called "test".
- `mailbox.ts` and `request.ts`: codes for accounts go through SMTP when it is set, else to the local mailbox as before.
- The phone route: the code goes by SMS when SMS is set. `profile.ts` itself needs no change.
- `tests/outbox-native.mjs`: four senders on four real connections. `native-server.mjs` hands out its connection for it.
- `tools/test-db.mjs`: nothing. It finds both outbox tests by its own rule.

```diff
diff --git a/package.json b/package.json
--- a/package.json
+++ b/package.json
@@ -25,6 +25,7 @@
     "lucide-react": "1.91.0",
     "motion": "15.0.2",
     "next": "16.5.1",
+    "nodemailer": "11.1.0",
     "pg": "8.23.1",
     "react": "19.3.1",
     "react-dom": "19.3.1"
diff --git a/lib/server/integrations.ts b/lib/server/integrations.ts
--- a/lib/server/integrations.ts
+++ b/lib/server/integrations.ts
@@ -17,8 +17,10 @@
 // Read elsewhere: SOUQAK_DATABASE_URL (db.ts), SOUQAK_ORIGIN and SOUQAK_ADDRESS_HEADER (request.ts),
 // SOUQAK_TWO_STEP_KEY (two-step.ts), the two logins of the worker (worker-db.ts).
 import type { FileServices, FileStore, VirusScanner } from "./file-store.ts";
+import { smtpMail } from "./mail.ts";
 import type { PaymentMethod } from "./orders.ts";
 import { simulatedShippingCompany, type ShippingCompany } from "./shipping.ts";
+import { testSms } from "./sms.ts";
 
 // ---------------------------------------------------------------- Contracts
 
@@ -173,14 +175,14 @@
   needs: { address: "SOUQAK_CLAMAV" },
 };
 
-// Mail (T1.4): import the factory here and add `make`.
+// Mail (T1.4).
 const mail: Block<Mail, MailSettings> = {
-  needs: { url: "SOUQAK_SMTP_URL", from: "SOUQAK_MAIL_FROM" },
+  needs: { url: "SOUQAK_SMTP_URL", from: "SOUQAK_MAIL_FROM" }, make: settings => smtpMail(settings),
 };
 
-// SMS (T1.4): import the factory here and add `make`. A real company is one more entry.
+// SMS (T1.4). A real company is one more entry.
 const sms: Companies<Sms> = {
-  test: { needs: { url: "SOUQAK_SMS_URL" } } satisfies Block<Sms, SmsTestSettings>,
+  test: { needs: { url: "SOUQAK_SMS_URL" }, make: (settings: SmsTestSettings) => testSms(settings) } satisfies Block<Sms, SmsTestSettings>,
 };
 
 // Payment (T1.5): import the factory here and add `make`. A real company is one more entry.
@@ -260,7 +262,7 @@
 }
 
 // This computer, or a neighbour in Compose such as "mailpit". A real mail server has a dot in its name.
-const isLocal = ({ hostname }: URL) => !hostname.includes(".") || hostname.startsWith("127.");
+const isLocal = ({ hostname }: URL) => hostname === "[::1]" || !/[.:]/.test(hostname) || hostname.startsWith("127.");
 
 function readMail(env: Env, block: Block<Mail, MailSettings>): { state: State; mail: Mail | null } {
   const settings = readBlock<MailSettings>(env, block.needs);
@@ -332,3 +334,7 @@
     },
   };
 }
+
+// One for the whole process, because Next can load this file twice.
+const shared = globalThis as typeof globalThis & { souqakIntegrations?: Integrations };
+export const integrations = () => shared.souqakIntegrations ??= readIntegrations(process.env);
diff --git a/lib/server/mailbox.ts b/lib/server/mailbox.ts
--- a/lib/server/mailbox.ts
+++ b/lib/server/mailbox.ts
@@ -8,6 +8,7 @@
 import { setTimeout as pause } from "node:timers/promises";
 import type { Purpose } from "./account-store.ts";
 import type { CodeRules } from "./auth.ts";
+import type { Mail } from "./integrations.ts";
 
 type Env = Record<string, string | undefined>;
 
@@ -23,6 +24,22 @@
 // The answer goes out first. Otherwise the work of sending could make it slower for an address without an account.
 const afterAnswerMs = 50;
 
+/** Hands a code to the mail server of SOUQAK_SMTP_URL. */
+export function codeMailbox(mail: Mail) {
+  const deliver = async (recipient: string, purpose: Purpose, code: string): Promise<void> => {
+    const [subject, line] = texts[purpose];
+    await pause(afterAnswerMs);
+    try {
+      await mail.send({ to: recipient, subject, text: `${line}\n\n${code}\n` });
+    } catch (error) {
+      // The errors of mail.ts hold neither the address nor the code.
+      console.error("The mail server did not take a mail:", (error as { code?: unknown }).code);
+      throw error;
+    }
+  };
+  return { deliver, ready: mail.ready };
+}
+
 /** Hands a code to the mailbox of this computer. Null without one. Throws when the setting points anywhere else. */
 export function localMailbox(env: Env, origin: string) {
   const address = env.SOUQAK_LOCAL_MAILBOX;
diff --git a/lib/server/request.ts b/lib/server/request.ts
--- a/lib/server/request.ts
+++ b/lib/server/request.ts
@@ -10,7 +10,8 @@
 import type { CodeRules, StoredAuth } from "./auth.ts";
 import { appDatabase, type Database, type Query } from "./db.ts";
 import { createAccountSecurity, type AccountSecurity } from "./security.ts";
-import { localMailbox, readCodeRules } from "./mailbox.ts";
+import { integrations } from "./integrations.ts";
+import { codeMailbox, localMailbox, readCodeRules } from "./mailbox.ts";
 import { rememberEmail } from "./profile.ts";
 import { WrongAccount } from "./route.ts";
 import { deviceCookie, sessionCookie, type Cookie } from "./session-cookie.ts";
@@ -206,8 +207,9 @@
   if (!database) return null;
   if (shared.souqakAccounts?.database !== database) {
     const settings = readSettings(process.env);
-    // No mail company is connected yet, so a code cannot leave this computer.
-    const mailbox = localMailbox(process.env, settings.origin!);
+    const { mail } = integrations();
+    // Without a mail server a code cannot leave this computer.
+    const mailbox = mail ? codeMailbox(mail) : localMailbox(process.env, settings.origin!);
     const codes = readCodeRules(process.env);
     const noMailbox = () => { throw new Error("No mailbox is connected"); };
     shared.souqakAccounts = { database, accounts: createAccounts(database, settings,
diff --git a/app/api/account/profile/phone/route.ts b/app/api/account/profile/phone/route.ts
--- a/app/api/account/profile/phone/route.ts
+++ b/app/api/account/profile/phone/route.ts
@@ -1,13 +1,15 @@
+import { integrations } from "../../../../../lib/server/integrations.ts";
 import { createPhoneCodes } from "../../../../../lib/server/profile.ts";
 import { app } from "../../../../../lib/server/request.ts";
 import { refuse } from "../../../../../lib/server/route.ts";
+import { phoneCodeSms } from "../../../../../lib/server/sms.ts";
 
 export const runtime = "nodejs";
 
 export async function POST(request: Request) {
   const open = await app();
   if (!open) return refuse(404, "missing");
-  // No company for text messages is connected, so asking for a code answers "unavailable". Better than
-  // a code that never arrives. The mailbox of piece 2 can take this place on a developer's own computer.
-  return createPhoneCodes(headers => open.who.person(headers), open.origin, null)(request);
+  const { sms } = integrations();
+  // Without SMS, asking for a code answers "unavailable". Better than a code that never arrives.
+  return createPhoneCodes(headers => open.who.person(headers), open.origin, sms && phoneCodeSms(sms))(request);
 }
diff --git a/tests/fixtures/native-server.mjs b/tests/fixtures/native-server.mjs
--- a/tests/fixtures/native-server.mjs
+++ b/tests/fixtures/native-server.mjs
@@ -74,5 +74,6 @@
     password: appPassword }, a.id, b.id);
   pool = new pg.Pool({ ...connection, user: "souqak_app", password: appPassword, max: 4,
     options: "-c jit=off" }); // As lib/server/db.ts does.
-  return { a, b, db: createDatabase(pool), admin: async (sql, values) => (await admin.query(sql, values)).rows };
+  return { a, b, db: createDatabase(pool), connection: { ...connection, password: appPassword },
+    admin: async (sql, values) => (await admin.query(sql, values)).rows };
 }
diff --git a/tests/outbox-native.mjs b/tests/outbox-native.mjs
new file mode 100644
--- /dev/null
+++ b/tests/outbox-native.mjs
@@ -0,0 +1,34 @@
+// Two senders at the same moment, each with its own connection. The embedded database has one connection
+// and cannot show this. Synthetic data only.
+//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/outbox-native.mjs
+import assert from "node:assert/strict";
+import { test } from "node:test";
+import pg from "pg";
+import { createOutbox } from "../lib/server/outbox.ts";
+import { startServer } from "./fixtures/native-server.mjs";
+
+test("four senders at once send each of 99 notices once", { timeout: 90_000 }, async t => {
+  const { admin, connection } = await startServer(t);
+  await admin(`INSERT INTO souqak.identities (user_id) SELECT 'buyer' || n FROM generate_series(1, 99) n`);
+  await admin(`UPDATE souqak.shopper_profiles SET phone = '+9665' || lpad(substr(account_id, 6), 8, '0')
+    WHERE account_id LIKE 'buyer%'`);
+  await admin("UPDATE souqak.notification_kinds SET sms = true, push = false");
+  await admin(`SELECT souqak.notify('account.password.changed', user_id, person => user_id)
+    FROM souqak.identities WHERE user_id LIKE 'buyer%'`);
+  const pools = Array.from({ length: 4 }, () => new pg.Pool({ ...connection, user: "souqak_worker", max: 1 }));
+  const phones = [];
+  const sms = { send: async phone => { phones.push(phone); } };
+  let rounds;
+  try {
+    await Promise.all(pools.map(pool => pool.query("SELECT 1"))); // So that all four start together.
+    rounds = await Promise.all(pools.map(pool =>
+      createOutbox({ query: (sql, values) => pool.query(sql, values), mail: null, sms }).sendDue({ most: 1000 })));
+  } finally {
+    await Promise.all(pools.map(pool => pool.end())); // Before the server stops.
+  }
+  assert.ok(rounds.every(round => round.sent > 0), "all four worked");
+  assert.equal(phones.length, 99);
+  assert.equal(new Set(phones).size, 99);
+  assert.deepEqual(await admin("SELECT state, count(*)::int FROM souqak.simulated_outbox WHERE channel='sms' GROUP BY state"),
+    [{ state: "sent", count: 99 }]);
+});
```

Only if the worker's task does not bring them (the native test signs in as `souqak_worker`):

```diff
diff --git a/tests/fixtures/app-database.mjs b/tests/fixtures/app-database.mjs
--- a/tests/fixtures/app-database.mjs
+++ b/tests/fixtures/app-database.mjs
@@ -29,7 +29,7 @@
   await exec(`
     CREATE ROLE sq_guest NOLOGIN; CREATE ROLE sq_publish NOLOGIN;
     CREATE ROLE sq_member NOLOGIN; CREATE ROLE sq_shopper NOLOGIN;
-    CREATE ROLE sq_accounts NOLOGIN;
+    CREATE ROLE sq_accounts NOLOGIN; CREATE ROLE sq_worker NOLOGIN;
     CREATE ROLE sq_owner NOLOGIN;
     GRANT sq_publish TO sq_owner WITH INHERIT FALSE, SET TRUE;
     -- PostgreSQL makes whoever creates a role a member of it, without its rights.
@@ -43,6 +43,7 @@
   await exec(`RESET ROLE;
     GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
     CREATE ROLE souqak_app LOGIN${secret} IN ROLE sq_app;
+    CREATE ROLE souqak_worker LOGIN${secret} IN ROLE sq_worker;
     CREATE ROLE legacy_login LOGIN${secret} IN ROLE sq_shopper, sq_member;
     CREATE ROLE unmapped_login LOGIN${secret} IN ROLE sq_shopper, sq_member;
     CREATE ROLE owner_login LOGIN${secret} IN ROLE sq_app, sq_owner;
diff --git a/db/pilot/app-roles.sql b/db/pilot/app-roles.sql
--- a/db/pilot/app-roles.sql
+++ b/db/pilot/app-roles.sql
@@ -6,7 +6,7 @@
 DECLARE
     wanted name;
 BEGIN
-    FOREACH wanted IN ARRAY ARRAY['sq_accounts', 'sq_app'] LOOP
+    FOREACH wanted IN ARRAY ARRAY['sq_accounts', 'sq_app', 'sq_worker'] LOOP
         IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = wanted) THEN
             EXECUTE format('CREATE ROLE %I NOLOGIN', wanted);
         ELSIF EXISTS (SELECT FROM pg_roles WHERE rolname = wanted
```

## The worker

```ts
const { mail, sms } = integrations();
const outbox = createOutbox({ query, mail, sms }); // lib/server/outbox.ts
await outbox.sendDue({ signal });                  // again after a pause, for example every 15 seconds
```

`query` must save each statement by itself (its own transaction), on the login in `sq_worker`. In one long transaction
the claim would not be saved before the message leaves, and a notice could go out twice. `appDatabase()` of `db.ts`
refuses this login, so it needs the connection of `worker-db.ts`. `sendDue` rejects when the database is away.

## Decisions to confirm

- An unclear answer (the server went silent after it had the text, or a sender died) is never sent again. The notice may
  then be lost, and its row says `failed`, `unanswered`. The other choice could send twice.
- Pauses: 1 minute, 5 minutes, 30 minutes, 2 hours, 6 hours. The sixth failure ends it. After two days it is no news.
- Rows from before the migration become `off`, so that connecting mail sends no old notices.
- Without a chosen language: a mail has both, an SMS only Arabic, because each part of an SMS costs money.
- The test SMS uses Mailpit's HTTP send API, because its setting is the address of the page.
- `smtp://` to a server elsewhere must offer STARTTLS, else nothing is sent. `smtps://` is encrypted from the start.

## After the join (my own later edits)

- The comments at the top of `mailbox.ts` and of migration 2026-12-24-04 still say that no company is connected. Only the
  first may be edited.
- `SOUQAK_LOCAL_MAILBOX` can go once every setup uses `SOUQAK_SMTP_URL`.
- A test of the account routes and the phone route with the fake SMTP server and the fake Mailpit.
- `contactInbox` in `request.ts` (a changed mail address) still has no mailbox.

## Checked with the patch, in a copy outside this branch

Type check. Unit tests of integrations, profile, mail, SMS and outbox: 58 of 58. All 59 migrations as the pilot owner, and
the pilot list. `outbox-native` on PostgreSQL 17.12. The older tests of notifications, manufacturing, messages,
registration and profile: 91 of 91. Not run: the build, the other database tests, a real Mailpit.
