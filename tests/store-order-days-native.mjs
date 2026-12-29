// Orders per day for the vendor overview on PostgreSQL 17, over the app's own connection. The rules in full are in
// store-order-days.mjs. SOUQAK_PG_BIN is the folder with initdb: `node tools/test-db.mjs native`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { countOrdersByDay } from "../lib/server/store-order-days.ts";
import { openTestPeople } from "./fixtures/test-people.mjs";
import { addVendorOverview } from "./fixtures/vendor-overview.mjs";

test("orders per day on PostgreSQL 17", async t => {
  assert.ok(process.env.SOUQAK_PG_BIN, "set SOUQAK_PG_BIN");
  const site = await openTestPeople({ origin: "http://localhost:3000", native: process.env.SOUQAK_PG_BIN });
  t.after(() => site.close());
  const { vendor, store, otherStore, today, expected } = await addVendorOverview(site);
  const read = (merchantId, from, to) => site.database.query({ personId: vendor.accountId, businessId: merchantId },
    "SELECT souqak.store_orders_by_day($1::date,$2::date) AS answer", [from, to]).then(({ rows }) => rows[0].answer);

  await t.test("only the app may run it", async () => {
    const signature = "souqak.store_orders_by_day(date,date)";
    const [{ app, guest, everyone }] = await site.as(null, `SELECT has_function_privilege('sq_app', $1, 'EXECUTE') AS app,
      has_function_privilege('sq_guest', $1, 'EXECUTE') AS guest,
      EXISTS (SELECT FROM pg_proc, aclexplode(proacl) WHERE oid = $1::regprocedure AND grantee = 0) AS everyone`, [signature]);
    assert.deepEqual({ app, guest, everyone }, { app: true, guest: false, everyone: false });
  });

  await t.test("each of the last 30 days has its own orders", async () => {
    const member = { accountId: vendor.accountId, merchantId: store,
      memberships: [{ userId: vendor.accountId, merchantId: store, active: true, permissions: ["vendor.order.read", "vendor.catalog.read"] }],
      query: (sql, values) => site.database.query({ personId: vendor.accountId, businessId: store }, sql, values) };
    // 23:59 in Riyadh, on the day the orders were made.
    assert.deepEqual(await countOrdersByDay(member, 30, Date.parse(today + "T20:59:00Z")), { ok: true, value: expected.perDay });
  });

  await t.test("one of the two rights is not enough", async () => {
    const who = [vendor.accountId, store];
    const [{ permissions }] = await site.as(null, "SELECT permissions FROM souqak.memberships WHERE user_id=$1 AND merchant_id=$2", who);
    const give = rights => site.as(null, "UPDATE souqak.memberships SET permissions=$3 WHERE user_id=$1 AND merchant_id=$2", [...who, rights]);
    try {
      for (const right of ["vendor.order.read", "vendor.catalog.read"]) {
        await give([right]);
        assert.deepEqual(await read(store, today, today), { outcome: "denied" }, "only " + right);
      }
    } finally {
      await give(permissions);
    }
  });

  await t.test("a store that is not active is refused", async () => {
    await site.as(null, "UPDATE souqak.stores SET active=false WHERE id=$1", [store]);
    try {
      assert.deepEqual(await read(store, today, today), { outcome: "denied" });
    } finally {
      await site.as(null, "UPDATE souqak.stores SET active=true WHERE id=$1", [store]);
    }
    assert.equal((await read(store, today, today)).outcome, "ok");
  });

  await t.test("another store and impossible days are refused", async () => {
    assert.deepEqual(await read(otherStore, today, today), { outcome: "denied" });
    for (const day of [null, "infinity", "300000-01-01"]) assert.deepEqual(await read(store, day, day), { outcome: "invalid" }, day);
  });
});
