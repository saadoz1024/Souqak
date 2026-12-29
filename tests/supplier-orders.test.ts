import assert from "node:assert/strict";
import { test } from "node:test";
import { ordersAddress, readOrders } from "../lib/supplier-orders.ts";

const read = (query: string) => readOrders(new URLSearchParams(query));
const none = { search: "", product: "", stage: "", from: "", to: "", page: "1", size: "10", order: "" };

test("an address is read back as it was written, and unknown values count as not chosen", () => {
  const asked = { search: "Najd 12", product: "كرسي 50%", stage: "shipped", from: "2026-12-01", to: "2026-12-31", page: "3", size: "20", order: "so-2026-00012" };
  assert.deepEqual(readOrders(new URL("http://x" + ordersAddress("sup-one", asked, { page: "3" })).searchParams), asked);
  assert.deepEqual(read("stage=__proto__&from=2026-02-29&to=2026-13-01&page=0&size=7&order=../1"), none);
  assert.equal(read("product=" + "a".repeat(120)).product.length, 100);
});

test("a period may have one end or be one day long, and a last day before the first is not used", () => {
  assert.deepEqual(read("from=2026-12-05"), { ...none, from: "2026-12-05" });
  assert.deepEqual(read("to=2026-12-05"), { ...none, to: "2026-12-05" });
  assert.deepEqual(read("from=2026-12-05&to=2026-12-05"), { ...none, from: "2026-12-05", to: "2026-12-05" });
  assert.deepEqual(read("from=2026-12-05&to=2026-12-04"), { ...none, from: "2026-12-05" });
  // What the browser gives while a year is still being typed.
  assert.deepEqual(read("from=0202-12-05"), none);
});

test("a change of the list starts again at page 1", () => {
  assert.equal(ordersAddress("sup-one", read("page=4&product=a&from=2026-12-05"), { product: "b" }), "/supplier/orders?store=sup-one&product=b&from=2026-12-05");
});
