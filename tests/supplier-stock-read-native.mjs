// The cases of tests/supplier-stock-read.mjs on a real PostgreSQL 17, through the app's own login.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/supplier-stock-read-native.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import { createDatabase } from "../lib/server/db.ts";
import { customers, prepare } from "./fixtures/app-database.mjs";
import { openNativePostgres } from "./fixtures/native-postgres.mjs";
import { checkSupplierStockRead, through } from "./fixtures/supplier-stock-read.mjs";

test("a supplier who may change stock reads it, on native PostgreSQL", { timeout: 120_000 }, async t => {
  const bin = process.env.SOUQAK_PG_BIN;
  assert.ok(bin, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const native = await openNativePostgres(bin);
  let pool;
  t.after(async () => {
    try { await pool?.end(); } finally { await native.close(); }
  });
  assert.match(native.version, /^17\./);
  const { a, b } = customers();
  await prepare(native, a.id, b.id, through);
  pool = new pg.Pool({ connectionString: native.url("souqak_app"), max: 2, options: "-c jit=off" }); // As lib/server/db.ts does.
  await checkSupplierStockRead(t, { exec: native.exec, admin: (sql, values) => native.as(null, sql, values), db: createDatabase(pool) });
});
