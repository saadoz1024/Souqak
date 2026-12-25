// Embedded PostgreSQL. Run with: node --test tests/outbox.mjs
// Two real connections at the same moment are in tests/outbox-native.mjs: this database has only one.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";
import { createOutbox, notSent, readSmsPerDay } from "../lib/server/outbox.ts";

test("the outbox", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE migrator; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_accounts; CREATE ROLE sq_app; CREATE ROLE app_login IN ROLE sq_app;
    CREATE ROLE sq_worker; CREATE ROLE sq_payments; CREATE ROLE worker_login IN ROLE sq_worker;
    GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
    GRANT sq_publish TO migrator WITH INHERIT FALSE, SET TRUE;`);
  const { rows: [{ name: database }] } = await db.query("SELECT current_database() AS name");
  await db.exec(`ALTER DATABASE ${database} OWNER TO migrator; SET ROLE migrator`);
  const all = async (sql, values) => (await db.query(sql, values)).rows;

  const people = {};
  /** Someone with an account, and with these fields in the profile. */
  async function person(name, { email = `${name}@example.com`, phone = null, language = null } = {}) {
    people[name] = randomUUID();
    await db.query("INSERT INTO souqak.identities (user_id) VALUES ($1)", [people[name]]);
    await db.query(`INSERT INTO auth_private.accounts (id, email_key, salt, hash, kdf_n, kdf_r, kdf_p)
      VALUES ($1,$2,$3,$4,32768,8,1)`, [people[name], createHash("sha256").update(`${name}@example.com`).digest("hex"),
      Buffer.alloc(16), Buffer.alloc(64)]);
    await db.query("UPDATE souqak.shopper_profiles SET email=$2, phone=$3, language=$4 WHERE account_id=$1",
      [people[name], email, phone, language]);
  }
  const tell = (name, kind, subject, vals = {}, more = {}) => db.query(`SELECT souqak.notify($1,$2,person => $3,
    vals => $4::jsonb, business => $5, permission => $6)`,
    [kind, subject, people[name], JSON.stringify(vals), more.business ?? null, more.permission ?? null]);
  const rows = subject => all(`SELECT o.* FROM souqak.simulated_outbox o JOIN souqak.notifications n
    ON n.id = o.notification_id WHERE n.subject_id=$1 ORDER BY o.channel`, [subject]);
  const states = async subject => (await rows(subject)).map(row => [row.channel, row.state, row.reason].filter(Boolean).join(" "));
  const only = async subject => (await rows(subject)).find(row => row.channel === "email");
  /** As if this much time had passed for one row. */
  const wait = (subject, time) => db.query(`UPDATE souqak.simulated_outbox o SET due_at = o.due_at - $2::interval,
    claimed_at = o.claimed_at - $2::interval, send_after = o.send_after - $2::interval
    FROM souqak.notifications n WHERE n.id = o.notification_id AND n.subject_id=$1`, [subject, time]);

  // The files up to the outbox, then rows from before it, then the outbox and whatever follows.
  const migrations = new URL("../db/migrations/", import.meta.url);
  const files = [];
  for (const name of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort())
    files.push(await readFile(new URL(name, migrations), "utf8"));
  const outboxFile = files.findIndex(text => text.includes("CREATE FUNCTION souqak.claim_outbox("));
  for (const text of files.slice(0, outboxFile)) await db.exec(text);
  await db.exec("RESET ROLE");
  await person("early");
  await tell("early", "account.password.changed", "old-news");
  await db.exec("SET ROLE migrator");
  for (const text of files.slice(outboxFile)) await db.exec(text);
  await db.exec("RESET ROLE; INSERT INTO souqak.stores VALUES ('shop-a',true)");
  // One channel for each notice, so that every case below counts one row. One case opens the others.
  await db.exec("UPDATE souqak.notification_kinds SET email=true, sms=false, push=false");

  /** Each statement in its own transaction and as this login, as the connection of the worker does it. One after the
   * other, because this database has one connection and the login belongs to all of it. */
  let last = Promise.resolve();
  const asLogin = login => (sql, values) => {
    const answer = last.then(async () => {
      await db.exec(`SET SESSION AUTHORIZATION ${login}`);
      try {
        const { rows } = await db.query(sql, values);
        return { rows, rowCount: rows.length };
      } finally {
        await db.exec("SET SESSION AUTHORIZATION postgres");
      }
    });
    last = answer.catch(() => {});
    return answer;
  };
  const query = asLogin("worker_login");
  const mails = [], texts = [];
  let trouble = null;
  const mail = { ready: async () => true, async send(message) {
    await pause(1); // Lets the other sender in between.
    if (trouble) throw trouble;
    mails.push(message);
  } };
  const sms = { async send(phone, text) { texts.push([phone, text]); } };
  const sender = () => createOutbox({ query, mail, sms, smsPerDay: 10 });
  const mailsTo = name => mails.filter(message => message.to === `${name}@example.com`).length;
  t.mock.method(console, "error", () => {});

  await t.test("rows from before the sender are never sent", async () => {
    assert.deepEqual(await sender().sendDue(), { sent: 0, later: 0, failed: 0 });
    assert.deepEqual(await states("old-news"), ["email off", "push off", "sms off"]);
  });

  await t.test("the same notice is never sent twice, with two senders at once", async () => {
    const names = Array.from({ length: 20 }, (_, n) => `buyer${n}`);
    for (const name of names) {
      await person(name);
      await tell(name, "account.password.changed", "twice");
    }
    const [one, two] = await Promise.all([sender().sendDue(), sender().sendDue()]);
    assert.ok(one.sent && two.sent, "both senders worked");
    for (const name of names) assert.equal(mailsTo(name), 1, name);
    assert.equal(one.sent + two.sent, 20);
    await sender().sendDue();
    assert.equal(mails.length, 20);
    assert.ok((await states("twice")).every(state => state === "email sent"));
  });

  await t.test("a push notice is never sent and says off", async () => {
    await person("pusher", { phone: "+966500000021", language: "en" });
    await db.query("UPDATE souqak.notification_kinds SET sms=true, push=true WHERE kind='shop.order.shipped'");
    await tell("pusher", "shop.order.shipped", "three-ways", { number: "7" });
    await sender().sendDue();
    assert.deepEqual(await states("three-ways"), ["email sent", "push off", "sms sent"]);
    assert.deepEqual(texts, [["+966500000021", "Souqak: Your order 7 was shipped."]]);
    assert.deepEqual((await query("SELECT souqak.claim_outbox('{push}') AS notice")).rows, [{ notice: null }]);
    await assert.rejects(db.query("UPDATE souqak.simulated_outbox SET state='sent' WHERE channel='push'"), /check constraint/);
  });

  await t.test("a failed try is repeated after growing pauses, and six are the end", async () => {
    await person("unlucky");
    await tell("unlucky", "account.password.changed", "retry");
    trouble = notSent("SMTP_451", "later");
    for (const minutes of [1, 5, 30, 120, 360]) {
      assert.equal((await sender().sendDue()).later, 1);
      const row = await only("retry");
      assert.equal(row.state, "waiting");
      assert.equal(Math.round((row.due_at - Date.now()) / 60_000), minutes);
      assert.equal((await sender().sendDue()).later, 0, "not before the pause is over");
      await wait("retry", `${minutes} minutes`);
    }
    await sender().sendDue();
    assert.deepEqual(await states("retry"), ["email failed tries"]);

    await tell("unlucky", "account.key.created", "recovers");
    await sender().sendDue();
    trouble = null;
    await wait("recovers", "1 minute");
    assert.equal((await sender().sendDue()).sent, 1);
    assert.deepEqual([await states("recovers"), mailsTo("unlucky")], [["email sent"], 1]);
  });

  await t.test("a refusal and an unclear answer are never repeated", async () => {
    await person("unclear");
    for (const outcome of ["refused", "unanswered"]) {
      trouble = notSent("SMTP_X", outcome);
      await tell("unclear", "account.password.changed", outcome);
      await sender().sendDue();
      trouble = null;
      await wait(outcome, "1 day");
      await sender().sendDue();
      assert.deepEqual(await states(outcome), [`email failed ${outcome}`]);
    }
    assert.equal(mailsTo("unclear"), 0);
  });

  await t.test("a sender that stops halfway leaves a notice nobody sends again, and a late answer still counts", async () => {
    await person("halfway");
    await tell("halfway", "account.password.changed", "halfway");
    const { rows: [{ notice }] } = await query("SELECT souqak.claim_outbox('{email}') AS notice");
    assert.equal(notice.address, "halfway@example.com");
    await sender().sendDue();
    assert.deepEqual(await states("halfway"), ["email sending"]);
    await wait("halfway", "11 minutes");
    await sender().sendDue();
    assert.deepEqual([await states("halfway"), mailsTo("halfway")], [["email failed unanswered"], 0]);
    const mark = async claim => (await query("SELECT souqak.mark_outbox_sent($1,$2) AS done", [notice.id, claim])).rows[0].done;
    assert.equal(await mark(randomUUID()), false, "only the claim that sent it");
    assert.equal(await mark(notice.claim), true);
    assert.deepEqual(await states("halfway"), ["email sent"]);
  });

  await t.test("quiet hours count at the moment of sending, and only safety passes", async () => {
    await person("sleeper");
    await tell("sleeper", "shop.order.placed", "sleep", { number: "9" });
    const quiet = async (from, to) => db.query(`INSERT INTO souqak.notification_settings (person_id, quiet, quiet_from, quiet_to)
      VALUES ($1, true, ((now() AT TIME ZONE 'Asia/Riyadh') + $2::interval)::time, ((now() AT TIME ZONE 'Asia/Riyadh') + $3::interval)::time)
      ON CONFLICT (person_id) DO UPDATE SET quiet_from=excluded.quiet_from, quiet_to=excluded.quiet_to`, [people.sleeper, from, to]);
    // Queued before the person asked for quiet, so only the sender can keep it.
    await quiet("-2 hours", "2 hours");
    await tell("sleeper", "account.password.changed", "safety");
    await sender().sendDue();
    assert.deepEqual([await states("safety"), await states("sleep")], [["email sent"], ["email waiting"]]);
    const row = await only("sleep");
    assert.equal(Math.round((row.due_at - Date.now()) / 60_000), 120);
    assert.equal(row.tries, 0, "waiting is not a try");
    await quiet("-4 hours", "-1 minute");
    await wait("sleep", "2 hours");
    await sender().sendDue();
    assert.deepEqual(await states("sleep"), ["email sent"]);
  });

  await t.test("nothing goes to an address that is not the person's, or about a store they left", async () => {
    await person("moved", { email: "before@example.com" });
    await person("nameless", { email: null });
    await tell("moved", "account.password.changed", "moved");
    await tell("nameless", "account.password.changed", "nameless");
    await person("clerk");
    await db.query("INSERT INTO souqak.memberships VALUES ($1,'shop-a',true,'{vendor.order.read}')", [people.clerk]);
    for (const subject of ["still-there", "gone"]) {
      await tell("clerk", "vendor.order.new", subject, { number: "3" }, { business: "shop-a", permission: "vendor.order.read" });
      if (subject === "gone") await db.query("UPDATE souqak.memberships SET active=false WHERE user_id=$1", [people.clerk]);
      await sender().sendDue();
    }
    const mailState = async subject => (await only(subject)).reason ?? (await only(subject)).state;
    assert.deepEqual([await mailState("moved"), await mailState("nameless"), await mailState("still-there"), await mailState("gone")],
      ["address", "address", "sent", "withdrawn"]);
    assert.equal(mails.some(message => message.to === "before@example.com"), false);
  });

  await t.test("a notice older than two days is no news any more", async () => {
    await person("late");
    await tell("late", "account.password.changed", "stale");
    await wait("stale", "49 hours");
    await sender().sendDue();
    assert.deepEqual([await states("stale"), mailsTo("late")], [["email failed expired"], 0]);
  });

  await t.test("a notice on a channel that nobody serves ends too, and does not stay in front of the others", async () => {
    await person("textless", { phone: "+966500000022" });
    await db.query("UPDATE souqak.notification_kinds SET email=false, sms=true, push=false WHERE kind='shop.order.shipped'");
    await tell("textless", "shop.order.shipped", "no-company", { number: "8" });
    const { sendDue } = createOutbox({ query, mail, sms: null, smsPerDay: 10 });
    await sendDue();
    assert.deepEqual(await states("no-company"), ["sms waiting"], "a company may still come");
    await wait("no-company", "49 hours");
    await sendDue();
    assert.deepEqual(await states("no-company"), ["sms failed expired"]);
  });

  await t.test("that the address changed goes to the old one, before and after the next sign-in", async () => {
    for (const name of ["changed", "changed-and-back-in"]) {
      await person(name);
      const now = `new-${name}@example.com`;
      await db.query("UPDATE auth_private.accounts SET email_key=$2 WHERE id=$1",
        [people[name], createHash("sha256").update(now).digest("hex")]);
      if (name !== "changed") await db.query("UPDATE souqak.shopper_profiles SET email=$2 WHERE account_id=$1", [people[name], now]);
      await sender().sendDue();
      assert.equal(mailsTo(name), 1, name);
      assert.equal(mailsTo("new-" + name), 0, name);
      assert.deepEqual(await all("SELECT state, address FROM souqak.simulated_outbox WHERE person_id=$1 AND channel='email'",
        [people[name]]), [{ state: "sent", address: null }], "the old address is not kept");
    }
  });

  await t.test("one person gets ten SMS a day, two of them only for safety, and what was not taken does not count", async () => {
    const phone = "+966500000033", got = () => texts.filter(([to]) => to === phone).length;
    await person("busy", { phone });
    await db.query("UPDATE souqak.notification_kinds SET email=false, sms=true, push=false WHERE kind='shop.order.shipped'");
    await db.query("UPDATE souqak.notification_kinds SET sms=true WHERE kind='account.password.changed'");
    const order = subject => tell("busy", "shop.order.shipped", subject, { number: "9" });
    await order("not-taken");
    await createOutbox({ query, mail, smsPerDay: 10, sms: { async send() { throw notSent("SMS_DOWN", "later"); } } }).sendDue();
    await wait("not-taken", "1 hour");
    for (let n = 1; n <= 9; n++) await order("order-" + n);
    await Promise.all([sender().sendDue(), sender().sendDue()]);
    assert.equal(got(), 8);
    assert.deepEqual([await states("not-taken"), await states("order-9")], [["sms sent"], ["sms failed limit"]]);
    for (let n = 1; n <= 3; n++) await tell("busy", "account.password.changed", "password-" + n);
    await sender().sendDue();
    assert.equal(got(), 10);
    assert.deepEqual(await states("password-3"), ["email sent", "sms failed limit"]);

    await db.query("UPDATE souqak.simulated_outbox SET claimed_at = claimed_at - interval '1 day' WHERE person_id=$1", [people.busy]);
    await order("next-day");
    await sender().sendDue();
    assert.equal(got(), 11);
    await order("none-allowed");
    await createOutbox({ query, mail, sms, smsPerDay: 0 }).sendDue();
    assert.equal(got(), 11);
  });

  await t.test("the limit is a setting", () => {
    assert.deepEqual([undefined, "", "0", "25"].map(text => readSmsPerDay({ SOUQAK_SMS_PER_DAY: text })), [10, 10, 0, 25]);
    for (const text of ["ten", "-1", "1.5", "1000"])
      assert.throws(() => readSmsPerDay({ SOUQAK_SMS_PER_DAY: text }), { code: "SOUQAK_SMS_PER_DAY" }, text);
  });

  await t.test("only the worker may claim and mark, and it reads no table", async () => {
    const calls = ["SELECT souqak.claim_outbox('{email}')", "SELECT souqak.mark_outbox_sent(1, gen_random_uuid())",
      "SELECT souqak.mark_outbox_failed(1, gen_random_uuid(), 'later')"];
    for (const sql of calls) {
      await assert.rejects(asLogin("app_login")(sql), /permission denied for function/, sql);
      await query(sql);
    }
    for (const sql of ["SELECT * FROM souqak.simulated_outbox", "SELECT * FROM souqak.shopper_profiles",
      "SELECT souqak.notify('account.password.changed','x',person => 'x')"])
      await assert.rejects(query(sql), /permission denied/, sql);
    await assert.rejects(query("SELECT souqak.mark_outbox_failed(1, gen_random_uuid(), 'perhaps')"), /later, refused or unanswered/);
  });
});
