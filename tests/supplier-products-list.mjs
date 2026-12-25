// The supplier's own list (S009) on embedded PostgreSQL: the picture, the SKU, the minimum order, what is low and the
// total stock, each behind its right. Run with: node --test tests/supplier-products-list.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { changeProduct, createProduct } from "../lib/server/products.ts";
import { setMinimum } from "../lib/server/quotes.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const name = "souqak.list_supplier_products(text,text,text,text,integer,integer)";
const all = ["read", "write", "publish", "archive"].map(step => "supplier.catalog." + step);

test("the list of a supplier's products", async t => {
  const app = await embeddedApp(t);
  const { admin, db, pglite } = app;
  // Until the draft has its place in db/migrations, this file brings it, as the owner that the migrations run as.
  if (!(await admin("SELECT to_regprocedure($1) IS NOT NULL AS here", [name]))[0].here) {
    await pglite.exec("SET ROLE sq_owner");
    await pglite.exec(readFileSync(new URL("../db/migrations/2027-01-10-16-supplier-products.sql", import.meta.url), "utf8"));
    await pglite.exec("RESET ROLE");
  }

  // "maker" is the supplier, "rival" another one with the same SKU, "bare" has no product and "many" has 101.
  await admin(`INSERT INTO souqak.stores (id, active, kind) VALUES ('maker',true,'supplier'),('rival',true,'supplier'),
    ('bare',true,'supplier'),('many',true,'supplier'),('stall',true,'vendor')`);
  const people = { keeper: ["maker", all], looker: ["maker", ["supplier.catalog.read"]], late: ["maker", ["supplier.catalog.read"]],
    stranger: ["maker", ["supplier.catalog.write"]], rival: ["rival", all], bare: ["bare", all], many: ["many", all],
    vendor: ["stall", [...all, "vendor.catalog.read"]] };
  const who = {};
  for (const [id, [store, permissions]] of Object.entries(people)) {
    await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [id]);
    await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [id, store, permissions]);
    who[id] = { accountId: id, merchantId: store, memberships: [{ userId: id, merchantId: store, active: true, permissions }],
      query: (sql, values) => db.query({ personId: id, businessId: store }, sql, values) };
  }
  for (const store of ["maker", "rival", "bare", "many", "stall"])
    await admin("INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [store, JSON.stringify({ pending: [], events: [],
      members: Object.entries(people).filter(([, [at]]) => at === store).map(([id]) => [id, { membershipVersion: "v1" }]) })]);
  // "looker" has no right to see stock, and the right of "late" is from an older membership.
  for (const [id, version] of [["keeper", "v1"], ["late", "v0"], ["stranger", "v1"], ["rival", "v1"], ["bare", "v1"], ["vendor", "v1"]])
    await admin("INSERT INTO inventory.entitlements VALUES ($1,$2,$3,'inventory.read')", [id, people[id][0], version]);

  const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
  async function product(person, nameEn, { nameAr = nameEn, stock, sku, minimum, category = "home", then = [] } = {}) {
    const { id } = good(await createProduct(person, { nameAr, nameEn, descriptionAr: "وصف", descriptionEn: "Fictional",
      priceMinor: 1200, currency: "SAR" }, randomUUID()));
    if (minimum) good(await setMinimum(person, id, { quantity: minimum, revision: "0" }));
    await admin("UPDATE souqak.products SET category=$2 WHERE id=$1", [id, category]);
    if (stock !== undefined) await admin("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,$2,$3,1)",
      [id, person.merchantId, stock]);
    if (sku) await admin("INSERT INTO souqak.product_details (product_id, merchant_id, revision, sku) VALUES ($1,$2,1,$3)",
      [id, person.merchantId, sku]);
    let { revision } = (await admin("SELECT revision::text FROM souqak.products WHERE id=$1", [id]))[0];
    for (const step of then) ({ revision } = good(await changeProduct(person, id, step, revision)));
    return id;
  }
  const { keeper } = who;
  await product(keeper, "Plain", { nameAr: "إبريق", stock: 50, sku: "PL-1", then: ["publish"] });
  await product(keeper, "Few", { nameAr: "قليل", stock: 5, sku: "LOW-77", minimum: 20, then: ["publish"] });
  await product(keeper, "Enough", { stock: 20, minimum: 20 });
  await product(keeper, "Empty", { stock: 0, minimum: 10, category: "kitchen" });
  await product(keeper, "Unknown", { minimum: 10 });
  const options = await product(keeper, "Options", { minimum: 4 });
  for (const [n, sku, onHand, retired] of [[1, "OPT-RED", 3, null], [2, "GONE-9", 90, new Date()]])
    await admin(`INSERT INTO souqak.product_combinations (id, product_id, merchant_id, value_key, sku, price_halalas, original_halalas,
      currency, on_hand, position, retired_at) VALUES ($1,$2,'maker',$3,$4,1200,1200,'SAR',$5,$6,$7)`,
    [`v-00000000-0000-4000-8000-00000000000${n}`, options, `a-00000000-0000-4000-8000-00000000000${n}`, sku, onHand, n, retired]);
  await product(keeper, "Old", { stock: 100, minimum: 200, category: "toys", then: ["archive"] });
  await product(keeper, "Old and empty", { stock: 0, then: ["archive"] });
  const sent = await product(keeper, "Sent", { stock: 7 });
  await admin("UPDATE souqak.products SET waiting=true, sent_at=now() WHERE id=$1", [sent]);
  await product(who.rival, "Rival", { stock: 1, sku: "LOW-77", minimum: 9 });
  for (let n = 1; n <= 101; n++) await product(who.many, "Cup " + n);
  // The pictures as an upload leaves them. Their ids run against their positions, so only the position can order them.
  const file = n => "f-00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  for (const [n, nameEn, position, scan, purpose = "product-picture"] of [[9, "Plain", 1, "waiting"], [8, "Plain", 2, "clean"],
    [7, "Plain", 3, "clean"], [1, "Enough", 1, "clean", "store-picture"], [5, "Enough", 2, "clean"], [4, "Empty", 1, "refused"],
    [3, "Old", 1, "clean"], [2, "Rival", 1, "clean"]])
    await admin(`INSERT INTO souqak.files (id, merchant_id, purpose, parent_id, position, name, media_type, bytes, width, height, sha256,
        storage_key, scan, uploaded_by, upload_key)
      SELECT $1, p.merchant_id, $3, p.id, $4, 'made-up.png', 'image/png', 1000, 10, 10, $5, gen_random_uuid(), $6, 'keeper',
        gen_random_uuid() FROM souqak.products p WHERE p.name_en = $2`, [file(n), nameEn, purpose, position, "a".repeat(64), scan]);

  async function list(person, { words = null, category = null, status = null, stock = null, page = 1, size = 100 } = {}) {
    const { rows } = await person.query("SELECT souqak.list_supplier_products($1,$2,$3,$4,$5::integer,$6::integer) AS answer",
      [words, category, status, stock, page, size]);
    return rows[0].answer;
  }
  const names = async (person, filter) => (await list(person, filter)).items.map(item => item.nameEn);
  const here = ["Sent", "Options", "Unknown", "Empty", "Enough", "Few", "Plain"];

  // Nothing below changes a row, so the cases stand in any order.
  const cases = {
    "only a supplier's store, and only with the right to look at its products": async () => {
      assert.deepEqual(await list(who.vendor), { outcome: "denied" });
      assert.deepEqual(await list(who.stranger), { outcome: "denied" });
      const { outcome, store } = await list(keeper);
      assert.deepEqual([outcome, store.id, store.active], ["ok", "maker", true]);
    },
    "each row has its stock, SKU, minimum order and whether it is low, newest first": async () => {
      assert.deepEqual((await list(keeper)).items.map(({ nameEn, stock, sku, minimum, low }) => [nameEn, stock, sku, minimum, low]), [
        ["Sent", 7, null, null, false], ["Options", 3, null, 4, true], ["Unknown", null, null, 10, false], ["Empty", 0, null, 10, false],
        ["Enough", 20, null, 20, false], ["Few", 5, "LOW-77", 20, true], ["Plain", 50, "PL-1", null, false]]);
      const [row] = (await list(keeper)).items;
      assert.ok(!("descriptionAr" in row) && !("descriptionEn" in row) && row.priceMinor === 1200 && row.revision);
    },
    "the picture is the first one that passed the virus scan, of a draft and of the archive too": async () => {
      const pictures = async (person, filter) => (await list(person, filter)).items.map(({ nameEn, pictureId }) => [nameEn, pictureId]);
      // "looker" may not see stock, and sees the pictures.
      for (const person of [keeper, who.looker])
        assert.deepEqual(await pictures(person), [["Sent", null], ["Options", null], ["Unknown", null], ["Empty", null],
          ["Enough", file(5)], ["Few", null], ["Plain", file(8)]]);
      assert.deepEqual(await pictures(keeper, { status: "archived" }), [["Old and empty", null], ["Old", file(3)]]);
      assert.deepEqual(await pictures(who.rival), [["Rival", file(2)]]);
    },
    "the stock filter": async () => {
      assert.deepEqual(await names(keeper, { stock: "low" }), ["Options", "Few"]);
      assert.deepEqual(await names(keeper, { stock: "out" }), ["Empty"]);
      assert.deepEqual(await names(keeper, { stock: "in" }), ["Sent", "Options", "Enough", "Few", "Plain"]);
      assert.deepEqual(await names(keeper, { stock: "low", status: "archived" }), ["Old"]);
    },
    "the figures cover the whole store without the archive, whatever was searched for": async () => {
      const figures = { all: 7, published: 2, waiting: 1, draft: 4, archived: 2, outOfStock: 1, low: 2, totalStock: 85 };
      assert.deepEqual((await list(keeper)).counts, figures);
      const { counts, total } = await list(keeper, { words: "few" });
      assert.deepEqual([counts, total], [figures, 1]);
    },
    "a supplier without products has zeros, not nothing": async () => {
      const { items, total, counts, categories } = await list(who.bare);
      assert.deepEqual([items, total, categories, counts.totalStock, counts.low, counts.outOfStock], [[], 0, [], 0, 0, 0]);
    },
    "without the right to see stock its numbers stay away, and the minimum order stays": async () => {
      // An entitlement from an older membership is no right.
      for (const person of [who.looker, who.late]) {
        const { items, counts } = await list(person);
        assert.deepEqual(items.map(({ stock, low }) => [stock, low]), here.map(() => [null, null]));
        assert.deepEqual(items.map(({ minimum }) => minimum), [null, 4, 10, 10, 20, 20, null]);
        assert.deepEqual([counts.all, counts.outOfStock, counts.low, counts.totalStock], [7, null, null, null]);
        for (const stock of ["in", "low", "out"]) assert.deepEqual(await list(person, { stock }), { outcome: "denied" });
      }
    },
    "the search finds a name in either language and a SKU, not that of an option that is gone": async () => {
      for (const [words, found] of [["FEW", ["Few"]], ["ابريق", ["Plain"]], ["low-7", ["Few"]], ["opt-red", ["Options"]],
        ["gone-9", []], ["  ", here], ["no such thing", []]])
        assert.deepEqual(await names(keeper, { words }), found, words);
    },
    "status and category": async () => {
      for (const [filter, found] of [[{}, here], [{ status: "published" }, ["Few", "Plain"]], [{ status: "waiting" }, ["Sent"]],
        [{ status: "draft" }, ["Options", "Unknown", "Empty", "Enough"]], [{ status: "archived" }, ["Old and empty", "Old"]],
        [{ category: "kitchen" }, ["Empty"]], [{ category: "toys" }, []]])
        assert.deepEqual(await names(keeper, filter), found, JSON.stringify(filter));
      assert.deepEqual((await list(keeper)).categories, ["home", "kitchen"], "none that only the archive uses");
    },
    "pages, with at most 100 products each": async () => {
      assert.deepEqual(await names(keeper, { size: 3, page: 2 }), ["Empty", "Enough", "Few"]);
      assert.equal((await list(keeper, { size: 3, page: 2 })).total, 7);
      const { items, total } = await list(who.many, { size: 1000 });
      assert.deepEqual([items.length, total, items[0].nameEn], [100, 101, "Cup 101"]);
    },
    "another supplier's products stay out": async () => {
      assert.deepEqual(await names(who.rival), ["Rival"]);
      assert.deepEqual(await names(keeper, { words: "rival" }), []);
      assert.equal((await list(who.rival)).counts.totalStock, 1);
    },
    "only the app may ask": async () => {
      await assert.rejects(admin("SELECT souqak.list_supplier_products(NULL,NULL,NULL,NULL,1,10)", [], "legacy_login"),
        /permission denied for function/);
    },
  };
  for (const [title, check] of Object.entries(cases)) await t.test(title, check);
});
