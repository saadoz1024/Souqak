// What the background worker does with its own login, on embedded PostgreSQL: it frees the stock of an
// unpaid order, scans files and cleans the storage. Run with: node --test tests/worker-roles.mjs
// The connection itself, and who is refused what, is in tests/worker-db-native.mjs.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { scanWaitingFiles } from "../lib/server/file-store.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const home = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null,
  building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" };

test("the background worker's own login", async t => {
  const { admin, db, auth, a } = await embeddedApp(t);
  await admin("CREATE ROLE worker_login LOGIN IN ROLE sq_worker");
  const ask = async (call, values = [], businessId) =>
    (await db.query({ personId: a.id, businessId }, `SELECT souqak.${call} AS answer`, values)).rows[0].answer;
  const works = async (call, values = []) =>
    (await admin(`SELECT souqak.${call} AS answer`, values, "worker_login"))[0].answer;

  await t.test("an overdue order expires once and its stock comes back", async () => {
    const address = { id: randomUUID(), revision: "1" };
    assert.equal((await ask("add_address($1,$2::jsonb,false,20)", [address.id, JSON.stringify(home)])).outcome, "ok");
    const basket = createShopperBasket(auth, () => true, db.forAccount());
    const { revision } = await basket.read(a.session);
    await basket.write(a.session, revision, { type: "quantity", slug: "shop-a-cup", quantity: 2,
      selection: await basket.select(a.session, "shop-a-cup") });
    const choice = JSON.stringify({ delivery: "express", method: "card", address });
    const { review: { review: seen } } = await ask("review_checkout($1::jsonb)", [choice]);
    const { outcome, order } = await ask("place_order($1,$2,$3::jsonb)", [randomUUID(), seen, choice]);
    assert.equal(outcome, "ok");
    const held = async () => (await admin("SELECT on_hand::int, held::int FROM inventory.stock WHERE merchant_id='shop-a'"))[0];
    assert.deepEqual(await held(), { on_hand: 7, held: 2 });

    assert.equal(await works("expire_unpaid_orders(20)"), 0, "its time is not over");
    await admin("UPDATE souqak.shopper_orders SET held_until=now()-interval '1 second' WHERE id=$1", [order.id]);
    assert.equal(await works("expire_unpaid_orders(20)"), 1);
    assert.equal(await works("expire_unpaid_orders(20)"), 0);
    assert.deepEqual(await held(), { on_hand: 7, held: 0 });
    assert.deepEqual(await admin("SELECT status FROM souqak.shopper_orders WHERE id=$1", [order.id]), [{ status: "expired" }]);
  });

  await t.test("a waiting file is scanned, and a deleted one is cleaned away", async () => {
    await admin("UPDATE souqak.memberships SET permissions=permissions || 'vendor.catalog.write'::text WHERE user_id=$1", [a.id]);
    const [key, click] = [randomUUID(), randomUUID()];
    const place = [key, click, "shop-a", "product-picture", "shop-a-cup"];
    assert.equal((await ask("begin_upload($1,$2,$3,$4,$5,$6)", [...place, 1000], "shop-a")).outcome, "ok");
    const { file } = await ask("finish_upload($1,$2,$3,$4,$5,$6,$7)", [...place, "f-" + randomUUID(),
      { name: "cup.png", mediaType: "image/png", bytes: 1000, width: 600, height: 600, sha256: "a".repeat(64) }], "shop-a");
    assert.equal(file.scan, "waiting");

    const query = async (sql, values) => {
      const rows = await admin(sql, values, "worker_login");
      return { rows, rowCount: rows.length };
    };
    const asked = [];
    const get = async wanted => {
      asked.push(wanted);
      return { bytes: 0, stream: new Blob([]).stream() };
    };
    const services = { store: { get }, scanner: { scan: async () => "clean" } };
    assert.equal(await scanWaitingFiles(query, services), 1);
    assert.deepEqual(asked, [key]);
    assert.equal(await scanWaitingFiles(query, services), 0);
    assert.equal((await ask("open_file($1)", [file.id], "shop-a")).outcome, "ok");

    assert.equal((await ask("delete_file($1,1)", [file.id], "shop-a")).outcome, "ok");
    await admin("UPDATE souqak.file_leftovers SET due=now()");
    assert.deepEqual(await works("next_file_cleaning(10)"), [key]);
    await works("file_cleaned($1)", [key]);
    assert.deepEqual(await admin("SELECT storage_key FROM souqak.file_leftovers"), []);
  });
});
