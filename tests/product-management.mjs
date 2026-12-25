// Embedded PostgreSQL. Run with: node --test tests/product-management.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { searchProducts } from "../lib/catalog.ts";
import { publicCatalogSql, catalogEntries } from "../lib/database-contract.ts";
import { changeProduct, createProduct, listProducts, readProduct } from "../lib/server/products.ts";

const all = ["vendor.catalog.read", "vendor.catalog.write", "vendor.catalog.publish", "vendor.catalog.archive"];
const people = {
  owner: ["shop-a", all],
  writer: ["shop-a", ["vendor.catalog.read", "vendor.catalog.write"]],
  reader: ["shop-a", ["vendor.catalog.read"]],
  other: ["shop-b", all],
  keeper: ["shop-c", all],
  clerk: ["shop-c", ["vendor.catalog.read"]],
  helper: ["shop-c", ["vendor.catalog.publish"]],
  collector: ["shop-d", all],
};
const input = {
  nameAr: "كوب", nameEn: "Cup", descriptionAr: "كوب تجريبي", descriptionEn: "Fictional cup",
  priceMinor: 1200, currency: "SAR",
};

// Each call is a new form, unless a test sends the same key again.
const create = (who, product, key = randomUUID()) => createProduct(who, product, key);

test("product create, edit, publish, unpublish, archive and delete", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE migrator; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_worker; CREATE ROLE sq_payments; CREATE ROLE sq_accounts NOLOGIN; CREATE ROLE sq_app; CREATE ROLE app_login IN ROLE sq_app;
    GRANT sq_guest, sq_member, sq_shopper TO sq_app WITH INHERIT TRUE, SET FALSE;
    GRANT sq_publish TO migrator WITH INHERIT FALSE, SET TRUE;
`);
  const { rows: [{ name: database }] } = await db.query("SELECT current_database() AS name");
  // The embedded engine cannot GRANT on its database, so the migration owner owns it.
  await db.exec(`ALTER DATABASE ${database} OWNER TO migrator`);
  await db.exec("SET ROLE migrator");
  const migrations = new URL("../db/migrations/", import.meta.url);
  const files = (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort();
  for (const file of files) {
    await db.exec(await readFile(new URL(file, migrations), "utf8"));
  }
  await db.exec("RESET ROLE; INSERT INTO souqak.stores VALUES ('shop-a',true),('shop-b',true),('shop-c',true),('shop-d',true)");
  for (const [name, [store, permissions]] of Object.entries(people)) {
    // No database login of their own: the shared app login names them per statement.
    await db.query("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
    await db.query("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [name, store, permissions]);
  }

  // What lib/server/db.ts does: one shared login, the person and store set for one transaction.
  async function as(name, sql, values, merchantId = people[name][0]) {
    await db.exec("SET SESSION AUTHORIZATION app_login");
    try {
      return await db.transaction(async tx => {
        await tx.query("SELECT set_config('souqak.person_id',$1,true), set_config('souqak.merchant_id',$2,true)",
          [name, merchantId]);
        const result = await tx.query(sql, values);
        return { rows: result.rows, rowCount: result.affectedRows ?? null };
      });
    } finally {
      await db.exec("SET SESSION AUTHORIZATION postgres");
    }
  }
  // `claims` lets a test lie to the server check, to prove the database refuses by itself.
  function actor(name, claims) {
    const [store, permissions] = people[name];
    const merchantId = claims?.merchantId ?? store;
    return {
      accountId: name, merchantId,
      memberships: [{ userId: name, merchantId, active: true, permissions: claims?.permissions ?? permissions }],
      query: (sql, values) => as(name, sql, values, merchantId),
    };
  }
  const catalog = async () => catalogEntries((await db.query(publicCatalogSql)).rows).map(entry => entry.slug);
  const count = async sql => Number((await db.query(sql)).rows[0].count);
  const products = () => count("SELECT count(*) FROM souqak.products");
  const lines = () => count("SELECT count(*) FROM souqak.product_history");
  const owner = actor("owner");
  async function draft(who = owner) {
    const created = await create(who, input);
    assert.ok(created.ok, JSON.stringify(created));
    return created.value;
  }

  await t.test("a draft is hidden, then published through the existing function", async () => {
    const product = await draft();
    assert.equal(product.status, "draft");
    assert.equal(product.revision, "1");
    assert.equal(product.originalPriceMinor, 1200);
    assert.ok(!("cost_halalas" in product));
    assert.ok(!(await catalog()).includes(product.slug));
    const published = await changeProduct(owner, product.id, "publish", "1");
    assert.equal(published.value.status, "published");
    assert.equal(published.value.revision, "2");
    assert.ok((await catalog()).includes(product.slug));
    assert.equal((await changeProduct(owner, product.id, "publish", "2")).code, "published");
  });

  await t.test("the second editor gets a conflict and nothing is overwritten", async () => {
    const product = await draft();
    const first = await changeProduct(owner, product.id, "edit", "1", { ...input, nameEn: "First" });
    assert.equal(first.value.revision, "2");
    const second = await changeProduct(actor("writer"), product.id, "edit", "1", { ...input, nameEn: "Second" });
    assert.deepEqual([second.ok, second.code, second.revision], [false, "stale", "2"]);
    for (const step of ["publish", "archive", "delete"])
      assert.equal((await changeProduct(owner, product.id, step, "1")).code, "stale");
    const { value } = await readProduct(owner, product.id);
    assert.equal(value.product.nameEn, "First");
    assert.equal(value.product.status, "draft");
  });

  await t.test("unpublish and archive leave the public catalogue at once", async () => {
    const product = await draft();
    await changeProduct(owner, product.id, "publish", "1");
    const hidden = await changeProduct(owner, product.id, "unpublish", "2");
    assert.equal(hidden.value.status, "draft");
    assert.ok(!(await catalog()).includes(product.slug));
    assert.equal((await changeProduct(owner, product.id, "unpublish", "3")).code, "draft");
    await changeProduct(owner, product.id, "publish", "3");
    assert.ok((await catalog()).includes(product.slug));
    const archived = await changeProduct(owner, product.id, "archive", "4");
    assert.equal(archived.value.status, "archived");
    assert.ok(!(await catalog()).includes(product.slug));
    for (const step of ["publish", "unpublish", "archive", "delete"])
      assert.equal((await changeProduct(owner, product.id, step, "5")).code, "archived");
    assert.equal((await changeProduct(owner, product.id, "edit", "5", input)).code, "archived");
    const direct = await as("owner", "SELECT souqak.publish_product($1) AS done", [product.id]);
    assert.equal(direct.rows[0].done, false);
    assert.ok(!(await catalog()).includes(product.slug));
  });

  await t.test("each change leaves who, when and what", async () => {
    const product = await draft();
    await changeProduct(actor("writer"), product.id, "edit", "1", { ...input, priceMinor: 900 });
    await changeProduct(owner, product.id, "publish", "2");
    await changeProduct(owner, product.id, "unpublish", "3");
    await changeProduct(owner, product.id, "archive", "4");
    const { value } = await readProduct(actor("reader"), product.id);
    assert.deepEqual(value.history.map(line => [line.action, line.actor, line.revision]), [
      ["archive", "owner", "5"], ["unpublish", "owner", "4"], ["publish", "owner", "3"],
      ["edit", "writer", "2"], ["create", "owner", "1"],
    ]);
    const edit = value.history[3];
    assert.deepEqual(edit.changes, {
      priceMinor: { from: 1200, to: 900 }, originalPriceMinor: { from: 1200, to: 900 },
    });
    assert.deepEqual(value.history[0].changes, { status: { from: "draft", to: "archived" } });
    assert.deepEqual(value.history[2].changes, { status: { from: "draft", to: "published" } });
    const { id, revision, refusal, ...shown } = product;
    assert.equal(refusal, null);
    assert.deepEqual(value.history[4].changes,
      Object.fromEntries(Object.entries(shown).map(([name, to]) => [name, { from: null, to }])));
    assert.equal(value.historyTotal, 5);
    assert.match(edit.at, /^\d{4}-\d\d-\d\dT/);
    const before = await lines();
    await changeProduct(owner, (await draft()).id, "edit", "1", input);
    assert.equal(await lines(), before + 1, "a save that changes nothing adds no line");
    // The cost is not for this screen: the line says that something changed, not what.
    await db.query("UPDATE souqak.products SET cost_halalas=77 WHERE id=$1", [product.id]);
    const [cost] = (await readProduct(owner, product.id)).value.history;
    assert.deepEqual([cost.action, cost.changes], ["edit", {}]);
  });

  await t.test("the page gets the newest hundred lines and how many there are", async () => {
    const product = await draft();
    for (let n = 1; n <= 101; n++)
      await db.query("UPDATE souqak.products SET price_halalas=$2, original_halalas=2000 WHERE id=$1", [product.id, n]);
    const { value } = await readProduct(owner, product.id);
    assert.deepEqual([value.history.length, value.historyTotal], [100, 102]);
    assert.equal(value.history[0].changes.priceMinor.to, 101);
  });

  await t.test("a double click on Create makes one product", async () => {
    const key = randomUUID();
    const made = await create(owner, input, key);
    const before = [await products(), await lines()];
    assert.deepEqual(await create(owner, input, key), made);
    assert.deepEqual(await create(actor("writer"), { ...input, nameEn: " Cup " }, key), made, "a colleague of the same store");
    // The same key for something else, in another store, or after the product was changed or deleted.
    assert.equal((await create(owner, { ...input, nameEn: "Mug" }, key)).code, "used");
    assert.deepEqual(await create(actor("other"), input, key), { ok: false, code: "used" });
    assert.deepEqual([await products(), await lines()], before);
    await changeProduct(owner, made.value.id, "edit", "1", { ...input, nameEn: "Mug" });
    assert.equal((await create(owner, input, key)).code, "used");
    await changeProduct(owner, made.value.id, "delete", "2");
    assert.equal((await create(owner, input, key)).code, "used");
    assert.equal(await products(), before[0] - 1);
    // Whoever may not create learns nothing from a key.
    assert.equal((await create(actor("reader", { permissions: all }), input, key)).code, "denied");
  });

  await t.test("another store's member cannot read or change the product", async () => {
    const product = await draft();
    const before = await lines();
    const lying = actor("other", { merchantId: "shop-a" });
    for (const who of [actor("other"), lying]) {
      const code = who === lying ? "denied" : "missing";
      assert.equal((await readProduct(who, product.id)).code, code);
      for (const step of ["publish", "unpublish", "archive", "delete"])
        assert.equal((await changeProduct(who, product.id, step, "1")).code, code);
      assert.equal((await changeProduct(who, product.id, "edit", "1", input)).code, code);
    }
    assert.equal((await create(lying, input)).code, "denied");
    assert.equal(await lines(), before);

    const theirs = await draft(actor("other"));
    assert.equal((await readProduct(owner, theirs.id)).code, "missing");
    assert.equal((await changeProduct(owner, theirs.id, "edit", "1", input)).code, "missing");
    assert.equal((await changeProduct(actor("owner", { merchantId: "shop-b" }), theirs.id, "archive", "1")).code, "denied");
    const { value } = await readProduct(actor("other"), theirs.id);
    assert.deepEqual(value.history.map(line => line.actor), ["other"]);
  });

  await t.test("a member without the permission is refused by the server and by the database", async () => {
    const product = await draft();
    const reader = actor("reader");
    const writer = actor("writer");
    let asked = 0;
    const unasked = { ...reader, query: () => { asked++; throw Error(); } };
    assert.equal((await create(unasked, input)).code, "denied");
    assert.equal((await changeProduct(unasked, product.id, "edit", "1", input)).code, "denied");
    assert.equal(asked, 0);

    const before = [await products(), await lines()];
    const faked = actor("reader", { permissions: all });
    assert.equal((await create(faked, input)).code, "denied");
    for (const step of ["publish", "archive", "delete"]) {
      assert.equal((await changeProduct(writer, product.id, step, "1")).code, "denied");
      assert.equal((await changeProduct(faked, product.id, step, "1")).code, "denied");
    }
    assert.equal((await changeProduct(faked, product.id, "edit", "1", input)).code, "denied");
    assert.deepEqual([await products(), await lines()], before);

    await changeProduct(owner, product.id, "publish", "1");
    const live = await changeProduct(writer, product.id, "edit", "2", { ...input, priceMinor: 1 });
    assert.equal(live.code, "denied", "changing a published product needs publish");

    await assert.rejects(as("owner", "UPDATE souqak.products SET name_en='x'"), /permission denied/);
    await assert.rejects(as("owner", "SELECT * FROM souqak.product_history"), /permission denied/);
    for (const gate of ["may_change_catalog", "may_change_products"])
      await assert.rejects(as("owner", `SELECT souqak.${gate}('shop-a','x')`), /permission denied/);
  });

  await t.test("a direct publication locks its store, so the kind cannot change in the middle", async () => {
    // One connection cannot show the waiting. A row that was locked carries the number of the transaction.
    const locked = async store => (await db.query("SELECT xmax::text FROM souqak.stores WHERE id=$1", [store])).rows[0].xmax;
    const product = await draft();
    const publish = name => as(name, "SELECT souqak.publish_product($1) AS done", [product.id]);
    const before = await locked("shop-a");
    assert.equal((await publish("other")).rows[0].done, false);
    assert.equal(await locked("shop-a"), before, "a member of another store locks nothing here");
    assert.equal((await publish("owner")).rows[0].done, true);
    assert.notEqual(await locked("shop-a"), before);
    await assert.rejects(as("owner", "SELECT souqak.hold_store_of($1)", [product.id]), /permission denied for function/);
  });

  await t.test("the gate for writes also serves the rights of other pieces", async () => {
    // Their functions run as the migration owner. Here the app asks directly, and only for this test.
    await db.exec(`GRANT EXECUTE ON FUNCTION souqak.may_change_catalog(text,text) TO sq_member;
      INSERT INTO souqak.permissions VALUES ('vendor.example.write','business');
      UPDATE souqak.memberships SET permissions = permissions || '{vendor.example.write}' WHERE user_id='collector';`);
    const may = async (name, store, right) => (await as(name,
      "SELECT souqak.may_change_catalog($1,$2) AS yes", [store, right])).rows[0].yes;
    assert.equal(await may("collector", "shop-d", "vendor.example.write"), true);
    assert.equal(await may("collector", "shop-c", "vendor.example.write"), false);
    assert.equal(await may("keeper", "shop-c", "vendor.example.write"), false);
    await db.exec(`REVOKE EXECUTE ON FUNCTION souqak.may_change_catalog(text,text) FROM sq_member;
      UPDATE souqak.memberships SET permissions = array_remove(permissions, 'vendor.example.write') WHERE user_id='collector'`);
  });

  await t.test("revoked membership and inactive store stop writes", async () => {
    const product = await draft();
    await db.exec("UPDATE souqak.memberships SET active=false WHERE user_id='writer'");
    assert.equal((await changeProduct(actor("writer"), product.id, "edit", "1", input)).code, "denied");
    assert.equal((await readProduct(actor("writer"), product.id)).code, "denied");
    await db.exec("UPDATE souqak.memberships SET active=true WHERE user_id='writer'");
    await db.exec("UPDATE souqak.stores SET active=false WHERE id='shop-a'");
    assert.equal((await create(owner, input)).code, "denied");
    assert.equal((await changeProduct(owner, product.id, "archive", "1")).code, "denied");
    await db.exec("UPDATE souqak.stores SET active=true WHERE id='shop-a'");
  });

  await t.test("a closed store may hide a product and nothing else", async () => {
    const [shown, unseen] = [await draft(), await draft()];
    assert.equal((await changeProduct(owner, shown.id, "publish", "1")).value.status, "published");
    await db.exec("UPDATE souqak.stores SET active=false, label='Shop A' WHERE id='shop-a'");
    const lines = async () => Number((await db.query("SELECT count(*) FROM souqak.product_history")).rows[0].count);
    const before = await lines();
    const { store } = (await listProducts(owner, {})).value;
    assert.deepEqual(store, { id: "shop-a", name: { ar: "Shop A", en: "Shop A" }, active: false });
    for (const [id, action, revision] of [[shown.id, "edit", "2"], [shown.id, "archive", "2"],
      [unseen.id, "publish", "1"], [unseen.id, "delete", "1"]])
      assert.equal((await changeProduct(owner, id, action, revision, action === "edit" ? input : undefined)).code, "denied", action);
    // Only with the right to publish, in the person's own store, and while they are a member.
    assert.equal((await changeProduct(actor("writer"), shown.id, "unpublish", "2")).code, "denied");
    assert.equal((await changeProduct(actor("other"), shown.id, "unpublish", "2")).code, "missing");
    // The database refuses by itself, also when the server believes the person.
    const ask = async name => (await as(name, "SELECT souqak.change_product($1,2,'unpublish',NULL) AS answer",
      [shown.id])).rows[0].answer.outcome;
    assert.equal(await ask("writer"), "denied");
    await db.exec("UPDATE souqak.memberships SET active=false WHERE user_id='owner'");
    assert.equal(await ask("owner"), "denied");
    await db.exec("UPDATE souqak.memberships SET active=true WHERE user_id='owner'");
    assert.equal((await changeProduct(owner, shown.id, "unpublish", "1")).code, "stale");
    await assert.rejects(as("owner", "SELECT souqak.may_hide_products('shop-a')"), { code: "42501" });
    assert.equal(await lines(), before, "a refusal leaves no line");
    assert.equal((await changeProduct(owner, shown.id, "unpublish", "2")).value.status, "draft");
    assert.equal((await readProduct(owner, shown.id)).value.history[0].action, "unpublish");
    assert.equal(await lines(), before + 1);
    assert.equal((await changeProduct(owner, shown.id, "publish", "3")).code, "denied", "not back again before it opens");
    await db.exec("UPDATE souqak.stores SET active=true, label=NULL WHERE id='shop-a'");
    assert.equal((await db.query("SELECT FROM souqak.public_catalog WHERE slug=$1", [shown.slug])).rows.length, 0,
      "hidden also after the store opens again");
  });

  await t.test("an unbought draft can be deleted and an ordered product only archived", async () => {
    const unbought = await draft();
    assert.equal((await changeProduct(owner, unbought.id, "delete", "1")).value, null);
    const gone = await readProduct(owner, unbought.id);
    assert.equal(gone.value.product, null);
    assert.equal(gone.value.history[0].action, "delete");
    assert.equal((await readProduct(actor("other"), unbought.id)).code, "missing");

    const sold = await draft();
    await changeProduct(owner, sold.id, "publish", "1");
    assert.equal((await changeProduct(owner, sold.id, "delete", "2")).code, "published");
    await db.query(`INSERT INTO inventory.checkout_orders VALUES
      ('owner','shop-a','00000000-0000-4000-8000-000000000001',0,$1::jsonb)`,
      [JSON.stringify([{ productId: sold.id, slug: sold.slug, quantity: 1 }])]);
    await changeProduct(owner, sold.id, "unpublish", "2");
    assert.equal((await changeProduct(owner, sold.id, "delete", "3")).code, "bought");
    await assert.rejects(db.query("DELETE FROM souqak.products WHERE id=$1", [sold.id]), /ordered product/);
    assert.equal((await changeProduct(owner, sold.id, "archive", "3")).value.status, "archived");

    const ordered = async id => (await db.query("SELECT souqak.product_is_ordered($1) AS yes", [id])).rows[0].yes;
    assert.equal(await ordered(sold.id), true, "archiving keeps the order");
    assert.equal(await ordered((await draft()).id), false, "another product's order does not count");
    for (const name of ["owner", "other"])
      await assert.rejects(as(name, "SELECT souqak.product_is_ordered($1)", [sold.id]), /permission denied for function/);
  });

  await t.test("an abandoned basket does not keep a draft for ever", async () => {
    const product = await draft();
    await changeProduct(owner, product.id, "publish", "1");
    await db.query(`INSERT INTO inventory.basket_stock_holds VALUES
      ('owner','00000000-0000-4000-8000-000000000002',$1,'shop-a',$2,0,1)`, [product.id, product.slug]);
    await changeProduct(owner, product.id, "unpublish", "2");
    const gone = await changeProduct(owner, product.id, "delete", "3");
    assert.deepEqual([gone.ok, gone.value], [true, null]);
  });

  await t.test("wrong input names each field and saves nothing", async () => {
    const before = [await products(), await lines()];
    assert.deepEqual((await createProduct(owner, input)).errors, { key: "required" });
    const bad = await create(owner, { ...input, nameAr: " ", nameEn: "", priceMinor: 1.5, brand: "x" });
    assert.deepEqual(bad.errors, { brand: "not_supported", nameAr: "required", priceMinor: "invalid" });
    // Past the server check, the table constraints still refuse the whole row.
    await assert.rejects(as("owner", "SELECT souqak.create_product($1,$2::jsonb)",
      [randomUUID(), JSON.stringify({ ...input, originalPriceMinor: 1200, currency: "USD" })]), /currency/);
    assert.deepEqual([await products(), await lines()], before);
  });

  await t.test("the list pages, filters and counts what the vendor's screen shows", async () => {
    const keeper = actor("keeper");
    const list = async input => {
      const answer = await listProducts(keeper, input);
      assert.ok(answer.ok, JSON.stringify(answer));
      return answer.value;
    };
    const ids = page => page.items.map(item => item.id);
    assert.deepEqual(await list(), { store: { id: "shop-c", name: { ar: "shop-c", en: "shop-c" }, active: true }, items: [], total: 0, page: 1, size: 10, categories: [],
      counts: { all: 0, published: 0, waiting: 0, draft: 0, archived: 0, outOfStock: null } });

    const made = [];
    for (let n = 1; n <= 13; n++) {
      const { value } = await create(keeper, { ...input, nameEn: `Cup ${n}`, priceMinor: 100 * n });
      made.push(value);
    }
    const [archived, sold, empty, stocked, unknown] = made;
    await changeProduct(keeper, archived.id, "archive", "1");
    for (const product of [sold, empty, stocked, unknown]) await changeProduct(keeper, product.id, "publish", "1");
    await db.query("UPDATE souqak.products SET category='home' WHERE id = ANY($1)", [[empty.id, stocked.id]]);
    await db.exec(`
      INSERT INTO team_private.state (merchant_id, payload) VALUES ('shop-c',
        '{"members":[["keeper",{"membershipVersion":"v1"}]],"pending":[],"events":[]}');
      INSERT INTO inventory.entitlements VALUES ('keeper','shop-c','v1','inventory.read');`);
    await db.query(`INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision)
      VALUES ($1,'shop-c',0,1),($2,'shop-c',0,1),($3,'shop-c',7,1),($4,'shop-c',0,1)`,
      [sold.id, empty.id, stocked.id, archived.id]);

    // Newest first, each product once, and the archived one in none of the pages.
    const newestFirst = made.slice(1).map(product => product.id).reverse();
    const pages = [await list({ size: "5" }), await list({ size: "5", page: "2" }), await list({ size: 5, page: 3 })];
    assert.deepEqual(pages.map(page => page.items.length), [5, 5, 2]);
    assert.deepEqual(pages.flatMap(ids), newestFirst);
    assert.deepEqual(pages.map(page => page.total), [12, 12, 12]);
    assert.deepEqual([(await list({ page: "9" })).items, (await list({ page: "9" })).total], [[], 12]);
    // Changing an old product does not move it to another page.
    await changeProduct(keeper, stocked.id, "unpublish", "3");
    await changeProduct(keeper, stocked.id, "publish", "4");
    assert.deepEqual(ids(await list({ size: "100" })), newestFirst);

    const first = await list({ search: "cup 4" });
    assert.deepEqual(first.items, [{
      id: stocked.id, number: stocked.number, slug: stocked.slug, status: "published", refusal: null, nameAr: "كوب", nameEn: "Cup 4",
      category: "home", priceMinor: 400, originalPriceMinor: 400, currency: "SAR", revision: "5", stock: 7,
      sku: null, pictureId: null,
    }]);
    assert.ok(stocked.number > sold.number && Number.isInteger(stocked.number));
    // The figures and the categories stay those of the whole store.
    assert.deepEqual(first.counts, { all: 12, published: 4, waiting: 0, draft: 8, archived: 1, outOfStock: 2 });
    assert.deepEqual(first.categories, ["home", "uncategorized"]);

    const found = async input => ids(await list(input)).sort();
    const same = products => products.map(product => product.id).sort();
    assert.deepEqual(await found({ status: "published" }), same([sold, empty, stocked, unknown]));
    assert.equal((await list({ status: "draft" })).total, 8);
    assert.deepEqual(await found({ status: "archived" }), same([archived]));
    assert.deepEqual(await found({ stock: "in" }), same([stocked]));
    assert.deepEqual(await found({ stock: "out" }), same([sold, empty]), "a number nobody entered is not zero");
    assert.equal((await list({ search: "cup 5" })).items[0].stock, null);
    assert.deepEqual(await found({ category: "home" }), same([empty, stocked]));
    assert.deepEqual(await found({ category: "home", stock: "out", status: "published" }), same([empty]));
    assert.deepEqual(await found({ category: "toys" }), []);
  });

  await t.test("the vendor's search finds what the shop search finds in a name", async () => {
    const keeper = actor("keeper");
    const names = [["سمّاعة رأس أحمد", "HyperX Cloud Réf 3"], ["مُكيّف هواء ١٢", "Air  Conditioner"], ["قهوة على الريحة", "50% Coffee_Mix"]];
    for (const [nameAr, nameEn] of names) await create(keeper, { ...input, nameAr, nameEn });
    const shop = names.map(([ar, en]) => ({ name: { ar, en }, description: { ar: "", en: "" }, brand: "" }));
    for (const search of ["احمد", "سماعه", "hyperx cloud ref", "مكيف", "air conditioner", "قهوه علي", "مـكـيـف", "%", "_mix", "\\", "' OR 1=1", "nothing"]) {
      const { value } = await listProducts(keeper, { search });
      assert.deepEqual(value.items.map(item => item.nameEn).sort(),
        searchProducts(shop, { q: search }).map(product => product.name.en).sort(), search);
    }
    assert.equal((await listProducts(keeper, { search: "مكيف 12" })).value.total, 0);
    assert.equal((await listProducts(keeper, { search: "هواء 12" })).value.total, 1, "Arabic digits match too");
  });

  await t.test("the list shows nothing of another store and needs the right to read", async () => {
    const other = actor("other");
    const before = (await listProducts(other)).value;
    const secret = await create(actor("keeper"), { ...input, nameEn: "Secret kettle" });
    await changeProduct(actor("keeper"), secret.value.id, "publish", "1");
    assert.deepEqual((await listProducts(other)).value, before);
    assert.equal((await listProducts(other, { search: "secret" })).value.total, 0);
    assert.ok(before.items.every(item => item.nameEn !== "Secret kettle") && before.counts.all > 0);
    assert.equal((await listProducts(actor("other", { merchantId: "shop-c" }))).code, "denied");

    const unasked = { ...actor("helper"), query: () => { throw Error("asked"); } };
    assert.equal((await listProducts(unasked)).code, "denied");
    assert.equal((await listProducts(actor("helper", { permissions: all }))).code, "denied");
    await db.exec("UPDATE souqak.memberships SET active=false WHERE user_id='clerk'");
    assert.equal((await listProducts(actor("clerk"))).code, "denied");
    await db.exec("UPDATE souqak.memberships SET active=true WHERE user_id='clerk'");
    for (const sql of ["SELECT * FROM souqak.product_stock", "SELECT souqak.plain_text('x')"])
      await assert.rejects(as("keeper", sql), /permission denied/);
  });

  await t.test("stock numbers in the list need the right of the stock screen", async () => {
    const { value } = await listProducts(actor("clerk"), { size: "100" });
    assert.ok(value.total > 12);
    assert.ok(value.items.every(item => item.stock === null));
    assert.equal(value.counts.outOfStock, null);
    for (const stock of ["in", "out"])
      assert.equal((await listProducts(actor("clerk"), { stock })).code, "denied", "a filter would tell it as well");
    // The right belongs to one membership version. A member who left and came back has another one.
    await db.exec("UPDATE inventory.entitlements SET membership_version='v0' WHERE user_id='keeper'");
    assert.equal((await listProducts(actor("keeper"))).value.counts.outOfStock, null);
    await db.exec("UPDATE inventory.entitlements SET membership_version='v1' WHERE user_id='keeper'");
    assert.equal((await listProducts(actor("keeper"))).value.counts.outOfStock, 2);
  });

  await t.test("the database limits a page by itself", async () => {
    await db.exec(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar,
        description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      SELECT 'bulk-' || n, 'shop-d', 'bulk-' || n, false, 'كوب', 'Cup', 'وصف', 'A cup', 'home', 'x', 1, 1, 0, 'x', 0
      FROM generate_series(1, 120) n`);
    const { rows: [{ answer }] } = await as("collector",
      "SELECT souqak.list_products(NULL,NULL,NULL,NULL,2,1000) AS answer");
    assert.deepEqual([answer.items.length, answer.total], [20, 120]);
  });

  await t.test("stock goes through the existing stock code once published", async () => {
    const product = await draft();
    await db.exec(`
      INSERT INTO team_private.state (merchant_id, payload) VALUES ('shop-a',
        '{"members":[["owner",{"membershipVersion":"v1"}]],"pending":[],"events":[]}');
      INSERT INTO inventory.entitlements VALUES ('owner','shop-a','v1','inventory.adjust');`);
    const adjust = async () => (await as("owner",
      "SELECT * FROM inventory.adjust_stock('owner','shop-a','v1',$1,'0','5')", [product.id])).rows[0].outcome;
    assert.equal(await adjust(), "unavailable", "the existing code refuses a draft");
    await changeProduct(owner, product.id, "publish", "1");
    assert.equal(await adjust(), "ok");
  });
});
