// What a supplier may read about its stock. Run with: node --test tests/supplier-inventory.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { listProducts } from "../lib/server/products.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";
import { form, value } from "./fixtures/product-options.mjs";
import { addSuppliers } from "./fixtures/supplier-people.mjs";

const store = "sup-one", otherStore = "sup-empty", version = "inventory-v2";

test("supplier inventory", async t => {
  const { admin, db } = await embeddedApp(t);
  const { member } = await addSuppliers({ as: (_identity, sql, values) => admin(sql, values), database: db });

  const listed = async (who, input) => {
    const result = await listProducts(who, input);
    assert.equal(result.ok, true, JSON.stringify(result));
    return result.value;
  };
  const denied = async (who, input) => assert.deepEqual(await listProducts(who, input), { ok: false, code: "denied" });
  const quantities = page => Object.fromEntries(page.items.map(({ id, stock }) => [id, stock]));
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
  for (const [id, counts] of [["sizes-sum", [3, 4]], ["sizes-zero", [0, 0]], ["sizes-unsaid", [undefined, undefined]]]) {
    await product(id, store, id);
    await save("souqak.save_product_options($1,0,$2::jsonb)", [id, JSON.stringify({ options: [size.id],
      combinations: size.values.map((one, n) => ({ valueIds: [one.id], sku: null, priceMinor: 1000, originalPriceMinor: 1000, onHand: counts[n] })) })]);
  }
  await count("oak-chair", store, 0);
  await count("linen-sheet", store, 5);
  await product("foreign-bolt", otherStore, "Foreign bolt");
  await count("foreign-bolt", otherStore, 8);

  const current = await reader("supplier", store), hidden = await reader("supplierReads", store), stale = await reader("supplierWriter", store);
  const noCatalog = await reader("keeper", store, []), vendorOnly = await reader("supplierWithout", store, ["vendor.catalog.read"]);
  const inactive = await reader("supplierTwo", store), other = await reader("supplierEmpty", otherStore), stranger = await reader("supplierEmpty", store);
  await admin("INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [store, JSON.stringify({
    members: [current, hidden, stale, noCatalog, vendorOnly, inactive].map(({ accountId }) => [accountId, { membershipVersion: version }]), pending: [], events: [] })]);
  for (const who of [current, noCatalog, vendorOnly, inactive]) await entitle(who);
  await entitle(stale, "inventory-v1");
  await admin("UPDATE souqak.memberships SET active=false WHERE user_id=$1 AND merchant_id=$2", [inactive.accountId, store]);

  const rows = async () => ({ goods: await admin("SELECT * FROM inventory.stock ORDER BY product_id"), sizes: await admin("SELECT * FROM souqak.product_combinations ORDER BY id") });
  const before = await rows();

  await t.test("zero, a number and no number stay apart", async () => {
    const page = await listed(current);
    // Sizes saved without a number are stored as 0, so for them "never entered" cannot be told from "none left".
    assert.deepEqual(quantities(page), { "oak-chair": 0, "linen-sheet": 5, "desk-lamp": null, "sizes-sum": 7, "sizes-zero": 0, "sizes-unsaid": 0 });
    assert.deepEqual([page.counts.all, page.counts.outOfStock], [6, 3]);
    assert.deepEqual(quantities(await listed(current, { stock: "in" })), { "linen-sheet": 5, "sizes-sum": 7 });
    assert.deepEqual(quantities(await listed(current, { stock: "out" })), { "oak-chair": 0, "sizes-zero": 0, "sizes-unsaid": 0 });
  });

  for (const [name, who] of [["without the right to stock", hidden], ["with a right from an earlier membership", stale]]) {
    await t.test(`${name} no number is given, and the figure says so`, async () => {
      const page = await listed(who);
      assert.deepEqual([...new Set(Object.values(quantities(page)))], [null]);
      assert.equal(page.counts.outOfStock, null);
      for (const stock of ["in", "out"]) await denied(who, { stock });
    });
  }

  await t.test("nobody else reads the list, whatever the claim", async () => {
    for (const who of [noCatalog, vendorOnly, inactive, stranger]) await denied(who);
  });

  await t.test("another store's products never appear", async () => {
    assert.deepEqual((await listed(other)).items.map(({ id }) => id), ["foreign-bolt"]);
    assert.equal((await listed(current, { search: "Foreign bolt" })).total, 0);
  });

  await t.test("reading changed no stock", async () => assert.deepEqual(await rows(), before));
});
