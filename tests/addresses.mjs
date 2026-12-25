// Address book and delivery copy on embedded PostgreSQL. Run with: node --test tests/addresses.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { addAddress, addressLimit, changeAddress, copyDelivery, listAddresses } from "../lib/server/addresses.ts";
import { start } from "./fixtures/people-lists.mjs";

const home = {
  country: "SA", firstName: "متسوق", lastName: "سوقك", region: "riyadh", city: "الرياض", district: "حي نموذجي",
  building: "19-A", buildingType: "villa", postalCode: "00000", phone: "0500000000", fullAddress: "شارع المثال\nخلف المثال",
};
const saved = { ...home, phone: "+966500000000", shortAddress: null };
const office = { ...home, buildingType: "office", building: "", district: undefined, city: "Jeddah", region: "makkah" };

test("address book", async t => {
  const { admin, person, a, b } = await start(t, new PGlite());
  const book = async (who = a) => {
    const answer = await listAddresses(who);
    assert.ok(answer.ok, JSON.stringify(answer));
    return answer.value.addresses;
  };
  async function add(input = home, who = a, key = randomUUID()) {
    const answer = await addAddress(who, key, input);
    assert.ok(answer.ok, JSON.stringify(answer));
    return answer.value.addresses.find(address => address.id === key);
  }
  const change = (address, action, input, who = a) => changeAddress(who, address.id, action, address.revision, input);
  const lines = () => admin(`SELECT account_id, actor, record_id, action, fields FROM souqak.shopper_history
    WHERE record='address' ORDER BY id`);
  const defaults = async () => (await book()).filter(address => address.isDefault).map(address => address.id);
  async function clear() {
    for (let [first] = await book(); first; [first] = await book()) assert.ok((await change(first, "delete")).ok);
  }

  await t.test("the first address becomes the default, and the book shows every field of the form", async () => {
    const first = await add();
    assert.deepEqual(first, { ...saved, label: null, id: first.id, revision: "1", isDefault: true });
    const second = await add(office);
    assert.deepEqual(second, { ...saved, label: null, buildingType: "office", building: null, district: null, city: "Jeddah",
      region: "makkah", id: second.id, revision: "1", isDefault: false });
    const third = await add();
    assert.deepEqual((await book()).map(address => address.id), [first.id, third.id, second.id], "default, then newest");
    await clear();
  });

  await t.test("there is one default, and moving it changes no version", async () => {
    const first = await add();
    const second = await add({ ...office, isDefault: true });
    assert.deepEqual((await book()).map(x => [x.id, x.revision, x.isDefault]), [[second.id, "1", true], [first.id, "1", false]]);
    const [, old] = await book();
    const moved = await change(old, "default");
    assert.deepEqual(moved.value.addresses.map(x => [x.id, x.revision, x.isDefault]),
      [[first.id, "1", true], [second.id, "1", false]]);
    const again = await change(moved.value.addresses[0], "default");
    assert.equal(again.value.addresses[0].revision, "1", "already the default");
    // The switch cannot leave a book without a default. Leaving it out changes nothing.
    assert.deepEqual(await change(again.value.addresses[0], "edit", { ...home, isDefault: false }),
      { ok: false, code: "invalid", errors: { isDefault: "choose_another" } });
    const edited = await change(again.value.addresses[1], "edit", { ...office, isDefault: true });
    assert.deepEqual(edited.value.addresses.map(x => [x.id, x.revision, x.isDefault]),
      [[second.id, "1", true], [first.id, "1", false]]);
    // With a new word in it, the version of the edited address rises, and only that one.
    const worded = await change(edited.value.addresses[1], "edit", { ...home, city: "Abha", isDefault: true });
    assert.deepEqual(worded.value.addresses.map(x => [x.id, x.revision, x.isDefault]),
      [[first.id, "2", true], [second.id, "1", false]]);
    await assert.rejects(admin("UPDATE souqak.shopper_addresses SET is_default=true"), { code: "23505" });
    await clear();
  });

  await t.test("the same key adds one address, and a late repeat brings nothing back", async () => {
    const key = randomUUID();
    const clicks = await Promise.all([addAddress(a, key, home), addAddress(a, key, home)]);
    assert.deepEqual(clicks[0], clicks[1]);
    assert.equal((await book()).length, 1);
    assert.deepEqual(await addAddress(a, key, office), { ok: false, code: "used", revision: "1" });
    assert.equal((await book())[0].city, "الرياض");
    // Another person may use the same key. Neither hears about the other.
    assert.equal((await add(office, b, key)).city, "Jeddah");
    assert.equal((await book())[0].city, "الرياض");
    await change((await book(b))[0], "delete", undefined, b);
    await change((await book())[0], "delete");
    assert.deepEqual(await addAddress(a, key, home), { ok: false, code: "missing" });
    assert.deepEqual(await book(), []);
  });

  await t.test("the second editor gets a conflict and nothing is overwritten", async () => {
    const seen = await add();
    const [one, two] = await Promise.all(["Dammam", "Abha"].map(city => change(seen, "edit", { ...home, city })));
    assert.equal(one.value.addresses[0].city, "Dammam");
    assert.equal(one.value.addresses[0].revision, "2");
    assert.deepEqual(two, { ok: false, code: "stale", revision: "2" });
    for (const action of ["default", "delete"]) assert.equal((await change(seen, action)).code, "stale");
    const [now] = await book();
    assert.equal(now.city, "Dammam");
    const before = await lines();
    assert.equal((await change(now, "edit", { ...home, city: "Dammam" })).value.addresses[0].revision, "2");
    assert.deepEqual(await lines(), before, "a save that changes nothing adds no line");
    await clear();
  });

  await t.test("deleting the default makes the newest one left the default", async () => {
    const [first, second, third] = [await add(), await add(office), await add()];
    const left = await change(first, "delete");
    assert.deepEqual(left.value.addresses.map(x => [x.id, x.revision, x.isDefault]),
      [[third.id, "1", true], [second.id, "1", false]]);
    assert.deepEqual((await change(second, "delete")).value.addresses.map(x => x.isDefault), [true]);
    assert.deepEqual((await change((await book())[0], "delete")).value.addresses, []);
  });

  await t.test("the history says who, when and which fields, and keeps no address", async () => {
    await admin("TRUNCATE souqak.shopper_history");
    const first = await add();
    await change(first, "edit", { ...home, city: "Abha", phone: "+966 55 000 0000" });
    const second = await add({ ...office, isDefault: true });
    await change(second, "delete");
    const line = (id, action, ...fields) => ({ account_id: a.accountId, actor: a.accountId, record_id: id, action, fields });
    assert.deepEqual(await lines(), [
      line(first.id, "create"), line(first.id, "edit", "city", "phone"), line(first.id, "edit", "isDefault"),
      line(second.id, "create"), line(second.id, "delete"), line(first.id, "edit", "isDefault"),
    ]);
    const [{ all }] = await admin("SELECT json_agg(h)::text AS all FROM souqak.shopper_history h");
    for (const typed of ["متسوق", "سوقك", "الرياض", "Abha", "9665"]) assert.ok(!all.includes(typed), typed);
    const [{ recent }] = await admin("SELECT bool_and(at > now() - interval '1 hour') AS recent FROM souqak.shopper_history");
    assert.equal(recent, true);
    await clear();
  });

  await t.test("another customer cannot see, change or order to an address", async () => {
    const mine = await add();
    const theirs = await add(office, b);
    assert.deepEqual((await book(b)).map(address => address.id), [theirs.id]);
    const unknown = { ...mine, id: randomUUID() };
    for (const target of [mine, unknown]) {
      for (const action of ["default", "delete"])
        assert.deepEqual(await change(target, action, undefined, b), { ok: false, code: "missing" });
      assert.deepEqual(await change(target, "edit", home, b), { ok: false, code: "missing" });
      assert.deepEqual(await copyDelivery(b, { method: "pickup", billing: { id: target.id, revision: "1" } }),
        { ok: false, code: "missing", field: "billing" });
    }
    assert.deepEqual(await book(), [mine]);

    for (const sql of ["SELECT * FROM souqak.shopper_addresses", "SELECT * FROM souqak.shopper_history",
      "DELETE FROM souqak.shopper_addresses", `SELECT souqak.address_book('${a.accountId}')`,
      "SELECT souqak.hold_shopper('shopper.address.own')"])
      await assert.rejects(b.query(sql), { code: "42501" }, sql);
    await change(theirs, "delete", undefined, b);
    await clear();
  });

  await t.test("without a person or without the permission nothing opens", async () => {
    const mine = await add();
    const everything = who => Promise.all([listAddresses(who), addAddress(who, randomUUID(), home), change(mine, "edit", home, who),
      change(mine, "delete", undefined, who), copyDelivery(who, { method: "pickup", billing: mine && { id: mine.id, revision: "1" } })]);
    const refused = Array(5).fill({ ok: false, code: "denied" });
    // An account that was never confirmed has no identity, whatever the server believes.
    assert.deepEqual(await everything(person(randomUUID())), refused);
    let asked = 0;
    assert.deepEqual(await everything({ accountId: "", query: () => { asked++; } }), refused);
    assert.equal(asked, 0, "the server refuses before it asks the database");
    await admin("DELETE FROM souqak.permissions WHERE name='shopper.address.own'");
    assert.deepEqual(await everything(a), refused, "the database refuses by itself");
    await admin("INSERT INTO souqak.permissions VALUES ('shopper.address.own','shopper')");
    assert.deepEqual(await book(), [mine]);
    await clear();
  });

  await t.test("a full book refuses one more, and the database holds the limit", async () => {
    for (let count = 1; count < addressLimit; count++) await add();
    const both = await Promise.all([addAddress(a, randomUUID(), home), addAddress(a, randomUUID(), home)]);
    assert.deepEqual(both.map(answer => answer.code ?? "added"), ["added", "full"]);
    assert.equal((await book()).length, addressLimit);
    assert.equal((await defaults()).length, 1);
    // No caller can raise the limit or switch it off.
    for (const most of [null, 1000]) {
      const { rows } = await a.query("SELECT souqak.add_address($1,$2,false,$3) AS answer",
        [randomUUID(), JSON.stringify(saved), most]);
      assert.equal(rows[0].answer.outcome, "full", String(most));
    }
    await clear();
  });

  const pick = ({ id, revision }) => ({ id, revision });

  await t.test("an order keeps full copies that later changes do not touch", async () => {
    const [ship, bill] = [await add(), await add(office)];
    const choice = { method: "shipping", speed: "same-day", address: pick(ship), billing: pick(bill) };
    await admin("CREATE TABLE souqak.fake_orders (delivery jsonb)");
    await admin("GRANT SELECT, INSERT ON souqak.fake_orders TO sq_shopper");
    // What piece 5 does: the copy and the order in one transaction.
    const order = () => a.transaction(async query => {
      const delivery = await copyDelivery({ ...a, query }, choice);
      if (!delivery.ok) return delivery;
      await query("INSERT INTO souqak.fake_orders VALUES ($1::jsonb)", [JSON.stringify(delivery.value)]);
      return delivery;
    });
    // A change of the default in another tab leaves the order of this one as it is.
    assert.ok((await change(bill, "default")).ok);
    assert.ok((await copyDelivery(a, choice)).ok);
    assert.ok((await change((await book())[0], "default")).ok);
    const expected = { method: "shipping", speed: "same-day", address: saved,
      billing: { ...saved, buildingType: "office", building: null, district: null, city: "Jeddah", region: "makkah" } };
    assert.deepEqual((await order()).value, expected);
    await change(ship, "edit", { ...home, city: "Abha" });
    await change(bill, "delete");
    assert.deepEqual(await admin("SELECT delivery FROM souqak.fake_orders"), [{ delivery: expected }]);
    // The person has not seen the new city, so the next order must ask again.
    assert.deepEqual(await order(), { ok: false, code: "stale", revision: "2", field: "address" });
    assert.equal((await admin("SELECT delivery FROM souqak.fake_orders")).length, 1);
    await admin("DROP TABLE souqak.fake_orders");
    await clear();
  });

  await t.test("pickup needs only a billing address", async () => {
    const bill = await add();
    assert.deepEqual((await copyDelivery(a, { method: "pickup", billing: pick(bill) })).value,
      { method: "pickup", speed: null, address: null, billing: saved });
    assert.deepEqual(await copyDelivery(a, { method: "shipping", speed: "standard", address: { id: randomUUID(), revision: "1" },
      billing: pick(bill) }), { ok: false, code: "missing", field: "address" });
    for (const method of [null, "drone"])
      assert.equal((await a.query("SELECT souqak.copy_delivery($1,$2,1,$2,1) AS answer", [method, bill.id])).rows[0].answer.outcome,
        "denied", String(method));
    await clear();
  });

  await t.test("a failure leaves nothing behind", async () => {
    const mine = await add();
    const before = [await book(), await lines()];
    // Past the server's checks the table still refuses, after the old default was already taken away.
    for (const wrong of [{ region: "atlantis" }, { phone: "0500000000" }, { postalCode: "123" }, { city: " " }, { country: "US" }]) {
      const fields = JSON.stringify({ ...saved, ...wrong });
      await assert.rejects(a.query("SELECT souqak.add_address($1,$2,true)", [randomUUID(), fields]), { code: "23514" });
      await assert.rejects(a.query("SELECT souqak.change_address($1,1,'edit',$2,null)", [mine.id, fields]), { code: "23514" });
    }
    await assert.rejects(a.transaction(async query => {
      assert.ok((await addAddress({ ...a, query }, randomUUID(), { ...home, isDefault: true })).ok);
      throw Error("the next step fails");
    }), /next step/);
    assert.deepEqual([await book(), await lines()], before);
    await clear();
  });

  await t.test("an account that is removed takes its addresses with it", async () => {
    const gone = person(randomUUID());
    await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [gone.accountId]);
    await add(home, gone);
    await admin("DELETE FROM souqak.identities WHERE user_id=$1", [gone.accountId]);
    assert.deepEqual(await admin("SELECT id FROM souqak.shopper_addresses"), []);
  });
});
