import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuth } from "../lib/server/auth.ts";
import { createBasketPriceCheck } from "../lib/server/basket-price-check.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";

test("basket price checks project availability only for the bound basket and listing", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE sq_app; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member; CREATE ROLE sq_shopper; CREATE ROLE sq_accounts NOLOGIN;
    CREATE ROLE sq_worker; CREATE ROLE sq_payments;
    CREATE ROLE shopper_a IN ROLE sq_shopper; CREATE ROLE shopper_b IN ROLE sq_shopper;
    CREATE ROLE unmapped IN ROLE sq_shopper;
  `);
  const migrations = new URL("../db/migrations/", import.meta.url);
  for (const file of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(file, migrations), "utf8"));
  }

  let proof;
  const auth = createAuth(Date.now, (_recipient, _purpose, code) => { proof = code; });
  function signIn(label) {
    const email = label + "@example.invalid";
    const passphrase = "synthetic-" + label + "-fixture";
    assert.ok(auth.register(email, passphrase).ok && auth.confirm(proof).ok);
    const { session } = auth.signIn(email, passphrase);
    return { session, id: auth.resolve(session).accountId };
  }
  const a = signIn("basket-a");
  const b = signIn("basket-b");
  await db.query("INSERT INTO souqak.identities VALUES ($1,'shopper_a'),($2,'shopper_b')", [a.id, b.id]);
  await db.exec("INSERT INTO souqak.stores VALUES ('store-a',true),('store-b',true)");
  const add = (id, merchant, slug, price = 120) => db.query(`
    INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en,
      description_ar, description_en, category, brand, price_halalas, original_halalas,
      rating, store_label, cost_halalas)
    VALUES ($1,$2,$3,true,'a','b','c','d','cat','brand',$4,120,4,'store',7)`,
  [id, merchant, slug, price]);
  const slugs = ["above", "equal", "hidden", "inactive", "missing", "renamed", "replaced",
    "saved", "short", "unknown", "zero"];
  for (const slug of slugs) await add(slug, slug === "inactive" ? "store-b" : "store-a", slug);

  async function as(role, run) {
    await db.exec("SET SESSION AUTHORIZATION " + role);
    try {
      return await run();
    } finally {
      await db.exec("SET SESSION AUTHORIZATION postgres");
    }
  }
  let allowed = true;
  let overrideRole;
  let afterRead;
  let afterTransaction;
  let statements = 0;
  const permits = (id, permission) =>
    allowed && [a.id, b.id].includes(id) && permission === "shopper.basket.own";
  const roleFor = id => overrideRole ?? (id === a.id ? "shopper_a" : "shopper_b");
  const basket = createShopperBasket(auth, permits, (id, work) => as(roleFor(id), () =>
    db.transaction(tx => work(async (sql, params) => (await tx.query(sql, params)).rows))));
  const prices = createBasketPriceCheck(auth, permits, async (id, work) => {
    const result = await as(roleFor(id), () => db.transaction(async tx => {
      await tx.exec("SET TRANSACTION READ ONLY");
      return work(async (sql, params) => {
        statements++;
        const result = await tx.query(sql, params);
        afterRead?.();
        return result.rows;
      });
    }));
    afterTransaction?.();
    return result;
  });
  let revision = "0";
  for (const slug of slugs) {
    const change = slug === "saved" ? { type: "save", slug, saved: true }
      : { type: "quantity", slug, quantity: 2 };
    revision = await basket.write(a.session, revision, change);
  }
  await basket.write(b.session, "0", { type: "quantity", slug: "saved", quantity: 3 });
  await basket.write(b.session, "1", { type: "quantity", slug: "equal", quantity: 3 });
  await db.exec(`
    UPDATE souqak.products SET published = false WHERE id = 'hidden';
    UPDATE souqak.stores SET active = false WHERE id = 'store-b';
    DELETE FROM souqak.products WHERE id IN ('replaced', 'missing');
    UPDATE souqak.products SET slug = 'new-name' WHERE id = 'renamed';
    INSERT INTO inventory.stock VALUES
      ('above','store-a',9007199254740991,81),('equal','store-a',2,82),
      ('hidden','store-a',99,83),('inactive','store-b',99,84),('renamed','store-a',99,85),
      ('saved','store-a',0,86),('short','store-a',1,87),('zero','store-a',0,88);
  `);
  await add("other-product", "store-a", "replaced", 999999);
  await db.exec("INSERT INTO inventory.stock VALUES ('other-product','store-a',5,89)");

  const line = (slug, availability, status = "current") =>
    ({ slug, quantity: 2, availability, status, unitHalalas: 120, lineHalalas: 240 });
  const unmatched = (slug, status = "unavailable") =>
    ({ slug, quantity: 2, availability: null, status, unitHalalas: null, lineHalalas: null });
  const evidence = [{ slug: "equal", productId: "equal", merchantId: "store-a", priceHalalas: 100 }];
  const state = async () => (await db.query(`
    SELECT jsonb_build_array(
      (SELECT jsonb_agg(to_jsonb(b) ORDER BY account_id) FROM souqak.shopper_baskets b),
      (SELECT jsonb_agg(to_jsonb(i) ORDER BY account_id, slug) FROM souqak.shopper_items i),
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY product_id) FROM inventory.stock s),
      (SELECT count(*) FROM souqak.shopper_merges),
      (SELECT count(*) FROM inventory.entitlements)
    ) AS state`)).rows;
  const before = await state();
  await t.test("classifies counts and listing identity in one read without changing price semantics", async () => {
    assert.deepEqual(await prices.check(a.session, revision, evidence), {
      revision, totalHalalas: null, items: [
        line("above", "sufficient"), line("equal", "sufficient", "repriced"),
        unmatched("hidden"), unmatched("inactive"), unmatched("missing"), unmatched("renamed"),
        unmatched("replaced", "replaced"), line("short", "insufficient"), line("unknown", "unknown"),
        line("zero", "out-of-stock"),
      ],
    });
    assert.equal(statements, 1);
    assert.deepEqual(await prices.check(b.session, "2"), {
      revision: "2", totalHalalas: 720, items: [
        { ...line("equal", "insufficient"), quantity: 3, lineHalalas: 360 },
        { ...line("saved", "out-of-stock"), quantity: 3, lineHalalas: 360 },
      ],
    });
  });

  await t.test("projection exposes only exact selected lines and carries no raw stock fields", async () => {
    const projection = "SELECT * FROM souqak.shopper_basket_availability() ORDER BY slug";
    for (const role of ["sq_guest", "sq_member", "sq_publish"]) {
      await as(role, () => assert.rejects(db.query(projection), { code: "42501" }));
    }
    await assert.rejects(db.query(projection.replace("()", "('equal', 2)")), { code: "42883" });
    await as("unmapped", async () => assert.deepEqual((await db.query(projection)).rows, []));
    await as("shopper_a", async () => {
      assert.deepEqual((await db.query(projection)).rows, [
        { slug: "above", availability: "sufficient" }, { slug: "equal", availability: "sufficient" },
        { slug: "short", availability: "insufficient" }, { slug: "unknown", availability: "unknown" },
        { slug: "zero", availability: "out-of-stock" },
      ]);
      for (const sql of [
        "SELECT * FROM inventory.stock", "SELECT * FROM inventory.entitlements",
        "SELECT * FROM inventory.read_stock('x','store-a','1','equal')",
        "SELECT * FROM inventory.adjust_stock('x','store-a','1','equal','82','4'::jsonb)",
      ]) await assert.rejects(db.query(sql), { code: "42501" });
    });
    await db.exec("SET ROLE sq_shopper");
    try {
      assert.deepEqual((await db.query(projection)).rows, []);
    } finally {
      await db.exec("RESET ROLE");
    }
  });

  await t.test("stale or revoked access discards results and cannot read another principal's basket", async () => {
    await assert.rejects(prices.check(a.session, "0"), /^Error: Stale$/);
    const readCount = statements;
    await assert.rejects(prices.check("", revision), /^Error: Denied$/);
    assert.equal(statements, readCount);
    overrideRole = "shopper_b";
    await assert.rejects(prices.check(a.session, revision), /^Error: Denied$/);
    overrideRole = undefined;
    afterRead = () => { allowed = false; };
    await assert.rejects(prices.check(a.session, revision), /^Error: Denied$/);
    afterRead = undefined;
    allowed = true;
    afterTransaction = () => auth.signOut(a.session);
    await assert.rejects(prices.check(a.session, revision), /^Error: Denied$/);
    assert.deepEqual(await state(), before);
  });
});
