// A size or colour that nobody counted is not a counted zero, also for rows older than the mark.
// Run with: node --test tests/supplier-stock-counted.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { listSupplierStock, saveThreshold } from "../lib/server/supplier-stock.ts";
import { readInventory } from "../lib/supplier-inventory.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";
import { form, value } from "./fixtures/product-options.mjs";
import { addSuppliers } from "./fixtures/supplier-people.mjs";

const store = "sup-one", version = "counted-v1";

test("a counted zero and an uncounted size", async t => {
  const { admin, db, pglite } = await embeddedApp(t, "2026-12-29-find-supplier-orders.sql");
  const { member } = await addSuppliers({ as: (_identity, sql, values) => admin(sql, values), database: db });
  async function person(name, permissions) {
    const actor = member(name, store);
    await admin("UPDATE souqak.memberships SET permissions=$3 WHERE user_id=$1 AND merchant_id=$2", [actor.accountId, store, permissions]);
    return { ...actor, memberships: [{ ...actor.memberships[0], permissions }] };
  }
  const writes = ["vendor.taxonomy.write", "vendor.taxonomy.publish", "supplier.catalog.read", "supplier.catalog.write", "supplier.catalog.publish"];
  const keeper = await person("keeper", [...writes, "supplier.stock.write"]), noStock = await person("supplierWriter", writes);
  await admin("INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [store,
    JSON.stringify({ members: [[keeper.accountId, { membershipVersion: version }]], pending: [], events: [] })]);
  await admin("INSERT INTO inventory.entitlements VALUES ($1,$2,$3,'inventory.read')", [keeper.accountId, store, version]);

  const ask = async (who, sql, values) => (await who.query(`SELECT souqak.${sql} AS answer`, values)).rows[0].answer;
  const good = answer => { assert.equal(answer.outcome, "ok", JSON.stringify(answer)); return answer; };
  const { term: size } = good(await ask(keeper, "change_term($1,NULL,'create',$2::jsonb)",
    ["t-" + randomUUID(), JSON.stringify(form("attribute", "Size", { values: [value("S"), value("M")] }))]));
  const [S, M] = size.values.map(({ id }) => id);
  /** A size as the form sends it. Without onHand nobody entered a number. */
  const line = (valueId, onHand, more = {}) => ({ valueIds: [valueId], sku: null, priceMinor: 1000, originalPriceMinor: 1000, ...(onHand !== undefined && { onHand }), ...more });
  const save = async (id, combinations, who = keeper) => {
    const [found] = await admin("SELECT revision::text FROM souqak.product_details WHERE product_id=$1", [id]);
    return ask(who, "save_product_options($1,$2::bigint,$3::jsonb)", [id, found?.revision ?? "0", JSON.stringify({ options: [size.id], combinations })]);
  };
  const recount = (id, lines, who = keeper) => ask(who, "set_option_stock($1,$2::jsonb)", [id, JSON.stringify(lines)]);
  async function make(id, ...combinations) {
    await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar, description_en, category,
      brand, price_halalas, original_halalas, rating, store_label, cost_halalas) VALUES ($1,$2,$1,true,'بضاعة',$1,'وصف','Text','home','brand',1000,1000,0,'store',100)`, [id, store]);
    return good(await save(id, combinations)).product.combinations.map(one => one.id);
  }
  const sizes = "SELECT * FROM souqak.product_combinations ORDER BY id";
  const row = async id => (await admin("SELECT on_hand::int AS on_hand, held::int, stock_revision::int AS revision, stock_counted AS counted FROM souqak.product_combinations WHERE id=$1", [id]))[0];
  const move = async (id, units, step) => (await admin("SELECT souqak.move_option_stock($1,$2,$3) AS outcome", [id, units, step]))[0].outcome;
  const page = async (input = {}) => {
    const result = await listSupplierStock(keeper, readInventory(new URLSearchParams(input)));
    assert.equal(result.ok, true, JSON.stringify(result));
    return result.value;
  };
  const shown = async id => { const { stock, state } = (await page({ search: id })).items.find(one => one.id === id); return [stock, state]; };
  const lines = id => admin("SELECT action, changes FROM souqak.catalog_history WHERE subject='product' AND record_id=$1 ORDER BY id", [id]);
  const unknown = [null, "unknown"], out = [0, "out"];
  /** Everything that holds and sales do to one size with 5 pieces, with the numbers after each step. */
  async function trade(id) {
    const seen = [];
    for (const [units, step] of [[2, "hold"], [4, "hold"], [1, "release"], [1, "sell"], [1, "return"], [5, "hold"], [5, "sell"], [1, "hold"], [2, "return"]]) {
      const outcome = await move(id, units, step), { on_hand, held, revision } = await numbers(id);
      seen.push([step, units, outcome, on_hand, held, revision]);
    }
    return seen;
  }
  const numbers = async id => (await admin("SELECT on_hand::int AS on_hand, held::int, stock_revision::int AS revision FROM souqak.product_combinations WHERE id=$1", [id]))[0];

  // Before the migration: rows as they stand in a running database.
  const [traded] = await make("old-traded", line(S, 5)), [untraded] = await make("old-untraded", line(S, 5));
  await make("old-zero", line(S, 0));
  await make("old-omitted", line(S));
  await make("old-five", line(S, 5));
  await make("old-mixed", line(S, 5), line(M));
  await make("old-both", line(S, 5), line(M, 4));
  const [soldOut] = await make("old-sold", line(S, 5)), [same] = await make("old-same", line(S, 5)), [confirmed] = await make("old-confirmed", line(S, 0));
  const [, removed] = await make("old-removed", line(S, 5), line(M, 3));
  good(await save("old-removed", [line(S)]));
  const reference = await trade(traded);
  assert.deepEqual(reference.map(step => step[2]), ["ok", "short", "ok", "ok", "ok", "ok", "ok", "short", "ok"]);
  const standing = async () => ({ goods: await admin("SELECT * FROM inventory.stock ORDER BY product_id"), rights: await admin("SELECT * FROM souqak.memberships ORDER BY user_id, merchant_id"),
    entitled: await admin("SELECT * FROM inventory.entitlements ORDER BY user_id, merchant_id, capability"), history: await admin("SELECT * FROM souqak.catalog_history ORDER BY id"),
    products: await admin("SELECT * FROM souqak.products ORDER BY id"), summed: await admin("SELECT * FROM souqak.product_stock ORDER BY product_id") });
  const access = () => admin(`SELECT p.oid::regprocedure::text AS name, p.proacl::text AS acl, p.prosecdef, p.proconfig::text FROM pg_proc p
    WHERE p.oid IN ('souqak.count_option_stock(text,bigint,bigint,text)'::regprocedure, 'souqak.save_product_options(text,bigint,jsonb)'::regprocedure,
      'souqak.set_option_stock(text,jsonb)'::regprocedure, 'souqak.move_option_stock(text,integer,text)'::regprocedure) ORDER BY 1`);
  const before = [await admin(sizes), await standing(), await access()];
  await pglite.exec("SET ROLE sq_owner");
  await pglite.exec(await readFile(new URL("../db/migrations/2026-12-29-find-supplier-stock-threshold.sql", import.meta.url), "utf8"));
  await pglite.exec("RESET ROLE");

  await t.test("the migration marks no old row and changes nothing else, access included", async () =>
    assert.deepEqual([await admin(sizes), await standing(), await access()], [before[0].map(one => ({ ...one, stock_counted: null })), before[1], before[2]]));

  await t.test("an old number above zero is known, an old zero is not", async () => {
    assert.deepEqual([await shown("old-five"), await shown("old-both")], [[5, "in"], [9, "in"]]);
    for (const id of ["old-zero", "old-omitted", "old-mixed"]) assert.deepEqual(await shown(id), unknown, id);
  });

  await t.test("holds and sales give the same numbers as before, for old and new rows", async () => {
    assert.deepEqual(await trade(untraded), reference);
    const [fresh] = await make("new-traded", line(S, 5));
    assert.deepEqual(await trade(fresh), reference);
  });

  await t.test("sold to zero, old or new, the zero is known", async () => {
    const [fresh] = await make("new-sold", line(S, 5));
    for (const [id, name, mark] of [[soldOut, "old-sold", null], [fresh, "new-sold", true]]) {
      assert.equal(await move(id, 5, "hold"), "ok");
      assert.deepEqual([(await row(id)).counted, await shown(name)], [mark, [5, "in"]], "a hold alone sells nothing");
      assert.equal(await move(id, 5, "sell"), "ok");
      assert.deepEqual([(await row(id)).counted, await shown(name)], [true, out]);
    }
  });

  await t.test("a new size: no number, zero and five", async () => {
    const [none] = await make("new-none", line(S)), [zero] = await make("new-zero", line(S, 0)), [five] = await make("new-five", line(S, 5));
    assert.deepEqual(await row(none), { on_hand: 0, held: 0, revision: 1, counted: false });
    assert.deepEqual(await row(zero), { on_hand: 0, held: 0, revision: 2, counted: true });
    assert.deepEqual(await row(five), { on_hand: 5, held: 0, revision: 2, counted: true });
    assert.deepEqual([await shown("new-none"), await shown("new-zero"), await shown("new-five")], [unknown, out, [5, "in"]]);
  });

  await t.test("the first zero after no number is one change, one line and no new approval; again it is nothing", async () => {
    await make("first-panel", line(S));
    await make("first-form", line(S));
    await admin("INSERT INTO souqak.listing_review_switch (is_on, actor) VALUES (true,'test')");
    const facts = async id => (await admin("SELECT published, waiting FROM souqak.products WHERE id=$1", [id]))[0];
    const ways = {
      "first-panel": (id, one) => recount(id, [{ id: one.id, onHand: 0, stockRevision: one.stockRevision }]),
      "first-form": (id, one) => save(id, [line(S, 0, { stockRevision: one.stockRevision })]),
    };
    for (const [id, write] of Object.entries(ways)) {
      const { product } = good(await ask(keeper, "read_product_options($1)", [id])), [one] = product.combinations;
      const old = await lines(id), { product: after } = good(await write(id, one)), [now] = after.combinations;
      assert.deepEqual([one.stockRevision, now.stockRevision, now.onHand], ["1", "2", 0], id);
      assert.deepEqual([(await row(one.id)).counted, await shown(id)], [true, out], id);
      const added = (await lines(id)).slice(old.length);
      assert.equal(added.length, 1, id);
      assert.deepEqual([added[0].changes.combinations.from[0].stockRevision, added[0].changes.combinations.to[0].stockRevision], ["1", "2"]);
      assert.deepEqual(await facts(id), { published: true, waiting: false }, id);
      good(await write(id, now));
      assert.deepEqual([(await row(one.id)).revision, (await lines(id)).length], [2, old.length + 1], "the same count again: " + id);
      // The version that the person saw before the first count is too old now.
      assert.equal((await write(id, one)).outcome, "stock_changed", id);
      assert.equal((await recount(id, [{ id: one.id, onHand: 7, stockRevision: "1" }])).outcome, "stock_changed", id);
      assert.deepEqual(await row(one.id), { on_hand: 0, held: 0, revision: 2, counted: true });
    }
    good(await save("first-form", [line(S, undefined, { priceMinor: 1500, originalPriceMinor: 1500 })]));
    assert.deepEqual([await facts("first-form"), await shown("first-form")], [{ published: true, waiting: false }, out], "a price says nothing about the count");
    // The approval really was on: another size does ask for one.
    good(await save("first-form", [line(S), line(M)]));
    assert.deepEqual(await facts("first-form"), { published: false, waiting: true });
    await admin("INSERT INTO souqak.listing_review_switch (is_on, actor) VALUES (false,'test')");
  });

  await t.test("a stock line without a number changes nothing, as before the migration", async () => {
    const [none] = await make("line-none", line(S)), [five] = await make("line-five", line(S, 5));
    const [old] = await admin("SELECT id, stock_revision::text AS revision FROM souqak.product_combinations WHERE product_id='old-zero'");
    const all = [await admin(sizes), await admin("SELECT count(*) FROM souqak.catalog_history")];
    for (const [name, id, stockRevision] of [["line-none", none, "1"], ["line-five", five, "2"], ["old-zero", old.id, old.revision]])
      for (const more of [{}, { onHand: null }]) good(await recount(name, [{ id, stockRevision, ...more }]));
    assert.deepEqual([await admin(sizes), await admin("SELECT count(*) FROM souqak.catalog_history")], all);
  });

  await t.test("an old row counted again with its own number is confirmed once", async () => {
    for (const [id, name, onHand, expected] of [[same, "old-same", 5, [5, "in"]], [confirmed, "old-confirmed", 0, out]]) {
      const { revision } = await row(id);
      for (const seen of [revision, revision + 1]) good(await recount(name, [{ id, onHand, stockRevision: String(seen) }]));
      assert.deepEqual([await row(id), await shown(name)], [{ on_hand: onHand, held: 0, revision: revision + 1, counted: true }, expected]);
    }
  });

  await t.test("one size without a number makes the product unknown, in no other figure", async () => {
    assert.equal((await saveThreshold(keeper, { units: 5, revision: "0" })).ok, true);
    const { counts } = await page();
    const [, m] = await make("mixed", line(S, 5), line(M));
    assert.deepEqual(await shown("mixed"), unknown);
    assert.deepEqual((await page()).counts, { ...counts, all: counts.all + 1, unknown: counts.unknown + 1 });
    for (const stock of ["in", "low", "out"]) assert.equal((await page({ stock, search: "mixed" })).items.some(({ id }) => id === "mixed"), false, stock);
    // The address has no filter for it, so the function itself is asked.
    assert.ok((await ask(keeper, "list_supplier_stock('mixed','unknown',1,20)", [])).items.some(({ id }) => id === "mixed"));
    // The list that is not ours keeps its own sum.
    assert.deepEqual(await admin("SELECT on_hand::int FROM souqak.product_stock WHERE product_id='mixed'"), [{ on_hand: 5 }]);
    good(await recount("mixed", [{ id: m, onHand: 0, stockRevision: "1" }]));
    assert.deepEqual(await shown("mixed"), [5, "low"]);
  });

  await t.test("a size taken away no longer counts, and offered again it needs a new number", async () => {
    const [s, m] = await make("again", line(S, 5), line(M));
    good(await save("again", [line(S)]));
    assert.deepEqual(await shown("again"), [5, "low"], "only what is offered");
    good(await save("again", [line(M, 4)]));
    assert.deepEqual([(await row(m)).counted, await shown("again")], [true, [4, "low"]], "offered again with a number");
    good(await save("again", [line(S), line(M)]));
    assert.deepEqual([await row(s), await shown("again")], [{ on_hand: 0, held: 0, revision: 3, counted: false }, unknown], "offered again without one");
    good(await save("again", [line(M)]));
    good(await save("again", [line(S, 0), line(M)]));
    assert.deepEqual([(await row(s)).counted, await shown("again")], [true, [4, "low"]], "offered again with a counted zero");
    // An old row that was taken away before the migration.
    good(await save("old-removed", [line(S), line(M)]));
    assert.deepEqual(await shown("old-removed"), unknown);
    assert.deepEqual(await row(removed), { on_hand: 0, held: 0, revision: 3, counted: false });
    good(await save("old-removed", [line(S), line(M, 3, { stockRevision: "3" })]));
    assert.deepEqual(await shown("old-removed"), [8, "in"]);
  });

  await t.test("offered again with goods still held it stays unknown, also when they are sold", async () => {
    const [s] = await make("held", line(S, 5), line(M, 1));
    assert.equal(await move(s, 2, "hold"), "ok");
    good(await save("held", [line(M)]));
    good(await save("held", [line(S), line(M)]));
    assert.deepEqual([await row(s).then(({ on_hand, held, counted }) => [on_hand, held, counted]), await shown("held")], [[2, 2, false], unknown]);
    assert.equal(await move(s, 2, "sell"), "ok");
    assert.deepEqual([(await row(s)).counted, await shown("held")], [false, unknown]);
  });

  await t.test("without the stock right nobody counts, and the app cannot reach the mark", async () => {
    const [s] = await make("guarded", line(S));
    const all = await admin(sizes);
    assert.deepEqual(await recount("guarded", [{ id: s, onHand: 0, stockRevision: "1" }], noStock), { outcome: "denied" });
    assert.deepEqual(await save("guarded", [line(S, 0, { stockRevision: "1" })], noStock), { outcome: "denied" });
    for (const sql of [`SELECT souqak.count_option_stock('${s}',0,1,'x')`, "SELECT souqak.keep_stock_counted()", "UPDATE souqak.product_combinations SET stock_counted=true", "SELECT stock_counted FROM souqak.product_combinations"])
      await assert.rejects(keeper.query(sql), { code: "42501" }, sql);
    assert.deepEqual(await admin(sizes), all);
    // Whoever may change the product and not its stock leaves the mark as it is.
    good(await save("guarded", [line(S, undefined, { priceMinor: 1200, originalPriceMinor: 1200 })], noStock));
    assert.deepEqual([(await row(s)).counted, await shown("guarded")], [false, unknown]);
  });

  await t.test("stores without stock per option keep the number of the product", async () => {
    await admin("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ('new-none',$1,3,1)", [store]);
    assert.deepEqual(await shown("new-none"), unknown);
    await admin("UPDATE souqak.option_settings SET stock_per_option=false");
    assert.deepEqual([await shown("new-none"), await shown("new-zero")], [[3, "low"], unknown]);
    await admin("UPDATE souqak.option_settings SET stock_per_option=true");
    assert.deepEqual(await shown("new-none"), unknown);
  });

  await t.test("rights and entitlements are those from before", async () => {
    const now = await standing();
    assert.deepEqual([now.rights, now.entitled, await access()], [before[1].rights, before[1].entitled, before[2]]);
  });
});
