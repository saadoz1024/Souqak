// A real delivery company behind pack, ship and decline, on embedded PostgreSQL. The company here is invented and
// counts what it is asked. Run with: node --test tests/delivery-company.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { changeSellerOrder, readParcelLabel, readSellerOrder } from "../lib/server/fulfilment.ts";
import { listWaitingParcels } from "../lib/server/orders.ts";
import { addReadyOrders } from "./fixtures/ready-orders.mjs";
import { openTestPeople } from "./fixtures/test-people.mjs";

let people, member, packed;
const open = [];
before(async () => {
  people = await openTestPeople();
  for (let n = 0; n < 4; n++) {
    // An account keeps at most 20 addresses, and the fixture writes one for each order. The orders have copies of their own.
    await people.as(null, "DELETE FROM souqak.shopper_addresses WHERE account_id=$1", [people.people.shopper.accountId]);
    const made = await addReadyOrders(people);
    ({ member } = made);
    packed ??= made.first;
    open.push(made.unpacked, made.fresh);
  }
});
after(() => people?.close());

const never = () => new Promise(() => {});
/** `first` runs before the company answers that call, and can hang, throw or answer something else. */
function express(first = {}) {
  const made = new Map(), calls = [];
  const step = (name, usual) => async asked => {
    calls.push([name, asked]);
    return await first[name]?.(asked) ?? usual(asked);
  };
  return { name: "example-express", calls, made, asked: name => calls.filter(([one]) => one === name).map(([, asked]) => asked),
    create: step("create", ({ key }) => {
      if (!made.has(key)) made.set(key, { reference: "ref-" + key, number: "EX" + String(made.size + 1).padStart(4, "0") + key.slice(0, 8) });
      return made.get(key);
    }),
    label: step("label", () => ({ url: "https://labels.example/1" })),
    cancel: step("cancel", () => "cancelled"),
    look: step("look", () => ({ state: "registered", at: "2026-12-25T10:00:00.000Z" })) };
}
const rows = id => people.as(null, "SELECT id, state, reference FROM souqak.shipments WHERE order_id=$1 ORDER BY changed_at, id", [id]);
const good = async result => { const answer = await result; assert.ok(answer.ok, JSON.stringify(answer)); return answer.value; };
const code = async result => { const answer = await result; return answer.ok ? "ok" : answer.code; };
const read = (id, company = null) => good(readSellerOrder(member, "vendor", id, company));
const press = async (id, action, more = {}) => ({ action, key: randomUUID(), revision: (await read(id)).revision, ...more });
const change = (id, input, company, ms = 300) => changeSellerOrder(member, "vendor", id, input, company, ms);
/** An accepted order without a parcel. */
async function accepted() {
  const id = open.shift();
  if ((await read(id)).status === "new") await good(change(id, await press(id, "accept"), null));
  return id;
}

test("the number of a real company is stored and is no trial, and an old invented parcel stays one", async () => {
  const id = await accepted(), company = express();
  const order = await good(change(id, await press(id, "pack"), company));
  const [{ key, to, pieces }] = company.asked("create");
  assert.deepEqual([order.shipping, order.parcels[0].number, order.parcels[0].simulated, order.parcels[0].label.simulated],
    ["on", company.made.get(key).number, false, false]);
  assert.deepEqual(await rows(id), [{ id: key, state: "used", reference: "ref-" + key }]);
  // The driver's company gets the phone, and the store gets it nowhere.
  assert.deepEqual([to.phone, pieces], ["+966500000000", order.lines.reduce((sum, line) => sum + line.quantity, 0)]);
  // The oldest one comes first, so the new parcel is the last of all.
  const waiting = await good(listWaitingParcels(member, { size: "50" }));
  assert.equal(waiting.parcels.length, waiting.total, "one page has to hold them all");
  assert.ok(!JSON.stringify([order, waiting]).includes(to.phone));
  assert.equal(waiting.parcels.find(parcel => parcel.orderId === id).simulated, false);
  const old = await read(packed, company);
  assert.deepEqual([old.shipping, old.parcels[0].simulated], ["on", true]);
  for (const [number, name] of [["SIM-000000000000", "example-express"], ["EX12345", "simulated"], ["EX 12345", "example-express"]]) {
    await assert.rejects(people.as(null, "INSERT INTO souqak.parcels (order_id, merchant_id, company, number, made_by) VALUES ('x','y',$1,$2,'z')", [name, number]), { code: "23514" });
  }
});

test("the same request, side by side and again later, is one shipment and one parcel", async () => {
  const id = await accepted(), company = express(), input = await press(id, "pack");
  const [first, second] = await Promise.all([1, 2].map(() => good(change(id, input, company))));
  const later = await good(change(id, input, company));
  assert.deepEqual([second.parcels, later.parcels, first.parcels.length, company.made.size], [first.parcels, first.parcels, 1, 1]);
  assert.equal(company.asked("cancel").length, 0);
});

