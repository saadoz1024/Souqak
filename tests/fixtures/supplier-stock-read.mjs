// Who may read a supplier's stock because they may change it: the cases for tests/supplier-stock-read.mjs (embedded) and
// tests/supplier-stock-read-native.mjs. Everything is asked of the database itself, past the server's own checks. Synthetic data only.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { createTeamRepository } from "../../lib/server/team-repository.ts";

const folder = new URL("../../db/migrations/", import.meta.url), migration = "2026-12-29-writers-read-supplier-stock.sql";
const files = (await readdir(folder)).filter(name => name.endsWith(".sql")).sort();
/** The database starts as it was before this right, so that somebody can hold supplier.stock.write already. */
export const through = files[files.indexOf(migration) - 1];

const one = "stock-read-one", two = "stock-read-two", shop = "stock-read-shop", odd = "stock-read-odd", counts = { "stock-read-count-s": "supplier", "stock-read-count-v": "vendor" };
const both = ["supplier.catalog.read", "supplier.stock.write"], looks = both.slice(0, 1), writes = both.slice(1);
// What a person gets: the stock page and its threshold, the number in the product list, the filter there, the right itself and the number behind it.
const reads = { page: 5, threshold: "ok", column: 5, filter: "ok", right: true, number: "5" };
const blind = { page: "denied", threshold: "denied", column: null, filter: "denied", right: false, number: null };
const nothing = { ...blind, column: "denied" };

