// Run with: node --test tests/supplier-order-search.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { exportSupplyOrders, listSupplyOrders, supplyOrdersCsv } from "../lib/server/fulfilment.ts";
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

  await t.test("SUP-030: export checks live permission, supplier scope, filters and field grants", async () => {
    const action = "supplier.order.export";
    const filters = { ...period, product: "oak", stage: "new" };
    const exportOrder = (who, input = filters) => exportSupplyOrders(who, input);
    const grant = async (who, ...fields) => {
      const permissions = [action, ...fields.map(field => action + "." + field)];
      await app.admin(`UPDATE souqak.memberships SET permissions = $3
        WHERE user_id = $1 AND merchant_id = $2`, [who.accountId, who.merchantId, permissions]);
      return { ...who, memberships: [{ ...who.memberships[0], permissions }] };
    };
    assert.equal((await exportOrder(supplier)).code, "denied");
    const noFields = await grant(withoutRead);
    assert.equal((await exportOrder(noFields)).code, "denied");
    const exporter = await grant(withoutRead, "number", "quantity");
    assert.equal((await listSupplyOrders(exporter, filters)).code, "denied");
    const result = await good(exportOrder(exporter));
    const numbers = [otherTrader, pair, midnight].map(id => "#" + id.toUpperCase());
    assert.deepEqual(result.columns, ["order_number", "quantity"]);
    assert.deepEqual(result.rows, numbers.map((order_number, n) => ({ order_number, quantity: [1, 2, 1][n] })));
    assert.equal(supplyOrdersCsv(result), "\uFEFForder_number,quantity\r\n" +
      numbers.map((number, n) => `"${number}",${[1, 2, 1][n]}\r\n`).join(""));
    assert.deepEqual((await good(exportOrder(exporter, { ...filters, search: "Najd" }))).rows, []);
    assert.deepEqual((await good(exportOrder(exporter, { ...filters, search: "#" + pair }))).rows, [result.rows[1]]);
    assert.equal((await exportOrder(exporter, { ...filters, columns: "trader_name" })).code, "invalid");
    assert.equal((await exportOrder(exporter, { ...filters, from: "2026-03-03" })).code, "invalid");

    const withTrader = await grant(withoutRead, "number", "trader-name");
    const named = await good(exportOrder(withTrader, { ...filters, search: "Najd" }));
    assert.deepEqual(named.columns, ["order_number", "trader_name"]);
    assert.deepEqual(named.rows, [{ order_number: numbers[0], trader_name: "Najd Home" }]);
    const allFields = await grant(withoutRead, "number", "trader-name", "total", "stage", "products", "quantity", "placed-at");
    const full = await good(exportOrder(allFields, { ...filters, search: "#" + pair }));
    assert.deepEqual(full.columns, ["order_number", "trader_name", "total_sar", "status", "products", "quantity", "placed_at"]);
    assert.deepEqual(Object.keys(full.rows[0]).sort(), [...full.columns].sort());
    assert.deepEqual([full.rows[0].total_sar, full.rows[0].status, full.rows[0].products, full.rows[0].quantity], [450, "new", 2, 2]);
    const otherExporter = await grant(otherSupplier, "number");
    assert.deepEqual((await good(exportOrder(otherExporter))).rows, []);
    await app.admin("UPDATE souqak.stores SET active = false WHERE id = 'sup-empty'");
    assert.equal((await exportOrder(otherExporter)).code, "denied");
    await app.admin("UPDATE souqak.stores SET active = true WHERE id = 'sup-empty'");
    await app.admin("UPDATE souqak.memberships SET permissions = '{}' WHERE user_id = $1 AND merchant_id = $2",
      [withTrader.accountId, withTrader.merchantId]);
    assert.equal((await exportOrder(withTrader)).code, "denied");
    await app.admin("UPDATE souqak.memberships SET permissions = $3 WHERE user_id = $1 AND merchant_id = $2",
      [otherSupplier.accountId, otherSupplier.merchantId, otherSupplier.memberships[0].permissions]);
    assert.equal(supplyOrdersCsv({ columns: ["trader_name"], rows: [{ trader_name: ' \t=1,"Demo"' }] }),
      '\uFEFFtrader_name\r\n"\'  =1,""Demo"""\r\n');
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
