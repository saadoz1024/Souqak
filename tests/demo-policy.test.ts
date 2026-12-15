import assert from "node:assert/strict";
import { test } from "node:test";
import { readDemo } from "../lib/demo-policy.ts";
import { demoData, demoMemberships } from "../lib/demo-data.ts";
import { createDashboardFixture, dashboardAction } from "../lib/dashboard-policy.ts";
import { entries } from "../lib/data.ts";
import type { DemoItem, DemoTab } from "../lib/demo-contract.ts";

const actor = { userId: "demo-user", merchantId: "merchant-a" };
const supplier = { action: "supplier.home.read" };
const directory = { action: "vendor.suppliers.read" };
const grants = demoMemberships[0].permissions;

test("an active selected membership and each separate role grant are mandatory", () => {
  const member = { ...actor, active: true, permissions: grants.filter(p => p.startsWith("demo.supplier.")) };
  assert.ok(readDemo(actor, [member], demoData, supplier, false));
  for (const command of [directory, { action: "vendor.home.read" }, { action: "factory.home.read" },
    { action: "investor.home.read" }]) {
    assert.equal(readDemo(actor, [member], demoData, command, false), null);
  }
  for (const memberships of [
    [], [member, member], [{ ...member, active: false }], [{ ...member, userId: "user-b" }],
    [{ ...member, merchantId: "merchant-b" }], [{ ...member, permissions: ["supplier.order.read"] }],
    [{ ...member, permissions: member.permissions.filter(p => p !== "demo.supplier.quotes.list") }],
  ]) assert.equal(readDemo(actor, memberships, demoData, supplier, false), null);
  const foreign = { ...actor, merchantId: "merchant-b" };
  assert.equal(readDemo(foreign, [{ ...member, ...foreign }], demoData, supplier, false), null);
  assert.equal(readDemo(null, [member], demoData, supplier, false), null);
});

test("only an explicitly listed vendor projection can expose supplier profile fields", () => {
  const granted = { ...actor, active: true, permissions: ["demo.vendor.suppliers.list"] };
  const sample = demoData.suppliers[0];
  const enriched = { ...sample, account: "private", name: { ...sample.name, contact: "private" },
    products: [{ ...sample.products[0], cost: "private" }] };
  const data = { ...demoData, suppliers: [enriched, { ...sample, id: "hidden", listed: false }] };
  const result = readDemo(actor, [granted], data, directory, false);
  assert.ok(result && "items" in result);
  assert.deepEqual(result.items, [{ id: sample.id, name: sample.name, city: sample.city,
    category: sample.category, minimumHalalas: sample.minimumHalalas, rating: sample.rating,
    products: [sample.products[0]] }]);
  assert.equal(readDemo(actor, [granted], data, { action: "vendor.home.read" }, false), null);
  assert.equal(readDemo(actor, [{ ...granted, active: false }], data, directory, false), null);
  assert.equal(readDemo(actor, [granted], { ...data, merchantId: "merchant-b" }, directory, false), null);
});

test("periods include the cutoff day and every card and chart reconciles to authorized rows", () => {
  for (const area of ["vendor", "supplier", "investor", "factory"]) {
    let previous = 0;
    for (const [period, cutoff, length] of [
      ["7d", "2026-12-07", 7], ["30d", "2026-11-14", 30], ["90d", "2026-09-15", 90], ["all", "2026-08-15", 121],
    ] as const) {
      const home = readDemo(actor, demoMemberships, demoData, { action: area + ".home.read", period }, false);
      assert.ok(home && "tabs" in home);
      assert.equal(home.asOf, "2026-12-13");
      assert.equal(home.series.length, length);
      assert.equal(home.series[0].date, cutoff);
      assert.equal(home.series.at(-1)?.date, home.asOf);
      assert.equal(home.kpis.length, 4);
      assert.equal(new Set(home.kpis.map(k => k.id)).size, 4);
      for (const tab of home.tabs) {
        assert.ok(tab.items.every(row => row.date >= cutoff && row.date <= home.asOf));
      }
      for (const card of home.kpis) {
        const target: DemoTab | undefined = home.tabs.find(tab => tab.id === card.tab);
        assert.ok(target);
        const items: DemoItem[] = target.items.filter(item => !card.status || item.status === card.status);
        assert.equal(card.value, card.unit === "halalas"
          ? items.reduce((sum, item) => sum + (item.amountHalalas ?? 0), 0) : items.length);
      }
      const primary = home.tabs[0].items;
      assert.ok(primary.length > previous);
      previous = primary.length;
      for (const point of home.series) assert.equal(point.value, primary.filter(item => item.date === point.date).length);
      assert.equal(home.series.reduce((n, point) => n + point.value, 0), primary.length);
    }
  }
});

test("per-session catalog publication updates the draft row without mutating other dashboards", () => {
  const draft = { ...entries[0], slug: "cup", image: "/design/cup.webp", published: false };
  const a = createDashboardFixture(draft);
  const b = createDashboardFixture(draft);
  const status = (fixture: typeof a) => {
    const home = dashboardAction(fixture, { action: "vendor.home.read" });
    assert.ok(home && "tabs" in home);
    return home.tabs.find(t => t.id === "products")?.items.find(p => p.id === "p1")?.status;
  };
  assert.equal(status(a), "draft");
  dashboardAction(a, { action: "vendor.catalog.publish", id: "p1" });
  assert.equal(status(a), "published");
  assert.equal(status(b), "draft");
});
