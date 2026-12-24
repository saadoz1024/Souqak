import assert from "node:assert/strict";
import { test } from "node:test";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createAuth } from "../lib/server/auth.ts";
import { createActorResolver } from "../lib/server/actor.ts";
import { createInventory } from "../lib/server/inventory.ts";
import { createTeamRepository } from "../lib/server/team-repository.ts";

test("inventory migration, actor binding and stored product boundaries", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE sq_app; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member; CREATE ROLE sq_shopper; CREATE ROLE sq_accounts NOLOGIN;
    CREATE ROLE sq_worker; CREATE ROLE sq_payments;
    CREATE ROLE inventory_a IN ROLE sq_member; CREATE ROLE inventory_b IN ROLE sq_member;
  `);
  const migrations = new URL("../db/migrations/", import.meta.url);
  for (const file of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort())
    await db.exec(await readFile(new URL(file, migrations), "utf8"));

  let proof;
  const auth = createAuth(Date.now, (_recipient, _purpose, code) => { proof = code; });
  const login = (label) => {
    const email = label + "@example.invalid";
    const syntheticProof = "fixture-" + label + "-long-enough-1";
    assert.ok(auth.register(email, syntheticProof).ok && auth.confirm(proof).ok);
    const { session } = auth.signIn(email, syntheticProof);
    return { session, userId: auth.resolve(session).accountId };
  };
  const a = login("inventory-a");
  const b = login("inventory-b");
  const merchantId = "shop-a";
  const readGrant = "vendor.catalog.read";
  const publishGrant = "vendor.catalog.publish";
  const repositories = new Map();
  await db.exec("INSERT INTO souqak.stores VALUES ('shop-a',true),('shop-b',true)");
  for (const [actor, ownShop, role] of [[a, merchantId, "inventory_a"], [b, "shop-b", "inventory_b"]]) {
    await db.query("INSERT INTO souqak.identities VALUES ($1,$2)", [actor.userId, role]);
    await db.query("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [
      actor.userId, ownShop, [readGrant, publishGrant],
    ]);
    const pool = { connect: async () => ({
      async query(sql, params) {
        const result = await db.query(sql, params);
        return { rows: result.rows, rowCount: result.affectedRows };
      },
      release() {},
    }) };
    const repo = createTeamRepository(pool, auth, ownShop, Date.now, () => false);
    const seed = userId => ({
      userId, merchantId: ownShop, permissions: [readGrant, publishGrant], manage: true, owner: true,
    });
    assert.equal(await repo.initialize(ownShop === merchantId
      ? [seed(actor.userId), seed(b.userId)] : [seed(actor.userId)]), true);
    repositories.set(ownShop, repo);
  }
  const readTeam = id => repositories.get(id).read();
  let team = (await readTeam(merchantId)).memberships;
  const version = team[0].membershipVersion;
  const actor = createActorResolver(auth, () => ({ memberships: team, products: [], orders: [], requests: [], files: [] }));
  const selection = actor.select(a.session, merchantId);
  assert.ok(selection);
  const add = (id, shop, slug, published = true) => db.query(`
    INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en,
      description_ar, description_en, category, brand, price_halalas, original_halalas,
      rating, store_label, cost_halalas)
    VALUES ($1,$2,$3,$4,'a','b','c','d','cat','brand',101,110,4,'store',7)`, [id, shop, slug, published]);
  await add("first-product", merchantId, "reused");
  await add("foreign-product", "shop-b", "foreign");
  await add("draft-product", merchantId, "draft", false);
  let misroute = false;
  let afterQuery;
  const inventory = createInventory(actor, async accountId => {
    assert.equal(accountId, a.userId);
    await db.exec(misroute ? "SET SESSION AUTHORIZATION inventory_b" : "SET SESSION AUTHORIZATION inventory_a");
    return {
      async query(sql, params) {
        const result = await db.query(sql, params);
        afterQuery?.(sql);
        return result;
      },
      async release() {
        try {
          assert.equal((await db.query("SELECT current_setting('souqak.merchant_id',true) AS scope")).rows[0].scope || "", "");
        } finally {
          await db.exec("SET SESSION AUTHORIZATION postgres");
        }
      },
    };
  }, readTeam);
  const read = (id = "first-product") => inventory.read(a.session, selection, id);
  const adjust = (revision, quantity, id = "first-product") =>
    inventory.adjust(a.session, selection, id, revision, quantity);
  const grants = async (...capabilities) => {
    await db.exec("DELETE FROM inventory.entitlements");
    for (const capability of capabilities) await db.query(
      "INSERT INTO inventory.entitlements VALUES ($1,$2,$3,$4)", [a.userId, merchantId, version, capability]);
  };

  await t.test("catalog grants never confer inventory access", async () => {
    for (const permissions of [[readGrant], [publishGrant], [readGrant, publishGrant]]) {
      await db.query("UPDATE souqak.memberships SET permissions=$1 WHERE user_id=$2", [permissions, a.userId]);
      await assert.rejects(read(), /^Error: Denied$/);
      await assert.rejects(adjust("0", 1), /^Error: Denied$/);
    }
    await grants("inventory.read");
    assert.deepEqual(await read(), { onHand: null, revision: "0" });
    await assert.rejects(adjust("0", 0), /^Error: Denied$/);
  });

  await t.test("first write, zero, stale retries and the safe integer limit", async () => {
    await db.exec("UPDATE souqak.memberships SET permissions='{}' WHERE merchant_id='shop-a'");
    await grants("inventory.read", "inventory.adjust");
    assert.equal(await adjust("0", 0), "1");
    await assert.rejects(adjust("0", 9), /^Error: Stale$/);
    assert.deepEqual(await read(), { onHand: 0, revision: "1" });
    assert.equal(await adjust("1", Number.MAX_SAFE_INTEGER), "2");
    await assert.rejects(adjust("1", 0), /^Error: Stale$/);
    assert.deepEqual(await read(), { onHand: Number.MAX_SAFE_INTEGER, revision: "2" });
  });

  await t.test("merchant, current membership and product visibility stay enforced", async () => {
    misroute = true;
    try {
      await assert.rejects(read(), /^Error: Denied$/);
      await assert.rejects(adjust("2", 5), /^Error: Denied$/);
    } finally { misroute = false; }
    for (const id of ["foreign-product", "draft-product", "missing-product"]) {
      await assert.rejects(read(id), /^Error: Unavailable$/);
      await assert.rejects(adjust("0", 5, id), /^Error: Unavailable$/);
    }
    await db.exec("UPDATE souqak.stores SET active=false WHERE id='shop-a'");
    await assert.rejects(read(), /^Error: Denied$/);
    await assert.rejects(adjust("2", 5), /^Error: Denied$/);
    await db.exec("UPDATE souqak.stores SET active=true WHERE id='shop-a'");
    await db.exec("UPDATE souqak.memberships SET active=false WHERE merchant_id='shop-a'");
    await assert.rejects(read(), /^Error: Denied$/);
    await assert.rejects(adjust("2", 5), /^Error: Denied$/);
    await db.exec("UPDATE souqak.memberships SET active=true WHERE merchant_id='shop-a'");
    await grants("inventory.read");
    await assert.rejects(adjust("2", 5), /^Error: Denied$/);
    assert.deepEqual(await read(), { onHand: Number.MAX_SAFE_INTEGER, revision: "2" });
    await grants();
    await assert.rejects(read(), /^Error: Denied$/);
    await grants("inventory.read", "inventory.adjust");
  });

  await t.test("SQL entry points check scope and reject coercion without exposing private tables", async () => {
    await db.exec("SET SESSION AUTHORIZATION inventory_a");
    try {
      const args = [a.userId, merchantId, version, "first-product"];
      await assert.rejects(db.query("SELECT * FROM inventory.stock"), { code: "42501" });
      await assert.rejects(db.query("SELECT * FROM inventory.entitlements"), { code: "42501" });
      await assert.rejects(db.query("UPDATE inventory.stock SET on_hand=0"), { code: "42501" });
      const readSql = "SELECT * FROM inventory.read_stock($1,$2,$3,$4)";
      assert.deepEqual((await db.query(readSql, args)).rows, []);
      for (const scope of ["shop-a", "shop-b"]) {
        await db.transaction(async tx => {
          await tx.query("SELECT set_config('souqak.merchant_id',$1,true)", [scope]);
          assert.equal((await tx.query(readSql, args)).rows.length, scope === merchantId ? 1 : 0);
        });
      }
      const adjustSql = "SELECT * FROM inventory.adjust_stock($1,$2,$3,$4,$5,$6::jsonb)";
      for (const raw of ['"5"', "null", "true", "-1", "1.5", "9007199254740992"]) {
        await assert.rejects(db.transaction(async tx => {
          await tx.query("SELECT set_config('souqak.merchant_id',$1,true)", [merchantId]);
          await tx.query(adjustSql, [...args, "2", raw]);
        }), { code: "22023" });
      }
    } finally { await db.exec("SET SESSION AUTHORIZATION postgres"); }
  });

  await t.test("reselection during adjustment rolls back the count", async () => {
    afterQuery = sql => {
      if (sql.includes("inventory.adjust_stock")) assert.ok(actor.select(a.session, merchantId));
    };
    try {
      await assert.rejects(adjust("2", 10), /^Error: Denied$/);
    } finally { afterQuery = undefined; }
    const fresh = actor.select(a.session, merchantId);
    assert.deepEqual(await inventory.read(a.session, fresh, "first-product"),
      { onHand: Number.MAX_SAFE_INTEGER, revision: "2" });
    await db.exec("UPDATE souqak.products SET slug='renamed' WHERE id='first-product'");
    await add("replacement", merchantId, "reused");
    assert.deepEqual(await inventory.read(a.session, fresh, "first-product"),
      { onHand: Number.MAX_SAFE_INTEGER, revision: "2" });
    assert.deepEqual(await inventory.read(a.session, fresh, "replacement"), { onHand: null, revision: "0" });
    await db.exec("DELETE FROM souqak.products WHERE id='first-product'");
    await assert.rejects(inventory.read(a.session, fresh, "first-product"), /^Error: Unavailable$/);
    // Stale resolver data must lose to an actual durable version change.
    const repo = repositories.get(merchantId);
    const { revision } = await repo.read();
    // Who gives a right holds it in this store. The rights here were emptied above.
    await db.query("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [b.userId, merchantId, [readGrant]]);
    assert.equal(await repo.change(revision, b.session, a.userId,
      { permissions: [readGrant], manage: true, owner: true }), true);
    await assert.rejects(inventory.read(a.session, fresh, "replacement"), /^Error: Denied$/);
    await db.exec("SET SESSION AUTHORIZATION inventory_a");
    try {
      await db.transaction(async tx => {
        await tx.query("SELECT set_config('souqak.merchant_id',$1,true)", [merchantId]);
        const args = [a.userId, merchantId, version, "replacement"];
        assert.deepEqual((await tx.query("SELECT * FROM inventory.read_stock($1,$2,$3,$4)", args)).rows, []);
        const write = await tx.query("SELECT * FROM inventory.adjust_stock($1,$2,$3,$4,'0','1'::jsonb)", args);
        assert.deepEqual(write.rows, [{ outcome: "denied", revision: null }]);
      });
    } finally { await db.exec("SET SESSION AUTHORIZATION postgres"); }
    team = (await repo.read()).memberships;
    await assert.rejects(inventory.read(a.session, actor.select(a.session, merchantId), "replacement"), /^Error: Denied$/);
  });
});
