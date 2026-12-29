// Embedded PostgreSQL. Run with: node --test tests/notification-settings.mjs
// What tests/notifications.mjs does not cover: whole settings before and after a refusal, and a saved choice in use.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createNotifications } from "../lib/server/notifications.ts";
import { WrongAccount } from "../lib/server/route.ts";

const kind = "shop.order.placed";
const first = "test-notice-first";
const second = "test-notice-second";
const readSql = "SELECT souqak.read_notification_settings() AS answer";
const changeSql = "SELECT souqak.change_notification_settings($1::bigint,$2::jsonb) AS answer";

test("notification settings", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE migrator; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_accounts; CREATE ROLE sq_app; CREATE ROLE app_login IN ROLE sq_app;
    GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
    GRANT sq_publish TO migrator WITH INHERIT FALSE, SET TRUE;`);
  const { rows: [{ name: database }] } = await db.query("SELECT current_database() AS name");
  await db.exec(`ALTER DATABASE ${database} OWNER TO migrator; SET ROLE migrator`);
  const migrations = new URL("../db/migrations/", import.meta.url);
  const files = (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort();
  for (const file of files) await db.exec(await readFile(new URL(file, migrations), "utf8"));

  await db.exec(`
    CREATE FUNCTION souqak.tell_test_order(receiver text) RETURNS integer
    LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
      SELECT souqak.notify('shop.order.placed', 'test-notice-order',
        person => receiver, vals => '{"number":"TEST-1"}'::jsonb)
    $$;
    REVOKE ALL ON FUNCTION souqak.tell_test_order(text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION souqak.tell_test_order(text) TO sq_shopper;
    RESET ROLE;`);
  await db.query("INSERT INTO souqak.identities (user_id) VALUES ($1), ($2)", [first, second]);

  async function queryAs(person, sql, values = []) {
    await db.exec("SET SESSION AUTHORIZATION app_login");
    try {
      return await db.transaction(async tx => {
        await tx.query("SELECT set_config('souqak.person_id',$1,true), set_config('souqak.merchant_id','',true)",
          [person]);
        return tx.query(sql, values);
      });
    } finally {
      await db.exec("SET SESSION AUTHORIZATION postgres");
    }
  }

  const read = async person => (await queryAs(person, readSql)).rows[0].answer;
  const change = async (person, revision, input) =>
    (await queryAs(person, changeSql, [revision, JSON.stringify(input)])).rows[0].answer;
  const stored = async person => (await db.query(`
    SELECT
      (SELECT to_jsonb(s) FROM souqak.notification_settings s WHERE s.person_id = $1) AS settings,
      (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.kind)
        FROM souqak.notification_choices c WHERE c.person_id = $1) AS choices,
      (SELECT jsonb_agg(to_jsonb(h) ORDER BY h.id)
        FROM souqak.notification_history h WHERE h.person_id = $1) AS history`, [person])).rows[0];

  await t.test("saving for one person preserves another person's complete settings", async () => {
    const other = await change(second, "0", {
      quiet: true, quietFrom: "23:15", quietTo: "06:45", choices: { [kind]: { sms: true } },
    });
    assert.equal(other.outcome, "ok");
    const otherBefore = await read(second);
    assert.deepEqual(otherBefore, other);
    assert.equal(otherBefore.settings.kinds.find(choice => choice.kind === kind).sms, true);
    const otherStored = await stored(second);

    const newer = await change(first, "0", {
      quiet: true, quietFrom: "21:15", quietTo: "06:30", choices: { [kind]: { email: false, push: false } },
    });
    assert.equal(newer.outcome, "ok");
    assert.deepEqual(await read(second), otherBefore);
    assert.deepEqual(await stored(second), otherStored);
  });

  await t.test("a stale write preserves the newer settings and history", async () => {
    const current = await read(first);
    assert.equal(current.outcome, "ok");
    const newer = await change(first, current.settings.revision, {
      quiet: false, quietFrom: "21:45", quietTo: "08:15", choices: { [kind]: { sms: true } },
    });
    assert.equal(newer.outcome, "ok");
    assert.deepEqual(
      [newer.settings.quiet, newer.settings.quietFrom, newer.settings.quietTo,
        newer.settings.kinds.find(choice => choice.kind === kind).sms],
      [false, "21:45", "08:15", true]);
    const before = await stored(first);

    assert.deepEqual(await change(first, current.settings.revision, {
      quiet: true, quietFrom: "22:30", quietTo: "09:00", choices: { [kind]: { email: true, sms: false } },
    }), { outcome: "stale", revision: newer.settings.revision });
    assert.deepEqual(await read(first), newer);
    assert.deepEqual(await stored(first), before);
  });

  await t.test("equal times in the same save are refused with quiet hours on or off", async () => {
    for (const quiet of [true, false]) {
      const saved = await read(first);
      const current = await change(first, saved.settings.revision, { quiet });
      assert.equal(current.outcome, "ok");
      assert.equal(current.settings.quiet, quiet);
      const before = await stored(first);

      assert.deepEqual(await change(first, current.settings.revision, {
        quietFrom: "10:30", quietTo: "10:30", choices: { [kind]: { email: true } },
      }), { outcome: "invalid", errors: { quietTo: "invalid" } });
      assert.deepEqual(await read(first), current);
      assert.deepEqual(await stored(first), before);
    }
  });

  await t.test("an order queues only the saved channel until overnight quiet hours end", async () => {
    const { rows: [{ hour }] } = await db.query(
      "SELECT extract(hour FROM clock_timestamp() AT TIME ZONE 'Asia/Riyadh')::int AS hour");
    // Both windows cross midnight and keep the current time well away from an endpoint.
    const [quietFrom, quietTo] = hour < 8 ? ["18:00", "12:00"] : ["06:00", "04:00"];
    const current = await read(first);
    const saved = await change(first, current.settings.revision, {
      quiet: true, quietFrom, quietTo, choices: { [kind]: { email: false, sms: true, push: false } },
    });
    assert.equal(saved.outcome, "ok");
    const { rows: [{ told }] } = await queryAs(first, "SELECT souqak.tell_test_order($1) AS told", [first]);
    assert.equal(told, 1);

    const { rows } = await db.query(`
      SELECT o.person_id, o.channel, o.at, o.send_after,
        to_char(o.at AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD') AS local_day
      FROM souqak.simulated_outbox o JOIN souqak.notifications n ON n.id = o.notification_id
      WHERE n.subject_id = 'test-notice-order' ORDER BY o.channel`);
    assert.deepEqual(rows.map(row => [row.person_id, row.channel]), [[first, "sms"]]);
    const [row] = rows;
    const endToday = Date.parse(`${row.local_day}T${quietTo}:00+03:00`);
    const nextEnd = row.at.getTime() < endToday ? endToday : endToday + 86_400_000;
    assert.equal(row.send_after.getTime(), nextEnd);
  });

  await t.test("settings route refusals expose no settings and query no rows", async () => {
    const origin = "http://127.0.0.1:3000";
    const current = await read(first);
    const before = await stored(first);
    let queries = 0;
    const actor = {
      accountId: first,
      query: (sql, values) => {
        queries++;
        return queryAs(first, sql, values);
      },
    };
    const signedIn = async () => actor;
    const signedOut = async () => null;
    const wrongAccount = async () => { throw new WrongAccount(false); };
    for (const [name, method, sentOrigin, person, status, error] of [
      ["signed-out GET", "GET", null, signedOut, 401, "signed_out"],
      ["signed-out POST", "POST", origin, signedOut, 401, "signed_out"],
      ["foreign POST", "POST", "https://other.example", signedIn, 403, "denied"],
      ["POST without Origin", "POST", null, signedIn, 403, "denied"],
      ["wrong-account GET", "GET", null, wrongAccount, 409, "other_account"],
      ["wrong-account POST", "POST", origin, wrongAccount, 409, "other_account"],
    ]) {
      const handle = createNotifications({ person, member: async () => null }, origin);
      const headers = new Headers({ host: "127.0.0.1:3000" });
      if (sentOrigin !== null) headers.set("origin", sentOrigin);
      const init = { method, headers };
      if (method === "POST") {
        headers.set("content-type", "application/json");
        init.body = JSON.stringify({ revision: current.settings.revision, quiet: !current.settings.quiet });
      }
      const response = await handle(new Request(origin + "/api/notifications/settings", init), "settings");
      assert.deepEqual({ status: response.status, body: await response.json() },
        { status, body: { error } }, name);
      assert.equal(queries, 0, name);
      assert.deepEqual(await stored(first), before, name);
    }
  });

  await t.test("both SQL functions deny a connection with no signed-in person", async () => {
    const before = [await stored(first), await stored(second)];
    assert.deepEqual(await read(""), { outcome: "denied" });
    assert.deepEqual(await change("", "0", { quiet: true }), { outcome: "denied" });
    assert.deepEqual([await stored(first), await stored(second)], before);
  });
});
