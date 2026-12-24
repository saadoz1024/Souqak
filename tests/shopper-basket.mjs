import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { createAuth } from "../lib/server/auth.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";

test("M1 offline shopper contract", async t => {
  const dir = await mkdtemp(join(tmpdir(), "basket-"));
  let db;
  t.after(async () => {
    await db?.close();
    await rm(dir, { recursive: true, force: true });
  });
  db = new PGlite(dir);
  let proof;
  const auth = createAuth(Date.now, (_, __, code) => { proof = code; });
  function customer() {
    const email = randomUUID() + "@example.invalid";
    const password = randomUUID();
    assert.ok(auth.register(email, password).ok && auth.confirm(proof).ok);
    return () => auth.signIn(email, password).session;
  }
  const login = customer();
  let a = login();
  const b = customer()();
  const aid = auth.resolve(a).accountId;
  const bid = auth.resolve(b).accountId;
  await db.exec(`
    CREATE ROLE sq_app; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_worker; CREATE ROLE sq_payments;
    CREATE ROLE sq_shopper; CREATE ROLE sq_accounts NOLOGIN; CREATE ROLE shopper_a IN ROLE sq_shopper;
    CREATE ROLE shopper_b IN ROLE sq_shopper;`);
  const migrations = new URL("../db/migrations/", import.meta.url);
  for (const file of (await readdir(migrations)).filter(f => f.endsWith(".sql")).sort())
    await db.exec(await readFile(new URL(file, migrations), "utf8"));
  await db.query("INSERT INTO souqak.identities VALUES ($1,'shopper_a'),($2,'shopper_b')", [aid, bid]);
  await db.exec(`
    INSERT INTO souqak.stores VALUES ('shop',true);
    INSERT INTO souqak.products SELECT slug,'shop',slug,true,'a','b','c','d','cat','brand',
      101,110,4,'store',7 FROM unnest(ARRAY['one','two']) slug;`);

  // Serial fixture only. PGlite requires explicit restoration of the bootstrap principal.
  let allowed = true, misroute = false, afterQuery;
  const basket = createShopperBasket(auth, (id, permission) =>
    allowed && [aid, bid].includes(id) && permission === "shopper.basket.own",
    async (id, work) => {
      const role = id === aid && !misroute ? "shopper_a" : "shopper_b";
      await db.exec("SET SESSION AUTHORIZATION " + role);
      try {
        return await db.transaction(tx => work(async (sql, params) => {
          const result = await tx.query(sql, params);
          afterQuery?.(sql);
          return result.rows;
        }));
      } finally {
        await db.exec("SET SESSION AUTHORIZATION postgres");
        assert.equal((await db.query("SELECT session_user")).rows[0].session_user, "postgres");
      }
    });
  const empty = { revision: "0", items: [] };
  const set = (quantity, slug = "one") => ({ type: "quantity", slug, quantity });
  const save = saved => ({ type: "save", slug: "one", saved });
  const merge = { type: "merge", id: randomUUID(), items: [
    { slug: "one", quantity: 99, saved: true, selection: await basket.select(a, "one") },
    { slug: "two", quantity: 1, saved: false, selection: await basket.select(a, "two") },
  ] };
  await t.test("identity, permission and input", async () => {
    assert.deepEqual(await basket.read(a), empty);
    await assert.rejects(basket.read(""), /Denied/);
    allowed = false;
    await assert.rejects(basket.write(a, "0", set(1)), /Denied/);
    allowed = true;
    misroute = true;
    await assert.rejects(basket.read(a), /Denied/);
    misroute = false;
    for (const change of [set(0), set(100), set(1.1), set("1"), save(1),
      { ...set(1), accountId: bid }, { ...set(1), priceHalalas: 1 },
      { ...merge, items: [merge.items[0], merge.items[0]] }])
      await assert.rejects(basket.write(a, "0", change), /Invalid/);
    assert.deepEqual(await basket.read(a), empty);
  });
  await t.test("isolation, stale revisions and conservative merge", async () => {
    assert.equal(await basket.write(a, "0", set(3)), "1");
    await assert.rejects(basket.write(a, "0", set(5)), /Stale/);
    assert.deepEqual(await basket.read(b), empty);
    assert.equal(await basket.write(a, "1", merge), "2");
    assert.deepEqual(await basket.read(a), { revision: "2", items: [
      { slug: "one", quantity: 3, saved: true, priceHalalas: 101 },
      { slug: "two", quantity: 1, saved: false, priceHalalas: 101 },
    ] });
    await assert.rejects(basket.write(b, "0", merge), /Consumed/);
    assert.deepEqual(await basket.read(b), empty);
    assert.equal(await basket.write(b, "0", set(99)), "1");
    assert.equal(await basket.write(a, "2", set(null)), "3");
    assert.deepEqual((await basket.read(a)).items[0],
      { slug: "one", quantity: null, saved: true, priceHalalas: 101 });
    assert.equal(await basket.write(a, "3", save(false)), "4");
  });
  await t.test("database restrictions", async () => {
    for (const role of ["sq_guest", "sq_member", "sq_publish", "shopper_b"]) {
      await db.exec("SET SESSION AUTHORIZATION " + role);
      try {
        const rows = "SELECT account_id FROM souqak.shopper_items";
        if (role === "shopper_b") {
          assert.deepEqual((await db.query(rows)).rows, [{ account_id: bid }]);
          await assert.rejects(db.query("INSERT INTO souqak.shopper_items VALUES ($1,'two',2,false)", [aid]), { code: "42501" });
          await assert.rejects(db.query("SELECT * FROM souqak.shopper_merges"), { code: "42501" });
        } else await assert.rejects(db.query(rows), { code: "42501" });
      } finally { await db.exec("SET SESSION AUTHORIZATION postgres"); }
    }
  });
  await t.test("disk reopen, replay after edits and live catalog", async () => {
    await db.close();
    db = new PGlite(dir);
    await assert.rejects(basket.write(a, "4", merge), /Consumed/);

    await db.exec("UPDATE souqak.products SET price_halalas=222");
    assert.deepEqual(await basket.read(a), { revision: "4", items: [
      { slug: "two", quantity: 1, saved: false, priceHalalas: 222 },
    ] });
    await db.exec("UPDATE souqak.products SET published=false");
    assert.equal((await basket.read(a)).items[0].priceHalalas, null);
    await assert.rejects(basket.write(a, "4", save(true)), /Unavailable/);
    await db.exec("UPDATE souqak.products SET published=true; UPDATE souqak.stores SET active=false");
    await assert.rejects(basket.write(a, "4", set(5)), /Unavailable/);
    assert.equal((await basket.read(a)).items[0].priceHalalas, null);
    assert.equal(await basket.write(a, "4", set(null, "two")), "5");
    await db.exec("UPDATE souqak.stores SET active=true");
  });
  await t.test("revocation during writes rolls back and releases merge ID", async () => {
    const pending = { ...merge, id: randomUUID() };
    await assert.rejects(basket.write(a, "5", { ...pending, items: [
      merge.items[0], { ...merge.items[1], slug: "missing" },
    ] }), /Unavailable/);
    assert.deepEqual(await basket.read(a), { revision: "5", items: [] });
    afterQuery = sql => { if (sql.includes("INSERT INTO souqak.shopper_items")) auth.signOut(a); };
    await assert.rejects(basket.write(a, "5", pending), /Denied/);
    afterQuery = undefined;
    await assert.rejects(basket.read(a), /Denied/);
    await assert.rejects(basket.write(a, "5", save(true)), /Denied/);
    a = login();
    assert.deepEqual(await basket.read(a), { revision: "5", items: [] });
    assert.equal(await basket.write(a, "5", pending), "6");
    afterQuery = sql => { if (sql.includes("LEFT JOIN")) allowed = false; };
    await assert.rejects(basket.read(a), /Denied/);
  });
});

