// Embedded PostgreSQL. Run with: node --test tests/notifications.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { notify } from "../lib/server/notifications.ts";

// Only until 2026-12-23-permissions.sql is in this tree. Then delete it.
const permissionsStandIn = `
  CREATE TABLE souqak.permissions (name text PRIMARY KEY, kind text NOT NULL);
  INSERT INTO souqak.permissions VALUES ('vendor.catalog.read','business'), ('supplier.order.read','business');
  CREATE FUNCTION souqak.shopper_allowed(permission text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT souqak.request_user() IS NOT NULL AND EXISTS (
      SELECT FROM souqak.permissions p WHERE p.name = permission AND p.kind = 'shopper')
  $$;`;

const members = {
  owner: ["shop-a", true, ["vendor.catalog.read", "supplier.order.read"]],
  clerk: ["shop-a", true, ["vendor.catalog.read"]],
  left: ["shop-a", false, ["supplier.order.read"]],
  other: ["shop-b", true, ["supplier.order.read"]],
};
const orders = { business: "shop-a", permission: "supplier.order.read" };

test("notifications", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE migrator; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_app; CREATE ROLE app_login IN ROLE sq_app;
    GRANT sq_guest, sq_member, sq_shopper TO sq_app WITH INHERIT TRUE, SET FALSE;
    GRANT sq_publish TO migrator WITH INHERIT FALSE, SET TRUE;`);
  const { rows: [{ name: database }] } = await db.query("SELECT current_database() AS name");
  await db.exec(`ALTER DATABASE ${database} OWNER TO migrator; SET ROLE migrator`);
  const migrations = new URL("../db/migrations/", import.meta.url);
  const files = (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort();
  for (const file of files) {
    if (file.endsWith("-notifications.sql") && !files.some(name => name.endsWith("-permissions.sql")))
      await db.exec(permissionsStandIn);
    await db.exec(await readFile(new URL(file, migrations), "utf8"));
  }
  await db.exec("RESET ROLE; INSERT INTO souqak.stores VALUES ('shop-a',true),('shop-b',true)");
  for (const name of ["shopper", "quiet", ...Object.keys(members)])
    await db.query("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
  for (const [name, [store, active, permissions]] of Object.entries(members))
    await db.query("INSERT INTO souqak.memberships VALUES ($1,$2,$3,$4)", [name, store, active, permissions]);

  // What lib/server/db.ts does: one shared login, the person and business set for one transaction.
  async function as(person, work, business = "") {
    await db.exec("SET SESSION AUTHORIZATION app_login");
    try {
      return await db.transaction(async tx => {
        await tx.query("SELECT set_config('souqak.person_id',$1,true), set_config('souqak.merchant_id',$2,true)",
          [person, business]);
        return work(async (sql, values) => {
          const { rows, affectedRows } = await tx.query(sql, values);
          return { rows, rowCount: affectedRows ?? null };
        });
      });
    } finally {
      await db.exec("SET SESSION AUTHORIZATION postgres");
    }
  }
  const tell = (notice, person = "shopper") => as(person, query => notify(query, notice));
  const all = async (sql, values) => (await db.query(sql, values)).rows;
  const saved = async subject => (await all(
    "SELECT person_id FROM souqak.notifications WHERE subject_id=$1 ORDER BY person_id", [subject])).map(r => r.person_id);
  const outbox = subject => all(`SELECT o.* FROM souqak.simulated_outbox o
    JOIN souqak.notifications n ON n.id = o.notification_id WHERE n.subject_id=$1 ORDER BY o.person_id, o.channel`, [subject]);

  await t.test("each fixed text can be told, in both languages and with its values", async () => {
    const kinds = await all("SELECT kind, area, souqak.notice_slots(text_en) AS slots FROM souqak.notification_kinds");
    assert.ok(kinds.length > 60);
    const given = { number: "A-1243", amount: { minor: 123456, currency: "SAR" }, count: 3, percent: 12 };
    await db.exec("UPDATE souqak.notification_kinds SET push = true");
    for (const { kind, area, slots } of kinds) {
      const personal = area === "account" || area === "shop";
      const values = Object.fromEntries(slots.map(slot => [slot, given[slot]]));
      assert.equal(await tell({ to: personal ? { person: "shopper" } : orders, kind, subject: "every-kind", values }), 1, kind);
    }
    const texts = await outbox("every-kind");
    for (const row of texts) {
      for (const text of [row.title_ar, row.title_en, row.text_ar, row.text_en]) assert.doesNotMatch(text, /[{}]/);
      assert.match(row.title_ar + row.text_ar, /^[^A-Za-z]*(A-1243)?[^A-Za-z]*$/);
      assert.doesNotMatch(row.title_en + row.text_en, /[\u0600-\u06ff]/);
    }
    assert.ok(texts.some(row => row.text_en === "We received SAR 1,234.56 for your order A-1243."));
    assert.ok(texts.some(row => row.text_ar === "استلمنا \u20661,234.56\u2069 ر.س لطلبك رقم \u2066A-1243\u2069."));
    assert.ok(texts.some(row => row.text_en === "12% of request A-1243 is complete."));
  });

  await t.test("a step that runs twice tells once, a new step tells again", async () => {
    const notice = { to: { person: "shopper" }, kind: "shop.message.new", subject: "talk-1", step: "message-1" };
    assert.equal(await tell(notice), 1);
    assert.equal(await tell(notice), 0);
    assert.equal((await outbox("talk-1")).length, 1);
    assert.equal(await tell({ ...notice, step: "message-2" }), 1);
    assert.deepEqual(await saved("talk-1"), ["shopper", "shopper"]);
  });

  await t.test("a business notice reaches only its active members who hold the permission", async () => {
    const notice = { to: orders, kind: "supplier.order.new", subject: "order-1", values: { number: "1" } };
    assert.equal(await tell(notice), 1);
    assert.deepEqual(await saved("order-1"), ["owner"]);
    assert.equal(await tell({ ...notice, subject: "order-2", to: { ...orders, permission: "vendor.catalog.read" } }), 2);
    assert.deepEqual(await saved("order-2"), ["clerk", "owner"]);
    const one = { ...orders, permission: "vendor.catalog.read", person: "clerk" };
    assert.equal(await tell({ ...notice, subject: "order-3", to: one }), 1);
    assert.equal(await tell({ ...notice, subject: "order-4", to: { ...orders, person: "clerk" } }), 0);
    const [row] = await all("SELECT caused_by, merchant_id, read_at FROM souqak.notifications WHERE subject_id='order-1'");
    assert.deepEqual(row, { caused_by: "shopper", merchant_id: "shop-a", read_at: null });
  });

  await t.test("a mistake in the call throws and saves nothing", async () => {
    const good = { to: { person: "shopper" }, kind: "shop.order.shipped", subject: "bad", values: { number: "7" } };
    for (const [wrong, reason] of [
      [{ kind: "shop.order.lost" }, /Unknown notification kind/],
      [{ to: orders }, /needs one person/],
      [{ kind: "supplier.order.new" }, /known business/],
      [{ kind: "supplier.order.new", to: { ...orders, business: "nowhere" } }, /known business/],
      [{ kind: "supplier.order.new", to: { ...orders, permission: "shopper.notification.read" } }, /known business/],
      [{ to: { person: "nobody" } }, /foreign key/],
      [{ values: {} }, /exactly these values/],
      [{ values: { number: "7", count: 1 } }, /exactly these values/],
      [{ values: { number: "win a prize" } }, /wrong value/],
      [{ values: { number: null } }, /wrong value/],
      [{ subject: "two words" }, /subject_id/],
    ]) await assert.rejects(tell({ ...good, ...wrong }), reason, JSON.stringify(wrong));
    const money = { to: { person: "shopper" }, kind: "shop.refund.sent", subject: "bad" };
    for (const amount of [{ minor: 1.5, currency: "SAR" }, { minor: 5, currency: "USD" }, { minor: -5, currency: "SAR" },
      { minor: 5, currency: "SAR", note: "hello" }, 5])
      await assert.rejects(tell({ ...money, values: { number: "7", amount } }), /wrong value/, JSON.stringify(amount));
    assert.deepEqual(await saved("bad"), []);
  });

  await t.test("nothing is left when the step itself fails", async () => {
    const notice = { to: { person: "shopper" }, kind: "shop.order.shipped", subject: "undone", values: { number: "8" } };
    await assert.rejects(as("shopper", async query => {
      assert.equal(await notify(query, notice), 1);
      throw Error("the step failed");
    }), /the step failed/);
    assert.deepEqual([await saved("undone"), await outbox("undone")], [[], []]);
    assert.equal(await tell(notice), 1, "the next try still tells");
  });

  await t.test("a kind that is switched off is not told, but money and safety always are", async () => {
    await db.exec(`INSERT INTO souqak.notification_settings (person_id) VALUES ('quiet');
      INSERT INTO souqak.notification_choices (person_id, kind, enabled, email, sms, push) VALUES
        ('quiet','shop.order.shipped',false,NULL,NULL,NULL), ('quiet','shop.payment.failed',false,false,false,false),
        ('quiet','account.password.changed',false,false,false,false), ('quiet','shop.order.placed',NULL,false,true,false)`);
    const to = { person: "quiet" };
    const values = { number: "9" };
    assert.equal(await tell({ to, kind: "shop.order.shipped", subject: "off", values }), 0);
    assert.equal(await tell({ to, kind: "shop.payment.failed", subject: "money", values }), 1);
    assert.deepEqual(await outbox("money"), []);
    assert.equal(await tell({ to, kind: "account.password.changed", subject: "quiet" }), 1);
    assert.deepEqual((await outbox("quiet")).map(row => row.channel), ["email"]);
    assert.equal(await tell({ to, kind: "shop.order.placed", subject: "by-sms", values }), 1);
    assert.deepEqual((await outbox("by-sms")).map(row => row.channel), ["sms"]);
  });

  await t.test("quiet hours follow the clock of Riyadh and only safety passes", async () => {
    const until = async (moment, from, to) => (await all("SELECT souqak.after_quiet_hours($1,$2,$3) AS at",
      [moment, from, to]))[0].at.toISOString();
    assert.equal(await until("2026-12-24T19:30:00Z", "22:00", "07:00"), "2026-12-25T04:00:00.000Z");
    assert.equal(await until("2026-12-24T01:00:00Z", "22:00", "07:00"), "2026-12-24T04:00:00.000Z");
    assert.equal(await until("2026-12-24T04:00:00Z", "22:00", "07:00"), "2026-12-24T04:00:00.000Z");
    assert.equal(await until("2026-12-24T06:00:00Z", "08:00", "21:00"), "2026-12-24T18:00:00.000Z");
    assert.equal(await until("2026-12-24T18:00:00Z", "08:00", "21:00"), "2026-12-24T18:00:00.000Z");
    // Two hours either side of now, so that the test passes at any time of day.
    await db.exec(`UPDATE souqak.notification_settings SET quiet=true,
      quiet_from=((now() AT TIME ZONE 'Asia/Riyadh') - interval '2 hours')::time,
      quiet_to=((now() AT TIME ZONE 'Asia/Riyadh') + interval '2 hours')::time`);
    await tell({ to: { person: "quiet" }, kind: "shop.order.placed", subject: "later", values: { number: "9" } });
    await tell({ to: { person: "quiet" }, kind: "account.key.created", subject: "at-once" });
    const [later] = await outbox("later");
    const [now] = await outbox("at-once");
    assert.ok(later.send_after - later.at > 3600_000);
    assert.equal(now.send_after - now.at, 0);
  });

  await t.test("the app login reaches no table and no helper", async () => {
    for (const sql of ["SELECT * FROM souqak.notifications", "SELECT * FROM souqak.notification_kinds",
      "SELECT * FROM souqak.simulated_outbox", "SELECT * FROM souqak.notification_choices",
      "UPDATE souqak.notifications SET read_at = now()", "DELETE FROM souqak.notification_settings",
      "SELECT * FROM souqak.notification_choices_of('quiet')", "SELECT souqak.notice_text('a','{}',true)"])
      await assert.rejects(as("shopper", query => query(sql)), /permission denied/, sql);
  });
});
