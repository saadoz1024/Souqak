// The rules of souqak.read_vendor_product, for tests/ven-014-product-details.mjs and its native twin. Synthetic data only.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { findProducts, readProduct, readVendorProduct } from "../../lib/server/products.ts";

const both = ["vendor.catalog.read", "vendor.order.read"];
const denied = { ok: false, code: "denied" }, missing = { ok: false, code: "missing" };
export const fields = ["category", "categoryNames", "currency", "descriptionAr", "descriptionEn", "id", "nameAr", "nameEn", "number", "pictureIds", "priceMinor", "sku", "specifications", "status", "stock"];

/** `admin` answers rows. `db` is the app's own connection. `a` and `b` are the people of prepare(). */
export async function checkVendorProduct(t, { admin, db, a, b }) {
  const member = (person, store, permissions = both) => ({
    accountId: person.id, merchantId: store,
    memberships: [{ userId: person.id, merchantId: store, active: true, permissions }],
    query: (sql, values) => db.query({ personId: person.id, businessId: store }, sql, values),
  });
  const rights = (person, store, names) =>
    admin("UPDATE souqak.memberships SET permissions=$3 WHERE user_id=$1 AND merchant_id=$2", [person.id, store, names]);
  const add = (id, store, published = false) => admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en,
      description_ar, description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
    VALUES ($1,$2,$1,$3,'كوب بلوط','Oak cup','وصف الكوب','About the cup','home','brand',12950,15000,4,'store',7)`, [id, store, published]);

  await rights(a, "shop-a", both);
  await rights(b, "shop-b", both);
  await admin("INSERT INTO souqak.stores (id, active, kind) VALUES ('shop-supplier', true, 'supplier')");
  await admin("INSERT INTO souqak.memberships VALUES ($1,'shop-supplier',true,'{supplier.catalog.read}')", [a.id]);
  for (const [id, store, published] of [["live", "shop-a", true], ["draft", "shop-a"], ["waiting", "shop-a"], ["old", "shop-a"],
    ["gone", "shop-a"], ["theirs", "shop-b", true], ["supplied", "shop-supplier"]]) await add("ven14-" + id, store, published);
  await admin("UPDATE souqak.products SET waiting=true, sent_at=now() WHERE id='ven14-waiting'");
  await admin("INSERT INTO souqak.product_details (product_id, merchant_id, sku, revision) VALUES ('ven14-waiting','shop-a',NULL,1)");
  await admin("UPDATE souqak.products SET archived_at=now() WHERE id='ven14-old'");
  await admin("DELETE FROM souqak.products WHERE id='ven14-gone'");
  const [top, cups] = ["1", "2"].map(n => "t-00000000-0000-4000-8000-00000000000" + n);
  for (const [id, slug, ar, en, parent] of [[top, "kitchen", "المطبخ", "Kitchen", null], [cups, "cups", "الأكواب", "Cups", top]])
    await admin(`INSERT INTO souqak.catalog_terms (id, merchant_id, kind, slug, name_ar, name_en, description_ar, description_en, parent_id, for_options, published, revision)
      VALUES ($1,'shop-a','category',$2,$3,$4,'','',$5,false,true,1)`, [id, slug, ar, en, parent]);
  const snapshot = () => admin(`SELECT (SELECT jsonb_agg(p ORDER BY p.id) FROM souqak.products p) AS products,
    (SELECT jsonb_agg(h ORDER BY h.id) FROM souqak.product_history h) AS history`);

  const seller = member(a, "shop-a");
  const before = await snapshot();
  const [{ number }] = await admin("SELECT number::int FROM souqak.products WHERE id='ven14-live'");

  await t.test("the store's own product has exactly the named fields", async () => {
    const found = await readVendorProduct(seller, "ven14-live");
    assert.deepEqual(found, { ok: true, value: { id: "ven14-live", number, status: "published", nameAr: "كوب بلوط", nameEn: "Oak cup",
      descriptionAr: "وصف الكوب", descriptionEn: "About the cup", category: "home", categoryNames: null, sku: null, priceMinor: 12950, currency: "SAR", stock: null, pictureIds: [], specifications: [] } });
    assert.deepEqual(Object.keys(found.value).sort(), fields);
  });

  await t.test("every status is the stored one, archived included", async () => {
    for (const [id, status] of [["live", "published"], ["draft", "draft"], ["waiting", "waiting"], ["old", "archived"]])
      assert.equal((await readVendorProduct(seller, "ven14-" + id)).value.status, status, id);
  });

  await t.test("a product without an SKU stays in the list and opens with a null SKU", async () => {
    const listed = await findProducts(seller, { search: "Oak cup" });
    assert.equal(listed.ok, true);
    for (const id of ["ven14-live", "ven14-waiting"]) {
      const row = listed.value.items.find(item => item.id === id);
      assert.ok(row, id);
      const opened = await readVendorProduct(seller, id);
      assert.equal(opened.ok, true, id);
      const { number, nameAr, nameEn, priceMinor, status, sku } = opened.value;
      assert.partialDeepStrictEqual(row, { id, number, nameAr, nameEn, priceMinor, status });
      assert.equal(Object.hasOwn(row, "sku"), false, id);
      assert.equal(sku, null, id);
    }
  });

  await t.test("another store's product, a deleted draft, an unknown ID and what is no ID get one answer", async () => {
    for (const id of ["ven14-theirs", "ven14-supplied", "ven14-gone", "ven14-never", "", "Ven14-Live", "a b", "'", "x".repeat(81), null, undefined, 7,
      ["ven14-live"], ["ven14-live", "ven14-live"], {}]) assert.deepEqual(await readVendorProduct(seller, id), missing, JSON.stringify(id));
    const { rows } = await seller.query("SELECT DISTINCT souqak.read_vendor_product(x) AS answer FROM unnest(ARRAY['ven14-theirs','ven14-gone','ven14-never',NULL]) x", []);
    assert.deepEqual(rows, [{ answer: { outcome: "missing" } }]);
  });

  await t.test("a supplier's store is refused, whatever rights the person has there, and its own read still works", async () => {
    const supplier = member(a, "shop-supplier", ["supplier.catalog.read"]);
    assert.deepEqual(await readVendorProduct(supplier, "ven14-supplied"), denied);
    assert.equal((await readProduct(supplier, "ven14-supplied")).value.product.id, "ven14-supplied");
    await rights(a, "shop-supplier", ["supplier.catalog.read", ...both]);
    assert.deepEqual(await readVendorProduct(member(a, "shop-supplier"), "ven14-supplied"), denied, "the kind of the store decides");
    await rights(a, "shop-supplier", ["supplier.catalog.read"]);
  });

  await t.test("a right that is missing at the start never reaches the database", async () => {
    for (const name of both) {
      const query = () => assert.fail("sent to the database");
      assert.deepEqual(await readVendorProduct({ ...member(a, "shop-a", [name]), query }, "ven14-live"), denied, "only " + name);
    }
  });

  await t.test("a right withdrawn after the page had checked it refuses every ID alike, and nothing of the product is in the answer", async () => {
    for (const left of [...both.map(name => [name]), [], ["supplier.catalog.read", "vendor.order.read"]]) {
      await rights(a, "shop-a", left);
      for (const id of ["ven14-live", "ven14-theirs", "ven14-never", "a b"]) assert.deepEqual(await readVendorProduct(seller, id), denied, left + " " + id);
      const { rows } = await seller.query("SELECT souqak.read_vendor_product('ven14-live') AS answer", []);
      assert.deepEqual(rows, [{ answer: { outcome: "denied" } }]);
    }
    await rights(a, "shop-a", both);
    await admin("UPDATE souqak.memberships SET active=false WHERE user_id=$1 AND merchant_id='shop-a'", [a.id]);
    assert.deepEqual(await readVendorProduct(seller, "ven14-live"), denied, "a membership that ended");
    await admin("UPDATE souqak.memberships SET active=true WHERE user_id=$1 AND merchant_id='shop-a'", [a.id]);
    assert.equal((await readVendorProduct(seller, "ven14-live")).ok, true);
  });

  await t.test("somebody else's store and nobody at all are refused", async () => {
    assert.deepEqual(await readVendorProduct(member(a, "shop-b"), "ven14-theirs"), denied);
    const { rows } = await db.query({ personId: a.id }, "SELECT souqak.read_vendor_product('ven14-live') AS answer", []);
    assert.deepEqual(rows, [{ answer: { outcome: "denied" } }], "no store chosen");
  });

  await t.test("deactivating a store refuses a product read even while both rights remain", async () => {
    await admin("UPDATE souqak.stores SET active=false WHERE id='shop-a'");
    try {
      for (const id of ["ven14-live", "ven14-theirs", "ven14-never", null])
        assert.deepEqual(await readVendorProduct(seller, id), denied);
      const { rows } = await seller.query("SELECT souqak.read_vendor_product('ven14-live') AS answer", []);
      assert.deepEqual(rows, [{ answer: { outcome: "denied" } }]);
    } finally {
      await admin("UPDATE souqak.stores SET active=true WHERE id='shop-a'");
    }
    assert.equal((await readVendorProduct(seller, "ven14-live")).ok, true);
  });

  assert.deepEqual(await snapshot(), before, "reading changed a product or its history");

  await t.test("only this product's clean pictures and specifications, with separately authorized stock", async () => {
    const picture = async (product, store, position, scan, person) => {
      const id = "f-" + randomUUID();
      await admin(`INSERT INTO souqak.files (id, merchant_id, purpose, parent_id, position, name, media_type, bytes,
        sha256, storage_key, uploaded_by, upload_key, scan)
        VALUES ($1,$2,'product-picture',$3,$4,'synthetic.png','image/png',64,repeat('a',64),gen_random_uuid(),$5,
          gen_random_uuid(),$6)`, [id, store, product, position, person, scan]);
      return id;
    };
    const first = await picture("ven14-draft", "shop-a", 1, "clean", a.id);
    await picture("ven14-draft", "shop-a", 2, "waiting", a.id);
    const third = await picture("ven14-draft", "shop-a", 3, "clean", a.id);
    await picture("ven14-draft", "shop-b", 1, "clean", b.id);
    await picture("ven14-live", "shop-a", 1, "clean", a.id);
    await admin(`INSERT INTO souqak.product_specifications
      (product_id, merchant_id, position, label_ar, label_en, text_ar, text_en, yes)
      VALUES ('ven14-draft','shop-a',1,'الخامة','Material','خشب','Wood',NULL),
             ('ven14-draft','shop-a',2,'قابل للطي','Foldable',NULL,NULL,false)`);
    await admin("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ('ven14-draft','shop-a',0,1)");
    const [{ membership_version }] = await admin(
      "DELETE FROM inventory.entitlements WHERE user_id=$1 AND merchant_id='shop-a' AND capability='inventory.read' RETURNING membership_version", [a.id]);
    const read = async (id = "ven14-draft") => (await readVendorProduct(seller, id)).value;
    const { specifications, pictureIds, stock } = await read();
    assert.deepEqual(pictureIds, [first, third]);
    assert.deepEqual(specifications, [
      { labelAr: "الخامة", labelEn: "Material", textAr: "خشب", textEn: "Wood", yes: null },
      { labelAr: "قابل للطي", labelEn: "Foldable", textAr: null, textEn: null, yes: false },
    ]);
    assert.equal(stock, null);
    await admin("INSERT INTO inventory.entitlements VALUES ($1,'shop-a',$2,'inventory.read')", [a.id, membership_version]);
    assert.equal((await read()).stock, 0);
    assert.equal((await read("ven14-live")).stock, null);
    assert.equal((await read()).status, "draft");
    await admin("UPDATE inventory.stock SET on_hand=27 WHERE product_id='ven14-draft'");
    assert.equal((await read()).stock, 27);
  });

  await t.test("a category has the store's names only while it and all above it are published", async () => {
    await admin("INSERT INTO souqak.product_details (product_id, merchant_id, category_id, sku, revision) VALUES ('ven14-draft','shop-a',$1,'OAK-7',1)", [cups]);
    const category = async () => {
      const { value } = await readVendorProduct(seller, "ven14-draft");
      return [value.category, value.categoryNames];
    };
    assert.deepEqual(await category(), [null, { ar: "الأكواب", en: "Cups" }]);
    assert.equal((await readVendorProduct(seller, "ven14-draft")).value.sku, "OAK-7");
    for (const hidden of [top, cups]) {
      await admin("UPDATE souqak.catalog_terms SET published=(id<>$1) WHERE id=ANY($2)", [hidden, [top, cups]]);
      assert.deepEqual(await category(), [null, null], hidden);
    }
  });

  await t.test("only the app's login may call the function", async () => {
    const signature = "souqak.read_vendor_product(text)";
    const [may] = await admin(`SELECT has_function_privilege('sq_app',$1,'EXECUTE') AS app, has_function_privilege('sq_guest',$1,'EXECUTE') AS guest,
      has_function_privilege('sq_member',$1,'EXECUTE') AS member, has_function_privilege('sq_shopper',$1,'EXECUTE') AS shopper,
      has_function_privilege('sq_publish',$1,'EXECUTE') AS publish`, [signature]);
    assert.deepEqual(may, { app: true, guest: false, member: false, shopper: false, publish: false });
    const [kind] = await admin("SELECT provolatile, prosecdef, proconfig FROM pg_proc WHERE oid=$1::regprocedure", [signature]);
    assert.deepEqual(kind, { provolatile: "s", prosecdef: true, proconfig: ["search_path=pg_catalog, pg_temp"] });
  });
}
