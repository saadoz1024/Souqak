import assert from "node:assert/strict";
import { test } from "node:test";
import { pageOfTab } from "../app/(dash)/[area]/home/vendor-tabs.ts";

const pages = { home: "overview", orders: "orders", products: "products", suppliers: null, notifications: "notices" };

test("a known tab opens its own stored page, and no tab opens the overview", () => {
  assert.equal(pageOfTab(pages, "products", true), "products");
  assert.equal(pageOfTab(pages, undefined, true), "overview");
  assert.equal(pageOfTab(pages, "suppliers", true), null, "a page that is not built yet keeps the sample home");
});

test("an unknown tab and a repeated one open the stored overview", () => {
  for (const tab of ["order", "", "toString", ["orders", "orders"], ["products"]])
    assert.equal(pageOfTab(pages, tab, true), "overview", String(tab));
  assert.equal(pageOfTab({ ...pages, home: null }, "order", true), null, "until the overview is built");
});

test("without a database there is no stored page", () => {
  for (const tab of [undefined, "products", "order", ["orders", "orders"]]) assert.equal(pageOfTab(pages, tab, false), null);
});
