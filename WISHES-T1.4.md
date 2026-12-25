# T1.4 mail, SMS and outbox: what I need changed in existing files

Stands on the second trial 4f56a7a4. Done there: the migration has its trial number (`2027-01-10-02-outbox.sql`, with its line in
`db/pilot/migrations.json`), nodemailer 11.1.0 is a dependency, and `isLocal` of `integrations.ts` is T1.3a's.

## The changes, as one patch

It applies to 4f56a7a4 with save/ready-t1.4 and save/ready-t1.6 merged. T1.6 brings `integrations()`, which it needs:
`sed -n '/^```diff$/,/^```$/p' WISHES-T1.4.md | sed '1d;$d' | git apply`

- `integrations.ts`: the two factories. Hand them over as they are (`make: smtpMail`, `make: testSms`). A wrapper such as
  `settings => smtpMail(settings)` loses the origin. The type check then refuses it, and Mailpit is refused everywhere.
- `tests/integrations.test.ts`: a public app cannot start with Mailpit. It goes through the real factories.
- `mailbox.ts` and `request.ts`: codes for accounts go through SMTP when it is set, else to the local mailbox as before.
  This way goes round the check of `localMailbox()`, so `smtpMail()` has its own.
- The phone route: the code goes by SMS when SMS is set. `profile.ts` itself needs no change.
- `tests/outbox-native.mjs`: four senders on four real connections. `native-server.mjs` hands out its connection for it.

