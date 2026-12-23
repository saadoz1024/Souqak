// Branches, shipping, carriers, tax number, investment and workspace look on embedded PostgreSQL.
// Run with: node --test tests/store-shipping.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  addSetting, createStoreSettings, publicBranches, publicStore, publicStores, publishPage, readSettings, savePage,
  saveSetting, simulatedCarrierCheck, stepSetting, testCarrier, workspaceLook,
} from "../lib/server/store-settings.ts";
import { openDatabase } from "./fixtures/settings-database.mjs";

// The switches of lib/server/access-switches.ts, off by default: tests/access-switches.test.ts.
process.env.SOUQAK_PUBLIC_STORES = "1";

const all = ["vendor.store.read", "vendor.store.write", "vendor.store.publish", "vendor.locations.write",
  "vendor.shipping.write", "vendor.tax.write", "vendor.investment.write", "vendor.workspace.look"];
const people = {
  owner: ["shop-a", all],
  clerk: ["shop-a", ["vendor.store.read", "vendor.locations.write", "vendor.workspace.look"]],
  reader: ["shop-a", ["vendor.store.read"]],
  other: ["shop-b", all],
};
const branch = { nameAr: "", nameEn: "Olaya", country: "SA", city: "الرياض", address: "Street 1" };

test("branches, shipping and private settings", async t => {
  const { db, as, member, guest, count } = await openDatabase(people);
  t.after(() => db.close());
  const [owner, clerk, reader, other] = Object.keys(people).map(name => member(name));
  const lines = () => count("SELECT count(*) FROM souqak.setting_history");
  const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
  const add = async (kind, input, who = owner) => good(await addSetting(who, kind, randomUUID(), input));
  const rows = async (kind, who = owner) => good(await readSettings(who, kind)).rows;
  good(await savePage(owner, "0", { profile: { handle: "cedar", name: { ar: "", en: "Cedar" } } }));
  good(await publishPage(owner, "1"));

  await t.test("the first branch is the main address, and the roles can move", async () => {
    const first = await add("location", branch);
    const second = await add("location", { ...branch, nameEn: "Jeddah", city: "Jeddah", phone: "+966 (12) 000-0000",
      latitude: 21.5, longitude: 39.2, buildingType: "office", hours: { fri: [{ from: "16:00", to: "01:00" }] } });
    assert.deepEqual([first.main, first.dispatch, second.main, second.dispatch], [true, true, false, false]);
    assert.deepEqual([second.phone, second.latitude, second.buildingType], ["+966120000000", 21.5, "office"]);
    good(await stepSetting(owner, "location", second.id, "main", "1"));
    const now = await rows("location");
    assert.deepEqual(now.map(one => [one.nameEn, one.main, one.dispatch]), [["Olaya", false, true], ["Jeddah", true, false]]);
    // Neither may go while it has a role and another branch could take it.
    for (const { id, revision } of now) assert.equal((await stepSetting(owner, "location", id, "delete", revision)).code, "in_use");
    good(await stepSetting(owner, "location", second.id, "dispatch", now[1].revision));
    const [spare] = await rows("location");
    assert.equal(good(await stepSetting(owner, "location", spare.id, "delete", spare.revision)), null);
    assert.equal((await stepSetting(owner, "location", spare.id, "delete", spare.revision)).code, "missing");
    assert.equal((await rows("location")).length, 1);
  });

  await t.test("only published branches are public, and publishing has its own permission", async () => {
    const { id } = await add("location", { ...branch, nameEn: "Hidden" });
    const [shown] = await rows("location");
    assert.deepEqual(good(await publicBranches(guest, "cedar")), []);
    assert.equal((await stepSetting(clerk, "location", shown.id, "publish", shown.revision)).code, "denied");
    const live = good(await stepSetting(owner, "location", shown.id, "publish", shown.revision));
    assert.equal(good(await stepSetting(owner, "location", shown.id, "publish", shown.revision)).revision, live.revision,
      "a double click publishes once");
    const [seen, ...more] = good(await publicBranches(guest, "cedar", Date.parse("2026-12-25T14:00:00Z")));
    assert.equal(more.length, 0);
    assert.deepEqual([seen.name, seen.opening], [{ ar: "Jeddah", en: "Jeddah" },
      { today: [{ from: "16:00", to: "01:00" }], open: true }]);
    assert.ok(!("revision" in seen) && !("main" in seen));
    assert.equal(good(await publicStore(guest, "cedar")).branchCount, 1);

    // Shoppers see this one, so changing it is publishing.
    const input = { ...branch, nameEn: "Changed" };
    assert.equal((await saveSetting(member("clerk", { permissions: all }), "location", shown.id, live.revision, input)).code, "denied");
    good(await saveSetting(clerk, "location", id, "1", input));
    assert.equal((await stepSetting(owner, "location", shown.id, "delete", live.revision)).code, "published");
    good(await stepSetting(owner, "location", shown.id, "unpublish", live.revision));
    assert.deepEqual(good(await publicBranches(guest, "cedar")), []);
    assert.equal((await publicBranches(guest, "nobody")).code, "missing");
  });

  await t.test("a double click makes one row, and the second editor gets a conflict", async () => {
    const key = randomUUID();
    const before = [await count("SELECT count(*) FROM souqak.store_zones"), await lines()];
    const zone = { country: "SA", city: "Riyadh", priceMinor: 1500 };
    const first = good(await addSetting(owner, "zone", key, zone));
    assert.deepEqual(good(await addSetting(owner, "zone", key, zone)), first);
    assert.deepEqual([await count("SELECT count(*) FROM souqak.store_zones"), await lines()], [before[0] + 1, before[1] + 1]);

    good(await saveSetting(owner, "zone", first.id, "1", { ...zone, priceMinor: 1800 }));
    const late = await saveSetting(owner, "zone", first.id, "1", { ...zone, priceMinor: 1 });
    assert.deepEqual([late.code, late.revision], ["stale", "2"]);
    assert.equal((await stepSetting(owner, "zone", first.id, "delete", "1")).code, "stale");
    const { history } = good(await readSettings(reader, "zone"));
    assert.deepEqual([history[0].action, history[0].actor, history[0].changes],
      ["edit", "owner", { price_minor: { from: 1500, to: 1800 } }]);

    assert.deepEqual((await addSetting(owner, "zone", randomUUID(), { ...zone, city: "RIYADH " })).errors, { city: "duplicate" });
    good(await stepSetting(owner, "zone", first.id, "delete", "2"));
  });

  await t.test("a carrier needs a working account, and no secret is ever kept", async () => {
    const secret = await addSetting(owner, "carrier", randomUUID(), { company: "smsa", accountNumber: "SM-1000",
      apiKey: "not-a-real-key", secretKey: "not-a-real-key" });
    assert.deepEqual(secret.errors, { apiKey: "not_supported", secretKey: "not_supported" });
    const carrier = await add("carrier", { company: "smsa", accountNumber: "SM-1000", active: true, tracking: true });
    assert.deepEqual([carrier.nameEn, carrier.status, carrier.testedAt], ["SMSA", "setup", null]);
    assert.ok(!("testedAccount" in carrier));
    const tested = good(await testCarrier(owner, carrier.id, "1", simulatedCarrierCheck));
    assert.deepEqual([tested.status, tested.testPassed, tested.simulated], ["active", true, true]);
    assert.match(tested.testedAt, /Z$/);

    const moved = good(await saveSetting(owner, "carrier", carrier.id, "2",
      { company: "smsa", accountNumber: "SM-2000", active: true }));
    assert.equal(moved.status, "setup", "the old test says nothing about a new number");
    const refused = { simulated: true, test: async () => { throw Error("no answer"); } };
    assert.deepEqual([good(await testCarrier(owner, carrier.id, "3", refused)).status, (await rows("carrier"))[0].testPassed],
      ["setup", false]);
    const swapped = { simulated: true, async test() {
      await db.query("UPDATE souqak.store_carriers SET account_number='SM-3000' WHERE id=$1", [carrier.id]);
      return true;
    } };
    assert.equal((await testCarrier(owner, carrier.id, "4", swapped)).code, "stale", "the number changed during the test");
    assert.deepEqual((await addSetting(owner, "carrier", randomUUID(), { company: "smsa" })).errors, { company: "duplicate" });
    const [{ revision }] = await rows("carrier");
    good(await stepSetting(owner, "carrier", carrier.id, "delete", revision));
  });

  await t.test("shipping prices for checkout", async () => {
    const options = async (city, { grams = 500, subtotal = 10000, country = "SA", store = "shop-a" } = {}) =>
      (await db.query("SELECT souqak.shipping_options($1,$2,$3,$4,$5) AS found",
        [store, country, city, grams, subtotal])).rows[0].found.map(one => [one.name?.en ?? null, one.priceMinor]);
    assert.deepEqual(await options("Riyadh"), [], "without a zone there is no offer, and never a free one");
    const riyadh = await add("zone", { country: "SA", city: "الرياض", priceMinor: 1500 });
    assert.deepEqual(await options("الرِّياض "), [[null, 1500]], "marks and spaces make no difference");
    assert.deepEqual(await options("Jeddah"), []);
    await add("zone", { country: "SA", priceMinor: 3000 });
    assert.deepEqual(await options("Jeddah"), [[null, 3000]]);
    assert.deepEqual(await options("الرياض"), [[null, 1500]], "the city comes before the country");
    assert.deepEqual(await options("Dubai", { country: "AE" }), []);
    assert.deepEqual(await options("الرياض", { store: "shop-b" }), []);

    const custom = { company: "custom", active: true };
    await add("carrier", { ...custom, nameEn: "Flat", pricing: "flat", flatMinor: 900 });
    await add("carrier", { ...custom, nameEn: "By zone" });
    await add("carrier", { ...custom, nameEn: "Free over 200", pricing: "free-from", freeFromMinor: 20000 });
    await add("carrier", { ...custom, nameEn: "Chosen by the store", chosenBy: "merchant" });
    await add("carrier", { ...custom, nameEn: "Off", active: false });
    await add("carrier", { company: "dhl", active: true, accountNumber: "D-1" });
    assert.deepEqual(await options("الرياض"), [["Flat", 900], ["By zone", 1500], ["Free over 200", 1500]]);
    assert.deepEqual(await options("الرياض", { subtotal: 20000 }), [["Flat", 900], ["By zone", 1500], ["Free over 200", 0]]);

    good(await saveSetting(owner, "shipping", "shop-a", "0", { freeFromMinor: 50000, maxGrams: 2000, daysFrom: 1, daysTo: 3 }));
    assert.deepEqual(await options("الرياض", { subtotal: 50000 }), [["Flat", 0], ["By zone", 0], ["Free over 200", 0]]);
    assert.deepEqual(await options("الرياض", { grams: 2001 }), [], "too heavy");
    good(await saveSetting(owner, "zone", riyadh.id, "1", { country: "SA", city: "الرياض", priceMinor: 1500, active: false }));
    assert.deepEqual(await options("الرياض"), [["Flat", 900], ["By zone", 3000], ["Free over 200", 3000]]);
  });

  await t.test("the tax number and the investment stay private", async () => {
    const taxNumber = "300000000000003";
    good(await saveSetting(owner, "tax", "shop-a", "0", { taxNumber }));
    good(await saveSetting(owner, "investment", "shop-a", "0",
      { sharePercent: 20, goal: "A second branch", targetMinor: 7654321, takesOffers: true }));
    assert.equal((await rows("tax"))[0].taxNumber, taxNumber);
    for (const kind of ["tax", "investment"]) {
      assert.equal((await readSettings(reader, kind)).code, "denied");
      assert.equal((await readSettings(member("reader", { permissions: all }), kind)).code, "denied");
    }
    const seen = JSON.stringify([await publicStores(guest, null), await publicStore(guest, "cedar"), await publicBranches(guest, "cedar")]);
    for (const secret of [taxNumber, "7654321", "second branch", "sharePercent"]) assert.ok(!seen.includes(secret), secret);
    assert.equal(good(await publicStore(guest, "cedar")).takesOffers, true);

    good(await saveSetting(owner, "tax", "shop-a", "1", { taxNumber: "" }));
    const kept = JSON.stringify((await db.query("SELECT * FROM souqak.setting_history")).rows);
    assert.ok(!kept.includes(taxNumber) && !kept.includes("7654321"), "the history names the field, not the value");
    assert.deepEqual(good(await readSettings(owner, "tax")).history[0].changes, { tax_number: true });
  });

  await t.test("each person has their own look", async () => {
    assert.equal(good(await workspaceLook(owner)), null);
    const mine = { colour: "#12ab9f", font: "readex-pro", size: "large" };
    assert.deepEqual(good(await workspaceLook(owner, { ...mine, colour: "#12AB9F" })), mine);
    assert.equal(good(await workspaceLook(clerk)), null);
    assert.equal((await workspaceLook(reader)).code, "denied");
    assert.equal((await workspaceLook(member("reader", { permissions: all }), mine)).code, "denied");
    assert.equal(await count("SELECT count(*) FROM souqak.workspace_looks"), 1);
  });

  await t.test("another store and a member without the permission are refused twice", async () => {
    const [mine] = await rows("location");
    const before = await lines();
    const inputs = { location: branch, zone: { country: "SA", city: "Abha", priceMinor: 1 }, carrier: { company: "aramex" },
      shipping: {}, tax: {}, investment: { sharePercent: 1, goal: "x" } };
    const unasked = { ...reader, query: () => { throw Error("asked"); } };
    for (const [kind, input] of Object.entries(inputs)) {
      const id = kind in { shipping: 1, tax: 1, investment: 1 } ? "shop-a" : "l-new";
      assert.equal((await saveSetting(unasked, kind, id, "0", input)).code, "denied", kind);
      for (const liar of [member("reader", { permissions: all }), member("other", { merchantId: "shop-a" })])
        assert.equal((await saveSetting(liar, kind, id, "0", input)).code, "denied", kind);
    }
    for (const step of ["publish", "unpublish", "main", "dispatch", "delete"]) {
      assert.equal((await stepSetting(other, "location", mine.id, step, mine.revision)).code, "missing");
      assert.equal((await stepSetting(member("reader", { permissions: all }), "location", mine.id, step, mine.revision)).code, "denied");
    }
    assert.equal((await saveSetting(other, "location", mine.id, mine.revision, branch)).code, "missing");
    // The same id cannot be claimed by a second store either.
    assert.equal((await saveSetting(other, "location", mine.id, "0", branch)).code, "missing");
    assert.deepEqual(await rows("location", other), []);
    assert.equal(await lines(), before);
    for (const sql of ["SELECT * FROM souqak.store_tax", "SELECT * FROM souqak.store_investment", "SELECT * FROM souqak.store_locations",
      "SELECT souqak.write_setting('tax','shop-a','shop-a',1,'{}','{}')", "SELECT souqak.shipping_options('shop-a','SA','x',1,1)"])
      await assert.rejects(as("owner", "shop-a", sql), /permission denied/, sql);
    // The form cannot reach what has its own button and permission.
    await assert.rejects(as("clerk", "shop-a", "SELECT souqak.save_setting('shop-a','location',$1,$2,'{\"published\":true}')",
      [mine.id, mine.revision]), /Unknown field/);
  });

  await t.test("a refused row leaves nothing behind", async () => {
    const before = [await count("SELECT count(*) FROM souqak.store_zones"), await lines()];
    // Past the server check, the table still refuses the whole row.
    await assert.rejects(as("owner", "shop-a", `SELECT souqak.save_setting('shop-a','zone','z-raw',0,
      '{"country":"SA","city":"Abha","price_minor":-1}')`), /price_minor/);
    assert.deepEqual([await count("SELECT count(*) FROM souqak.store_zones"), await lines()], before);
  });

  await t.test("the addresses answer like the functions", async () => {
    const origin = "https://souqak.test";
    const handle = createStoreSettings(async () => owner, origin);
    const send = async (path, body) => {
      const response = await handle(new Request(`${origin}/x`, { method: body ? "POST" : "GET",
        headers: { host: "souqak.test", origin, "content-type": "application/json" },
        ...(body && { body: JSON.stringify(body) }) }), "shop-a", path);
      return [response.status, response.status === 204 ? null : await response.json().catch(() => null)];
    };
    const key = randomUUID();
    const [status, made] = await send(["locations"], { key, location: { ...branch, nameEn: "By address" } });
    assert.deepEqual([status, made.result.id], [201, `l-${key}`]);
    const [, edited] = await send(["locations", made.result.id], { action: "edit", revision: "1", location: { ...branch, nameEn: "Again" } });
    assert.equal(edited.result.nameEn, "Again");
    assert.equal((await send(["locations", made.result.id], { action: "publish", revision: "2" }))[1].result.published, true);
    assert.equal((await send(["locations"]))[1].result.rows.at(-1).nameEn, "Again");
    assert.equal((await send(["tax"]))[1].result.tax.taxNumber, null);
    assert.equal((await send(["shipping"], { revision: "1", shipping: { maxGrams: 5 } }))[1].result.maxGrams, 5);
    assert.equal((await send(["look"]))[1].result.size, "large");
    assert.deepEqual(await send(["zones"], { key, zone: { country: "SA" }, extra: 1 }),
      [400, { error: "invalid", fields: { extra: "not_supported" } }]);
    for (const path of [["nothing"], ["tax", "x"], ["zones", "x", "y"]]) assert.equal((await send(path))[0], 404);
  });
});
