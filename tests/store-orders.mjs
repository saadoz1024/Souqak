// The order list of a store: search, period and a number on every tab, on embedded PostgreSQL.
// Run with: node --test tests/store-orders.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { confirmReceived } from "../lib/server/fulfilment.ts";
import { changeSellerOrder, readSellerOrder } from "./fixtures/sellers.mjs";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { searchStoreOrders } from "../lib/server/store-orders.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const home = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null,
  building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" };
const seller = ["vendor.order.read", "vendor.order.accept", "vendor.order.ship", "vendor.order.export"];
const day = shift => new Date(Date.now() + shift * 86_400_000 + 3 * 3_600_000).toISOString().slice(0, 10);

test("the order list of a store", async t => {
  const app = await embeddedApp(t);
  const { admin, db, auth, a, b } = app;
  const ask = async (sql, values) => (await db.query({ personId: a.id }, sql, values)).rows[0].answer;

  await admin("UPDATE souqak.memberships SET permissions = permissions || $1::text[]", [seller]);
  for (const [name, permissions] of [["keeper", seller], ["packer", ["vendor.catalog.read"]]]) {
    await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
    await admin("INSERT INTO souqak.memberships VALUES ($1,'shop-a',true,$2)", [name, permissions]);
  }
  /** A member as lib/server/request.ts would make it. `claims` lies to the first check. */
  const member = (id, store, permissions) => ({ accountId: id, merchantId: store,
    memberships: [{ userId: id, merchantId: store, active: true, permissions }],
    query: (sql, values) => db.query({ personId: id, businessId: store }, sql, values),
    transaction: work => db.transaction({ personId: id, businessId: store }, work) });
  const shopA = member("keeper", "shop-a", seller), shopB = member(b.id, "shop-b", seller);

  const addresses = {};
  for (const [name, fields] of [["test", home], ["ahmad", { ...home, firstName: "أَحْمَد", lastName: "المنصور" }]]) {
    addresses[name] = { id: randomUUID(), revision: "1" };
    assert.equal((await ask("SELECT souqak.add_address($1,$2::jsonb,false,20) AS answer", [addresses[name].id, JSON.stringify(fields)])).outcome, "ok");
  }
  const basket = createShopperBasket(auth, () => true, db.forAccount());
  /** An order of person a. `shops`: whose cup is in it. */
  async function order({ address = "test", shops = ["shop-a"], cups = 1, paid = true } = {}) {
    await admin("UPDATE inventory.stock SET on_hand = 7 + held, revision = revision + 1");
    for (const shop of shops) {
      const { revision } = await basket.read(a.session), slug = shop + "-cup";
      await basket.write(a.session, revision, { type: "quantity", slug, quantity: cups, selection: await basket.select(a.session, slug) });
    }
    const choice = JSON.stringify({ delivery: "standard", method: "card", address: addresses[address] });
    const { review } = await ask("SELECT souqak.review_checkout($1::jsonb) AS answer", [choice]);
    const placed = await ask("SELECT souqak.place_order($1,$2,$3::jsonb) AS answer", [randomUUID(), review.review, choice]);
    assert.equal(placed.outcome, "ok", JSON.stringify(placed));
    await ask("SELECT souqak.settle_simulated_payment($1,$2) AS answer", [placed.order.id, paid ? "succeeded" : "failed"]);
    return placed.order.id;
  }
  const good = async result => { const answer = await result; assert.ok(answer.ok, JSON.stringify(answer)); return answer.value; };
  const act = async (id, action, extra = {}) => good(changeSellerOrder(shopA, "vendor", id,
    { action, key: randomUUID(), revision: (await good(readSellerOrder(shopA, "vendor", id))).revision, ...extra }));
  const list = input => good(searchStoreOrders(shopA, input ?? {}));
  const ids = async input => (await list(input)).orders.map(({ id }) => id);
  const same = (found, wanted, why) => assert.deepEqual([...found].sort(), [...wanted].sort(), why);

  // One order at every stage. The oldest comes first here, so the list has them the other way round.
  const completed = await order(), shipped = await order(), ready = await order(), prepared = await order({ cups: 2 }), refused = await order(), fresh = await order({ address: "ahmad", shops: ["shop-a", "shop-b"] });
  const unpaid = await order({ paid: false });
  for (const id of [completed, shipped, ready, prepared]) await act(id, "accept");
  for (const id of [completed, shipped]) await act(id, "ship");
  await act(ready, "pack");
  // One of its two cups. It is still being prepared.
  await act(prepared, "pack", { lines: [{ line: 1, quantity: 1 }] });
  await act(refused, "decline", { reason: "None left" });
  const sent = await good(readSellerOrder(shopA, "vendor", completed));
  await good(confirmReceived({ accountId: a.id, query: (sql, values) => db.query({ personId: a.id }, sql, values) }, completed, { merchantId: "shop-a", revision: sent.revision }));
  const paid = [fresh, refused, prepared, ready, shipped, completed];
  const each = { new: 1, being_prepared: 1, ready_to_ship: 1, shipped: 1, completed: 1, cancelled: 1 };

  await t.test("every paid order, newest first, with its stage and a number for every stage", async () => {
    const all = await list();
    assert.deepEqual(all.orders.map(({ id }) => id), paid);
    assert.deepEqual(all.orders.map(({ stage }) => stage), ["new", "cancelled", "being_prepared", "ready_to_ship", "shipped", "completed"]);
    assert.deepEqual([all.page, all.size, all.total, all.from, all.to], [1, 10, 6, null, null]);
    assert.deepEqual(all.counts, each);
    assert.deepEqual(all.all, each);
    assert.equal(all.orders[0].shipTo.name, "أَحْمَد المنصور");
  });
  await t.test("the buyer's phone is in no answer", async () => assert.ok(!JSON.stringify(await list()).includes("500000000")));
  await t.test("an order that is not paid is not there, not even by its number", async () => {
    const found = await list({ search: unpaid });
    assert.deepEqual([found.total, found.counts], [0, {}]);
  });

  await t.test("a stage, and everything in progress. The other tabs keep their numbers", async () => {
    const found = await list({ stage: "in_progress" });
    assert.deepEqual(found.orders.map(({ id }) => id), [prepared, ready, shipped]);
    assert.deepEqual([found.total, found.counts], [3, each]);
    assert.deepEqual(await ids({ stage: "completed" }), [completed]);
    assert.deepEqual(await ids({ stage: "cancelled" }), [refused]);
  });

  await t.test("the number, with and without #, in capitals and in part", async () => {
    for (const search of [ready, "#" + ready.toUpperCase(), " # " + ready.slice(-8).toUpperCase()]) assert.deepEqual(await ids({ search }), [ready], search);
    const found = await list({ search: ready, stage: "new" });
    assert.deepEqual([found.total, found.counts, found.all], [0, { ready_to_ship: 1 }, each], "the tabs follow the search, the figures do not");
  });
  await t.test("a part of the name, with or without its marks", async () => {
    for (const search of ["احمد", "أحمد", "أَحْمَد", "المنصو", "  احمد   المنصور "]) assert.deepEqual(await ids({ search }), [fresh], search);
    same(await ids({ search: "PERSON" }), paid.slice(1));
    assert.deepEqual(await ids({ search: "%" }), [], "a sign is only a sign");
    assert.equal((await list({ search: " # " })).total, 6, "nothing to search for");
  });

  await t.test("a period counts whole days in Riyadh, today included", async () => {
    // The guard of an order lets nobody move its day, so this goes past it.
    await admin("SET session_replication_role = replica");
    for (const [id, days] of [[completed, 40], [shipped, 7], [ready, 6]])
      await admin("UPDATE souqak.shopper_order_stores SET placed_at = souqak.riyadh_start(souqak.riyadh_today() - $2::int) WHERE order_id = $1", [id, days]);
    await admin("RESET session_replication_role");
    const today = await list({ days: "1" });
    same(today.orders.map(({ id }) => id), [fresh, refused, prepared]);
    assert.deepEqual([today.from, today.to], [day(0), day(0)]);
    const week = await list({ days: "7" });
    same(week.orders.map(({ id }) => id), [fresh, refused, prepared, ready]);
    assert.deepEqual([week.from, week.to], [day(-6), day(0)]);
    assert.deepEqual(week.counts, { new: 1, cancelled: 1, being_prepared: 1, ready_to_ship: 1 });
    assert.deepEqual(week.all, each);
    assert.equal((await list({ days: "30" })).total, 5);
    assert.equal((await list({ days: "90" })).total, 6);
  });
  await t.test("the export of the same days holds the same orders", async () => {
    const { from, to, total } = await list({ days: "7", stage: "in_progress" });
    const { rows } = await shopA.query("SELECT souqak.export_store_orders($1::jsonb) AS answer", [JSON.stringify({ from, to, status: "processing" })]);
    assert.equal(rows[0].answer.outcome, "ok", JSON.stringify(rows[0].answer));
    same(rows[0].answer.export.rows.map(({ number }) => number.slice(1).toLowerCase()), [prepared, ready]);
    assert.equal(total, 2);
  });

  await t.test("pages, and one beyond the end", async () => {
    const second = await list({ page: "2", size: "4" });
    assert.deepEqual([second.page, second.size, second.total, second.orders.length], [2, 4, 6, 2]);
    const beyond = await list({ page: "9", size: "4" });
    assert.deepEqual([beyond.page, beyond.total, beyond.orders, beyond.counts], [9, 6, [], each]);
  });

  await t.test("another store sees its own part only", async () => {
    const theirs = await good(searchStoreOrders(shopB, {}));
    assert.deepEqual(theirs.orders.map(({ id }) => id), [fresh]);
    assert.ok(theirs.orders[0].lines.every(({ slug }) => slug === "shop-b-cup"));
    assert.deepEqual(theirs.all, { new: 1 });
    assert.equal((await good(searchStoreOrders(shopB, { search: ready }))).total, 0, "a number of the other store");
  });
  await t.test("without the right there is no list, whatever the server's first check was told", async () => {
    for (const who of [member("packer", "shop-a", ["vendor.catalog.read"]), member("packer", "shop-a", seller), member(b.id, "shop-a", seller)])
      assert.deepEqual(await searchStoreOrders(who, {}), { ok: false, code: "denied" });
  });
  await t.test("what the list does not know is refused", async () => {
    for (const [name, value, error = "invalid"] of [["stage", "unpaid"], ["stage", ["new"]], ["days", "8"], ["days", 7], ["page", "0"], ["page", "1.5"], ["size", "51"], ["search", 5],
      ["search", "a\0b"], ["search", "\uD800"], ["search", "x".repeat(101), "too_long"]]) {
      const answer = await searchStoreOrders(shopA, { [name]: value });
      assert.deepEqual([answer.ok, answer.code, answer.errors], [false, "invalid", { [name]: error }], name + " " + JSON.stringify(value).slice(0, 20));
    }
    assert.equal((await searchStoreOrders(shopA, { sort: "x" })).code, "invalid");
  });
});