test("a company that does not answer leaves the order as it was, and the next try is the same shipment", async () => {
  const id = await accepted(), input = await press(id, "ship"), was = await read(id);
  for (const silent of [{ create: never }, { create: () => { throw new Error("broken"); } }]) {
    const company = express(silent), start = Date.now();
    assert.equal(await code(change(id, input, company)), "unconfirmed");
    assert.ok(Date.now() - start < 5_000);
    assert.deepEqual(await read(id), was);
  }
  const [{ id: key, state }, ...more] = await rows(id);
  assert.deepEqual([state, more.length], ["asked", 0]);
  // Also from a page that was opened again, and so has a new key of its own.
  const company = express(), order = await good(change(id, { ...input, key: randomUUID() }, company));
  assert.deepEqual([company.asked("create").map(one => one.key), order.status, order.parcels.length], [[key], "shipped", 1]);
});

test("a shipment that the order refuses meanwhile is cancelled at the company", async () => {
  const id = await accepted();
  const company = express({ create: async () => { await good(change(id, await press(id, "decline", { reason: "Broken" }), null)); } });
  assert.equal(await code(change(id, await press(id, "pack"), company)), "stale");
  const [{ key }] = company.asked("create");
  assert.deepEqual([company.asked("cancel"), await rows(id)],
    [[{ key, reference: "ref-" + key }], [{ id: key, state: "cancelled", reference: "ref-" + key }]]);
  assert.deepEqual((await read(id)).parcels, []);
});

test("without a company no parcel is made, and everything else goes on", async () => {
  const id = await accepted(), was = await read(id);
  for (const action of ["pack", "ship"]) assert.equal(await code(change(id, await press(id, action), null)), "delivery_off");
  assert.deepEqual([await read(id), was.shipping, await rows(id)], [was, "off", []]);
  // What is packed already can leave: the goods are gone, whatever is connected now.
  await good(change(id, await press(id, "pack"), express()));
  assert.equal((await good(change(id, await press(id, "ship"), null))).status, "shipped");
});

test("a decline asks the company first, and only then ends the order and the shipment", async () => {
  const id = await accepted();
  await good(change(id, await press(id, "pack"), express()));
  const was = await read(id), input = await press(id, "decline", { reason: "Broken" });
  const collected = express({ look: () => ({ state: "collected", at: "2026-12-25T10:00:00.000Z" }) });
  assert.equal(await code(change(id, input, collected)), "state");
  assert.equal(await code(change(id, input, express({ look: never }))), "unconfirmed");
  assert.deepEqual([await read(id), collected.asked("cancel")], [was, []]);
  const slow = express({ cancel: never });
  assert.equal((await good(change(id, input, slow))).status, "cancelled");
  const [{ id: key, state, reference }] = await rows(id);
  assert.deepEqual([state, slow.asked("cancel")], ["unwanted", [{ key, reference }]], "not confirmed, so not forgotten");
});

test("the company's label is for the store of the parcel alone", async () => {
  const id = await accepted(), company = express();
  const { parcels: [{ number }] } = await good(change(id, await press(id, "pack"), company));
  assert.deepEqual(await good(readParcelLabel(member, "vendor", id, number, company)), { url: "https://labels.example/1" });
  // The same person really works in another store too, so only the rule about the parcel's own store can say no.
  await people.as(null, `INSERT INTO souqak.memberships (user_id, merchant_id, active, permissions)
    SELECT user_id, 'test-two', true, permissions FROM souqak.memberships WHERE user_id=$1 AND merchant_id='test-one'`, [member.accountId]);
  const identity = { personId: member.accountId, businessId: "test-two" };
  const other = { ...member, merchantId: "test-two", memberships: [{ ...member.memberships[0], merchantId: "test-two" }],
    query: (sql, values) => people.database.query(identity, sql, values) };
  assert.ok(Array.isArray((await good(listWaitingParcels(other, {}))).parcels), "a member there");
  assert.equal(await code(readParcelLabel(other, "vendor", id, number, company)), "missing");
  assert.deepEqual([await code(readParcelLabel(member, "vendor", packed, number, company)), await code(readParcelLabel(member, "vendor", id, number, null)),
    await code(readParcelLabel(member, "vendor", id, number, express({ label: never }), 200)), company.asked("label").length],
  ["missing", "delivery_off", "unconfirmed", 1]);
});

test("a store never reads the buyer's phone, also when the database would send it", async () => {
  const phone = "+966500000000", company = express();
  const sends = async (sql, values) => {
    const { rows } = await member.query(sql, values);
    return { rows: rows.map(({ answer }) => ({ answer: { ...answer, order: { ...answer.order, shipTo: { ...answer.order.shipTo, phone } } } })) };
  };
  const order = await good(readSellerOrder({ ...member, query: sends }, "vendor", packed, company));
  assert.deepEqual([order.parcels.length, order.shipTo, order.parcels[0].label.to], [1, (await read(packed, company)).shipTo, order.shipTo]);
  assert.ok(order.shipTo.city && !JSON.stringify(order).includes(phone));
});
