// What a supplier may read about its stock, and the number from which it calls a product low. Run with: node --test tests/supplier-inventory.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createThreshold, listSupplierStock, readThreshold, saveThreshold } from "../lib/server/supplier-stock.ts";
import { inventoryAddress, readInventory } from "../lib/supplier-inventory.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";
import { form, value } from "./fixtures/product-options.mjs";
import { addSuppliers } from "./fixtures/supplier-people.mjs";

const store = "sup-one", otherStore = "sup-empty", version = "inventory-v2";

test("supplier inventory", async t => {
  const { admin, db } = await embeddedApp(t);
  const { member } = await addSuppliers({ as: (_identity, sql, values) => admin(sql, values), database: db });

  const listed = async (who, input = {}) => {
    const result = await listSupplierStock(who, readInventory(new URLSearchParams(input)));
    assert.equal(result.ok, true, JSON.stringify(result));
    return result.value;
  };
  const refused = { ok: false, code: "denied" };
  /** Neither the server nor, for a claim that is not true, the database answers. */
  const denied = async who => {
    for (const claims of [who.memberships, [{ ...who.memberships[0], permissions: ["supplier.catalog.read", "supplier.stock.write"] }]]) {
      const asked = { ...who, memberships: claims };
      assert.deepEqual(await listSupplierStock(asked, readInventory(new URLSearchParams())), refused);
      assert.deepEqual(await listSupplierStock(asked, readInventory(new URLSearchParams("stock=low"))), refused);
      assert.deepEqual(await readThreshold(asked), refused);
    }
  };
  const states = page => Object.fromEntries(page.items.map(({ id, stock, state }) => [id, [stock, state]]));
  const ids = page => page.items.map(({ id }) => id).sort();
  /** The person as the server sees them. Without a membership in the store the update changes nothing, and only the claim is there. */
  async function reader(name, merchantId, permissions = ["supplier.catalog.read"]) {
    const actor = member(name, merchantId);
    await admin("UPDATE souqak.memberships SET permissions=$3 WHERE user_id=$1 AND merchant_id=$2", [actor.accountId, merchantId, permissions]);
    return { ...actor, memberships: [{ ...actor.memberships[0], permissions }] };
  }
  const entitle = (who, at = version) => admin("INSERT INTO inventory.entitlements VALUES ($1,$2,$3,'inventory.read')", [who.accountId, who.merchantId, at]);
  const product = (id, merchantId, name) => admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en,
    description_ar, description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
    VALUES ($1,$2,$1,true,'بضاعة تجريبية',$3,'وصف','Text','home','brand',1000,1000,0,'store',100)`, [id, merchantId, name]);
  const count = (id, merchantId, onHand) => admin("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,$2,$3,1)", [id, merchantId, onHand]);

  // Before the reader takes over this person's rights.
  const keeper = member("keeper", store);
  const save = async (sql, values) => {
    const { rows: [{ answer }] } = await keeper.query(`SELECT ${sql} AS answer`, values);
    assert.equal(answer.outcome, "ok", JSON.stringify(answer));
    return answer;
  };
  const { term: size } = await save("souqak.change_term($1,NULL,'create',$2::jsonb)",
    ["t-" + randomUUID(), JSON.stringify(form("attribute", "Size", { values: [value("S"), value("M")] }))]);
  for (const [id, counts] of [["sizes-sum", [3, 4]], ["sizes-zero", [0, 0]]]) {
    await product(id, store, id);
    await save("souqak.save_product_options($1,0,$2::jsonb)", [id, JSON.stringify({ options: [size.id],
      combinations: size.values.map((one, n) => ({ valueIds: [one.id], sku: null, priceMinor: 1000, originalPriceMinor: 1000, onHand: counts[n] })) })]);
  }
  await count("oak-chair", store, 0);
  await count("linen-sheet", store, 5);
  for (const [id, onHand] of [["one-left", 1], ["six-left", 6]]) {
    await product(id, store, id);
    await count(id, store, onHand);
  }
  await product("put-away", store, "Put away");
  await count("put-away", store, 1);
  await admin("UPDATE souqak.products SET archived_at=now(), published=false WHERE id='put-away'");
  await product("foreign-bolt", otherStore, "Foreign bolt");
  await count("foreign-bolt", otherStore, 8);

  const current = await reader("supplier", store), hidden = await reader("supplierReads", store), stale = await reader("supplierWriter", store);
  const saver = await reader("keeper", store, ["supplier.catalog.read", "supplier.stock.write"]), noCatalog = await reader("trader", store, []), vendorOnly = await reader("supplierWithout", store, ["vendor.catalog.read"]);
  const inactive = await reader("supplierTwo", store), other = await reader("supplierEmpty", otherStore), stranger = await reader("supplierEmpty", store);
  await admin("INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [store, JSON.stringify({
    members: [current, hidden, stale, saver, noCatalog, vendorOnly, inactive].map(({ accountId }) => [accountId, { membershipVersion: version }]), pending: [], events: [] })]);
  for (const who of [current, saver, vendorOnly, inactive]) await entitle(who);
  await entitle(stale, "inventory-v1");
  await admin("INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [otherStore, JSON.stringify({ members: [[other.accountId, { membershipVersion: version }]], pending: [], events: [] })]);
  await entitle(other);
  await admin("UPDATE souqak.memberships SET active=false WHERE user_id=$1 AND merchant_id=$2", [inactive.accountId, store]);

  const rows = async () => ({ goods: await admin("SELECT * FROM inventory.stock ORDER BY product_id"), sizes: await admin("SELECT * FROM souqak.product_combinations ORDER BY id"),
    rights: await admin("SELECT * FROM souqak.memberships ORDER BY user_id, merchant_id"), entitled: await admin("SELECT * FROM inventory.entitlements ORDER BY user_id, merchant_id, capability") });
  const before = await rows();
  const kept = () => admin("SELECT merchant_id, units, revision::text FROM souqak.stock_thresholds ORDER BY merchant_id");
  const lines = () => admin("SELECT merchant_id, actor, action, revision::text, changes FROM souqak.setting_history WHERE subject='stock_threshold' ORDER BY id");

  await t.test("without a threshold nothing is low, and zero, a number and no number stay apart", async () => {
    const page = await listed(current);
    assert.equal(page.threshold, null);
    assert.deepEqual(states(page), { "oak-chair": [0, "out"], "linen-sheet": [5, "in"], "desk-lamp": [null, "unknown"],
      "sizes-sum": [7, "in"], "sizes-zero": [0, "out"], "one-left": [1, "in"], "six-left": [6, "in"] });
    assert.deepEqual(page.counts, { all: 7, in: 4, low: 0, out: 2, unknown: 1 });
    assert.deepEqual(ids(await listed(current, { stock: "out" })), ["oak-chair", "sizes-zero"]);
    assert.equal((await listed(current, { stock: "low" })).total, 0);
    assert.deepEqual(await readThreshold(current), { ok: true, value: { units: null, revision: "0" } });
  });

  await t.test("nothing but a whole number from 1 to the limit is saved", async () => {
    for (const units of [undefined, "", "5", 0, -1, 1.5, 1_000_001, 1e21, true, [5], {}])
      assert.equal((await saveThreshold(saver, { units, revision: "0" })).errors?.units, units === undefined || units === "" ? "required" : "invalid", String(units));
    for (const revision of [undefined, 0, "-1", "01", "x"]) assert.ok((await saveThreshold(saver, { units: 5, revision })).errors?.revision, String(revision));
    assert.deepEqual((await saveThreshold(saver, { units: 5, revision: "0", store: otherStore })).errors, { store: "not_supported" });
    // The same in the database, for whoever comes past the server.
    for (const units of [0, -1, 1_000_001, "9223372036854775807"]) {
      const { rows: [{ answer }] } = await saver.query("SELECT souqak.save_stock_threshold($1,0) AS answer", [units]);
      assert.equal(answer.outcome, "invalid");
    }
    assert.deepEqual([await kept(), await lines()], [[], []]);
  });

  await t.test("a saved threshold is read again, and 1 up to it is low", async () => {
    const saved = { ok: true, value: { units: 5, revision: "1" } };
    assert.deepEqual(await saveThreshold(saver, { units: 5, revision: "0" }), saved);
    assert.deepEqual([await readThreshold(saver), await readThreshold(current)], [saved, saved]);
    const page = await listed(current);
    assert.equal(page.threshold, 5);
    assert.deepEqual(states(page), { "oak-chair": [0, "out"], "linen-sheet": [5, "low"], "desk-lamp": [null, "unknown"],
      "sizes-sum": [7, "in"], "sizes-zero": [0, "out"], "one-left": [1, "low"], "six-left": [6, "in"] });
    assert.deepEqual(page.counts, { all: 7, in: 2, low: 2, out: 2, unknown: 1 });
    assert.deepEqual(ids(await listed(current, { stock: "low" })), ["linen-sheet", "one-left"]);
    assert.deepEqual(ids(await listed(current, { stock: "in" })), ["six-left", "sizes-sum"]);
    const found = await listed(current, { stock: "low", search: "ONE" });
    assert.deepEqual([ids(found), found.counts], [["one-left"], page.counts], "the figures stay those of the store");
  });

  await t.test("an older page saves nothing, and the same number again changes nothing", async () => {
    assert.deepEqual(await saveThreshold(saver, { units: 9, revision: "0" }), { ok: false, code: "stale" });
    assert.deepEqual(await saveThreshold(saver, { units: 9, revision: "7" }), { ok: false, code: "stale" });
    assert.deepEqual((await saveThreshold(saver, { units: 5, revision: "1" })).value, { units: 5, revision: "1" });
    assert.deepEqual((await saveThreshold(saver, { units: 6, revision: "1" })).value, { units: 6, revision: "2" });
    assert.equal((await listed(current)).counts.low, 3);
  });

  await t.test("taken away again, nothing is low, and every change left a line", async () => {
    assert.deepEqual((await saveThreshold(saver, { units: null, revision: "2" })).value, { units: null, revision: "3" });
    const page = await listed(current);
    assert.deepEqual([page.threshold, page.counts.low, page.counts.in], [null, 0, 4]);
    assert.deepEqual((await saveThreshold(saver, { units: 5, revision: "3" })).value, { units: 5, revision: "4" });
    const line = (action, revision, from, to) => ({ merchant_id: store, actor: saver.accountId, action, revision, changes: { units: { from, to } } });
    assert.deepEqual(await lines(), [line("create", "1", null, 5), line("edit", "2", 5, 6), line("edit", "3", 6, null), line("edit", "4", null, 5)]);
  });

  await t.test("who may not write stock saves nothing, whatever the claim", async () => {
    const claim = who => ({ ...who, memberships: [{ ...who.memberships[0], permissions: ["supplier.catalog.read", "supplier.stock.write"] }] });
    const all = [await kept(), await lines()];
    for (const who of [current, hidden, noCatalog, vendorOnly, inactive, stranger, other]) for (const asked of [who, claim(who)]) for (const revision of ["0", "4"])
      assert.deepEqual(await saveThreshold(asked, { units: 3, revision }), refused);
    assert.deepEqual([await kept(), await lines()], all);
  });

  await t.test("a vendor's stock right opens nothing here", async () => {
    const vendor = await reader("trader", "trader-1", ["vendor.catalog.read", "vendor.stock.write", "supplier.catalog.read", "supplier.stock.write"]);
    await admin("INSERT INTO team_private.state (merchant_id, payload) VALUES ('trader-1',$1)", [JSON.stringify({ members: [[vendor.accountId, { membershipVersion: version }]], pending: [], events: [] })]);
    await entitle(vendor);
    await denied(vendor);
    assert.deepEqual(await saveThreshold(vendor, { units: 3, revision: "0" }), refused);
    await admin("DELETE FROM inventory.entitlements WHERE merchant_id='trader-1'");
    await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1 AND merchant_id='trader-1'", [vendor.accountId, before.rights.find(one => one.user_id === vendor.accountId && one.merchant_id === "trader-1").permissions]);
  });

  await t.test("without both rights to read, nobody gets the list or the threshold", async () => {
    for (const who of [hidden, stale, noCatalog, vendorOnly, inactive, stranger]) await denied(who);
  });

  await t.test("another store's products, figures and threshold never appear", async () => {
    const page = await listed(other);
    assert.deepEqual([states(page), page.threshold, page.counts], [{ "foreign-bolt": [8, "in"] }, null, { all: 1, in: 1, low: 0, out: 0, unknown: 0 }]);
    assert.equal((await listed(current, { search: "Foreign bolt" })).total, 0);
  });

  await t.test("pages, newest first, and the last one for a page past the end", async () => {
    // The address allows 10 at least, so the function itself is asked for 3.
    const part = async (page, search = null) => (await current.query("SELECT souqak.list_supplier_stock($1,NULL,$2,3) AS answer", [search, page])).rows[0].answer;
    const newest = (await listed(current)).items.map(({ id }) => id);
    const [first, last, past, none] = [await part(1), await part(3), await part(99999), await part(4, "nothing like it")];
    assert.deepEqual([first.items.map(({ id }) => id), last.items.map(({ id }) => id)], [newest.slice(0, 3), newest.slice(6)]);
    assert.deepEqual([first.page, first.total, first.size, past.page], [1, 7, 3, 3]);
    assert.deepEqual(past.items, last.items);
    assert.deepEqual([none.page, none.total, none.items], [1, 0, []]);
    assert.ok(newest.includes("sizes-zero") && inventoryAddress(store, readInventory(new URLSearchParams("stock=low")), {}).endsWith("&stock=low"));
  });

  await t.test("the route: who, for which account, and what", async () => {
    const origin = "https://souqak.test", route = createThreshold(() => saver, origin);
    const ask = async (init = {}, address = "") => {
      const { headers, ...more } = init, response = await route(new Request(origin + "/api/supplier/stock-threshold/" + store + address, { ...more, headers: { host: "souqak.test", ...headers } }));
      return [response.status, await response.json()];
    };
    const post = (body, headers = { origin, "content-type": "application/json" }) => ask({ method: "POST", body: JSON.stringify(body), headers });
    assert.deepEqual(await ask(), [200, { result: { units: 5, revision: "4" } }]);
    assert.equal((await ask({}, "?units=1"))[0], 400);
    assert.deepEqual(await post({ units: 0, revision: "4" }), [400, { error: "invalid", fields: { units: "invalid" } }]);
    assert.deepEqual(await post({ units: 8, revision: "1" }), [409, { error: "stale" }]);
    assert.equal((await post({ units: 8, revision: "4" }, { origin: "https://elsewhere.test", "content-type": "application/json" }))[0], 403);
    assert.deepEqual(await post({ units: 8, revision: "4" }), [200, { result: { units: 8, revision: "5" } }]);
    assert.equal((await createThreshold(() => null, origin)(new Request(origin + "/", { headers: { host: "souqak.test" } }))).status, 401);
  });

  await t.test("the tables are closed to the app itself, and only three functions are open", async () => {
    for (const sql of ["SELECT * FROM souqak.stock_thresholds", "SELECT * FROM souqak.supplier_stock_units", `SELECT souqak.reads_supplier_stock('${store}')`])
      await assert.rejects(saver.query(sql), { code: "42501" });
  });

  await t.test("no stock, size, membership or entitlement changed", async () => assert.deepEqual(await rows(), before));

  // Head's ruling of 29 December 2026: a missing quantity is no confirmed zero. A size saved without a number is stored as 0 today.
  await t.test("sizes saved without a number are not called sold out", { todo: "waits for the decision on how a missing number is stored" }, async () => {
    await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1 AND merchant_id=$3", [saver.accountId, ["supplier.catalog.write", "supplier.catalog.publish", "supplier.stock.write", "supplier.catalog.read"], store]);
    await product("sizes-unsaid", store, "sizes-unsaid");
    await save("souqak.save_product_options($1,0,$2::jsonb)", ["sizes-unsaid", JSON.stringify({ options: [size.id],
      combinations: size.values.map(one => ({ valueIds: [one.id], sku: null, priceMinor: 1000, originalPriceMinor: 1000 })) })]);
    assert.deepEqual(states(await listed(current))["sizes-unsaid"], [null, "unknown"]);
  });
});
