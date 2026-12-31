// VEN-014 on a real PostgreSQL 17, through the app's own login. Synthetic data only.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/ven-014-product-details-native.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import { createDatabase } from "../lib/server/db.ts";
import { customers, prepare } from "./fixtures/app-database.mjs";
import { openNativePostgres } from "./fixtures/native-postgres.mjs";
import { checkVendorProduct } from "./fixtures/vendor-product-details.mjs";

test("VEN-014 on native PostgreSQL", async t => {
  const bin = process.env.SOUQAK_PG_BIN;
  assert.ok(bin, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const { exec, query, as, password, url, close } = await openNativePostgres(bin);
  let pool;
  t.after(async () => {
    try { await pool?.end(); } finally { await close(); }
  });
  const { a, b } = customers();
  await prepare({ exec, query, password }, a.id, b.id);
  pool = new pg.Pool({ connectionString: url("souqak_app"), max: 2, options: "-c jit=off" }); // As lib/server/db.ts does.
  await checkVendorProduct(t, { admin: (sql, values) => as(null, sql, values), db: createDatabase(pool), a, b });
});
