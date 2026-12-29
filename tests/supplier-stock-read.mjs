// supplier.stock.write lets a supplier's person read stock too. Embedded PostgreSQL. Run with: node --test tests/supplier-stock-read.mjs
import { test } from "node:test";
import { embeddedApp } from "./fixtures/embedded-app.mjs";
import { checkSupplierStockRead, through } from "./fixtures/supplier-stock-read.mjs";

test("a supplier who may change stock reads it", async t => {
  const { admin, db, pglite } = await embeddedApp(t, through);
  await checkSupplierStockRead(t, { admin, db, exec: sql => pglite.exec(sql) });
});