```diff
diff --git a/app/api/account/profile/phone/route.ts b/app/api/account/profile/phone/route.ts
index 229037b9..a32d4815 100644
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
diff --git a/lib/server/integrations.ts b/lib/server/integrations.ts
index 1297462c..6cbaf5cc 100644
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
 
@@ -173,14 +175,14 @@ const scanner: Block<VirusScanner, ScannerSettings> = {
   needs: { address: "SOUQAK_CLAMAV" },
 };
 
-// Mail (T1.4): import the factory here and add `make`.
+// Mail (T1.4).
 const mail: Block<Mail, MailSettings> = {
-  needs: { url: "SOUQAK_SMTP_URL", from: "SOUQAK_MAIL_FROM" },
+  needs: { url: "SOUQAK_SMTP_URL", from: "SOUQAK_MAIL_FROM" }, make: smtpMail,
 };
 
-// SMS (T1.4): import the factory here and add `make`. A real company is one more entry.
+// SMS (T1.4). A real company is one more entry.
 const sms: Companies<Sms> = {
-  test: { needs: { url: "SOUQAK_SMS_URL" } } satisfies Block<Sms, SmsTestSettings>,
+  test: { needs: { url: "SOUQAK_SMS_URL" }, make: testSms } satisfies Block<Sms, SmsTestSettings>,
 };
 
 // Payment (T1.5): import the factory here and add `make`. A real company is one more entry.
diff --git a/lib/server/mailbox.ts b/lib/server/mailbox.ts
index 49cdab9c..d0d14b8e 100644
--- a/lib/server/mailbox.ts
+++ b/lib/server/mailbox.ts
@@ -8,6 +8,7 @@
 import { setTimeout as pause } from "node:timers/promises";
 import type { Purpose } from "./account-store.ts";
 import type { CodeRules } from "./auth.ts";
+import type { Mail } from "./integrations.ts";
 
 type Env = Record<string, string | undefined>;
 
@@ -23,6 +24,22 @@ const texts: Record<Purpose, readonly [subject: string, line: string]> = {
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
index 1e01bb07..29fe3e2a 100644
--- a/lib/server/request.ts
+++ b/lib/server/request.ts
@@ -10,7 +10,8 @@ import { privateActions, type Membership } from "../membership.ts";
 import type { CodeRules, StoredAuth } from "./auth.ts";
 import { appDatabase, type Database, type Query } from "./db.ts";
 import { createAccountSecurity, type AccountSecurity } from "./security.ts";
-import { localMailbox, readCodeRules } from "./mailbox.ts";
+import { integrations } from "./integrations.ts";
+import { codeMailbox, localMailbox, readCodeRules } from "./mailbox.ts";
 import { rememberEmail } from "./profile.ts";
 import { WrongAccount } from "./route.ts";
 import { deviceCookie, sessionCookie, type Cookie } from "./session-cookie.ts";
@@ -206,8 +207,9 @@ export async function accounts(): Promise<Accounts | null> {
   if (!database) return null;
   if (shared.souqakAccounts?.database !== database) {
     const settings = readSettings(process.env);
-    // No mail company is connected yet, so a code cannot leave this computer.
-    const mailbox = localMailbox(process.env, settings.origin!);
+    const { mail } = integrations();
+    // Without a mail server a code cannot leave this computer.
+    const mailbox = mail ? codeMailbox(mail) : localMailbox(process.env, settings.origin!);
     const codes = { ...readCodeRules(process.env), ready: mailbox?.ready };
     const noMailbox = () => { throw new Error("No mailbox is connected"); };
     shared.souqakAccounts = { database, accounts: createAccounts(database, settings,
diff --git a/tests/fixtures/native-server.mjs b/tests/fixtures/native-server.mjs
index 6465a5d9..59bbe642 100644
--- a/tests/fixtures/native-server.mjs
+++ b/tests/fixtures/native-server.mjs
@@ -74,5 +74,6 @@ export async function startServer(t) {
     password: appPassword }, a.id, b.id);
   pool = new pg.Pool({ ...connection, user: "souqak_app", password: appPassword, max: 4,
     options: "-c jit=off" }); // As lib/server/db.ts does.
-  return { a, b, db: createDatabase(pool), admin: async (sql, values) => (await admin.query(sql, values)).rows };
+  return { a, b, db: createDatabase(pool), connection: { ...connection, password: appPassword },
+    admin: async (sql, values) => (await admin.query(sql, values)).rows };
 }
diff --git a/tests/integrations.test.ts b/tests/integrations.test.ts
index ab5f6351..a05a546c 100644
--- a/tests/integrations.test.ts
+++ b/tests/integrations.test.ts
@@ -154,6 +154,17 @@ test("a test version never calls itself connected", () => {
   assert.deepEqual(readIntegrations({ SOUQAK_DELIVERY: "test" }).states, { ...off, delivery: "test" });
 });
 
+test("a public app cannot start with Mailpit, for mails or for SMS", () => {
+  const mail = { SOUQAK_SMTP_URL: "smtp://mailpit:1025", SOUQAK_MAIL_FROM: "a@souqak.invalid" };
+  const sms = { SOUQAK_SMS: "test", SOUQAK_SMS_URL: "http://mailpit:8025" };
+  const { states } = readIntegrations({ ...mail, ...sms, SOUQAK_ORIGIN: "http://127.0.0.1:3000" });
+  assert.deepEqual(states, { ...off, mail: "test", sms: "test" });
+  for (const origin of [{}, { SOUQAK_ORIGIN: "https://souqak.example.com" }]) {
+    refuses({ ...mail, ...origin }, ["SOUQAK_SMTP_URL"]);
+    refuses({ ...sms, ...origin }, ["SOUQAK_SMS"]);
+  }
+});
+
 test("a wrong address stops the start and is not repeated", () => {
   for (const url of ["invented", "https://invented:invented@mail.example", "smtp://invented:invented@:x"])
     refuses({ SOUQAK_SMTP_URL: url, SOUQAK_MAIL_FROM: "a@souqak.invalid" }, ["SOUQAK_SMTP_URL"], { ...parts,
diff --git a/tests/outbox-native.mjs b/tests/outbox-native.mjs
new file mode 100644
index 00000000..e9db2931
--- /dev/null
+++ b/tests/outbox-native.mjs
@@ -0,0 +1,35 @@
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
+  await admin(`CREATE ROLE souqak_worker LOGIN PASSWORD '${connection.password}' IN ROLE sq_worker`);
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
+      createOutbox({ query: (sql, values) => pool.query(sql, values), mail: null, sms, smsPerDay: 10 }).sendDue({ most: 1000 })));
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

## The worker

```ts
const { mail, sms } = integrations();
const outbox = createOutbox({ query, mail, sms, smsPerDay: readSmsPerDay(process.env) }); // lib/server/outbox.ts
await outbox.sendDue({ signal });                  // again after a pause, for example every 15 seconds
```

`query` must save each statement by itself (its own transaction), on the login in `sq_worker`. In one long transaction
the claim would not be saved before the message leaves, and a notice could go out twice. `appDatabase()` of `db.ts`
refuses this login, so it needs the connection of `worker-db.ts`. `sendDue` rejects when the database is away.

## Decisions to confirm

- An unclear answer (the server went silent after it had the text, or a sender died) is never sent again. The notice may
  then be lost, and its row says `failed`, `unanswered`. The other choice could send twice.
- SMS cost: one person gets at most 10 SMS in 24 hours (`SOUQAK_SMS_PER_DAY`). A fifth is kept for safety, so that a store
  with many orders still hears that its password changed. Over the limit the row says `failed`, `limit`, and the notice
  stays in the app and in the mail. Codes for a phone number have limits of their own and do not count here.
- `vendor.order.new` keeps SMS on by default: it is the one a vendor must act on. For the owner, before a company is
  connected: `vendor.order.confirmed` and `vendor.payment.received` have it on too, so three orders can use up the day,
  and every member of the store with the permission gets their own.
- `account.email.changed` goes by mail to the old address only. It is kept in the row until that ends. When the app never
  kept an address for the account, the row says `failed`, `address`.
- What the mail server answers counts 10 minutes, a no 1 minute. The limit of requests counts before it is asked.
- Mailpit, for mails (`smtp://mailpit`) and for SMS (`SOUQAK_SMS=test`), needs a `SOUQAK_ORIGIN` on this computer, also for the
  worker. So a real mail server beside a public app (a name without a dot, or localhost) is refused too: give it a full name.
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

The joined code 4f56a7a4 with T1.4 and T1.6, this patch and points 1 to 4 of WISHES-T1.6.md. Type check. `npm test`: 879 of 880, one
skipped. `registration.mjs`, `delivery.mjs` and `wrong-account.mjs`. `outbox-native.mjs` on PostgreSQL 17.12, green. It stays
green without `SKIP LOCKED` and without any row lock in the claim, so it was not seen red and proves nothing about those. Not run: the build, the other database tests, the browser, a real Mailpit.
