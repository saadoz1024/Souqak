import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { listWaitingParcels } from "../lib/server/orders.ts";
import type { Member } from "../lib/server/request.ts";
import { readOwn, waitingAddress } from "../lib/waybill.ts";
// @ts-expect-error A fixture without types.
import { addReadyOrders } from "./fixtures/ready-orders.mjs";
// @ts-expect-error A fixture without types.
import { openTestPeople } from "./fixtures/test-people.mjs";

let test1: Awaited<ReturnType<typeof openTestPeople>>, made: { first: string; second: string; partly: string; member: Member };
before(async () => { test1 = await openTestPeople(); made = await addReadyOrders(test1); });
after(() => test1?.close());
/** What the address of the panel asks, as the route hands it on: a word that the server does not take would be refused here. */
const asked = (address: string) => Object.fromEntries(new URL(address, "http://local").searchParams);
const good = async (n: number, change = {}) => {
  const read = await listWaitingParcels(made.member, { ...asked(waitingAddress("test-one", "test-one-product-" + n, 1)), ...change });
  assert.ok(read.ok, JSON.stringify(read));
  return read.value;
};
const orders = ({ parcels }: { parcels: { orderId: string }[] }) => parcels.map(({ orderId }) => orderId);

test("the panel asks Backend's route, also for a product with signs in its id", () => {
  assert.equal(waitingAddress("test-one", "test-one-product-2", 1), "/api/vendor/parcels/test-one?product=test-one-product-2&size=50&page=1");
  assert.deepEqual(asked(waitingAddress("s", "a&page=9#x", 2)), { product: "a&page=9#x", size: "50", page: "2" });
});

test("only this product's packed parcels that nobody has collected, the oldest first", async () => {
  const both = await good(2);
  assert.deepEqual([both.total, orders(both)], [2, [made.first, made.second]]);
  assert.deepEqual(orders(await good(3)), [made.second]);
  for (const n of [1, 5, 6, 7]) assert.deepEqual(await good(n), { parcels: [], total: 0, page: 1, size: 50 }, `product ${n}`);
});

test("more than one answer holds come in parts, and after the last one the number of all of them still comes", async () => {
  assert.deepEqual(orders(await good(2, { size: "1", page: "2" })), [made.second]);
  const past = await good(2, { size: "1", page: "3" });
  assert.deepEqual([past.parcels, past.total, past.size], [[], 2, 1]);
});

test("the waybill says who and what, and never a phone number", async () => {
  const one = (await good(3)).parcels[0]!;
  assert.deepEqual(one.lines.map(line => line.quantity), [2, 1]);
  assert.match(one.number, /^SIM-/);
  assert.equal(one.simulated, true);
  assert.equal(one.order.toLowerCase(), "#" + made.second);
  assert.ok(one.from.nameAr && one.from.nameEn);
  assert.match(one.to.name, /فيصل/);
  assert.equal(one.to.city, "جدة");
  assert.ok(one.to.address);
  assert.doesNotMatch(JSON.stringify(one), /966500000000|phone/);
});

test("of an order that is packed in part, every packed parcel waits by itself, and a missing district is null", async () => {
  const { total, parcels } = await good(8);
  assert.deepEqual([total, parcels.map(one => [one.orderId, one.lines.map(line => line.quantity), one.to.district])],
    [2, [[made.partly, [1], null], [made.partly, [1], null]]]);
  assert.notEqual(parcels[0]!.number, parcels[1]!.number);
});

test("without the right to see orders, and in another store, nothing", async () => {
  const [mine] = made.member.memberships, input = { product: "test-one-product-2" };
  const less = { ...made.member, memberships: [{ ...mine!, permissions: ["vendor.catalog.read"] }] } as Member;
  assert.deepEqual(await listWaitingParcels(less, input), { ok: false, code: "denied" });
  const other = { ...made.member, merchantId: "test-two" } as Member;
  assert.deepEqual(await listWaitingParcels(other, input), { ok: false, code: "denied" });
});

test("an answer that is not ours counts as failed", async () => {
  const stop = new AbortController().signal, says = (body: string, status: number) => (async () => new Response(body, { status })) as typeof fetch;
  assert.deepEqual(await readOwn("a", "/x", stop, says("<html>", 200)), { refusal: "failed" });
  assert.deepEqual(await readOwn("a", "/x", stop, says('{"error":"signed_out"}', 401)), { refusal: "signed_out" });
  assert.deepEqual(await readOwn("a", "/x", stop, says('{"result":{"n":1}}', 200)), { value: { n: 1 } });
});
