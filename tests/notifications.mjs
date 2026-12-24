// Embedded PostgreSQL. Run with: node --test tests/notifications.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createNotifications } from "../lib/server/notifications.ts";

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
    CREATE ROLE sq_shopper; CREATE ROLE sq_accounts; CREATE ROLE sq_app; CREATE ROLE app_login IN ROLE sq_app;
    CREATE ROLE sq_worker; CREATE ROLE sq_payments;
    GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
    GRANT sq_publish TO migrator WITH INHERIT FALSE, SET TRUE;`);
  const { rows: [{ name: database }] } = await db.query("SELECT current_database() AS name");
  await db.exec(`ALTER DATABASE ${database} OWNER TO migrator; SET ROLE migrator`);
  const migrations = new URL("../db/migrations/", import.meta.url);
  const files = (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort();
  for (const file of files) await db.exec(await readFile(new URL(file, migrations), "utf8"));
  // What another piece writes for its step: a function of the same owner, which the app may call.
  // A real one checks the permission and does the step first.
  await db.exec(`
    CREATE FUNCTION souqak.step_of_a_piece(notice jsonb) RETURNS integer
    LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
      SELECT souqak.notify(notice->>'kind', notice->>'subject', person => notice->>'person',
        business => notice->>'business', permission => notice->>'permission',
        vals => coalesce(notice->'vals', '{}'), step => coalesce(notice->>'step', ''))
    $$;
    REVOKE ALL ON FUNCTION souqak.step_of_a_piece(jsonb) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION souqak.step_of_a_piece(jsonb) TO sq_shopper;
    RESET ROLE; INSERT INTO souqak.stores VALUES ('shop-a',true),('shop-b',true)`);
  for (const name of ["shopper", "quiet", ...Object.keys(members)])
    await db.query("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
  for (const [name, [store, active, permissions]] of Object.entries(members))
    await db.query("INSERT INTO souqak.memberships VALUES ($1,$2,$3,$4)", [name, store, active, permissions]);

  // What lib/server/db.ts does: one shared login, the person set for one transaction.
  async function as(person, work) {
    await db.exec("SET SESSION AUTHORIZATION app_login");
    try {
      return await db.transaction(async tx => {
        await tx.query("SELECT set_config('souqak.person_id',$1,true), set_config('souqak.merchant_id','',true)",
          [person]);
        return work(async (sql, values) => (await tx.query(sql, values)).rows);
      });
    } finally {
      await db.exec("SET SESSION AUTHORIZATION postgres");
    }
  }
  const step = async (query, notice) =>
    (await query("SELECT souqak.step_of_a_piece($1::jsonb) AS told", [JSON.stringify(notice)]))[0].told;
  const tell = notice => as("shopper", query => step(query, notice));
  const all = async (sql, values) => (await db.query(sql, values)).rows;
  const saved = async subject => (await all(
    "SELECT person_id FROM souqak.notifications WHERE subject_id=$1 ORDER BY person_id", [subject])).map(r => r.person_id);
  const outbox = subject => all(`SELECT o.* FROM souqak.simulated_outbox o
    JOIN souqak.notifications n ON n.id = o.notification_id WHERE n.subject_id=$1 ORDER BY o.person_id, o.channel`, [subject]);

  await t.test("the app cannot tell anybody anything, only a function of the same owner can", async () => {
    const notice = { person: "clerk", kind: "account.password.changed", subject: "clerk" };
    const direct = "SELECT souqak.notify('account.password.changed', 'clerk', person => 'clerk')";
    await assert.rejects(as("shopper", query => query(direct)), /permission denied for function notify/);
    assert.deepEqual(await all(`SELECT rolname FROM pg_roles WHERE NOT rolsuper AND has_function_privilege(oid,
      'souqak.notify(text,text,text,text,text,jsonb,text)', 'EXECUTE')`), [{ rolname: "migrator" }]);
    await db.exec("ALTER FUNCTION souqak.step_of_a_piece(jsonb) SECURITY INVOKER");
    await assert.rejects(tell(notice), /permission denied for function notify/);
    await db.exec("ALTER FUNCTION souqak.step_of_a_piece(jsonb) SECURITY DEFINER");
    assert.deepEqual(await saved("clerk"), []);
    assert.equal(await tell(notice), 1);
    assert.deepEqual(await saved("clerk"), ["clerk"]);
  });

  await t.test("the app reaches no table and no helper", async () => {
    for (const sql of ["SELECT * FROM souqak.notifications", "SELECT * FROM souqak.notification_kinds",
      "SELECT * FROM souqak.simulated_outbox", "SELECT * FROM souqak.notification_choices",
      "UPDATE souqak.notifications SET read_at = now()", "DELETE FROM souqak.notification_settings",
      "SELECT * FROM souqak.notification_choices_of('quiet')", "SELECT souqak.notice_text('a','{}',true)"])
      await assert.rejects(as("shopper", query => query(sql)), /permission denied/, sql);
  });

  await t.test("each fixed text can be told, in both languages and with its values", async () => {
    const kinds = await all("SELECT kind, area, souqak.notice_slots(text_en) AS slots FROM souqak.notification_kinds");
    assert.ok(kinds.length > 60);
    const given = { number: "A-1243", amount: { minor: 123456, currency: "SAR" }, count: 3, percent: 12 };
    await db.exec("UPDATE souqak.notification_kinds SET push = true");
    for (const { kind, area, slots } of kinds) {
      const to = area === "account" || area === "shop" ? { person: "shopper" } : orders;
      const vals = Object.fromEntries(slots.map(slot => [slot, given[slot]]));
      assert.equal(await tell({ ...to, kind, subject: "every-kind", vals }), 1, kind);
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
    const notice = { person: "shopper", kind: "shop.message.new", subject: "talk-1", step: "message-1" };
    assert.equal(await tell(notice), 1);
    assert.equal(await tell(notice), 0);
    assert.equal((await outbox("talk-1")).length, 1);
    assert.equal(await tell({ ...notice, step: "message-2" }), 1);
    assert.deepEqual(await saved("talk-1"), ["shopper", "shopper"]);
  });

  await t.test("a business notice reaches only its active members who hold the permission", async () => {
    const notice = { ...orders, kind: "supplier.order.new", subject: "order-1", vals: { number: "1" } };
    assert.equal(await tell(notice), 1);
    assert.deepEqual(await saved("order-1"), ["owner"]);
    const wide = { ...notice, permission: "vendor.catalog.read" };
    assert.equal(await tell({ ...wide, subject: "order-2" }), 2);
    assert.deepEqual(await saved("order-2"), ["clerk", "owner"]);
    assert.equal(await tell({ ...wide, subject: "order-3", person: "clerk" }), 1);
    assert.deepEqual(await saved("order-3"), ["clerk"]);
    for (const person of ["clerk", "left", "other", "shopper"])
      assert.equal(await tell({ ...notice, subject: "order-4", person }), 0, person);
    const [row] = await all("SELECT caused_by, merchant_id, read_at FROM souqak.notifications WHERE subject_id='order-1'");
    assert.deepEqual(row, { caused_by: "shopper", merchant_id: "shop-a", read_at: null });
  });

  await t.test("a mistake in the call raises and saves nothing", async () => {
    const good = { person: "shopper", kind: "shop.order.shipped", subject: "bad", vals: { number: "7" } };
    const business = { ...orders, person: null, kind: "supplier.order.new" };
    for (const [wrong, reason] of [
      [{ kind: "shop.order.lost" }, /Unknown notification kind/],
      [{ person: null }, /needs one person/],
      [orders, /needs one person/],
      [{ ...orders, person: null }, /needs one person/],
      [{ kind: "supplier.order.new" }, /known business/],
      [{ ...business, business: "nowhere" }, /known business/],
      [{ ...business, permission: "supplier.order.lost" }, /known business/],
      [{ ...business, permission: "shopper.notification.read" }, /known business/],
      [{ person: "nobody" }, /foreign key/],
      [{ vals: {} }, /exactly these values/],
      [{ vals: { number: "7", count: 1 } }, /exactly these values/],
      [{ vals: { number: "win a prize" } }, /wrong value/],
      [{ vals: { number: null } }, /wrong value/],
      [{ subject: "two words" }, /subject_id/],
    ]) await assert.rejects(tell({ ...good, ...wrong }), reason, JSON.stringify(wrong));
    const money = { person: "shopper", kind: "shop.refund.sent", subject: "bad" };
    for (const amount of [{ minor: 1.5, currency: "SAR" }, { minor: 5, currency: "USD" }, { minor: -5, currency: "SAR" },
      { minor: 5, currency: "SAR", note: "hello" }, 5])
      await assert.rejects(tell({ ...money, vals: { number: "7", amount } }), /wrong value/, JSON.stringify(amount));
    assert.deepEqual(await saved("bad"), []);
  });

  await t.test("nothing is left when the step itself fails", async () => {
    const notice = { person: "shopper", kind: "shop.order.shipped", subject: "undone", vals: { number: "8" } };
    await assert.rejects(as("shopper", async query => {
      assert.equal(await step(query, notice), 1);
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
    const to = { person: "quiet", vals: { number: "9" } };
    assert.equal(await tell({ ...to, kind: "shop.order.shipped", subject: "off" }), 0);
    assert.equal(await tell({ ...to, kind: "shop.payment.failed", subject: "money" }), 1);
    assert.deepEqual(await outbox("money"), []);
    assert.equal(await tell({ person: "quiet", kind: "account.password.changed", subject: "quiet" }), 1);
    assert.deepEqual((await outbox("quiet")).map(row => row.channel), ["email"]);
    assert.equal(await tell({ ...to, kind: "shop.order.placed", subject: "by-sms" }), 1);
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
    await tell({ person: "quiet", kind: "shop.order.placed", subject: "later", vals: { number: "9" } });
    await tell({ person: "quiet", kind: "account.key.created", subject: "at-once" });
    const [later] = await outbox("later");
    const [now] = await outbox("at-once");
    assert.ok(later.send_after - later.at > 3600_000);
    assert.equal(now.send_after - now.at, 0);
  });

  // Part 2: reading and settings. A member acts for one business, as lib/server/db.ts names it.
  const ask = async (person, sql, values, business = "") => {
    await db.exec("SET SESSION AUTHORIZATION app_login");
    try {
      return await db.transaction(async tx => {
        await tx.query("SELECT set_config('souqak.person_id',$1,true), set_config('souqak.merchant_id',$2,true)",
          [person, business]);
        return (await tx.query(`SELECT souqak.${sql} AS answer`, values)).rows[0].answer;
      });
    } finally {
      await db.exec("SET SESSION AUTHORIZATION postgres");
    }
  };
  const list = (person, business = "", more = {}) => ask(person, "list_notifications($1,$2,$3,$4,$5,$6)",
    [business || null, more.topic ?? null, more.state ?? null, more.since ?? null, more.before ?? null,
      more.size ?? null], business);
  const unread = async (person, business = "") =>
    (await ask(person, "count_notifications($1)", [business || null], business)).unread;
  const mark = (person, business, ids, through = null, topic = null) =>
    ask(person, "mark_notifications($1,$2,$3,$4)", [business || null, ids, through, topic], business);
  const open = (person, id, business = "") => ask(person, "open_notification($1,$2)",
    [id, business || null], business);
  const fresh = async name => {
    await db.query("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
    return name;
  };
  const shipped = (person, subject) =>
    tell({ person, kind: "shop.order.shipped", subject, vals: { number: "5" } });

  await t.test("a person reads their own bell and nobody else's", async () => {
    const reader = await fresh("reader");
    const stranger = await fresh("stranger");
    await shipped(reader, "mine-1");
    await tell({ person: reader, kind: "account.password.changed", subject: reader });
    const found = await list(reader);
    assert.equal(found.outcome, "ok");
    assert.equal(found.unread, 2);
    assert.equal(found.next, null);
    assert.deepEqual(found.items.map(item => [item.kind, item.read]),
      [["account.password.changed", false], ["shop.order.shipped", false]]);
    assert.equal(found.items[1].textEn, "Your order 5 was shipped.");
    assert.ok(!JSON.stringify(found).includes("mine-1"), "the list never names the subject");
    const id = found.items[1].id;
    assert.deepEqual((await open(reader, id)).subject, { type: "order", id: "mine-1" });
    assert.equal(await unread(reader), 2, "opening does not mark it");
    assert.deepEqual((await list(stranger)).items, []);
    assert.equal((await open(stranger, id)).outcome, "missing");
    assert.equal((await mark(stranger, "", [id])).outcome, "missing");
    assert.equal((await list(stranger, "", { before: id })).outcome, "missing");
    assert.equal((await mark(stranger, "", null, id)).outcome, "missing");
    assert.equal(await unread(reader), 2);
    assert.equal((await list("nobody-at-all")).outcome, "denied");
  });

  await t.test("a business bell needs a right there, and a withdrawn one hides what it showed", async () => {
    for (const name of ["boss", "helper"]) await fresh(name);
    await db.query("INSERT INTO souqak.memberships VALUES ($1,'shop-b',true,$2)",
      ["boss", ["supplier.order.read", "vendor.catalog.read"]]);
    await db.query("INSERT INTO souqak.memberships VALUES ('helper','shop-a',true,'{}')");
    await tell({ business: "shop-b", permission: "supplier.order.read", person: "boss",
      kind: "supplier.order.new", subject: "b-order", vals: { number: "2" } });
    await tell({ person: "boss", kind: "account.password.changed", subject: "boss" });
    await shipped("boss", "boss-shopping");
    const bell = await list("boss", "shop-b");
    assert.deepEqual(bell.items.map(item => item.kind), ["account.password.changed", "supplier.order.new"]);
    assert.deepEqual((await list("boss")).items.map(item => item.kind),
      ["shop.order.shipped", "account.password.changed"]);
    const id = bell.items[1].id;
    assert.equal((await open("boss", id)).outcome, "missing", "not in the bell of the shop");
    for (const [person, business] of [["boss", "shop-a"], ["helper", "shop-a"], ["reader", "shop-b"]]) {
      assert.equal((await list(person, business)).outcome, "denied", person);
      assert.equal((await mark(person, business, [id])).outcome, "denied", person);
      assert.equal((await open(person, id, business)).outcome, "denied", person);
    }
    // Naming a business does not help when the request acts for another one.
    assert.equal((await ask("boss", "count_notifications($1)", ["shop-b"], "shop-a")).outcome, "denied");
    await db.exec("UPDATE souqak.memberships SET permissions='{vendor.catalog.read}' WHERE user_id='boss'");
    assert.deepEqual((await list("boss", "shop-b")).items.map(item => item.kind), ["account.password.changed"]);
    assert.equal(await unread("boss", "shop-b"), 1);
    assert.equal((await open("boss", id, "shop-b")).outcome, "missing");
    assert.equal((await mark("boss", "shop-b", [id])).outcome, "missing");
    await db.exec("UPDATE souqak.memberships SET active=false WHERE user_id='boss'");
    assert.equal((await list("boss", "shop-b")).outcome, "denied");
  });

  await t.test("pages, filters and marking, with equal times", async () => {
    const pager = await fresh("pager");
    for (let n = 1; n <= 5; n++) await shipped(pager, `page-${n}`);
    await db.query("UPDATE souqak.notifications SET at='2026-12-01T00:00:00Z' WHERE person_id=$1", [pager]);
    const seenIds = [];
    let before;
    for (let n = 0; n < 3; n++) {
      const page = await list(pager, "", { size: 2, before });
      seenIds.push(...page.items.map(item => item.id));
      before = page.next;
    }
    assert.equal(before, null);
    assert.equal(new Set(seenIds).size, 5);
    const newest = seenIds[0];
    await tell({ person: pager, kind: "account.password.changed", subject: pager });
    assert.equal((await list(pager, "", { topic: "security" })).items.length, 1);
    assert.equal((await list(pager, "", { since: "2026-12-02T00:00:00Z" })).items.length, 1);
    assert.deepEqual(await mark(pager, "", [seenIds[4]]), { outcome: "ok", marked: 1, unread: 5 });
    assert.deepEqual(await mark(pager, "", [seenIds[4]]), { outcome: "ok", marked: 0, unread: 5 });
    assert.equal((await list(pager, "", { state: "read" })).items.length, 1);
    assert.equal((await mark(pager, "", null, newest, "payments")).marked, 0);
    assert.deepEqual(await mark(pager, "", null, newest), { outcome: "ok", marked: 4, unread: 1 });
    assert.equal((await list(pager, "", { state: "unread" })).items[0].kind, "account.password.changed",
      "what arrived after the screen stays unread");
  });

  const settings = async person => (await ask(person, "read_notification_settings()", [])).settings;
  const change = (person, revision, entered) =>
    ask(person, "change_notification_settings($1,$2::jsonb)", [revision, JSON.stringify(entered)]);
  const history = person => all("SELECT changes FROM souqak.notification_history WHERE person_id=$1", [person]);

  await t.test("settings: fixed kinds, a second change and what is left behind", async () => {
    const chooser = await fresh("chooser");
    const start = await settings(chooser);
    assert.deepEqual([start.revision, start.quiet, start.quietFrom, start.quietTo], ["0", false, "22:00", "07:00"]);
    assert.equal(start.kinds.length, 85);
    const password = start.kinds.find(kind => kind.kind === "account.password.changed");
    assert.deepEqual([password.fixed, password.on, password.email], [["on", "email"], true, true]);
    const refused = await change(chooser, 0, { quiet: true, choices: {
      "account.password.changed": { on: false, email: false, sms: false }, "shop.payment.failed": { on: false },
      "shop.order.lost": { on: false }, "shop.order.shipped": { on: "no" } } });
    assert.deepEqual(refused, { outcome: "invalid", errors: {
      "choices.account.password.changed.on": "locked", "choices.account.password.changed.email": "locked",
      "choices.shop.payment.failed.on": "locked", "choices.shop.order.lost": "unknown",
      "choices.shop.order.shipped.on": "invalid" } });
    assert.equal((await change(chooser, 0, { quietFrom: "07:00" })).outcome, "invalid");
    assert.deepEqual([(await settings(chooser)).revision, await history(chooser)], ["0", []]);

    const entered = { quiet: true, choices: { "shop.order.shipped": { on: false } } };
    const saved = await change(chooser, 0, entered);
    assert.deepEqual([saved.outcome, saved.settings.revision, saved.settings.quiet], ["ok", "1", true]);
    assert.deepEqual(await change(chooser, 0, { quiet: false }), { outcome: "stale", revision: "1" });
    const again = await change(chooser, 1, { choices: { "shop.order.shipped": { sms: true } } });
    const kind = again.settings.kinds.find(k => k.kind === "shop.order.shipped");
    assert.deepEqual([kind.on, kind.sms, again.settings.quiet], [false, true, true], "what was not sent stays");
    assert.deepEqual((await history(chooser)).length, 2);
    assert.equal(await shipped(chooser, "switched-off"), 0);
    assert.equal((await settings("reader")).revision, "0", "another person's settings did not change");
  });


  await t.test("the routes work against the real database functions", async () => {
    const caller = await fresh("caller");
    await shipped(caller, "ord-261223-abcdefgh");
    await tell({ person: caller, kind: "account.password.changed", subject: caller });
    const person = { accountId: caller, query: async (sql, values) => {
      await db.exec("SET SESSION AUTHORIZATION app_login");
      try {
        return await db.transaction(async tx => {
          await tx.query("SELECT set_config('souqak.person_id',$1,true)", [caller]);
          return tx.query(sql, values);
        });
      } finally {
        await db.exec("SET SESSION AUTHORIZATION postgres");
      }
    } };
    const origin = "http://127.0.0.1:3000";
    const handle = createNotifications({ person: async () => person, member: async () => null }, origin);
    const send = async (route, path, body, noticeId) => {
      const response = await handle(new Request(origin + "/api/notifications" + path, {
        method: body ? "POST" : "GET",
        headers: { host: "127.0.0.1:3000", ...(body && { origin, "content-type": "application/json" }) },
        ...(body && { body: JSON.stringify(body) }),
      }), route, noticeId);
      return { status: response.status, ...await response.json() };
    };
    const first = (await send("list", "?size=1&since=2026-01-01&topic=security")).result;
    assert.equal(first.items.length, 1);
    const [notice, order] = (await send("list", "")).result.items;
    assert.deepEqual((await send("list", `?before=${notice.id}&state=unread`)).result.items.map(item => item.id),
      [order.id]);
    assert.deepEqual((await send("open", `/${notice.id}`, null, notice.id)).result, { type: "account", id: caller });
    // The order behind this notice does not exist.
    assert.equal((await send("open", `/${order.id}`, null, order.id)).status, 404);
    assert.deepEqual((await send("read", "/read", { ids: [notice.id] })).result, { marked: 1, unread: 1 });
    assert.deepEqual((await send("read", "/read", { through: notice.id, topic: "orders" })).result,
      { marked: 1, unread: 0 });
    assert.deepEqual((await send("unread", "/unread")).result, { unread: 0 });
    const changes = { revision: "0", quiet: true, quietFrom: "23:00", choices: { "shop.order.shipped": { push: false } } };
    assert.equal((await send("settings", "/settings", changes)).result.quietFrom, "23:00");
    assert.deepEqual(await send("settings", "/settings", changes), { status: 409, error: "stale", revision: "1" });
    assert.equal((await send("settings", "/settings")).result.revision, "1");
  });

});
