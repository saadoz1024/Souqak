// Money that was earned before the migration, on embedded PostgreSQL. Run with: node --test tests/money-earlier-sales.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const folder = new URL("../db/migrations/", import.meta.url);
const own = "2026-12-25-money.sql";

test("a database with paid orders takes the migration, and the ledger agrees with them", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member; CREATE ROLE sq_shopper;
    CREATE ROLE sq_worker; CREATE ROLE sq_payments; CREATE ROLE sq_accounts; CREATE ROLE sq_app;`);
  const files = (await readdir(folder)).filter(name => name.endsWith(".sql")).sort();
  for (const name of files.filter(name => name < own)) await db.exec(await readFile(new URL(name, folder), "utf8"));

  await db.exec(`INSERT INTO souqak.stores VALUES ('shop-a',true),('shop-b',true);
    INSERT INTO souqak.identities (user_id) VALUES ('buyer')`);
  const orders = [["paid", "new"], ["paid", "completed"], ["paid", "cancelled"], ["expired", "unpaid"]];
  for (const [index, [order, part]] of orders.entries()) {
    const id = `ord-261223-0000000${"abcd"[index]}`;
    await db.query(`INSERT INTO souqak.shopper_orders (id, account_id, request_key, request_digest, basket_revision,
      status, held_until, delivery, ship_to, bill_to, items_minor, savings_minor, discount_minor, shipping_minor,
      tax_minor, total_minor, paid_at)
      VALUES ($1,'buyer',$2,'d',1,$3,now(),'standard','{}','{}',100,0,0,20,0,120,$4)`,
    [id, randomUUID(), order, order === "paid" ? new Date().toISOString() : null]);
    await db.query(`INSERT INTO souqak.shopper_order_stores (order_id, merchant_id, store_name_ar, store_name_en, status,
      items_minor, savings_minor, discount_minor, shipping_minor, tax_minor, total_minor, expected_on, received_at,
      placed_at) VALUES ($1,'shop-a','s','s',$2,100,0,0,20,0,120,'2026-12-30',$3,now())`,
    [id, part, part === "completed" ? new Date().toISOString() : null]);
  }

  await db.exec(await readFile(new URL(own, folder), "utf8"));
  const booked = (await db.query(`SELECT right(e.order_id, 1) AS order, e.kind, e.gross_minor::int AS gross
    FROM money.events e ORDER BY e.order_id, e.id`)).rows;
  assert.deepEqual(booked.map(row => [row.order, row.kind, row.gross]),
    [["a", "sale", 120], ["b", "sale", 120], ["c", "sale", 120], ["c", "refund", 120]], "nothing for the unpaid order");
  assert.deepEqual((await db.query("SELECT * FROM money.differences()")).rows, []);
});
