// VEN-054: what a vendor may read about its stock, and the number from which it calls a product low.
// Run with: node --test tests/vendor-stock.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { listSupplierStock } from "../lib/server/supplier-stock.ts";
import { createVendorThreshold, listVendorStock, readVendorThreshold, saveVendorThreshold } from "../lib/server/vendor-stock.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";
import { form, value } from "./fixtures/product-options.mjs";

const reads = ["vendor.order.read", "vendor.catalog.read"], writes = [...reads, "vendor.stock.write"];
const refused = { ok: false, code: "denied" }, all = { search: "", stock: "", page: 1, size: 10 };

test("vendor stock", async t => {
  const app = await embeddedApp(t), { admin, db } = app;
  const teams = {};
  let people = 0;
  /** A person of a store. `entitled` is the version of their right to stock numbers, null for none. */
  async function person(store, permissions, { entitled = "v1", version = "v1" } = {}) {
    const id = `stock-person-${++people}`;
    await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [id]);
    await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [id, store, permissions]);
    if (entitled) await admin("INSERT INTO inventory.entitlements VALUES ($1,$2,$3,'inventory.read')", [id, store, entitled]);
    // Written anew and not changed, because a change of a team also changes the rights of its people.
    (teams[store] ??= []).push([id, { membershipVersion: version }]);
    await admin("DELETE FROM team_private.state WHERE merchant_id=$1", [store]);
    await admin("INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [store, JSON.stringify({ members: teams[store], pending: [], events: [] })]);
    return as(id, store, permissions);
  }
  const as = (id, store, permissions) => ({ accountId: id, merchantId: store,
    memberships: [{ userId: id, merchantId: store, active: true, permissions }],
    query: (sql, values) => db.query({ personId: id, businessId: store }, sql, values) });
  /** The same person, claiming every right to the server. Only the database can refuse then. */
  const claims = who => as(who.accountId, who.merchantId, [...writes, "supplier.catalog.read", "supplier.stock.write"]);
  const store = (id, kind) => admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,$2,$3)", [id, kind, id]);
  const product = (id, merchantId) => admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en,
    description_ar, description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
    VALUES ($1,$2,$1,true,'بضاعة تجريبية',$1,'وصف','Text','home','brand',1000,1000,0,'store',100)`, [id, merchantId]);
  const count = (id, merchantId, units) => admin("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,$2,$3,1)", [id, merchantId, units]);

  await store("ven-one", "vendor");
  await store("ven-two", "vendor");
  await store("sup-one", "supplier");
  /** The same goods in a vendor's and a supplier's store. */
  async function goods(shop, right) {
    const id = name => `${shop}-${name}`;
    for (const [name, units] of [["none", null], ["zero", 0], ["one", 1], ["five", 5], ["six", 6], ["million", 1_000_000], ["over", 1_000_001], ["put-away", 1]]) {
      await product(id(name), shop);
      if (units !== null) await count(id(name), shop, units);
    }
    await admin("UPDATE souqak.products SET archived_at=now(), published=false WHERE id=$1", [id("put-away")]);
    const keeper = await person(shop, ["vendor.taxonomy.write", "vendor.taxonomy.publish", `${right}.catalog.write`, `${right}.catalog.publish`, `${right}.stock.write`]);
    const ask = async (sql, values) => {
      const { rows: [{ answer }] } = await keeper.query(`SELECT ${sql} AS answer`, values);
      assert.equal(answer.outcome, "ok", JSON.stringify(answer));
      return answer;
    };
    const { term } = await ask("souqak.change_term($1,NULL,'create',$2::jsonb)", ["t-" + randomUUID(), JSON.stringify(form("attribute", "Size", { values: [value("S"), value("M")] }))]);
    // Seven in two sizes, five of one size while nobody counted the other, and two counted zeros.
    for (const [name, units] of [["sizes-sum", [3, 4]], ["sizes-part", [5, undefined]], ["sizes-zero", [0, 0]]]) {
      await product(id(name), shop);
      await ask("souqak.save_product_options($1,0,$2::jsonb)", [id(name), JSON.stringify({ options: [term.id],
        combinations: term.values.map((one, n) => ({ valueIds: [one.id], sku: null, priceMinor: 1000, originalPriceMinor: 1000, onHand: units[n] })) })]);
    }
  }
  await goods("ven-one", "vendor");
  await goods("sup-one", "supplier");
  await product("ven-two-secret", "ven-two");
  await count("ven-two-secret", "ven-two", 3);

  const owner = await person("ven-one", writes), reader = await person("ven-one", reads), other = await person("ven-two", writes);
  const supplier = await person("sup-one", ["supplier.catalog.read"]);
  const listed = async (who, input) => {
    const answer = await listVendorStock(who, { ...all, size: 50, ...input });
    assert.ok(answer.ok, JSON.stringify(answer));
    return answer.value;
  };
  const states = (page, shop = "ven-one") => Object.fromEntries(page.items.map(({ id, stock, state }) => [id.slice(shop.length + 1), [stock, state]]).sort());
  const kept = () => admin("SELECT merchant_id, units, revision::text FROM souqak.stock_thresholds ORDER BY merchant_id");
  const lines = shop => admin("SELECT actor, action, revision::text, changes FROM souqak.setting_history WHERE merchant_id=$1 AND subject='stock_threshold' ORDER BY id", [shop]);
  const stock = async () => JSON.stringify([await admin("SELECT * FROM inventory.stock ORDER BY product_id"), await admin("SELECT * FROM souqak.product_combinations ORDER BY id"),
    await admin("SELECT id, revision::text FROM souqak.products ORDER BY id"), await admin("SELECT * FROM inventory.entitlements ORDER BY user_id, merchant_id, capability")]);
  const before = await stock();

  const unset = { five: [5, "in"], million: [1_000_000, "in"], none: [null, "unknown"], one: [1, "in"], over: [1_000_001, "in"], six: [6, "in"],
    "sizes-part": [null, "unknown"], "sizes-sum": [7, "in"], "sizes-zero": [0, "out"], zero: [0, "out"] };

  await t.test("without a number nothing is low, and nobody's count is no zero", async () => {
    const page = await listed(reader);
    assert.deepEqual([page.threshold, states(page)], [null, unset]);
    assert.deepEqual(page.counts, { all: 10, in: 6, low: 0, out: 2, unknown: 2 });
    assert.deepEqual(states(await listed(reader, { stock: "unknown" })), { none: unset.none, "sizes-part": unset["sizes-part"] });
    assert.deepEqual(states(await listed(reader, { stock: "out" })), { "sizes-zero": [0, "out"], zero: [0, "out"] });
    assert.deepEqual(await readVendorThreshold(reader), { ok: true, value: { units: null, revision: "0" } });
  });

  await t.test("nothing but a whole number from 1 to 1,000,000 is saved", async () => {
    for (const units of [undefined, "", "5", "five", 0, -1, 1.5, 1_000_001, 1e21, true, [5], {}])
      assert.equal((await saveVendorThreshold(owner, { units, revision: "0" })).errors?.units, units === undefined || units === "" ? "required" : "invalid", String(units));
    for (const revision of [undefined, 0, "-1", "01", "x"]) assert.ok((await saveVendorThreshold(owner, { units: 5, revision })).errors?.revision, String(revision));
    assert.deepEqual((await saveVendorThreshold(owner, { units: 5, revision: "0", store: "ven-two" })).errors, { store: "not_supported" });
    for (const units of [0, -1, 1_000_001, "9223372036854775807"]) {
      const { rows: [{ answer }] } = await owner.query("SELECT souqak.save_vendor_threshold($1,0) AS answer", [units]);
      assert.equal(answer.outcome, "invalid", "the database by itself: " + units);
    }
    assert.deepEqual([await kept(), await lines("ven-one")], [[], []]);
  });

  await t.test("saved and read again, and 1 up to the number is low", async () => {
    const saved = { ok: true, value: { units: 5, revision: "1" } };
    assert.deepEqual(await saveVendorThreshold(owner, { units: 5, revision: "0" }), saved);
    assert.deepEqual([await readVendorThreshold(owner), await readVendorThreshold(reader)], [saved, saved]);
    const page = await listed(reader);
    assert.deepEqual([page.threshold, states(page)], [5, { ...unset, one: [1, "low"], five: [5, "low"] }]);
    assert.deepEqual(page.counts, { all: 10, in: 4, low: 2, out: 2, unknown: 2 });
    const found = await listed(reader, { stock: "low", search: "FIVE" });
    assert.deepEqual([states(found), found.counts], [{ five: [5, "low"] }, page.counts], "the figures stay those of the store");
  });

  await t.test("1 and 1,000,000 are the ends", async () => {
    assert.equal((await saveVendorThreshold(owner, { units: 1, revision: "1" })).value.revision, "2");
    assert.deepEqual(states(await listed(reader, { stock: "low" })), { one: [1, "low"] });
    assert.equal((await saveVendorThreshold(owner, { units: 1_000_000, revision: "2" })).value.revision, "3");
    const page = states(await listed(reader));
    assert.deepEqual([page.million, page.over, page.zero, page.none], [[1_000_000, "low"], [1_000_001, "in"], [0, "out"], [null, "unknown"]]);
  });

  await t.test("a vendor and a supplier with the same goods and the same number get the same answer", async () => {
    const buyer = await person("sup-one", ["supplier.catalog.read", "supplier.stock.write"]);
    for (const units of [null, 1, 5, 6, 1_000_000]) {
      await admin("DELETE FROM souqak.stock_thresholds");
      if (units !== null) {
        assert.ok((await saveVendorThreshold(owner, { units, revision: "0" })).ok);
        const { rows: [{ answer }] } = await buyer.query("SELECT souqak.save_stock_threshold($1,0) AS answer", [units]);
        assert.equal(answer.outcome, "ok");
      }
      for (const state of ["", "in", "low", "out", "unknown"]) {
        const mine = await listed(owner, { stock: state }), theirs = await listSupplierStock(supplier, { search: "", stock: state, page: "1", size: "50" });
        assert.ok(theirs.ok);
        assert.deepEqual([mine.threshold, mine.counts, mine.total, states(mine)],
          [theirs.value.threshold, theirs.value.counts, theirs.value.total, states(theirs.value, "sup-one")], `${units} ${state}`);
      }
    }
    await admin("DELETE FROM souqak.stock_thresholds");
  });

  await t.test("an older page saves nothing, the same number changes nothing, and it can be taken away", async () => {
    const start = (await lines("ven-one")).length;
    assert.deepEqual((await saveVendorThreshold(owner, { units: 5, revision: "0" })).value, { units: 5, revision: "1" });
    for (const revision of ["0", "7"]) assert.deepEqual(await saveVendorThreshold(owner, { units: 9, revision }), { ok: false, code: "stale" });
    assert.deepEqual((await saveVendorThreshold(owner, { units: 5, revision: "1" })).value, { units: 5, revision: "1" });
    assert.deepEqual((await saveVendorThreshold(owner, { units: null, revision: "1" })).value, { units: null, revision: "2" });
    const page = await listed(reader);
    assert.deepEqual([page.threshold, states(page)], [null, unset]);
    assert.deepEqual((await saveVendorThreshold(owner, { units: 5, revision: "2" })).value, { units: 5, revision: "3" });
    const line = (action, revision, from, to) => ({ actor: owner.accountId, action, revision, changes: { units: { from, to } } });
    assert.deepEqual((await lines("ven-one")).slice(start), [line("create", "1", null, 5), line("edit", "2", 5, null), line("edit", "3", null, 5)]);
  });

  await t.test("another store's products and number are never shown or changed", async () => {
    assert.deepEqual((await saveVendorThreshold(other, { units: 3, revision: "0" })).value, { units: 3, revision: "1" });
    const theirs = await listed(other);
    assert.deepEqual([states(theirs, "ven-two"), theirs.threshold, theirs.counts.all], [{ secret: [3, "low"] }, 3, 1]);
    assert.equal((await listed(owner, { search: "secret" })).total, 0);
    assert.equal((await listed(owner)).threshold, 5);
    // The right in one store is no right in another, whatever the server is told.
    const outside = as(owner.accountId, "ven-two", writes), start = await kept();
    assert.deepEqual([await listVendorStock(outside, all), await readVendorThreshold(outside),
      await saveVendorThreshold(outside, { units: 9, revision: "1" })], [refused, refused, refused]);
    assert.deepEqual(await kept(), start);
  });

  await t.test("reading needs both home rights on the server and in the database, and the stock right in the database", async () => {
    const noOrders = await person("ven-one", [reads[1], "vendor.stock.write"]), noProducts = await person("ven-one", [reads[0], "vendor.stock.write"]);
    const noStock = await person("ven-one", reads, { entitled: null }), older = await person("ven-one", reads, { entitled: "v0" });
    const gone = await person("ven-one", writes);
    await admin("UPDATE souqak.memberships SET active=false WHERE user_id=$1", [gone.accountId]);
    for (const [label, who] of Object.entries({ noOrders, noProducts, noStock, older, gone })) for (const asked of [who, claims(who)])
      assert.deepEqual([await listVendorStock(asked, all), await readVendorThreshold(asked)], [refused, refused], label);
    // One right withdrawn after the page had checked it.
    const late = await person("ven-one", reads);
    await listed(late);
    await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [late.accountId, [reads[1]]]);
    assert.deepEqual([await listVendorStock(late, all), await readVendorThreshold(late)], [refused, refused]);
  });

  await t.test("the server refuses a missing right of the membership before it asks the database", async () => {
    // A database that would answer anything. Only the server can refuse here.
    let asked = 0;
    const open = permissions => ({ ...as("anybody", "ven-one", permissions), query: async () => {
      asked++;
      return { rows: [{ answer: { outcome: "ok", threshold: { units: 1, revision: "1" }, items: [], total: 0, counts: {} } }] };
    } });
    for (const permissions of [[], [reads[0]], [reads[1]], ["vendor.stock.write"]]) {
      const who = open(permissions);
      assert.deepEqual([await listVendorStock(who, all), await readVendorThreshold(who)], [refused, refused], permissions.join());
    }
    for (const permissions of [[], reads]) assert.deepEqual(await saveVendorThreshold(open(permissions), { units: 9, revision: "1" }), refused);
    assert.equal(asked, 0, "the database was not asked");
    const who = open(writes);
    for (const answer of [await listVendorStock(who, all), await readVendorThreshold(who), await saveVendorThreshold(who, { units: 9, revision: "1" })]) assert.equal(answer.ok, true);
    assert.equal(asked, 3);
  });

  await t.test("saving needs vendor.stock.write, also when it was withdrawn between opening and saving", async () => {
    const start = [await kept(), await lines("ven-one")];
    for (const asked of [reader, claims(reader)]) for (const revision of ["0", "3"])
      assert.deepEqual(await saveVendorThreshold(asked, { units: 9, revision }), refused);
    const late = await person("ven-one", writes);
    const { value: { revision } } = await readVendorThreshold(late);
    await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [late.accountId, reads]);
    assert.deepEqual(await saveVendorThreshold(late, { units: 9, revision }), refused);
    assert.deepEqual([await kept(), await lines("ven-one")], start, "the row is as it was");
  });

  await t.test("a supplier's store opens nothing here, and a vendor's opens nothing there", async () => {
    const both = [...writes, "supplier.catalog.read", "supplier.stock.write"];
    const inSupplier = await person("sup-one", both), inVendor = await person("ven-one", both), start = await kept();
    assert.deepEqual([await listVendorStock(inSupplier, all), await readVendorThreshold(inSupplier), await saveVendorThreshold(inSupplier, { units: 9, revision: "0" })], [refused, refused, refused]);
    for (const sql of ["list_supplier_stock(NULL,NULL,1,10)", "read_stock_threshold()", "save_stock_threshold(9,3)"])
      assert.deepEqual((await inVendor.query(`SELECT souqak.${sql} AS answer`)).rows[0].answer, { outcome: "denied" }, sql);
    assert.deepEqual(await kept(), start);
  });

  await t.test("pages, newest first, and the last one for a page past the end", async () => {
    const newest = (await listed(reader)).items.map(({ id }) => id);
    const part = page => listed(reader, { page, size: 4 });
    const [first, last, past, none] = [await part(1), await part(3), await part(99999), await listed(reader, { search: "nothing like it", page: 4 })];
    assert.deepEqual([first.items.map(({ id }) => id), last.items.map(({ id }) => id)], [newest.slice(0, 4), newest.slice(8)]);
    assert.deepEqual([first.total, past.page, past.items, none.page, none.items], [10, 3, last.items, 1, []]);
  });

  await t.test("the route: who, for which account, and what", async () => {
    const origin = "https://souqak.test", route = createVendorThreshold(() => owner, origin);
    const ask = async (init = {}, address = "") => {
      const { headers, ...more } = init, response = await route(new Request(origin + "/api/vendor/stock-threshold/ven-one" + address, { ...more, headers: { host: "souqak.test", ...headers } }));
      return [response.status, await response.json()];
    };
    const post = (body, headers = { origin, "content-type": "application/json" }) => ask({ method: "POST", body: JSON.stringify(body), headers });
    assert.deepEqual(await ask(), [200, { result: { units: 5, revision: "3" } }]);
    assert.equal((await ask({}, "?units=1"))[0], 400);
    assert.deepEqual(await post({ units: 0, revision: "3" }), [400, { error: "invalid", fields: { units: "invalid" } }]);
    assert.deepEqual(await post({ units: 8, revision: "1" }), [409, { error: "stale" }]);
    assert.equal((await post({ units: 8, revision: "3" }, { origin: "https://elsewhere.test", "content-type": "application/json" }))[0], 403);
    assert.deepEqual(await post({ units: 8, revision: "3" }), [200, { result: { units: 8, revision: "4" } }]);
    assert.equal((await createVendorThreshold(() => null, origin)(new Request(origin + "/", { headers: { host: "souqak.test" } }))).status, 401);
    const closed = await createVendorThreshold(() => reader, origin)(new Request(origin + "/", { method: "POST", body: '{"units":9,"revision":"4"}',
      headers: { host: "souqak.test", origin, "content-type": "application/json" } }));
    assert.deepEqual([closed.status, await closed.json()], [403, { error: "denied" }]);
  });

  await t.test("the app itself cannot call the helper, and no stock, product or entitlement changed", async () => {
    await assert.rejects(owner.query("SELECT souqak.reads_vendor_stock('ven-one')"), { code: "42501" });
    const entitled = JSON.parse(before)[3], now = JSON.parse(await stock());
    assert.deepEqual(now.slice(0, 3), JSON.parse(before).slice(0, 3));
    assert.deepEqual(now[3].filter(one => entitled.some(old => old.user_id === one.user_id)), entitled);
  });
});
