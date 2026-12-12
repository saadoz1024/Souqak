import assert from "node:assert/strict";
import test from "node:test";
import { supplierProfiles } from "../lib/demo-directory.ts";
import { factoryTabs } from "../lib/demo-factory.ts";
import { investorTabs } from "../lib/demo-investor.ts";
import { supplierTabs } from "../lib/demo-supplier.ts";
import { vendorTabs } from "../lib/demo-vendor.ts";

test("role datasets have stable bilingual tabs, distinct detail IDs, safe amounts and calendar dates", () => {
  for (const [tabs, keys] of [
    [vendorTabs, ["orders", "products", "notifications"]],
    [supplierTabs, ["quotes", "orders", "products", "notifications"]],
    [investorTabs, ["stores", "opportunities", "notifications"]],
    [factoryTabs, ["requests", "quotes", "products", "notifications"]],
  ] as const) {
    assert.deepEqual(tabs.map(tab => tab.id), keys);
    const ids = new Set<string>();
    for (const tab of tabs) {
      assert.ok(tab.label.ar && tab.label.en && tab.items.length);
      for (const item of tab.items) {
        assert.match(item.id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
        assert.ok(!ids.has(item.id), item.id);
        ids.add(item.id);
        assert.equal(new Date(item.date).toISOString().slice(0, 10), item.date);
        assert.ok(item.date <= "2026-12-13");
        assert.ok(item.title.ar && item.title.en && item.detail.ar && item.detail.en);
        if (item.amountHalalas !== undefined) assert.ok(Number.isSafeInteger(item.amountHalalas) && item.amountHalalas >= 0);
        if (item.quantity !== undefined) assert.ok(Number.isSafeInteger(item.quantity) && item.quantity > 0);
      }
    }
  }
});

test("directory includes listed businesses and an unlisted control, with bilingual products only", () => {
  assert.equal(supplierProfiles.filter(item => item.listed).length, 8);
  assert.equal(supplierProfiles.filter(item => !item.listed).length, 1);
  assert.equal(new Set(supplierProfiles.map(item => item.id)).size, supplierProfiles.length);
  for (const item of supplierProfiles) {
    assert.ok(item.rating >= 0 && item.rating <= 5);
    assert.ok(Number.isSafeInteger(item.minimumHalalas) && item.minimumHalalas >= 0);
    for (const field of [item.name, item.category, item.city, ...item.products]) assert.ok(field.ar && field.en);
  }
});
