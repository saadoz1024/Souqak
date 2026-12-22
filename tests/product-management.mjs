// Embedded PostgreSQL. Run with: node --test tests/product-management.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { publicCatalogSql, catalogEntries } from "../lib/database-contract.ts";
import { changeProduct, createProduct, readProduct } from "../lib/server/products.ts";

const all = ["vendor.catalog.read", "vendor.catalog.write", "vendor.catalog.publish", "vendor.catalog.archive"];
const people = {
  owner: ["shop-a", all],
  writer: ["shop-a", ["vendor.catalog.read", "vendor.catalog.write"]],
  reader: ["shop-a", ["vendor.catalog.read"]],
  other: ["shop-b", all],
};
// Stands in for piece 1's app connection migration while it is not in this tree.
const appConnection = `
  CREATE FUNCTION souqak.request_user() RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT i.user_id FROM souqak.identities i
    WHERE CASE WHEN pg_has_role(session_user, 'sq_app', 'MEMBER')
        AND NOT (SELECT rolsuper FROM pg_catalog.pg_roles WHERE rolname = session_user)
      THEN i.user_id = current_setting('souqak.person_id', true)
      ELSE i.principal = session_user END
  $$;
  REVOKE ALL ON FUNCTION souqak.request_user() FROM PUBLIC;
  DO $do$
  DECLARE gate regprocedure;
  BEGIN
    FOREACH gate IN ARRAY ARRAY['souqak.allowed(text,text)', 'inventory.authorized(text,text,text,text)',
      'inventory.adjust_stock(text,text,text,text,text,jsonb)']::regprocedure[] LOOP
      EXECUTE replace(replace(pg_get_functiondef(gate),
        'i.principal = session_user', 'i.user_id = souqak.request_user()'),
        'r.rolname = i.principal', 'r.rolname = session_user');
    END LOOP;
  END
  $do$;`;

const input = {
  nameAr: "كوب", nameEn: "Cup", descriptionAr: "كوب تجريبي", descriptionEn: "Fictional cup",
  priceMinor: 1200, currency: "SAR",
};

test("product create, edit, publish, unpublish, archive and delete", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE migrator; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_app; CREATE ROLE app_login IN ROLE sq_app;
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
    if (file.endsWith("-product-management.sql") && !files.some(name => name.endsWith("-app-connection.sql")))
      await db.exec(appConnection);
    await db.exec(await readFile(new URL(file, migrations), "utf8"));
  }
  await db.exec("RESET ROLE; INSERT INTO souqak.stores VALUES ('shop-a',true),('shop-b',true)");
  for (const [name, [store, permissions]] of Object.entries(people)) {
    // No database login of their own: the shared app login names them per statement.
    await db.query("INSERT INTO souqak.identities (user_id) SELECT $1", [name]).catch(async () => {
      await db.query("INSERT INTO souqak.identities VALUES ($1,$2)", [name, `unused_${name}`]);
    });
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
    const created = await createProduct(who, input);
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
    assert.deepEqual(edit.changes.price_halalas, { from: 1200, to: 900 });
    assert.ok(!("cost_halalas" in edit.changes));
    assert.match(edit.at, /^\d{4}-\d\d-\d\dT/);
    const before = await lines();
    await changeProduct(owner, (await draft()).id, "edit", "1", input);
    assert.equal(await lines(), before + 1, "a save that changes nothing adds no line");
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
    assert.equal((await createProduct(lying, input)).code, "denied");
    assert.equal(await lines(), before);

    const theirs = await draft(actor("other"));
    assert.equal((await readProduct(owner, theirs.id)).code, "missing");
    assert.equal((await changeProduct(owner, theirs.id, "edit", "1", input)).code, "missing");
    assert.equal((await changeProduct(actor("owner", { merchantId: "shop-b" }), theirs.id, "archive", "1")).code, "denied");
    const { value } = await readProduct(actor("other"), theirs.id);
    assert.deepEqual(value.history.map(line => line.actor), ["other"]);
  });

  await t.test("no migration or fixture gives the new permissions to anyone", async () => {
    assert.equal(await count(`SELECT count(*) FROM souqak.memberships WHERE user_id NOT IN
      ('owner','writer','reader','other') AND permissions && ARRAY['vendor.catalog.write','vendor.catalog.archive']`), 0);
    for (const file of files) {
      const sql = await readFile(new URL(file, migrations), "utf8");
      assert.doesNotMatch(sql, /(INSERT INTO|UPDATE) souqak\.memberships/i, file);
    }
  });

  await t.test("a member without the permission is refused by the server and by the database", async () => {
    const product = await draft();
    const reader = actor("reader");
    const writer = actor("writer");
    let asked = 0;
    const unasked = { ...reader, query: () => { asked++; throw Error(); } };
    assert.equal((await createProduct(unasked, input)).code, "denied");
    assert.equal((await changeProduct(unasked, product.id, "edit", "1", input)).code, "denied");
    assert.equal(asked, 0);

    const before = [await products(), await lines()];
    const faked = actor("reader", { permissions: all });
    assert.equal((await createProduct(faked, input)).code, "denied");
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
    await assert.rejects(as("owner", "SELECT souqak.may_change_catalog('shop-a','x')"), /permission denied/);
  });

  await t.test("revoked membership and inactive store stop writes", async () => {
    const product = await draft();
    await db.exec("UPDATE souqak.memberships SET active=false WHERE user_id='writer'");
    assert.equal((await changeProduct(actor("writer"), product.id, "edit", "1", input)).code, "denied");
    assert.equal((await readProduct(actor("writer"), product.id)).code, "denied");
    await db.exec("UPDATE souqak.memberships SET active=true WHERE user_id='writer'");
    await db.exec("UPDATE souqak.stores SET active=false WHERE id='shop-a'");
    assert.equal((await createProduct(owner, input)).code, "denied");
    assert.equal((await changeProduct(owner, product.id, "archive", "1")).code, "denied");
    await db.exec("UPDATE souqak.stores SET active=true WHERE id='shop-a'");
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
  });

  await t.test("wrong input names each field and saves nothing", async () => {
    const before = [await products(), await lines()];
    const bad = await createProduct(owner, { ...input, nameAr: " ", priceMinor: 1.5, brand: "x" });
    assert.deepEqual(bad.errors, { brand: "not_supported", nameAr: "required", priceMinor: "invalid" });
    // Past the server check, the table constraints still refuse the whole row.
    await assert.rejects(as("owner", "SELECT souqak.create_product('shop-a','p-raw',$1::jsonb)",
      [JSON.stringify({ ...input, originalPriceMinor: 1200, currency: "USD" })]), /currency/);
    assert.deepEqual([await products(), await lines()], before);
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
