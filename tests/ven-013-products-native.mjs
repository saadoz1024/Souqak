// What only the real PostgreSQL 17 and the real driver can show of VEN-013: who may call the function, and a search
// with a period through a connection of the app. The rules themselves are in tests/ven-013-products.mjs.
//
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/ven-013-products-native.mjs
import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { createDatabase } from "../lib/server/db.ts";
import { findProducts } from "../lib/server/products.ts";
import { customers, prepare } from "./fixtures/app-database.mjs";
import { openNativePostgres } from "./fixtures/native-postgres.mjs";

test("VEN-013 finds products by period on native PostgreSQL", { timeout: 120_000 }, async t => {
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
  await native.query("UPDATE souqak.memberships SET permissions = permissions || '{vendor.order.read}'");

  // In Riyadh it is already March 3. The first product was made just before the seven days begin, the second as they begin.
  const now = Date.parse("2026-03-02T21:30:00Z");
  for (const [id, made] of [["before", "2026-02-24T23:59:59.999999+03:00"], ["first", "2026-02-25T00:00:00+03:00"], ["undated", null]]) {
    await native.query(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en,
        description_ar, description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      VALUES ($1,'shop-a',$1,true,'بلوط','Native Oak','وصف','Test item','cat','brand',101,110,4,'store',7)`, ["native-" + id]);
    if (made) await native.query("UPDATE souqak.product_history SET at=$2 WHERE product_id=$1 AND action='create'", ["native-" + id, made]);
    else await native.query("DELETE FROM souqak.product_history WHERE product_id=$1", ["native-" + id]);
  }

  pool = new pg.Pool({ connectionString: native.url("souqak_app"), max: 2 });
  const db = createDatabase(pool);
  const member = (person, store) => ({
    accountId: person.id, merchantId: store,
    memberships: [{ userId: person.id, merchantId: store, active: true, permissions: ["vendor.catalog.read", "vendor.order.read"] }],
    query: (sql, values) => db.query({ personId: person.id, businessId: store }, sql, values),
  });
  const find = async (who, period) => {
    const answer = await findProducts(who, { search: "native oak", status: "published", period }, now);
    assert.ok(answer.ok, JSON.stringify(answer));
    const { items, total, counts, undated } = answer.value;
    return [items.map(({ id }) => id), total, counts.published, undated];
  };

  await t.test("a period starts at midnight in Riyadh, whatever time zone the database has", async () => {
    for (const zone of ["UTC", "America/Los_Angeles", "Asia/Tokyo"]) {
      await native.exec(`ALTER ROLE souqak_app SET timezone = '${zone}'`);
      const fresh = new pg.Pool({ connectionString: native.url("souqak_app"), max: 1 });
      try {
        assert.equal((await fresh.query("SHOW timezone")).rows[0].TimeZone, zone);
        const other = createDatabase(fresh);
        const seller = { ...member(a, "shop-a"), query: (sql, values) => other.query({ personId: a.id, businessId: "shop-a" }, sql, values) };
        assert.deepEqual(await find(seller, "7d"), [["native-first"], 1, 1, 1], zone);
      } finally {
        await fresh.end();
      }
    }
    assert.deepEqual(await find(member(a, "shop-a"), "all"), [["native-undated", "native-first", "native-before"], 3, 3, 1]);
  });

  await t.test("another store finds none of them, and a store that is not the person's own is refused", async () => {
    assert.deepEqual(await find(member(b, "shop-b"), "all"), [[], 0, 0, 0]);
    assert.deepEqual(await findProducts(member(a, "shop-b"), {}, now), { ok: false, code: "denied" });
  });

  await t.test("the right to products alone is not enough, also when the other was withdrawn after the page had checked it", async () => {
    await native.query("UPDATE souqak.memberships SET permissions = array_remove(permissions, 'vendor.order.read') WHERE user_id=$1", [a.id]);
    assert.deepEqual(await findProducts(member(a, "shop-a"), {}, now), { ok: false, code: "denied" });
    await native.query("UPDATE souqak.memberships SET permissions = array_append(permissions, 'vendor.order.read') WHERE user_id=$1", [a.id]);
    assert.equal((await findProducts(member(a, "shop-a"), {}, now)).ok, true);
  });

  await t.test("only the app's login may call the function", async () => {
    const signature = "souqak.find_products(text,text,date,integer,integer)";
    const { rows: [may] } = await native.query("SELECT has_function_privilege('sq_app', $1, 'EXECUTE') AS app", [signature]);
    assert.equal(may.app, true);
    // Grantee 0 is PUBLIC.
    const { rows } = await native.query(`SELECT x.grantee::regrole::text AS name FROM pg_proc p, aclexplode(p.proacl) x
      WHERE p.oid = $1::regprocedure AND x.privilege_type = 'EXECUTE' AND x.grantee <> p.proowner`, [signature]);
    assert.deepEqual(rows, [{ name: "sq_app" }]);
    await native.exec("CREATE ROLE stranger NOLOGIN; GRANT USAGE ON SCHEMA souqak TO stranger");
    await assert.rejects(native.as("stranger", "SELECT souqak.find_products(null, null, null, 1, 10)"), /permission denied for function/);
  });
});