test("M1 catalog identity regressions", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE sq_app; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_worker; CREATE ROLE sq_payments;
    CREATE ROLE sq_shopper; CREATE ROLE sq_accounts NOLOGIN; CREATE ROLE shopper_a IN ROLE sq_shopper;
    CREATE ROLE shopper_b IN ROLE sq_shopper;`);
  const migrations = new URL("../db/migrations/", import.meta.url);
  const files = (await readdir(migrations)).filter(file => file.endsWith(".sql")).sort();
  const basketIndex = files.indexOf("2026-12-14-shopper-basket.sql");
  assert.notEqual(basketIndex, -1, "Expected the basket migration to backfill the seeded catalog");
  for (const file of files.slice(0, basketIndex))
    await db.exec(await readFile(new URL(file, migrations), "utf8"));
  await db.exec(`
    INSERT INTO souqak.identities VALUES ('account-a','shopper_a'),('account-b','shopper_b');
    INSERT INTO souqak.stores VALUES ('original-shop',true),('new-shop',true);
  `);
  const add = (id, merchant, slug, price = 101) => db.query(`
    INSERT INTO souqak.products
    VALUES ($1,$2,$3,true,'a','b','c','d','cat','brand',$4,110,4,'store',7)`, [id, merchant, slug, price]);
  await add("backfilled-product", "original-shop", "backfilled");
  const reusedBeforeMigration = "c".repeat(64) + "-" + "d".repeat(64);
  const formerSelection = { productId: "former-product", merchantId: "original-shop" };
  const priorSelection = { productId: "backfilled-product", merchantId: "original-shop" };
  await add(formerSelection.productId, formerSelection.merchantId, reusedBeforeMigration);
  const staleDraft = { slug: reusedBeforeMigration, saved: true, quantity: 3 };
  await db.query("DELETE FROM souqak.products WHERE id = $1", [formerSelection.productId]);
  await add("preseed-replacement", "new-shop", reusedBeforeMigration, 789);
  for (const file of files.slice(basketIndex))
    await db.exec(await readFile(new URL(file, migrations), "utf8"));
  const accounts = new Map([["a", "account-a"], ["b", "account-b"]]);
  let afterCommit;
  const basket = createShopperBasket(
    { resolve: session => accounts.has(session) ? { accountId: accounts.get(session) } : null },
    () => true,
    async (id, work) => {
      await db.exec("SET SESSION AUTHORIZATION " + (id === "account-a" ? "shopper_a" : "shopper_b"));
      try {
        const result = await db.transaction(tx => work(async (sql, params) => (await tx.query(sql, params)).rows));
        afterCommit?.();
        return result;
      } finally {
        await db.exec("SET SESSION AUTHORIZATION postgres");
      }
    });
  const quantity = (slug, count) => ({ type: "quantity", slug, quantity: count });
  const snapshot = (slug, selection) => ({ type: "merge", id: randomUUID(), items: [
    { slug, saved: true, quantity: 3, ...(selection && { selection }) },
  ] });

  await t.test("a reused slug cannot acquire a former product's basket or guest snapshot", async () => {
    await add("original-product", "original-shop", "reused");
    const originalSelection = { productId: "original-product", merchantId: "original-shop" };
    const merged = snapshot("reused", originalSelection);
    const pending = snapshot("reused");
    assert.equal(await basket.write("a", "0", merged), "1");
    accounts.delete("a");
    await db.exec("DELETE FROM souqak.products WHERE id = 'original-product'");
    await add("replacement", "new-shop", "reused", 456);
    accounts.set("new-login", "account-a");
    await assert.rejects(basket.read("a"), /Denied/);
    assert.deepEqual(await basket.read("new-login"), {
      revision: "1", items: [{ slug: "reused", saved: true, quantity: 3, priceHalalas: null }],
    });
    await assert.rejects(basket.write("new-login", "1", merged), /Consumed/);
    await assert.rejects(basket.write("b", "0", pending), /Reselect/);
    await assert.rejects(basket.write("b", "0", {
      ...pending, items: [{ ...pending.items[0], selection: originalSelection }],
    }), /Unavailable/);
    assert.deepEqual(await basket.read("b"), { revision: "0", items: [] });
    await assert.rejects(basket.write("new-login", "1", quantity("reused", 7)), /Unavailable/);
  });

  await t.test("129-character catalog slugs work for both writes and merge", async () => {
    const slug = "a".repeat(64) + "-" + "b".repeat(64);
    await add("long-product", "original-shop", slug);
    assert.equal(await basket.write("new-login", "1", quantity(slug, 2)), "2");
    assert.equal(await basket.write("b", "0", snapshot(slug, await basket.select("b", slug))), "1");
    assert.deepEqual((await basket.read("b")).items, [
      { slug, quantity: 3, saved: true, priceHalalas: 101 },
    ]);
  });

  await t.test("a lost response after commit exposes no data and replay applies once", async () => {
    const slug = "commit-product";
    await add(slug, "original-shop", slug);
    const merge = snapshot(slug, await basket.select("new-login", slug));
    const revision = (await basket.read("new-login")).revision;
    afterCommit = () => accounts.delete("new-login");
    try {
      await assert.rejects(basket.write("new-login", revision, merge), /Denied/);
    } finally {
      afterCommit = undefined;
    }
    await assert.rejects(basket.read("new-login"), /Denied/);
    accounts.set("after-commit", "account-a");
    const committed = await basket.read("after-commit");
    assert.equal(committed.revision, String(Number(revision) + 1));
    assert.equal((await basket.read("b")).items.some(item => item.slug === slug), false);
    await assert.rejects(basket.write("after-commit", committed.revision, merge), /Consumed/);
    assert.deepEqual(await basket.read("after-commit"), committed);
  });

  await t.test("replacement requires reselection and keeps independent quantity and favorite", async () => {
    const slug = "reused";
    const selection = await basket.select("after-commit", slug);
    assert.deepEqual(selection, { productId: "replacement", merchantId: "new-shop" });
    await assert.rejects(basket.select("a", slug), /Denied/);
    let revision = (await basket.read("after-commit")).revision;
    const addReplacement = { ...quantity(slug, 2), selection };
    await assert.rejects(basket.write("after-commit", revision, addReplacement), /Conflict/);
    assert.equal((await basket.read("after-commit")).revision, revision);
    revision = await basket.write("after-commit", revision, quantity(slug, null));
    revision = await basket.write("after-commit", revision, { type: "save", slug, saved: false });
    revision = await basket.write("after-commit", revision, addReplacement);
    await assert.rejects(basket.write("after-commit", revision, quantity(slug, null)), /Conflict/);
    await assert.rejects(basket.write("after-commit", revision, {
      ...addReplacement, selection: { ...selection, merchantId: "original-shop" },
    }), /Unavailable/);
    assert.deepEqual((await basket.read("after-commit")).items.find(item => item.slug === slug),
      { slug, quantity: 2, saved: false, priceHalalas: 456 });
    const merge = snapshot(slug);
    const captured = { ...merge, items: [{ ...merge.items[0], selection }] };
    const bRevision = (await basket.read("b")).revision;
    await assert.rejects(basket.write("b", bRevision, merge), /Reselect/);
    const nextRevision = await basket.write("b", bRevision, captured);
    await assert.rejects(basket.write("b", nextRevision, captured), /Consumed/);

    await db.exec("UPDATE souqak.products SET published = false WHERE id = 'replacement'");
    await assert.rejects(basket.select("after-commit", slug), /Unavailable/);
    const account = await basket.read("after-commit", { includeSelection: true });
    const stored = account.items.find(item => item.slug === slug);
    assert.deepEqual(stored, { slug, quantity: 2, saved: false, priceHalalas: null, selection });
    await basket.write("after-commit", account.revision, { ...quantity(slug, null), selection: stored.selection });
  });

  await t.test("merchant and product identities cannot be reassigned or recycled", async () => {
    await assert.rejects(add("original-product", "original-shop", "another-slug"), { code: "23505" });
    await assert.rejects(db.exec("UPDATE souqak.products SET merchant_id = 'original-shop' WHERE id = 'replacement'"),
      { code: "23514" });
    await assert.rejects(db.exec("UPDATE souqak.products SET id = 'different-id' WHERE id = 'replacement'"),
      { code: "23514" });
    await db.exec("INSERT INTO souqak.stores VALUES ('retired-shop',true)");
    await assert.rejects(db.exec("UPDATE souqak.stores SET id = 'new-id' WHERE id = 'retired-shop'"),
      { code: "23514" });
    await db.exec("DELETE FROM souqak.stores WHERE id = 'retired-shop'");
    await assert.rejects(db.exec("INSERT INTO souqak.stores VALUES ('retired-shop',true)"), { code: "23505" });

    await add("rename-id", "original-shop", "before-rename");
    await db.exec("UPDATE souqak.products SET slug = 'after-rename' WHERE id = 'rename-id'");
    await add("another-product", "original-shop", "before-rename");
    const revision = (await basket.read("b")).revision;
    const renamed = { productId: "rename-id", merchantId: "original-shop" };
    await assert.rejects(basket.write("b", revision, snapshot("before-rename", renamed)), /Unavailable/);
    assert.equal(await basket.write("b", revision, snapshot("after-rename", renamed)), String(Number(revision) + 1));
    assert.deepEqual(await basket.select("b", "backfilled"),
      { productId: "backfilled-product", merchantId: "original-shop" });
    await assert.rejects(db.exec("UPDATE souqak.products SET id = 'new-id' WHERE id = 'backfilled-product'"),
      { code: "23514" });
  });

  await t.test("guest import requires reselection when a 129-character slug was reused before migration", async () => {
    const before = await basket.read("b", { includeSelection: true });
    const priorItem = { slug: "backfilled", saved: true, quantity: 1, selection: priorSelection };
    const pending = { type: "merge", id: randomUUID(), items: [priorItem, staleDraft] };
    const outcome = await basket.write("b", before.revision, pending).then(
      () => "imported", error => error.message,
    );
    assert.deepEqual({ outcome, basket: await basket.read("b", { includeSelection: true }) },
      { outcome: "Reselect", basket: before });

    const selection = await basket.select("b", reusedBeforeMigration);
    assert.deepEqual(selection, { productId: "preseed-replacement", merchantId: "new-shop" });
    const confirmed = selection => ({ ...pending, items: [priorItem, { ...staleDraft, selection }] });
    for (const mismatch of [formerSelection,
      { ...selection, merchantId: formerSelection.merchantId },
      { ...selection, productId: formerSelection.productId }]) {
      await assert.rejects(basket.write("b", before.revision, confirmed(mismatch)), /Unavailable/);
      assert.deepEqual(await basket.read("b", { includeSelection: true }), before);
    }

    const revision = await basket.write("b", before.revision, confirmed(selection));
    assert.equal(revision, String(Number(before.revision) + 1));
    const imported = await basket.read("b", { includeSelection: true });
    assert.deepEqual(imported.items.find(item => item.slug === priorItem.slug),
      { ...priorItem, priceHalalas: 101 });
    assert.deepEqual(imported.items.find(item => item.slug === staleDraft.slug),
      { ...staleDraft, selection, priceHalalas: 789 });
    await assert.rejects(basket.write("b", revision, confirmed(selection)), /Consumed/);
    assert.deepEqual(await basket.read("b", { includeSelection: true }), imported);
  });
});
