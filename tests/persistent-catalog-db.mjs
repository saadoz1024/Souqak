import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { readPublicSnapshot } from "../lib/persistent-catalog.ts";

const sqlFile = async path =>
  (await readFile(new URL(path, import.meta.url), "utf8")).replaceAll("\r\n", "\n");
const seed = `
  INSERT INTO souqak.stores VALUES ('open', true), ('closed', false);
  INSERT INTO souqak.products
    (id, merchant_id, slug, published, name_ar, name_en, description_ar,
     description_en, category, brand, price_halalas, original_halalas,
     rating, store_label, cost_halalas)
  SELECT slug, merchant, slug, published, 'كوب', 'Cup', 'أزرق', 'Blue',
         'home', 'Sample', 123456, 130000, 4.5, 'Sample store', 500
  FROM (VALUES ('cup','open',true), ('draft','open',false),
               ('inactive','closed',true)) AS fixture(slug,merchant,published);
`;

async function guestRead(db, count) {
  await db.exec("RESET ROLE; SET SESSION AUTHORIZATION e6_guest");
  await db.query("SELECT test.check_actor('e6_guest')");
  for (const sql of [
    "SELECT slug FROM souqak.products",
    "SELECT active FROM souqak.stores",
    "UPDATE souqak.products SET published = true WHERE false",
    "UPDATE souqak.stores SET active = true WHERE false",
  ]) await assert.rejects(db.query(sql), { code: "42501" });

  const raw = await db.query("SELECT slug FROM souqak.public_catalog");
  assert.deepEqual(raw.rows, count ? [{ slug: "cup" }] : []);
  const view = await readPublicSnapshot(sql => db.query(sql));
  const all = view.query(new URLSearchParams());
  assert.equal(all.count, count);
  assert.deepEqual(all.items.map(p => p.slug), count ? ["cup"] : []);
  for (const filter of ["q=كوب", "q=Cup", "product=cup", "min=1,234.56&max=1,234.56"])
    assert.deepEqual(view.query(new URLSearchParams(filter)), all);
  for (const slug of ["draft", "inactive"])
    assert.deepEqual(view.query(new URLSearchParams({ product: slug })), { items: [], count: 0 });
  console.log("e6_guest: RLS active, 2 reads and 2 writes denied, visible", count, view.revision);
  return { all, revision: view.revision };
}

test("guest catalog survives disk reopen and respects store deactivation", async t => {
  const migration = await sqlFile("../db/migrations/2026-12-12-merchant-boundaries.sql");
  const hash = createHash("sha256").update(migration).digest("hex");
  assert.equal(hash, "58a38fd288deddf222e0de2f596a0124ee7b6531efe117827a6f347a95fdef42");
  const dir = await mkdtemp(join(tmpdir(), "catalog-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  console.log(dir, hash);
  // PGlite initializes a new cluster in template1. Reconnect to postgres
  // before bootstrap so the supplied owner grant applies unchanged.
  const init = new PGlite(dir);
  await init.waitReady;
  await init.close();
  const first = new PGlite(dir, { database: "postgres" });
  let before;
  try {
    assert.equal((await first.query("SELECT current_database() AS db")).rows[0].db, "postgres");
    console.log((await first.query("SELECT version()")).rows[0].version);
    await first.exec(await sqlFile("./e6/bootstrap.sql"));
    await first.query(`
      SELECT test.ok(current_user = 'e6_owner' AND NOT (rolsuper OR rolbypassrls), 'owner')
      FROM pg_roles WHERE rolname = current_user
    `);
    await first.exec(migration);
    await first.exec(seed);
    before = await guestRead(first, 1);
    assert.deepEqual(before.all.items[0], {
      slug: "cup", name: { ar: "كوب", en: "Cup" },
      description: { ar: "أزرق", en: "Blue" }, category: "home",
      brand: "Sample", priceHalalas: 123456, originalHalalas: 130000,
      rating: 4.5, image: "/design/cup.webp", store: "Sample store",
    });
  } finally {
    await first.close();
  }

  const reopened = new PGlite(dir, { database: "postgres" });
  try {
    assert.deepEqual(await guestRead(reopened, 1), before);
    await reopened.exec("SET SESSION AUTHORIZATION e6_owner");
    const changed = await reopened.query(`
      UPDATE souqak.stores SET active = false WHERE id = 'open' RETURNING id
    `);
    assert.deepEqual(changed.rows, [{ id: "open" }]);
    assert.notEqual((await guestRead(reopened, 0)).revision, before.revision);
  } finally {
    await reopened.close();
  }
});
