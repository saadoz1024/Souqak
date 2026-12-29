import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

test("Part 19 backfills accepted quotes and preserves historic checkout snapshots", async t => {
  const { admin, pglite, a, db, auth } = await embeddedApp(t, "2026-12-24-22-store-settings.sql");
  const ask = async (sql, values, businessId) =>
    (await db.query({ personId: a.id, businessId }, sql, values)).rows[0].answer;

  await pglite.exec(`INSERT INTO souqak.stores (id, active, kind) VALUES ('mill',true,'supplier');
    INSERT INTO souqak.orders (id, merchant_id, status) VALUES ('so-2026-00001','mill','pending');
    INSERT INTO sourcing.quotes (id, vendor_id, supplier_id, started_by, state, version, closed_at, closed_by, order_id)
    VALUES ('q-2026-00001','shop-a','mill','vendor','accepted',2,'2026-12-24 22:00:00+00','vendor','so-2026-00001');
    INSERT INTO souqak.store_shipping (id, merchant_id, revision, created_at, updated_at, free_from_minor)
    VALUES ('shop-a','shop-a',1,now(),now(),101);
    INSERT INTO souqak.store_zones (id, merchant_id, revision, created_at, updated_at, country, price_minor)
    VALUES ('riyadh','shop-a',1,now(),now(),'SA',2500)`);
  const quoteId = "q-2026-00001";
  for (const [version, sentAt, days, subtotal, shipping] of [
    [0, "2026-12-21", null, null, null], [1, "2026-12-22", 2, 500, 100], [2, "2026-12-23", 4, 450, 200],
  ]) {
    await admin(`INSERT INTO sourcing.versions (quote_id, version, notes, delivery_address, valid_until,
      delivery_days_min, delivery_days_max, subtotal_halalas, discount_halalas, shipping_halalas, total_halalas)
      VALUES ($1,$2,'',$3,$4,$5,$5,$6,$7,$8,$9)`,
    [quoteId, version, version === 0 ? "Warehouse 4" : null, version === 0 ? null : "2026-12-30",
      days, subtotal, version === 0 ? null : 0, shipping, subtotal === null ? null : subtotal + shipping]);
    await admin(`INSERT INTO sourcing.lines (quote_id, version, position, product_id, name_ar, name_en, quantity,
      unit_price_halalas, total_halalas) VALUES ($1,$2,1,'sheet','ورق','Sheet',1,$3,$3)`, [quoteId, version, subtotal]);
    await admin("UPDATE sourcing.versions SET sent_at=$3 WHERE quote_id=$1 AND version=$2", [quoteId, version, sentAt]);
  }
  await admin("UPDATE souqak.memberships SET permissions = permissions || ARRAY['vendor.order.read'] WHERE user_id=$1", [a.id]);
  const address = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh",
    district: null, building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000",
    fullAddress: "Example street 1" };
  const addressId = randomUUID();
  assert.equal((await ask("SELECT souqak.add_address($1,$2::jsonb,false,20) AS answer",
    [addressId, JSON.stringify(address)])).outcome, "ok");
  const basket = createShopperBasket(auth, () => true, db.forAccount());
  const addItem = async () => {
    const { revision } = await basket.read(a.session);
    const slug = "shop-a-cup";
    const selection = await basket.select(a.session, slug);
    await basket.write(a.session, revision, { type: "quantity", slug, quantity: 1, selection });
  };
  const choice = JSON.stringify({ delivery: "standard", method: "card", address: { id: addressId, revision: "1" } });
  const review = async () => (await ask("SELECT souqak.review_checkout($1::jsonb) AS answer", [choice])).review;
  await addItem();
  const before = await review();
  const placed = await ask("SELECT souqak.place_order($1,$2,$3::jsonb) AS answer", [randomUUID(), before.review, choice]);
  assert.equal(placed.outcome, "ok");
  const id = placed.order.id;
  assert.equal((await ask("SELECT souqak.settle_simulated_payment($1,'succeeded') AS answer", [id])).outcome, "ok");
  const snapshot = () => admin(`SELECT shipping_minor, total_minor, expected_on::text FROM souqak.shopper_order_stores
    WHERE order_id=$1`, [id]);
  const historical = await snapshot();
  const notices = await admin("SELECT id FROM souqak.notifications ORDER BY seq");
  const permissions = await admin("SELECT user_id, permissions FROM souqak.memberships ORDER BY user_id");

  await pglite.exec("SET ROLE sq_owner");
  for (const file of ["2026-12-24-23-notices.sql", "2026-12-25-fulfilment.sql"]) {
    await pglite.exec(await readFile(new URL(`../db/migrations/${file}`, import.meta.url), "utf8"));
  }
  await pglite.exec("RESET ROLE");

  const purchase = await ask("SELECT souqak.read_purchase('so-2026-00001') AS answer", [], "shop-a");
  assert.equal(purchase.outcome, "ok");
  assert.deepEqual([purchase.order.status, purchase.order.expectedOn, purchase.order.shippingMinor,
    purchase.order.totalMinor, purchase.order.parcels], ["new", "2026-12-29", 200, 650, []]);
  assert.equal((await ask("SELECT souqak.read_tracking($1) AS answer", [id])).outcome, "ok");
  assert.deepEqual(await snapshot(), historical);
  assert.deepEqual(await admin("SELECT id FROM souqak.notifications ORDER BY seq"), notices);
  assert.deepEqual(await admin("SELECT user_id, permissions FROM souqak.memberships ORDER BY user_id"), permissions);
  await addItem();
  const after = await review();
  assert.equal(before.shippingMinor, 2500);
  assert.equal(after.shippingMinor, 0);
  assert.equal(after.totalMinor, after.stores[0].totalMinor);
});
