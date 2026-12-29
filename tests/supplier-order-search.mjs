// Run with: node --test tests/supplier-order-search.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { listSupplyOrders } from "../lib/server/fulfilment.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";
import { addSupplierOrders, good } from "./fixtures/supplier-orders.mjs";

test("supplier wholesale order search", async t => {
  const app = await embeddedApp(t);
  const { orders, supplier, otherSupplier, withoutRead, snapshot, revoke } = await addSupplierOrders(app);
  const { before, midnight, pair, prepared, otherTrader, shipped, completed, after } = orders;
  const day = "2026-03-02";
  const period = { from: day, to: day };
  const all = [after, completed, shipped, otherTrader, prepared, pair, midnight, before];
  const allCounts = { new: 3, being_prepared: 1, ready_to_ship: 1, shipped: 1, completed: 1, cancelled: 1 };
  const list = (input = {}, who = supplier) => good(listSupplyOrders(who, input));
  const ids = result => result.orders.map(order => order.id);
  const check = async (input, expected, counts, who = supplier) => {
    const result = await list(input, who);
    assert.deepEqual(ids(result), expected);
    assert.equal(result.total, expected.length);
    if (counts) assert.deepEqual(result.counts, counts);
    return result;
  };
  const states = await snapshot();

  await t.test("the fixture lists orders in all six stages", async () => {
    await check({}, all, allCounts);
  });

  await t.test("periods use inclusive Riyadh dates", async () => {
    await check({ from: day }, all.slice(0, -1));
    await check({ to: day }, all.slice(1));
    await check(period, [completed, shipped, otherTrader, prepared, pair, midnight],
      { completed: 1, shipped: 1, being_prepared: 1, new: 3 });
    await check({ from: "2026-03-01", to: "2026-03-01" }, [before], { cancelled: 1 });
  });

  await t.test("product search uses both names and counts an order with two matching lines once", async () => {
    for (const product of ["oAk", "بلوط"]) {
      await check({ product }, [after, otherTrader, prepared, pair, midnight, before],
        { ready_to_ship: 1, being_prepared: 1, new: 3, cancelled: 1 });
    }
    const panels = await check({ product: "oak panel" }, [pair, midnight], { new: 2 });
    assert.equal(panels.orders.find(order => order.id === midnight).lines[0].optionEn, "Wide");
    for (const product of ["50%", "%_", "_"]) await check({ product }, [shipped], { shipped: 1 });
  });

  await t.test("all filters apply before paging and counts ignore only the stage", async () => {
    // Include another stage with the same trader and product in the period, and another trader's oak order.
    const input = { ...period, product: "oak", stage: "new", search: "الخليج", size: "1" };
    const filtered = [];
    for (const page of [1, 2, 3]) {
      const result = await list({ ...input, page: String(page) });
      assert.deepEqual([result.page, result.size, result.total, result.counts], [page, 1, 2, { new: 2, being_prepared: 1 }]);
      filtered.push(...ids(result));
      assert.deepEqual(ids(result), [pair, midnight].slice(page - 1, page));
    }
    assert.deepEqual(filtered, [pair, midnight]);
    await check({ ...period, product: "oak", stage: "new" }, [otherTrader, pair, midnight], { new: 3, being_prepared: 1 });
    await check({ ...period, product: "oak", stage: "new", search: "#" + prepared },
      [], { being_prepared: 1 });
    await check({ ...period, product: "oak", stage: "new", search: "#" + pair }, [pair], { new: 1 });
  });

  await t.test("empty results and resetting all filters", async () => {
    await check({ ...period, product: "walnut", stage: "new", search: "الخليج" }, [], {});
    await check({}, all, allCounts);
  });

  await t.test("invalid days, reversed dates and a product query over 100 characters", async () => {
    for (const [input, field, error] of [
      [{ from: "2026-02-29" }, "from", "invalid"],
      [{ to: "2026-04-31" }, "to", "invalid"],
      [{ from: "2026-03-03", to: day }, "to", "invalid"],
      [{ product: "a".repeat(101) }, "product", "too_long"],
    ]) {
      const result = await listSupplyOrders(supplier, input);
      assert.deepEqual([result.ok, result.code, result.errors?.[field]], [false, "invalid", error]);
    }
  });

  await t.test("store scope, live read permission and unchanged order state", async () => {
    await check({}, [], {}, otherSupplier);
    const input = { ...period, product: "oak" };
    await check(input, [], {}, otherSupplier);
    assert.equal((await listSupplyOrders(withoutRead, input)).code, "denied");
    await check(input, [otherTrader, prepared, pair, midnight]);
    await revoke();
    // Reuse the member with its prior claims to check the database reads the current permission.
    assert.equal((await listSupplyOrders(supplier, input)).code, "denied");
    assert.deepEqual(await snapshot(), states);
  });
});
