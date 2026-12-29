import assert from "node:assert/strict";
import { test } from "node:test";
import { inventoryAddress, readInventory, stockFigures, stockState } from "../lib/supplier-inventory.ts";

const read = (query: string) => readInventory(new URLSearchParams(query));

test("a counted zero and a number that nobody entered are two states", () => {
  assert.deepEqual([null, 0, 1, Number.MAX_SAFE_INTEGER].map(stockState), ["unknown", "out", "in", "in"]);
});

test("the figures add up to the store, and never below zero", () => {
  assert.deepEqual(stockFigures(27, 1, 4), { all: 27, in: 4, out: 1, unknown: 22 });
  assert.equal(stockFigures(3, 2, 2).unknown, 0);
});

test("an address is read back as it was written, and unknown values count as not chosen", () => {
  const asked = { search: "كرسي 50%", stock: "out", page: "3", size: "20" };
  assert.deepEqual(readInventory(new URL("http://x" + inventoryAddress("sup-one", asked, { page: "3" })).searchParams), asked);
  assert.deepEqual(read("stock=low&page=0&size=7&search=%00"), { search: "", stock: "", page: "1", size: "10" });
  assert.deepEqual(read("stock=__proto__").stock, "");
  assert.equal(inventoryAddress("sup-one", asked, { stock: "" }), "/supplier/products?store=sup-one&search=" + encodeURIComponent("كرسي 50%").replaceAll("%20", "+") + "&size=20");
});
