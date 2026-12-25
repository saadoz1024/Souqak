// The short address of the Saudi National Address: typed, kept, ordered, on the waybill and on the company's label.
// Run with: node --test tests/short-address.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { addAddress, changeAddress, listAddresses, shortAddressRequired, validateAddress } from "../lib/server/addresses.ts";
import { readSellerOrder } from "../lib/server/fulfilment.ts";
import { listWaitingParcels } from "../lib/server/orders.ts";
import { start } from "./fixtures/people-lists.mjs";
import { addReadyOrders } from "./fixtures/ready-orders.mjs";
import { openTestPeople } from "./fixtures/test-people.mjs";

const home = {
  country: "SA", firstName: "متسوق", lastName: "سوقك", region: "riyadh", city: "الرياض", district: "حي نموذجي",
  building: "19-A", buildingType: "villa", postalCode: "00000", phone: "+966500000000", fullAddress: "شارع المثال",
};

test("the short address is read as people write it, and only its form is judged", () => {
  const read = (shortAddress, needed = false) => {
    const answer = validateAddress({ ...home, shortAddress }, needed);
    return answer.errors ?? answer.fields.shortAddress;
  };
  for (const written of ["ABCD1234", "abcd1234", " Abcd 1234 ", "ABCD-1234", "ABCD١٢٣٤", "ABCD۱۲۳۴", "\u200EABCD1234\u200F"])
    assert.equal(read(written), "ABCD1234", written);
  // The last two hold letters that become S, S and I in capitals.
  for (const wrong of ["ABC1234", "ABCDE1234", "ABCD123", "ABCD12345", "1234ABCD", "أبجد1234", "ABCD 12 E4", 12345678, ["ABCD1234"], "aßb1234", "abcı1234"])
    assert.deepEqual(read(wrong), { shortAddress: "invalid" }, JSON.stringify(wrong));
  for (const empty of ["", "  ", null]) assert.equal(read(empty), null);
  // A form that does not know the field yet says nothing about it.
  assert.equal(Object.hasOwn(validateAddress(home, false).fields, "shortAddress"), false);
});

test("one setting makes it required", () => {
  for (const [value, needed] of [["1", true], ["", false], [undefined, false], ["0", false], ["true", false]])
    assert.equal(shortAddressRequired({ SOUQAK_NATIONAL_ADDRESS_REQUIRED: value }), needed, String(value));
  const required = { errors: { shortAddress: "required" } };
  for (const input of [home, ...["", " ", null].map(shortAddress => ({ ...home, shortAddress }))])
    assert.deepEqual(validateAddress(input, true), required);
  assert.equal(validateAddress({ ...home, shortAddress: "abcd1234" }, true).fields.shortAddress, "ABCD1234");
  process.env.SOUQAK_NATIONAL_ADDRESS_REQUIRED = "1";
  try { assert.deepEqual(validateAddress(home), required, "without a word of the caller the setting decides"); }
  finally { delete process.env.SOUQAK_NATIONAL_ADDRESS_REQUIRED; }
});

test("the address book keeps it", async t => {
  const { admin, a } = await start(t, new PGlite());
  const only = async () => {
    const { value: { addresses } } = await listAddresses(a);
    assert.equal(addresses.length, 1);
    return addresses[0];
  };
  const edit = async input => {
    const before = await only();
    const answer = await changeAddress(a, before.id, "edit", before.revision, input);
    assert.ok(answer.ok, JSON.stringify(answer));
    return only();
  };
  const key = randomUUID();
  const typed = { ...home, shortAddress: "abcd 1234" };

  await t.test("added once, also after a second click, and other words under the same key are a conflict", async () => {
    for (const _click of [1, 2]) assert.ok((await addAddress(a, key, typed)).ok);
    const kept = await only();
    assert.deepEqual([kept.shortAddress, kept.id, kept.revision, kept.isDefault], ["ABCD1234", key, "1", true]);
    assert.equal((await addAddress(a, key, { ...typed, shortAddress: "ABCD1235" })).code, "used");
    assert.equal((await addAddress(a, key, home)).code, "used", "without it is not the same address");
  });

  await t.test("a change that does not name it keeps it, an empty one takes it away", async () => {
    let now = await edit(home);
    assert.deepEqual([now.shortAddress, now.revision], ["ABCD1234", "1"], "nothing changed, so no new version");
    now = await edit({ ...home, city: "Abha" });
    assert.deepEqual([now.shortAddress, now.revision], ["ABCD1234", "2"]);
    now = await edit({ ...home, city: "Abha", shortAddress: "" });
    assert.deepEqual([now.shortAddress, now.revision], [null, "3"], "an order copies it, so the version rises");
    now = await edit({ ...home, city: "Abha", shortAddress: "WXYZ5678" });
    assert.deepEqual([now.shortAddress, now.revision], ["WXYZ5678", "4"]);
    assert.deepEqual((await admin("SELECT action, fields FROM souqak.shopper_history WHERE record='address' ORDER BY id"))
      .map(line => [line.action, line.fields]),
    [["create", []], ["edit", ["city"]], ["edit", ["shortAddress"]], ["edit", ["shortAddress"]]], "the names of the fields, never the words");
  });

  await t.test("a server from before the field still adds, repeats and makes default", async () => {
    const old = { ...home, city: "Jeddah" }, id = randomUUID();
    const add = () => a.query("SELECT souqak.add_address($1::uuid,$2::jsonb,false) AS answer", [id, JSON.stringify(old)])
      .then(({ rows }) => rows[0].answer);
    for (const _click of [1, 2]) assert.equal((await add()).outcome, "ok");
    const { value: { addresses } } = await changeAddress(a, id, "default", "1");
    assert.deepEqual(addresses.map(one => [one.id, one.shortAddress, one.isDefault]), [[id, null, true], [key, "WXYZ5678", false]]);
  });

  await t.test("the database itself refuses another form", async () => {
    for (const wrong of ["abcd1234", "ABCD123", "ABCD12345", ""])
      await assert.rejects(admin(`UPDATE souqak.shopper_addresses SET short_address='${wrong}'`), { code: "23514" }, wrong);
  });
});

