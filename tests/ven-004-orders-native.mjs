// The search of a store's orders on a real PostgreSQL 17: who may run it, and one search through the app's own login.
// The rest is in ven-004-orders.mjs. Synthetic data only.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/ven-004-orders-native.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import { createDatabase } from "../lib/server/db.ts";
import { findStoreOrders } from "../lib/server/orders.ts";
import { customers, prepare } from "./fixtures/app-database.mjs";
import { openNativePostgres } from "./fixtures/native-postgres.mjs";
import { good } from "./fixtures/supplier-orders.mjs";
import { addVendorOrders } from "./fixtures/vendor-orders.mjs";

test("VEN-004 on native PostgreSQL", async t => {
  const bin = process.env.SOUQAK_PG_BIN;
  assert.ok(bin, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const { exec, query, as, password, url, close } = await openNativePostgres(bin);
  let pool;
  t.after(async () => {
    try { await pool?.end(); } finally { await close(); }
  });
  const people = customers();
  await prepare({ exec, query, password }, people.a.id, people.b.id);
  pool = new pg.Pool({ connectionString: url("souqak_app"), max: 2, options: "-c jit=off" }); // As lib/server/db.ts does.
  const admin = (sql, values) => as(null, sql, values);

  await t.test("only the app's role may run the function, and PUBLIC may not", async () => {
    // A new role has only what PUBLIC has.
    await admin("CREATE ROLE outsider");
    const mayRun = async role => (await admin(`SELECT has_function_privilege($1,
      'souqak.find_store_orders(text,text,date,integer,integer)', 'EXECUTE') AS may`, [role]))[0].may;
    assert.equal(await mayRun("sq_app"), true);
    for (const role of ["outsider", "sq_guest", "sq_shopper", "sq_member"]) assert.equal(await mayRun(role), false, role);
  });

  await t.test("a search with a period and a status finds the store's own order, and nothing without both rights", async () => {
    const { now, orders, seller, otherSeller, revoke } = await addVendorOrders({ ...people, admin, db: createDatabase(pool) });
    const input = { search: "بلوط", period: "7d", status: "processing" };
    const found = await good(findStoreOrders(seller, input, now));
    assert.deepEqual(found.orders.map(order => order.id), [orders.multi]);
    assert.deepEqual([found.total, found.counts], [1, { all: 3, new: 1, processing: 1, completed: 1, cancelled: 0 }]);
    assert.equal((await good(findStoreOrders(otherSeller, input, now))).total, 0);
    // The member still carries both rights, as when one is withdrawn after the page looked.
    await admin(`UPDATE souqak.memberships SET permissions=array_remove(permissions,'vendor.catalog.read')
      WHERE user_id=$1`, [people.a.id]);
    assert.deepEqual(await findStoreOrders(seller, input, now), { ok: false, code: "denied" }, "the order right only");
    await admin("UPDATE souqak.memberships SET permissions=permissions || '{vendor.catalog.read}' WHERE user_id=$1", [people.a.id]);
    assert.equal((await good(findStoreOrders(seller, input, now))).total, 1);
    await revoke();
    assert.deepEqual(await findStoreOrders(seller, input, now), { ok: false, code: "denied" }, "the product right only");
  });
});
