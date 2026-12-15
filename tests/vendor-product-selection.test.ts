import assert from "node:assert/strict";
import test from "node:test";
import type { DemoTab } from "../lib/demo-contract.ts";
import { selectedVendorProducts, toggleVendorProducts } from "../components/dashboards/vendor-home-selection.ts";

function productTab(...ids: string[]): DemoTab {
  return {
    id: "products",
    label: { en: "Products", ar: "المنتجات" },
    items: ids.map(id => ({
      id, status: "draft", date: "2026-12-01",
      title: { en: id, ar: id }, detail: { en: "Sample", ar: "عينة" },
    })),
  };
}

test("deselecting visible products preserves selections hidden by local filters", () => {
  const tab = productTab("a", "b", "c");
  const first = toggleVendorProducts(null, tab, ["a"], true);
  const both = toggleVendorProducts(first, tab, ["b", "c"], true);
  const hidden = toggleVendorProducts(both, tab, ["c", "b"], false);
  assert.deepEqual([...selectedVendorProducts(hidden, tab)], ["a"]);
});

test("only IDs in the authorized product list can be selected", () => {
  const tab = productTab("a");
  const selection = toggleVendorProducts(null, tab, ["stale", "a", "a"], true);
  assert.deepEqual([...selectedVendorProducts(selection, tab)], ["a"]);
});

test("a replacement list clears selection even when IDs are reused", () => {
  const tab = productTab("a", "b");
  const selection = toggleVendorProducts(null, tab, ["a"], true);
  const replacement = productTab("a", "b");
  assert.deepEqual([...selectedVendorProducts(selection, replacement)], []);
  const updated = toggleVendorProducts(selection, replacement, ["b"], true);
  assert.deepEqual([...selectedVendorProducts(updated, replacement)], ["b"]);
});

test("selection excludes stale IDs and clears on loss of the product tab", () => {
  const tab = productTab("a", "b");
  const selection = toggleVendorProducts(null, tab, ["a", "b"], true);
  tab.items.pop();
  assert.deepEqual([...selectedVendorProducts(selection, tab)], ["a"]);
  assert.deepEqual([...selectedVendorProducts(selection, null)], []);
});