let people, made;
before(async () => { people = await openTestPeople(); made = await addReadyOrders(people); });
after(() => people?.close());
const shopper = (sql, values) => people.database.query({ personId: people.people.shopper.accountId }, sql, values)
  .then(({ rows }) => rows[0].answer);
async function choose(shortAddress, more = {}) {
  const id = randomUUID();
  const { outcome } = await shopper("SELECT souqak.add_address($1::uuid,$2::jsonb,false) AS answer",
    [id, JSON.stringify({ ...home, ...(shortAddress && { shortAddress }) })]);
  assert.equal(outcome, "ok");
  return { delivery: "standard", method: "card", address: { id, revision: "1" }, ...more };
}
const review = choice => shopper("SELECT souqak.review_checkout($1::jsonb) AS answer", [JSON.stringify(choice)]);
const place = (choice, seen) => shopper("SELECT souqak.place_order($1::uuid,$2,$3::jsonb) AS answer", [randomUUID(), seen, JSON.stringify(choice)]);

test("it stands on the waybill and on the company's label, and the phone never does", async () => {
  const { as } = people, { member } = made;
  // What an order from before the field looks like: the word itself is missing.
  const [{ old }] = await as(null, `UPDATE souqak.shopper_orders SET ship_to = ship_to - 'shortAddress' WHERE id=$1 RETURNING ship_to AS old`, [made.first]);
  assert.equal(Object.hasOwn(old, "shortAddress"), false);
  await as(null, `UPDATE souqak.shopper_orders SET ship_to = ship_to || '{"shortAddress":"ABCD1234"}' WHERE id=$1`, [made.second]);
  const labels = {};
  for (const id of [made.first, made.second]) {
    const { value } = await readSellerOrder(member, "vendor", id);
    labels[id] = value.parcels[0].label.to;
    assert.equal(Object.hasOwn(labels[id], "phone"), false);
  }
  assert.equal(labels[made.second].shortAddress, "ABCD1234");
  const short = list => Object.fromEntries(list.map(one => [one.order.toLowerCase().slice(1), one.to.shortAddress]));
  const waiting = await listWaitingParcels(member, { product: "test-one-product-2" });
  assert.deepEqual(short(waiting.value.parcels), { [made.first]: null, [made.second]: "ABCD1234" });
});

test("an order copies it, and with the setting on no order leaves without one", async () => {
  await people.as(null, "INSERT INTO souqak.shopper_items (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection) VALUES ($1,$2,1,false,$2,'test-one',false)",
    [people.people.shopper.accountId, "test-one-product-2"]);
  const refused = { outcome: "invalid", errors: { "address.shortAddress": "required" } };
  const needed = { shortAddressRequired: true };
  const without = await choose(null), withOne = await choose("ABCD1234", needed);
  const free = await review(without);
  assert.equal(free.outcome, "ok", "without the setting it may stay empty");
  assert.deepEqual(await review({ ...without, ...needed }), refused);
  assert.deepEqual(await place({ ...without, ...needed }, free.review.review), refused, "also when the page still shows the old check");
  const seen = await review(withOne);
  assert.equal(seen.outcome, "ok", JSON.stringify(seen));
  const { outcome, order } = await place(withOne, seen.review.review);
  assert.equal(outcome, "ok");
  assert.equal(order.shipTo.shortAddress, "ABCD1234");
});
