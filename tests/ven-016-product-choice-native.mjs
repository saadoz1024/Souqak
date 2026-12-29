// What only the real PostgreSQL 17 and the real driver can show of VEN-016: who may call the function, the types of the
// app's connection, and that it runs where nothing can be written. The rules are in tests/ven-016-product-choice.mjs.
//
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/ven-016-product-choice-native.mjs
import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { createDatabase } from "../lib/server/db.ts";
import { readProductChoice } from "../lib/server/vendor-product-choice.ts";
import { customers, prepare } from "./fixtures/app-database.mjs";
import { openNativePostgres } from "./fixtures/native-postgres.mjs";

test("VEN-016 reads a choice of products on native PostgreSQL", { timeout: 120_000 }, async t => {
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
  const { rows: made } = await native.query("SELECT id, number::integer FROM souqak.products");
  const number = Object.fromEntries(made.map(row => [row.id, row.number]));

  pool = new pg.Pool({ connectionString: native.url("souqak_app"), max: 2 });
  const db = createDatabase(pool);
  const member = (person, store) => ({
    accountId: person.id, merchantId: store,
    memberships: [{ userId: person.id, merchantId: store, active: true, permissions: ["vendor.catalog.read", "vendor.order.read"] }],
    query: (sql, values) => db.query({ personId: person.id, businessId: store }, sql, values, { readOnly: true }),
  });
  const read = (who, filter) => readProductChoice(who, Object.values(number), { search: "", status: "", period: "all", ...filter });

  await t.test("each store finds its own of the same numbers, in a transaction that cannot write", async () => {
    for (const [person, shop] of [[a, "shop-a"], [b, "shop-b"]]) {
      const answer = await read(member(person, shop), { status: "published", period: "7d" });
      assert.ok(answer.ok, JSON.stringify(answer));
      assert.match(answer.value.holder, /^[0-9a-f]{16}$/);
      assert.deepEqual(answer.value.items, [{ number: number[shop + "-cup"], shown: true }, { number: number[shop + "-draft"], shown: false }]
        .sort((x, y) => x.number - y.number));
    }
  });

  await t.test("a store that is not the person's own and a right withdrawn since are refused", async () => {
    const denied = { ok: false, code: "denied" };
    assert.deepEqual(await read(member(a, "shop-b")), denied);
    await native.query("UPDATE souqak.memberships SET permissions = array_remove(permissions, 'vendor.order.read') WHERE user_id=$1", [a.id]);
    assert.deepEqual(await read(member(a, "shop-a")), denied);
  });

  await t.test("only the app's login may call the function", async () => {
    const signature = "souqak.chosen_products(bigint[],text,text,date)";
    // Grantee 0 is PUBLIC.
    const { rows } = await native.query(`SELECT x.grantee::regrole::text AS name FROM pg_proc p, aclexplode(p.proacl) x
      WHERE p.oid = $1::regprocedure AND x.privilege_type = 'EXECUTE' AND x.grantee <> p.proowner`, [signature]);
    assert.deepEqual(rows, [{ name: "sq_app" }]);
    await native.exec("CREATE ROLE stranger NOLOGIN; GRANT USAGE ON SCHEMA souqak TO stranger");
    await assert.rejects(native.as("stranger", "SELECT souqak.chosen_products('{1}', null, null, null)"), /permission denied for function/);
  });
});