/** `exec` runs a whole file, `admin` one statement as the administrator, `db` is the app's own database. */
export async function checkSupplierStockRead(t, { exec, admin, db }) {
  const ask = async (who, store, sql, values = []) => (await db.query({ personId: who, businessId: store }, `SELECT ${sql} AS answer`, values)).rows[0].answer;
  const rows = () => admin("SELECT * FROM inventory.entitlements ORDER BY user_id, merchant_id, capability");
  const versionOf = async (who, store) => (await admin(`SELECT member->1->>'membershipVersion' AS version FROM team_private.state t,
    jsonb_array_elements(t.payload->'members') AS members(member) WHERE t.merchant_id=$1 AND member->>0=$2`, [store, who]))[0]?.version ?? "none";
  /** Everything one person sees of one store. None of these people may adjust, so that is checked every time. */
  async function sees(who, store = one, version) {
    version ??= await versionOf(who, store);
    const scope = [who, store, version], item = store + "-item";
    const page = await ask(who, store, "souqak.list_supplier_stock(NULL,NULL,1,20)"), list = stock => ask(who, store, "souqak.list_products(NULL,NULL,NULL,$1,1,20)", [stock]);
    const products = await list(null), filtered = await list("in");
    assert.equal(await ask(who, store, "inventory.authorized($1,$2,$3,'inventory.adjust')", scope), false, "nobody may adjust");
    assert.equal(await ask(who, store, "(SELECT outcome FROM inventory.adjust_stock($1,$2,$3,$4,'1','9'))", [...scope, item]), "denied");
    if (products.outcome === "ok") assert.equal(products.counts.outOfStock, filtered.outcome === "ok" ? 0 : null);
    return { page: page.outcome === "ok" ? page.items[0].stock : page.outcome, threshold: (await ask(who, store, "souqak.read_stock_threshold()")).outcome,
      column: products.outcome === "ok" ? products.items[0].stock : products.outcome, filter: filtered.outcome,
      right: await ask(who, store, "inventory.authorized($1,$2,$3,'inventory.read')", scope),
      number: await ask(who, store, "(SELECT on_hand FROM inventory.read_stock($1,$2,$3,$4))", [...scope, item]) };
  }

  const person = async () => { const id = randomUUID(); await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [id]); return id; };
  const join = (who, store, permissions) => admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [who, store, permissions]);
  const allow = (who, store, permissions) => admin("UPDATE souqak.memberships SET permissions=$3 WHERE user_id=$1 AND merchant_id=$2", [who, store, permissions]);
  const entitle = (who, store, version) => admin("INSERT INTO inventory.entitlements VALUES ($1,$2,$3,'inventory.read')", [who, store, version]);
  const record = (store, members) => admin("INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [store, JSON.stringify({ members, pending: [], events: [] })]);

  for (const [store, kind] of [[one, "supplier"], [two, "supplier"], [shop, "vendor"], [odd, "supplier"], ...Object.entries(counts)]) {
    await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,$2,'Test store')", [store, kind]);
    await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar, description_en, category, brand,
      price_halalas, original_halalas, rating, store_label, cost_halalas) VALUES ($1,$2,$1,true,'بضاعة','Item','وصف','Text','home','brand',1000,1000,0,'store',100)`, [store + "-item", store]);
    await admin("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,$2,5,1)", [store + "-item", store]);
  }
  const [owner, holder, stale, trader] = [await person(), await person(), await person(), await person()];
  for (const who of [owner, holder, stale]) await join(who, one, both);
  // The team as the app keeps it. Each statement stands alone here, which is enough for one person at a time.
  const sessions = { resolve: who => ({ accountId: who, expiresAt: 1e13 }) };
  const team = createTeamRepository({ connect: async () => ({ release() {}, async query(sql, values) {
    if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)) return { rows: [], rowCount: null };
    const found = await admin(/^(INSERT|UPDATE)/.test(sql) ? sql + " RETURNING merchant_id" : sql, values);
    return { rows: found, rowCount: found.length };
  } }) }, sessions, one, () => 1, () => true);
  const place = (permissions, more = {}) => ({ manage: false, owner: false, permissions, ...more });
  assert.equal(await team.initialize([{ userId: owner, merchantId: one, ...place([...both, "vendor.team.invite"], { manage: true, owner: true }) },
    ...[holder, stale].map(userId => ({ userId, merchantId: one, ...place(both) }))]), true);
  const change = async (who, permissions) => assert.equal(await team.change((await team.read()).revision, owner, who, place(permissions)), true);
  const invite = async (who, permissions) => assert.equal(await team.acceptInvitation(who, await team.issueInvitation(owner, who, place(permissions))), true);
  const remove = async who => assert.equal(await team.remove((await team.read()).revision, owner, who), true);
  await entitle(stale, one, "earlier");

  // Two people who read and adjust by their rows, one in each kind of store.
  const counter = await person();
  for (const [store, kind] of Object.entries(counts)) {
    await join(counter, store, [kind + ".catalog.read"]);
    await record(store, [[counter, { membershipVersion: "v1" }]]);
    for (const right of ["read", "adjust"]) await admin("INSERT INTO inventory.entitlements VALUES ($1,$2,'v1',$3)", [counter, store, "inventory." + right]);
  }
  /** Enters a number by the row, and answers what is stored then. */
  const adjusts = async (store, version, seen, onHand) => [await ask(counter, store, "(SELECT outcome FROM inventory.adjust_stock($1,$2,$3,$4,$5,$6))",
    [counter, store, version, store + "-item", seen, String(onHand)]), (await admin("SELECT on_hand::int AS n FROM inventory.stock WHERE merchant_id=$1", [store]))[0].n];

  const gates = ["inventory.authorized(text,text,text,text)", "souqak.reads_supplier_stock(text)", "souqak.list_products(text,text,text,text,integer,integer)"];
  const settings = () => admin(`SELECT p.oid::regprocedure::text AS gate, proowner::regrole::text AS owner, prosecdef, provolatile, proisstrict, proleakproof, proparallel,
    proconfig::text, prorettype::regtype::text AS answer, (SELECT lanname FROM pg_language l WHERE l.oid=prolang) AS language, proacl::text
    FROM pg_proc p WHERE p.oid = ANY ($1::text[]::regprocedure[]) ORDER BY 1`, [gates]);

  await t.test("whoever may change stock today reads it after the migration, without a new row", async () => {
    const [kept, before] = [await rows(), await settings()];
    for (const who of [owner, holder, stale]) assert.deepEqual(await sees(who), blind, "the fault, before the migration");
    for (const store of Object.keys(counts)) assert.deepEqual(await adjusts(store, "v1", "1", 6), ["ok", 6], store);
    for (const file of files.slice(files.indexOf(migration)))
      await exec(`SET ROLE sq_owner;\n${await readFile(new URL(file, folder), "utf8")}\nRESET ROLE;`);
    for (const who of [owner, holder, stale]) assert.deepEqual(await sees(who), reads);
    assert.deepEqual(await rows(), kept);
    assert.equal(before.length, 3);
    assert.deepEqual(await settings(), before, "owner, grants and settings of the replaced functions");
  });

  await t.test("who adjusts by a row still does, in both kinds of store", async () => {
    for (const store of Object.keys(counts)) {
      assert.deepEqual(await adjusts(store, "v0", "2", 9), ["denied", 6], store);
      assert.deepEqual(await adjusts(store, "v1", "2", 7), ["ok", 7], store);
      assert.equal(await ask(counter, store, "inventory.authorized($1,$2,'v1','inventory.read')", [counter, store]), true);
    }
  });

  await t.test("the right given and taken away in the team record", async () => {
    const who = await person(), kept = await rows();
    await invite(who, looks);
    assert.deepEqual(await sees(who), blind, "reading the products is not enough");
    const first = await versionOf(who, one);
    await change(who, both);
    assert.deepEqual(await sees(who), reads);
    const second = await versionOf(who, one);
    assert.notEqual(second, first);
    assert.equal((await sees(who, one, first)).right, false, "an older version of the membership");
    await change(who, looks);
    assert.deepEqual(await sees(who), blind);
    assert.equal((await sees(who, one, second)).right, false);
    assert.deepEqual(await rows(), kept, "the right leaves no row");
  });

  await t.test("a member who is removed and comes back", async () => {
    const who = await person();
    await invite(who, both);
    assert.deepEqual(await sees(who), reads);
    const first = await versionOf(who, one);
    await remove(who);
    assert.deepEqual(await sees(who, one, first), nothing);
    await invite(who, both);
    assert.deepEqual(await sees(who), reads);
    const old = await sees(who, one, first);
    assert.deepEqual([old.right, old.number], [false, null], "the version from before");
  });

  await t.test("the right to change stock opens no products", async () => {
    const who = await person();
    await invite(who, writes);
    assert.deepEqual(await sees(who), { ...nothing, right: true, number: "5" });
  });

  await t.test("only for the person who asks, in the store they chose", async () => {
    const version = await versionOf(holder, one), other = await person();
    await join(holder, two, looks);
    await join(other, two, both);
    await record(two, [[holder, { membershipVersion: version }], [other, { membershipVersion: "v1" }]]);
    assert.deepEqual(await sees(holder, two), blind, "the right is held in the other store");
    assert.deepEqual(await sees(other, two), reads);
    assert.deepEqual(await sees(other, one), nothing, "no member there");
    const right = (who, chosen, ...named) => ask(who, chosen, "inventory.authorized($1,$2,$3,'inventory.read')", named);
    assert.equal(await right(holder, one, holder, one, version), true);
    assert.equal(await right(holder, two, holder, one, version), false, "another store is chosen");
    for (const who of [other, owner]) assert.equal(await right(who, one, holder, one, version), false, "somebody else's name, also from a member with the same right");
  });

  await t.test("in a vendor's store the supplier's right gives nothing, and a vendor reads by the row as before", async () => {
    await join(trader, shop, ["vendor.catalog.read", "vendor.stock.write", ...both]);
    await record(shop, [[trader, { membershipVersion: "v1" }]]);
    assert.deepEqual(await sees(trader, shop), blind);
    await entitle(trader, shop, "v0");
    assert.deepEqual(await sees(trader, shop), blind, "a row of an older version");
    await admin("UPDATE inventory.entitlements SET membership_version='v1' WHERE user_id=$1", [trader]);
    assert.deepEqual(await sees(trader, shop), { ...reads, page: "denied", threshold: "denied" }, "the supplier's page stays closed");
  });

  await t.test("an inactive membership and an inactive store", async () => {
    const active = (table, where, value) => admin(`UPDATE souqak.${table} SET active=$1 WHERE ${where}`, [value]);
    for (const [table, where, expected] of [["memberships", `user_id='${holder}' AND merchant_id='${one}'`, nothing], ["stores", `id='${one}'`, blind]]) {
      await active(table, where, false);
      assert.deepEqual(await sees(holder), expected, table);
      await active(table, where, true);
      assert.deepEqual(await sees(holder), reads, table);
    }
  });

  await t.test("a right to read that was given by itself stays when the right to change stock goes", async () => {
    const who = await person();
    await invite(who, both);
    await entitle(who, one, await versionOf(who, one));
    const own = async () => (await rows()).filter(({ user_id }) => user_id === who), given = await own();
    assert.deepEqual(await sees(who), reads);
    await allow(who, one, looks);
    assert.deepEqual(await sees(who), reads);
    // Every change in the team record makes a new version. The row stays, and counts for its own version only, as before.
    await allow(who, one, both);
    await change(who, looks);
    assert.deepEqual([await own(), await sees(who)], [given, blind]);
    await admin("UPDATE inventory.entitlements SET membership_version=$2 WHERE user_id=$1", [who, await versionOf(who, one)]);
    assert.deepEqual(await sees(who), reads);
  });

  await t.test("a team record that says nothing clear is a refusal and no error", async () => {
    const who = await person();
    await join(who, odd, both);
    const at = membershipVersion => [who, { membershipVersion }], someone = [randomUUID(), { membershipVersion: "v1" }];
    for (const [what, members] of [["no record", null], ["not in it", [someone]], ["no version", [someone, [who, {}]]], ["version null", [at(null)]], ["version empty", [at("")]], ["nothing beside the name", [[who]]],
      ["named twice", [at("v1"), at("v1")]], ["two versions", [at("v1"), at("v2")]], ["one of two without a version", [at("v1"), [who, {}]]]]) {
      if (members) await record(odd, members);
      for (const version of ["v1", "v2", "", null]) assert.equal(await ask(who, odd, "inventory.authorized($1,$2,$3,'inventory.read')", [who, odd, version]), false, what);
      assert.deepEqual(await sees(who, odd), blind, what);
      await admin("DELETE FROM team_private.state WHERE merchant_id=$1", [odd]);
    }
    await record(odd, [someone, at("v1")]);
    assert.deepEqual(await sees(who, odd), reads);
  });

  await t.test("the new function is closed to the app", async () => {
    await assert.rejects(ask(holder, one, "inventory.reads_stock($1)", [one]), { code: "42501" });
  });
}
