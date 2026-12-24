// Synthetic shops, people and products for the tests of categories and product options.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const taxonomy = ["vendor.taxonomy.read", "vendor.taxonomy.write"];
const catalog = ["vendor.catalog.read", "vendor.catalog.write"];
export const everything = [...taxonomy, "vendor.taxonomy.publish", "vendor.taxonomy.delete",
  ...catalog, "vendor.catalog.publish", "vendor.catalog.archive", "vendor.stock.write"];
export const people = {
  owner: ["shop-a", everything],
  writer: ["shop-a", [...taxonomy, ...catalog]],
  reader: ["shop-a", ["vendor.taxonomy.read", "vendor.catalog.read"]],
  counter: ["shop-a", ["vendor.catalog.read", "vendor.stock.write"]],
  nobody: ["shop-a", []],
  other: ["shop-b", everything],
};
const migrations = new URL("../../db/migrations/", import.meta.url);
const own = ["2026-12-24-17-product-options.sql", "2026-12-24-18-options-in-orders.sql"];

/** A migrated database with two shops. `made` lists the functions that this piece added. */
export async function shops(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE migrator; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_accounts; CREATE ROLE sq_app; CREATE ROLE app_login IN ROLE sq_app;
    CREATE ROLE sq_worker; CREATE ROLE sq_payments;
    CREATE ROLE guest_login IN ROLE sq_guest;
    GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
    GRANT sq_publish TO migrator WITH INHERIT FALSE, SET TRUE;
    DO $$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO migrator', current_database()); END $$;
    SET ROLE migrator`);
  const functions = async () => (await db.query(`SELECT p.oid::regprocedure::text AS name FROM pg_proc p
    WHERE p.pronamespace IN ('souqak'::regnamespace, 'inventory'::regnamespace)`)).rows.map(row => row.name);
  const made = [];
  for (const file of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort()) {
    const before = own.includes(file) ? await functions() : [];
    await db.exec(await readFile(new URL(file, migrations), "utf8"));
    if (own.includes(file)) made.push(...(await functions()).filter(name => !before.includes(name)));
  }
  await db.exec("RESET ROLE; INSERT INTO souqak.stores VALUES ('shop-a',true),('shop-b',true)");
  for (const [name, [store, permissions]] of Object.entries(people)) {
    await db.query("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
    await db.query("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [name, store, permissions]);
  }

  // What lib/server/db.ts does: one shared login, the person and store set for one transaction.
  async function as(person, sql, values = [], store = people[person]?.[0] ?? "") {
    await db.exec("SET SESSION AUTHORIZATION app_login");
    try {
      return await db.transaction(async tx => {
        await tx.query("SELECT set_config('souqak.person_id',$1,true), set_config('souqak.merchant_id',$2,true)",
          [person ?? "", store]);
        const result = await tx.query(sql, values);
        return { rows: result.rows, rowCount: result.affectedRows ?? null };
      });
    } finally {
      await db.exec("SET SESSION AUTHORIZATION postgres");
    }
  }
  const ask = async (person, call, values, store) =>
    (await as(person, `SELECT souqak.${call} AS answer`, values, store)).rows[0].answer;
  const change = (person, id, revision, step, fields, store) => ask(person,
    "change_term($1,$2::bigint,$3,$4::jsonb)", [id, revision, step, fields ? JSON.stringify(fields) : null], store);
  const options = (person, id, revision, fields, store) => ask(person,
    "save_product_options($1,$2::bigint,$3::jsonb)", [id, revision, JSON.stringify(fields)], store);
  const newId = () => "t-" + randomUUID();
  /** Creates a published term and returns it. */
  async function term(kind, name, extra = {}, person = "owner") {
    const answer = await change(person, newId(), null, "create", form(kind, name, extra));
    assert.equal(answer.outcome, "ok", JSON.stringify(answer));
    return answer.term;
  }
  /** A product as piece 4 makes it: a draft, or published. */
  async function product(status = "published", person = "owner", price = 5000) {
    const id = "p-" + randomUUID();
    const store = people[person][0];
    await db.query(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar,
      description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      VALUES ($1,$2,$1,$3,'قميص','Shirt','قميص قطن','Cotton shirt','fashion','Plain',$4,$4,0,'Shop',0)`,
      [id, store, status === "published", price]);
    if (status === "archived") await db.query("UPDATE souqak.products SET archived_at=now() WHERE id=$1", [id]);
    return id;
  }
  const row = async (sql, values) => (await db.query(sql, values)).rows[0];
  const count = async table => Number((await row(`SELECT count(*) FROM ${table}`)).count);
  const saleLine = async (id, option = null) => {
    const found = (await db.query("SELECT * FROM souqak.sale_line($1,$2)", [id, option])).rows;
    assert.equal(found.length, 1);
    return found[0];
  };
  const move = async (option, units, step) =>
    (await row("SELECT souqak.move_option_stock($1,$2,$3) AS outcome", [option, units, step])).outcome;
  return { db, made, as, ask, change, options, newId, term, product, row, count, saleLine, move };
}

/** The complete form of a term, as the server sends it to the database. */
export function form(kind, name, extra = {}) {
  const [ar, en] = Array.isArray(name) ? name : [name, name];
  return {
    kind, status: "published", nameAr: ar, nameEn: en, descriptionAr: "", descriptionEn: "", parentId: null,
    slug: null, display: kind === "category" ? null : "dropdown", forOptions: kind === "attribute",
    pictureId: null, bannerId: null, website: null, ...(kind === "attribute" && { values: [] }), ...extra,
  };
}
export const value = (ar, en = ar, more = {}) => ({ nameAr: ar, nameEn: en, colour: null, ...more });
export const errors = answer => {
  assert.equal(answer.outcome, "invalid", JSON.stringify(answer));
  return answer.errors;
};
