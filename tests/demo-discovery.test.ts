import assert from "node:assert/strict";
import { test } from "node:test";
import type { StoreSample } from "../lib/demo-discovery-contract.ts";
import { demoData } from "../lib/demo-data.ts";
import { readDemo } from "../lib/demo-policy.ts";

const actor = { userId: "demo-user", merchantId: "merchant-a" };
const factoryRead = { action: "supplier.factories.read" };
const comparison = { action: "investor.compare.read" };
const supplier = ["demo.supplier.factories.list"];
const investor = ["demo.investor.compare.read", "demo.investor.stores.list"];
function run(permissions: string[], command: unknown, data = demoData) {
  return readDemo(actor, [{ ...actor, active: true, permissions }], data, command, false);
}

test("dedicated grants cannot be inferred from other areas, existing reads or caller input", () => {
  for (const permissions of [[], ["demo.vendor.suppliers.list"], ["demo.supplier.home.read"], investor]) {
    assert.equal(run(permissions, factoryRead), null);
  }
  for (const permissions of [[], supplier, ["investor.metrics.read"], [investor[0]], [investor[1]]]) {
    assert.equal(run(permissions, comparison), null);
  }
  for (const command of [factoryRead, comparison]) {
    const permissions = [...supplier, ...investor];
    assert.equal(run(permissions, { ...command, merchantId: "merchant-b" }), null);
    assert.equal(run(permissions, command, { ...demoData, merchantId: "merchant-b" }), null);
    assert.equal(readDemo(actor, [{ ...actor, active: false, permissions }], demoData, command, false), null);
  }
});

test("factory discovery includes only approved bilingual fields for explicitly listed factories", () => {
  const label = { ar: "خزف", en: "Ceramics" };
  const visible = { id: "kiln", name: label, city: label, products: [label], capabilities: [label],
    minimumUnits: 20, leadDays: 8 };
  const data = { ...demoData, factories: [
    { ...visible, listed: true, contact: "private", products: [{ ...label, price: 12 }] },
    { ...visible, id: "other", listed: false },
  ] };
  assert.deepEqual(run(supplier, factoryRead, data), { illustrative: true, items: [visible] });
});

const storeId = "store-paper";
const sample: StoreSample = {
  merchantId: actor.merchantId, storeId, coverageFrom: "2026-08-15",
  orders: [
    { date: "2026-12-13", amountHalalas: 200 }, { date: "2026-12-13", amountHalalas: 300 },
    { date: "2026-12-07", amountHalalas: 201 }, { date: "2026-12-06", amountHalalas: 101 },
    { date: "2026-11-14", amountHalalas: 202 }, { date: "2026-11-13", amountHalalas: 50 },
    { date: "2026-09-15", amountHalalas: 100 }, { date: "2026-08-15", amountHalalas: 40 },
    { date: "2026-12-14", amountHalalas: 99 },
  ],
};

function result(samples: StoreSample[], period = "7d") {
  const response = run(investor, { ...comparison, period }, { ...demoData, samples });
  assert.ok(response && "source" in response);
  return response;
}

test("store allowlist, ownership and period precede aggregation and no order data is returned", () => {
  const response = result([sample, { ...sample, merchantId: "merchant-b" }, { ...sample, storeId: "other" }]);
  assert.equal(response.source, "synthetic-order-samples");
  assert.equal(response.from, "2026-12-07");
  assert.equal(response.items.some(row => row.id === "other"), false);
  assert.deepEqual(response.items.find(row => row.id === storeId), {
    id: storeId, name: demoData.tabs.investor[0].items[0].title, available: true,
    orderCount: 3, totalHalalas: 701, averageOrderHalalas: 234, activeDays: 2,
  });
  assert.equal(result([sample], "30d").items[0].orderCount, 5);
  assert.equal(result([sample], "90d").items[0].orderCount, 7);
  assert.equal(result([sample], "all").items[0].orderCount, 8);
  assert.doesNotMatch(JSON.stringify(response), /merchantId|coverageFrom|amountHalalas|"orders"|private/);
});

test("incomplete, foreign, ambiguous and unsafe samples never masquerade as zero", () => {
  for (const samples of [
    [], [sample, sample], [{ ...sample, merchantId: "merchant-b" }],
    [{ ...sample, coverageFrom: "2026-12-08" }],
    [{ ...sample, orders: [{ date: "2026-12-10", amountHalalas: 0.1 }] }],
    [{ ...sample, orders: [...sample.orders, { date: "2026-12-13", amountHalalas: Number.MAX_SAFE_INTEGER }] }],
  ]) {
    const row = result(samples).items[0];
    assert.equal(row.available, false);
    assert.deepEqual([row.orderCount, row.totalHalalas, row.averageOrderHalalas, row.activeDays],
      [null, null, null, null]);
  }
  const zero = result([{ ...sample, orders: [] }]).items[0];
  assert.equal(zero.available, true);
  assert.deepEqual([zero.orderCount, zero.totalHalalas, zero.averageOrderHalalas, zero.activeDays], [0, 0, null, 0]);
});

test("only saved or watched stores appear and average order value rounds half a halala up", () => {
  const stores = demoData.tabs.investor[0];
  const unrelated = { ...stores.items[0], status: "removed", id: "removed" };
  const tabs = { ...demoData.tabs, investor: [{ ...stores, items: [unrelated, stores.items[0]] }] };
  const eligible = { ...sample, orders: [{ date: "2026-12-13", amountHalalas: 101 },
    { date: "2026-12-13", amountHalalas: 100 }] };
  const response = run(investor, comparison, { ...demoData, tabs,
    samples: [eligible, { ...sample, storeId: unrelated.id }] });
  assert.ok(response && "source" in response);
  assert.equal(response.items.length, 1);
  assert.equal(response.items[0].id, storeId);
  assert.equal(response.items[0].averageOrderHalalas, 101);
  assert.equal(response.items[0].activeDays, 1);
});
