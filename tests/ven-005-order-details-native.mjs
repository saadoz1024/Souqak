// One stored vendor order on a real PostgreSQL 17, through the app's own login. The rest is in ven-005-order-details.mjs.
// Synthetic data only.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/ven-005-order-details-native.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import { createDatabase } from "../lib/server/db.ts";
import { customers, prepare } from "./fixtures/app-database.mjs";
import { openNativePostgres } from "./fixtures/native-postgres.mjs";
import { addChargedOrders, checkDetails } from "./fixtures/vendor-order-details.mjs";

test("VEN-005 on native PostgreSQL", async t => {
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
  const world = await addChargedOrders({ ...people, admin, db: createDatabase(pool) });
  await checkDetails(t, { admin, person: people.a.id, world });
});
