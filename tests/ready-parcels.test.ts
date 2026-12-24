import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readyParcels } from "../lib/server/ready-parcels.ts";
import type { Member } from "../lib/server/request.ts";
import { readOwn } from "../lib/waybill.ts";
// @ts-expect-error A fixture without types.
import { addReadyOrders } from "./fixtures/ready-orders.mjs";
// @ts-expect-error A fixture without types.
import { openTestPeople } from "./fixtures/test-people.mjs";

let test1: Awaited<ReturnType<typeof openTestPeople>>, made: { first: string; second: string; member: Member };
before(async () => { test1 = await openTestPeople(); made = await addReadyOrders(test1); });
after(() => test1?.close());
const good = async (n: number) => {
  const read = await readyParcels(made.member, "test-one-product-" + n);
  assert.ok(read.ok, JSON.stringify(read));
  return read.value;
};

test("only this product's packed parcels that nobody has collected", async () => {
  const { parcels, more } = await good(2);
  assert.equal(more, false);
  assert.deepEqual(parcels.map(one => one.order.toLowerCase().replace("#", "")).sort(), [made.first, made.second].sort());
  assert.deepEqual((await good(3)).parcels.map(one => one.order.toLowerCase().replace("#", "")), [made.second]);
  for (const n of [1, 5, 6, 7]) assert.deepEqual((await good(n)).parcels, [], `product ${n}`);
});

test("the waybill says who and what, and never a phone number", async () => {
  const one = (await good(3)).parcels[0]!;
  assert.deepEqual(one.lines.map(line => line.quantity), [2, 1]);
  assert.match(one.number, /^SIM-/);
  assert.equal(one.simulated, true);
  assert.match(one.to.name, /فيصل/);
  assert.equal(one.to.city, "جدة");
  assert.ok(one.to.address);
  assert.doesNotMatch(JSON.stringify(one), /966500000000|phone/);
});

test("without the right to see orders, and in another store, nothing", async () => {
  const [mine] = made.member.memberships;
  const less = { ...made.member, memberships: [{ ...mine!, permissions: ["vendor.catalog.read"] }] } as Member;
  assert.deepEqual(await readyParcels(less, "test-one-product-2"), { ok: false, code: "denied" });
  const other = { ...made.member, merchantId: "test-two" } as Member;
  assert.deepEqual(await readyParcels(other, "test-one-product-2"), { ok: false, code: "denied" });
});

test("an answer that is not ours counts as failed", async () => {
  const stop = new AbortController().signal, says = (body: string, status: number) => (async () => new Response(body, { status })) as typeof fetch;
  assert.deepEqual(await readOwn("a", "/x", stop, says("<html>", 200)), { refusal: "failed" });
  assert.deepEqual(await readOwn("a", "/x", stop, says('{"error":"signed_out"}', 401)), { refusal: "signed_out" });
  assert.deepEqual(await readOwn("a", "/x", stop, says('{"result":{"n":1}}', 200)), { value: { n: 1 } });
});
