import assert from "node:assert/strict";
import { test } from "node:test";
import { pageOfTab, vendorHomeAddress } from "../app/(dash)/[area]/home/vendor-tabs.ts";

const pages = { home: "overview", orders: "orders", products: "products", stock: "stock", suppliers: null, notifications: "notices", settings: "settings", wallet: "wallet", categories: "taxonomy" };

test("a known tab opens its own stored page, and no tab opens the overview", () => {
  for (const tab of ["products", "stock", "settings", "wallet"]) assert.equal(pageOfTab(pages, tab, true), tab);
  assert.equal(pageOfTab(pages, "categories", true), "taxonomy");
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

test("the way to the home keeps the store and the language, and a wrong store stays wrong", () => {
  assert.equal(vendorHomeAddress({}), "/vendor/home");
  assert.equal(vendorHomeAddress({ store: "rose-store", lang: "en", chat: "c-1", next: "//example.test" }), "/vendor/home?store=rose-store&lang=en");
  assert.equal(vendorHomeAddress({ store: "a&tab=orders", lang: "fr" }), "/vendor/home?store=a%26tab%3Dorders");
  assert.equal(vendorHomeAddress({ store: ["one", "two"], lang: ["ar", "en"] }), "/vendor/home?store=one&store=two");
  assert.equal(vendorHomeAddress({ store: "" }), "/vendor/home?store=");
});
