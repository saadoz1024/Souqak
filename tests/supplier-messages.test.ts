// The door of the supplier's chats (S008) and the page without a field to write in.
import assert from "node:assert/strict";
import test from "node:test";
import { openSupplierChats } from "../lib/server/messages-page.ts";

const read = "business.message.read";
const business = (id: string, permissions: string[], active = true) => ({ id, name: { ar: id, en: id }, active, permissions });
const door = (asked: string, businesses: unknown) => openSupplierChats(new Headers(), asked,
  async () => ({ who: { businesses: async () => businesses, member: async (_: unknown, id: string) => ({ id }) } }) as never);

test("only a supplier's store with the right to read messages opens the chats", async () => {
  const all = [business("supply", [read, "supplier.quote.read"]), business("shop", [read, "vendor.order.read"]),
    business("alerts", ["supplier.order.read", "supplier.quote.read"]), business("sends", ["business.message.send", "supplier.quote.read"]),
    business("bare", [read]), business("closed", [read, "supplier.quote.read"], false)];
  const opened = await door("", all);
  assert.equal(opened.kind === "open" && opened.business.id, "supply");
  for (const id of ["shop", "alerts", "sends", "bare", "closed", "somebody-elses"]) assert.deepEqual(await door(id, all), { kind: "denied" }, id);
  assert.deepEqual(await door("", all.slice(1)), { kind: "denied" });
  const two = await door("", [...all, business("second", [read, "supplier.order.read"])]);
  assert.deepEqual(two.kind === "choose" && two.stores.map(({ id }) => id), ["supply", "second"]);
  // The right to read in one store and a supplier's right in another one do not add up.
  const split = [business("reads", [read]), business("supplies", ["supplier.quote.read"])];
  for (const id of ["", "reads", "supplies"]) assert.deepEqual(await door(id, split), { kind: "denied" }, id);
  assert.deepEqual(await door("supply", null), { kind: "signed_out" });
  assert.deepEqual(await openSupplierChats(new Headers(), "", async () => null), { kind: "closed" });
});

test("a failure is not a refusal", async t => {
  t.mock.method(console, "error", () => {});
  assert.deepEqual(await openSupplierChats(new Headers(), "supply", async () => { throw Error("no connection"); }), { kind: "failed" });
});
