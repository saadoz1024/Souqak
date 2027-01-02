import assert from "node:assert/strict";
import { test } from "node:test";
import { readOrderHelp } from "../lib/server/order-help.ts";

const shopper = { accountId: "test-shopper" };

test("order help requires the shopper support permission", () => {
  assert.equal(readOrderHelp(null, "en", {}), null);
  assert.equal(readOrderHelp({ accountId: "" }, "en", {}), null);
});

test("order help browses topics and searches localized guidance", () => {
  const topicIds = (locale: "en" | "ar", q?: string) =>
    readOrderHelp(shopper, locale, { q })?.topics.map(({ id }) => id);

  assert.deepEqual(topicIds("en"), ["orders", "shipping", "payment", "returns"]);
  assert.deepEqual(topicIds("en", "  SHIPPING delivery "), ["shipping"]);
  assert.deepEqual(topicIds("en", "transaction reference"), ["payment"]);
  assert.deepEqual(topicIds("ar", "تتبع الشُّحنة"), ["shipping"]);
  assert.deepEqual(topicIds("ar", "المرتجعات"), ["returns"]);

  const topic = readOrderHelp(shopper, "en", { topic: "orders", q: "cancel" });
  assert.equal(topic?.selectedTopic, "orders");
  assert.deepEqual(topic?.topics[0]?.articles.map(({ title }) => title), ["Cancel an order"]);
});

test("order help treats unknown, invalid and unmatched searches as empty", () => {
  for (const input of [{ q: "unknown phrase" }, { topic: "__proto__" },
    { topic: ["orders", "returns"] }, { q: ["cancel", "cancel"] },
    { q: "a".repeat(121) }, { topic: "returns", q: "shipment" }]) {
    assert.deepEqual(readOrderHelp(shopper, "en", input)?.topics, []);
  }
});
