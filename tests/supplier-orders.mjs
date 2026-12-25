// S010 and S011 on embedded PostgreSQL: what the page reads and sends. Run with: node --test tests/supplier-orders.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { listSupplyOrders } from "../lib/server/fulfilment.ts";
import { changeSellerOrder } from "./fixtures/sellers.mjs";
import { exportSupplierOrders } from "../lib/server/exports.ts";
import { exportOrders, fileStage, listAddress, moveOrder, readAddress, readOrder, stages, stepsOf } from "../lib/supplier-orders.ts";
import { addSuppliers, plan } from "./fixtures/supplier-people.mjs";
import { openTestPeople } from "./fixtures/test-people.mjs";

test("the supplier's orders", async t => {
  const home = await openTestPeople();
  t.after(() => home.close());
  const world = await addSuppliers(home);
  const seller = world.member("supplier", "sup-one"), reader = world.member("supplierReads", "sup-one");
  const rights = { accept: true, ship: true, export: true };

  await t.test("the list: every stage with its count, search, pages, and nothing for others", async () => {
    const { value } = await listSupplyOrders(seller, { size: "10" });
    assert.equal(value.total, plan.length);
    assert.equal(value.orders.length, 10);
    for (const stage of stages) assert.equal(value.counts[stage], plan.filter(one => one === stage).length, stage);
    assert.equal((await listSupplyOrders(seller, { search: "Najd" })).value.total, 4);
    assert.equal((await listSupplyOrders(world.member("supplierEmpty", "sup-empty"), {})).value.total, 0);
    assert.equal((await listSupplyOrders(world.member("supplierWithout", "sup-one"), {})).code, "denied");
  });

  await t.test("each offered step is taken by the server, and no other one", async () => {
    for (const stage of stages) {
      for (const action of ["accept", "pack", "ship", "decline"]) {
        const id = await world.order();
        const way = { new: [], being_prepared: ["accept"], ready_to_ship: ["accept", "pack"], shipped: ["accept", "ship"] }[stage];
        if (!way) continue;
        for (const step of way) await world.move(id, step);
        const now = await world.read(id);
        assert.equal(now.stage, stage);
        const answer = await changeSellerOrder(seller, "supplier", id, { action, key: randomUUID(), revision: now.revision, ...(action === "decline" && { reason: "x" }) });
        // Packed already: the server would take "pack" only for pieces that are left.
        assert.equal(answer.ok, stepsOf(now, rights).includes(action), `${stage}: ${action}`);
      }
    }
  });

  await t.test("a half packed order is packed first, a half sent one cannot be rejected", async () => {
    const id = await world.order();
    await world.move(id, "accept");
    const half = await world.move(id, "pack", { lines: [{ line: 1, quantity: 1 }] });
    assert.deepEqual([half.stage, stepsOf(half, rights)], ["being_prepared", ["pack", "decline"]]);
    const sent = await world.move(id, "ship");
    assert.deepEqual([sent.stage, stepsOf(sent, rights)], ["being_prepared", ["pack", "ship"]]);
  });

  await t.test("without the rights nothing is offered, and the server refuses", async () => {
    const order = await world.read(await world.order());
    assert.deepEqual(stepsOf(order, { accept: false, ship: false, export: false }), []);
    assert.equal((await changeSellerOrder(reader, "supplier", order.id, { action: "accept", key: randomUUID(), revision: order.revision })).code, "denied");
    assert.equal((await exportSupplierOrders(reader, {})).code, "denied");
  });

  await t.test("the file takes the stages that the page sends", async () => {
    for (const stage of stages) {
      const status = fileStage(stage), file = await exportSupplierOrders(seller, { language: "ar", ...(status && { status }) });
      assert.ok(file.ok && file.value.rows > 0, stage);
    }
    assert.equal((await exportSupplierOrders(seller, { status: "completed" })).value.rows, plan.filter(one => one === "completed").length);
  });
});

test("addresses and lost answers", async () => {
  const read = text => readAddress(new URLSearchParams(text));
  assert.deepEqual(read("stage=flying&page=0&size=7&order=../x&search=%20a%00 "), { search: "a", stage: "", page: "1", size: "10", order: "" });
  assert.equal(listAddress("s", read("page=3&search=a"), { stage: "new" }), "/supplier/orders?store=s&search=a&stage=new");
  assert.equal(listAddress("s", read("page=3"), { page: "3", order: "so-2026-00001" }), "/supplier/orders?store=s&page=3&order=so-2026-00001");
  const step = { action: "accept", key: "k", revision: "1" }, reply = (status, body) => async () => new Response(body, { status });
  const move = send => moveOrder("me", "s", "so-2026-00001", step, send);
  assert.equal(await move(async () => { throw Error("offline"); }), "unconfirmed");
  assert.equal(await move(reply(502, "<html>")), "unconfirmed");
  assert.equal(await move(reply(200, "<html>")), "unconfirmed", "the sign-in page of a hotel is no answer");
  assert.equal(await move(reply(409, '{"error":"stale"}')), "stale");
  assert.equal(await move(reply(503, '{"error":"unavailable"}')), "failed");
  assert.equal(await readOrder("me", "s", "so-2026-00001", reply(404, "{}")), null);
  assert.equal(await exportOrders("me", "s", "ar", { search: "", stage: "" }, reply(403, '{"error":"denied"}')), "denied");
});
