// What only the real PostgreSQL 17 and the real driver can show of VEN-054: two people of a vendor at the same moment, a right
// that is withdrawn while a save waits, and who may call the functions. The rules themselves are in tests/vendor-stock.mjs.
//
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/ven-054-stock-native.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { createDatabase } from "../lib/server/db.ts";
import { listVendorStock, readVendorThreshold, saveVendorThreshold } from "../lib/server/vendor-stock.ts";
import { customers, prepare } from "./fixtures/app-database.mjs";
import { openNativePostgres } from "./fixtures/native-postgres.mjs";

test("VEN-054 reads a vendor's stock and saves its low-stock number on native PostgreSQL", { timeout: 120_000 }, async t => {
  assert.ok(process.env.SOUQAK_PG_BIN, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const native = await openNativePostgres(process.env.SOUQAK_PG_BIN);
  let pool;
  t.after(async () => {
    try {
      await pool?.end();
    } finally {
      await native.close();
    }
  });
  assert.match(native.version, /^17\./);
  const { a, b } = customers();
  await prepare(native, a.id, b.id);
  const rights = ["vendor.catalog.read", "vendor.order.read", "vendor.stock.write"];
  await native.query("UPDATE souqak.memberships SET permissions = $1", [rights]);
  // Person b also works in shop-a.
  await native.query("INSERT INTO souqak.memberships VALUES ($1,'shop-a',true,$2)", [b.id, rights]);

  pool = new pg.Pool({ connectionString: native.url("souqak_app"), max: 4 });
  const db = createDatabase(pool);
  const member = (person, store, query) => ({ accountId: person.id, merchantId: store,
    memberships: [{ userId: person.id, merchantId: store, active: true, permissions: rights }],
    query: query ?? ((sql, values) => db.query({ personId: person.id, businessId: store }, sql, values)) });
  const stored = async store => (await native.query(`SELECT units, revision::int, (SELECT count(*)::int FROM souqak.setting_history h
    WHERE h.merchant_id=t.merchant_id AND h.subject='stock_threshold') AS lines FROM souqak.stock_thresholds t WHERE merchant_id=$1`, [store])).rows[0];

  /** `first` has done its work but not kept it, `second` is seen waiting for it, and only then `first` ends. */
  async function overlap(first, second) {
    let release, begun;
    const mayEnd = new Promise(resolve => { release = resolve; }), started = new Promise(resolve => { begun = resolve; });
    const done = first(async () => { begun(); await mayEnd; });
    await Promise.race([started, done]);
    let settled = false, waited = false;
    const answer = second().finally(() => { settled = true; });
    answer.catch(() => {});
    for (let tries = 0; tries < 100 && !waited && !settled; tries++) {
      waited = (await native.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type='Lock'")).rows[0].n > 0;
      if (!waited) await delay(20);
    }
    release();
    const results = [await done, await answer];
    assert.ok(waited, "the second one must wait for the first");
    return results;
  }
  /** Saves inside a transaction that stays open until `hold` ends. */
  const saving = (person, units, revision) => hold => db.transaction({ personId: person.id, businessId: "shop-a" }, async query => {
    const answer = await saveVendorThreshold(member(person, "shop-a", query), { units, revision });
    await hold();
    return answer;
  });

  await t.test("two people save at once: one is saved, the other is told, first and later", async () => {
    const [first, second] = await overlap(saving(a, 5, "0"), () => saveVendorThreshold(member(b, "shop-a"), { units: 6, revision: "0" }));
    assert.deepEqual([first, second], [{ ok: true, value: { units: 5, revision: "1" } }, { ok: false, code: "stale" }]);
    assert.deepEqual(await stored("shop-a"), { units: 5, revision: 1, lines: 1 });
    const [third, fourth] = await overlap(saving(b, 7, "1"), () => saveVendorThreshold(member(a, "shop-a"), { units: 8, revision: "1" }));
    assert.deepEqual([third, fourth], [{ ok: true, value: { units: 7, revision: "2" } }, { ok: false, code: "stale" }]);
    assert.deepEqual(await stored("shop-a"), { units: 7, revision: 2, lines: 2 });
    assert.equal(await stored("shop-b"), undefined);
  });

  await t.test("a right that is being withdrawn while the save arrives refuses it, and the row stays", async () => {
    const before = await stored("shop-a");
    // The withdrawal is done but not kept for a moment, so the save has to wait for it.
    const withdrawn = native.exec(`BEGIN; UPDATE souqak.memberships SET permissions = array_remove(permissions, 'vendor.stock.write')
      WHERE user_id = '${b.id}' AND merchant_id = 'shop-a'; SELECT pg_sleep(1); COMMIT`);
    const waits = async event => {
      for (let tries = 0; tries < 200; tries++) {
        if ((await native.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE " + event)).rows[0].n > 0) return true;
        await delay(5);
      }
      return false;
    };
    assert.ok(await waits("wait_event = 'PgSleep'"));
    const save = saveVendorThreshold(member(b, "shop-a"), { units: 9, revision: "2" });
    assert.ok(await waits("wait_event_type = 'Lock'"), "the save must wait for the withdrawal");
    await withdrawn;
    assert.deepEqual(await save, { ok: false, code: "denied" });
    assert.deepEqual(await stored("shop-a"), before);
  });

  await t.test("exactly the number is low, one above is not, and another store sees nothing of it", async () => {
    // shop-a-cup has 7, and the number is 7. shop-a-draft was never counted.
    const page = async (person, store) => {
      const { value } = await listVendorStock(member(person, store), { search: "", stock: "", page: 1, size: 10 });
      return [value.threshold, Object.fromEntries(value.items.map(({ id, stock, state }) => [id, [stock, state]]))];
    };
    assert.deepEqual(await page(a, "shop-a"), [7, { "shop-a-cup": [7, "low"], "shop-a-draft": [null, "unknown"] }]);
    assert.equal((await saveVendorThreshold(member(a, "shop-a"), { units: 6, revision: "2" })).ok, true);
    assert.deepEqual((await page(a, "shop-a"))[1]["shop-a-cup"], [7, "in"]);
    assert.deepEqual(await page(b, "shop-b"), [null, { "shop-b-cup": [7, "in"], "shop-b-draft": [null, "unknown"] }]);
    // Person b may work in shop-a, but was never given its stock numbers.
    for (const answer of [await listVendorStock(member(b, "shop-a"), { search: "", stock: "", page: 1, size: 10 }), await readVendorThreshold(member(b, "shop-a")),
      await readVendorThreshold(member(a, "shop-b"))]) assert.deepEqual(answer, { ok: false, code: "denied" });
  });

  await t.test("only the app's login may call the functions, and nobody the helper", async () => {
    const granted = async signature => (await native.query(`SELECT x.grantee::regrole::text AS name FROM pg_proc p, aclexplode(p.proacl) x
      WHERE p.oid = $1::regprocedure AND x.privilege_type = 'EXECUTE' AND x.grantee <> p.proowner`, [signature])).rows.map(({ name }) => name);
    for (const signature of ["souqak.list_vendor_stock(text,text,integer,integer)", "souqak.read_vendor_threshold()", "souqak.save_vendor_threshold(bigint,bigint)"])
      assert.deepEqual(await granted(signature), ["sq_app"], signature);
    assert.deepEqual(await granted("souqak.reads_vendor_stock(text)"), []);
    await native.exec("CREATE ROLE stranger NOLOGIN; GRANT USAGE ON SCHEMA souqak TO stranger");
    await assert.rejects(native.as("stranger", "SELECT souqak.save_vendor_threshold(1, 0)"), /permission denied for function/);
  });
});
