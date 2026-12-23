// Options, combinations and their stock on embedded PostgreSQL. Run with: node --test tests/product-options.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { catalogEntries, publicCatalogSql } from "../lib/database-contract.ts";
import { createPublicOptions, readOptions, saveOptions } from "../lib/server/product-options.ts";
import { changeProduct } from "../lib/server/products.ts";
import { changeTerm, createTerm, listTerms, readTerm } from "../lib/server/taxonomy.ts";
import { errors, form, people, shops, value } from "./fixtures/product-options.mjs";

// What the app may call. Everything else of this piece is closed to every app role.
const open = ["save_product_details(text,bigint,jsonb)", "change_term(text,bigint,text,jsonb)", "read_term(text)", "list_terms(jsonb)",
  "save_product_options(text,bigint,jsonb)", "set_option_stock(text,jsonb)", "read_product_options(text)"];
// What a visitor without an account may call, too.
const shown = ["public_categories(text)", "public_filter_facts()", "public_labels(text[])", "public_product(text)", "search_catalog(jsonb)"];

test("product options, combinations and stock", async t => {
  const shop = await shops(t);
  const { db, as, ask, change, options, newId, term, product, row, count, saleLine, move } = shop;
  const size = await term("attribute", ["المقاس", "Size"], { values: [value("ص", "S"), value("م", "M"), value("ل", "L")] });
  const colour = await term("attribute", ["اللون", "Colour"], { display: "swatches",
    values: [value("أزرق", "Blue", { colour: "#0000ff" }), value("أسود", "Black", { colour: "#000000" })] });
  const [s, m, l] = size.values.map(v => v.id);
  const [blue, black] = colour.values.map(v => v.id);
  const line = (valueIds, priceMinor = 5000, more = {}) =>
    ({ valueIds, sku: null, priceMinor, originalPriceMinor: priceMinor, pictureId: null, ...more });
  const both = combinations => ({ options: [size.id, colour.id], combinations });
  const sizes = (...combinations) => ({ options: [size.id], combinations });
  async function details(id, revision, fields, person = "owner") {
    const answer = await ask(person, "save_product_details($1,$2::bigint,$3::jsonb)", [id, revision, JSON.stringify(fields)]);
    assert.equal(answer.outcome, "ok", JSON.stringify(answer));
    return answer.product;
  }
  const read = (person, id, store) => ask(person, "read_product_options($1)", [id], store);
  const setStock = (person, id, lines, store) => ask(person, "set_option_stock($1,$2::jsonb)", [id, JSON.stringify(lines)], store);
  async function saved(id, revision, fields, person = "owner") {
    const answer = await options(person, id, revision, fields);
    assert.equal(answer.outcome, "ok", JSON.stringify(answer));
    return answer.product;
  }
  const facts = id => row("SELECT to_jsonb(p) AS p FROM souqak.products p WHERE id=$1", [id]).then(found => found.p);
  const stock = id => row("SELECT on_hand::int, held::int, stock_revision::int AS revision FROM souqak.product_combinations WHERE id=$1", [id]);
  const catalog = async slug => catalogEntries((await db.query(publicCatalogSql)).rows).find(entry => entry.slug === slug);

  // A shopper's basket for the older reservation code, which knows nothing about options.
  await db.exec(`INSERT INTO souqak.identities (user_id) VALUES ('shopper');
    INSERT INTO souqak.shopper_baskets VALUES ('shopper', 1);
    INSERT INTO inventory.basket_stock_entitlements VALUES ('shopper','shop-a','shopper.stock.reserve'),
      ('shopper','shop-a','shopper.stock.release')`);
  const basket = id => db.query(`INSERT INTO souqak.shopper_items VALUES ('shopper',$1,2,false,$1,'shop-a',false)`, [id]);
  const reserve = async id => (await as("shopper", "SELECT souqak.reserve_basket_stock('shopper','shop-a',$1,$1,1,2,gen_random_uuid()) AS outcome",
    [id], "shop-a")).rows[0].outcome;

  await t.test("a product without options works exactly as before", async () => {
    const id = await product();
    const before = [await facts(id), await catalog(id)];
    assert.deepEqual(await read("reader", id), { outcome: "ok", history: [], product: {
      productId: id, stockPerOption: true, options: [], combinations: [],
      stock: { onHand: null, held: 0, stockRevision: "0" }, categoryId: null, brandId: null, sku: null,
      tagIds: [], weightGrams: null, lengthMm: null, widthMm: null, heightMm: null, specifications: [], warnings: null,
      revision: "0" } });
    // No stock number: it cannot be reserved today, so it is sold out here too.
    assert.deepEqual(await saleLine(id), { state: "sold_out", merchant_id: "shop-a", slug: id, price_halalas: 5000,
      original_halalas: 5000, currency: "SAR", sku: null, picture_id: null, label_ar: null, label_en: null, available: null });
    await basket(id);
    assert.equal(await reserve(id), "unavailable");
    await db.query("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,'shop-a',2,1)", [id]);
    assert.deepEqual([(await saleLine(id)).state, (await saleLine(id)).available], ["ok", 2]);
    assert.equal(await reserve(id), "reserved");
    assert.deepEqual([(await saleLine(id)).state, (await saleLine(id)).available], ["sold_out", 0]);
    assert.deepEqual([await facts(id), await catalog(id)], before);
    // Saving "no options" is no change either.
    assert.equal((await saved(id, "0", { options: [], combinations: [] })).revision, "0");
    assert.deepEqual([await facts(id), await count(`souqak.product_details WHERE product_id='${id}'`)], [before[0], 0]);
    assert.equal((await saleLine(id, "v-00000000-0000-4000-8000-000000000000")).state, "gone");
    assert.equal((await saleLine(await product("draft"))).state, "gone");
    assert.deepEqual([(await saleLine("p-unknown")).state, (await saleLine(null)).state], ["gone", "gone"]);
  });

  await t.test("each choice is exactly one combination with its own price, SKU and stock", async () => {
    const id = await product();
    const made = await saved(id, "0", both([
      line([s, blue], 4500, { sku: "SHIRT-S-BLU", onHand: 3 }),
      line([m, blue], 4000, { originalPriceMinor: 6000, onHand: 1 }),
      line([m, black], 7000)]));
    assert.deepEqual([made.revision, made.options.map(o => o.nameEn)], ["1", ["Size", "Colour"]]);
    assert.deepEqual(made.combinations.map(c => [c.labelEn, c.labelAr, c.valueIds, c.priceMinor, c.sku, c.onHand, c.held]), [
      ["S, Blue", "ص، أزرق", [s, blue], 4500, "SHIRT-S-BLU", 3, 0], ["M, Blue", "م، أزرق", [m, blue], 4000, null, 1, 0],
      ["M, Black", "م، أسود", [m, black], 7000, null, 0, 0]]);
    const [first, second, third] = made.combinations;
    assert.match(first.id, /^v-[0-9a-f-]{36}$/);
    assert.deepEqual(await saleLine(id, second.id), { state: "ok", merchant_id: "shop-a", slug: id, price_halalas: 4000,
      original_halalas: 6000, currency: "SAR", sku: null, picture_id: null, label_ar: "م، أزرق", label_en: "M, Blue", available: 1 });
    assert.equal((await saleLine(id, third.id)).state, "sold_out");
    const unnamed = await saleLine(id);
    assert.deepEqual([unnamed.state, unnamed.price_halalas, unnamed.label_en], ["choose", 4000, null]);
    // A combination belongs to one product.
    assert.equal((await saleLine(await product(), first.id)).state, "gone");

    // Today's shop pages show the lowest price, and piece 4's form cannot take it away.
    assert.deepEqual([(await catalog(id)).priceHalalas, (await catalog(id)).originalHalalas], [4000, 6000]);
    const { revision } = await facts(id);
    assert.equal(revision, 2);
    const actor = { accountId: "owner", merchantId: "shop-a", query: (sql, values) => as("owner", sql, values),
      memberships: [{ userId: "owner", merchantId: "shop-a", active: true, permissions: people.owner[1] }] };
    const edited = await changeProduct(actor, id, "edit", "2", { nameAr: "قميص", nameEn: "New name",
      descriptionAr: "أ", descriptionEn: "b", priceMinor: 1, currency: "SAR" });
    assert.deepEqual([edited.ok, edited.value?.nameEn, edited.value?.priceMinor], [true, "New name", 4000]);
    // The other order of options is still the same combination, and only what changed is a new version.
    const turned = await saved(id, "1", { options: [colour.id, size.id], combinations: [
      line([blue, s], 4500, { sku: "SHIRT-S-BLU" }), line([blue, m], 4000, { originalPriceMinor: 6000 }), line([black, m], 7000)] });
    assert.deepEqual([turned.revision, turned.combinations.map(c => c.id), turned.combinations[0].labelEn],
      ["2", [first.id, second.id, third.id], "Blue, S"]);
    assert.deepEqual([turned.combinations[0].onHand, (await facts(id)).revision], [3, 3]);
    const { history } = await read("reader", id);
    assert.deepEqual(history.map(h => [h.action, h.actor, h.revision]), [["options", "owner", "2"], ["options", "owner", "1"]]);
  });

  await t.test("stock is held, released, sold and returned per combination", async () => {
    const id = await product();
    const made = await saved(id, "0", sizes(line([s], 5000, { onHand: 5 }), line([m], 5000, { onHand: 5 })));
    const [small, medium] = made.combinations.map(c => c.id);
    const start = (await stock(small)).revision;
    assert.equal(await move(small, 3, "hold"), "ok");
    assert.deepEqual([(await saleLine(id, small)).available, (await saleLine(id, medium)).available], [2, 5]);
    assert.equal(await move(small, 3, "hold"), "short");
    assert.deepEqual(await stock(small), { on_hand: 5, held: 3, revision: start + 1 });
    assert.equal(await move(small, 1, "release"), "ok");
    assert.equal(await move(small, 2, "sell"), "ok");
    assert.equal(await move(small, 1, "return"), "ok");
    assert.deepEqual(await stock(small), { on_hand: 4, held: 0, revision: start + 4 });
    assert.equal(await move(small, 4, "hold"), "ok");
    assert.equal((await saleLine(id, small)).state, "sold_out");
    assert.equal(await move("v-00000000-0000-4000-8000-000000000000", 1, "hold"), "gone");
    // A caller that counts wrong is stopped, and nothing moves.
    await assert.rejects(move(small, 5, "release"), { code: "23514" });
    await assert.rejects(move(medium, 1, "sell"), { code: "23514" });
    for (const [units, step] of [[0, "hold"], [-1, "return"], [null, "hold"], [1, "steal"], [1, null]])
      await assert.rejects(move(small, units, step), { code: "22023" });
    assert.deepEqual([(await stock(small)).held, (await stock(medium)).on_hand], [4, 5]);
  });

  await t.test("the older reservation cannot take a product with options without naming one", async () => {
    const id = await product();
    await db.query("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,'shop-a',9,1)", [id]);
    await basket(id);
    const made = await saved(id, "0", sizes(line([s], 5000, { onHand: 1 })));
    await assert.rejects(reserve(id), { code: "23514" });
    const goods = await row("SELECT held::int, revision::int FROM inventory.stock WHERE product_id=$1", [id]);
    assert.deepEqual(goods, { held: 0, revision: 1 });
    // A hold that names its combination is taken.
    await db.exec("BEGIN");
    const hold = option => db.query(`INSERT INTO inventory.basket_stock_holds (account_id, request_key, product_id, merchant_id,
      slug, basket_revision, quantity, option_id) VALUES ('shopper',gen_random_uuid(),$1,'shop-a',$1,1,1,$2)`, [id, option]);
    await hold(made.combinations[0].id);
    await assert.rejects(hold(null), { code: "23514" });
    await db.exec("ROLLBACK");
  });

  await t.test("a conflict saves nothing: another editor, or a sale in between", async () => {
    const id = await product();
    const made = await saved(id, "0", sizes(line([s], 5000, { onHand: 5 }), line([m], 6000, { onHand: 5 })));
    const [small, medium] = made.combinations;
    assert.deepEqual(await options("owner", id, "0", sizes(line([s]))), { outcome: "stale", revision: "1" });
    await move(medium.id, 2, "hold");
    const before = [await read("owner", id), await facts(id)];
    const correct = [line([s], 100, { onHand: 7, stockRevision: small.stockRevision }),
      line([m], 6000, { onHand: 9, stockRevision: medium.stockRevision })];
    // The first line was right, the second one saw an old number.
    assert.deepEqual(await options("owner", id, "1", sizes(...correct)),
      { outcome: "stock_changed", errors: { "combinations.1.onHand": "changed" } });
    assert.deepEqual(await setStock("counter", id, [{ id: small.id, onHand: 7, stockRevision: small.stockRevision },
      { id: medium.id, onHand: 9, stockRevision: medium.stockRevision }]),
      { outcome: "stock_changed", errors: { "stock.1.onHand": "changed" } });
    const fresh = before[0].product.combinations[1].stockRevision;
    assert.deepEqual(errors(await setStock("counter", id, [{ id: medium.id, onHand: 1, stockRevision: fresh }])),
      { "stock.0.onHand": "below_held" });
    assert.deepEqual([await read("owner", id), await facts(id)], before);
    // Without a new number the sale does not matter.
    assert.equal((await saved(id, "1", sizes(line([s], 5500), line([m], 6000)))).combinations[1].held, 2);
    const counted = await setStock("counter", id, [{ id: medium.id, onHand: 2, stockRevision: fresh }]);
    assert.deepEqual([counted.product.revision, counted.product.combinations[1].onHand], ["2", 2]);
    assert.deepEqual((await read("owner", id)).history.map(h => [h.action, h.actor]).slice(0, 1), [["stock", "counter"]]);
  });

  await t.test("wrong input is named line by line, and the good lines before it are not kept", async () => {
    const id = await product();
    await saved(id, "0", sizes(line([s], 5000, { onHand: 1 })));
    const plain = await term("attribute", "Care", { forOptions: false, values: [value("Cold")] });
    const foreign = await term("attribute", "Size", { values: [value("S")] }, "other");
    const third = await term("attribute", "Fit", { values: [value("Slim")] });
    const fourth = await term("attribute", "Cut", { values: [value("Long")] });
    const before = [await read("owner", id), await facts(id), await count("souqak.combination_values")];
    for (const [fields, expected] of [
      [{ options: [size.id], combinations: [] }, { combinations: "required" }],
      [{ options: [], combinations: [line([s])] }, { options: "required" }],
      [{ combinations: [line([s])] }, { options: "required" }],
      [{ options: [size.id] }, { combinations: "required" }],
      [{ options: [size.id, colour.id, third.id, fourth.id], combinations: [line([s])] }, { options: "too_many" }],
      [{ options: [size.id, size.id], combinations: [line([s, s])] }, { "options.1": "taken" }],
      [{ options: [plain.id], combinations: [line([plain.values[0].id])] }, { "options.0": "missing" }],
      [{ options: [size.id, foreign.id], combinations: [line([s, foreign.values[0].id])] }, { "options.1": "missing" }],
      [both([line([s, blue], 100), line([m, blue], 100), line([l], 100)]), { "combinations.2.valueIds": "missing" }],
      [both([line([s, blue], 100), line([blue, s], 100)]), { "combinations.1.valueIds": "missing" }],
      [sizes(line([s], 100), line([foreign.values[0].id], 100)), { "combinations.1.valueIds": "missing" }],
      [sizes(line([m], 100), line([l], 100), line([m], 100)), { "combinations.2.valueIds": "taken" }],
      [sizes(line([s], 1, { sku: "a-1" }), line([m], 1, { sku: " A-1" })), { "combinations.1.sku": "taken" }],
      [sizes(...Array.from({ length: 101 }, () => line([s]))), { combinations: "too_many" }],
    ]) assert.deepEqual(errors(await options("owner", id, "1", fields)), expected);
    // What the server should have refused stops at the table.
    for (const bad of [line([m], -1), line([m], 5000, { originalPriceMinor: 4999 })])
      await assert.rejects(options("owner", id, "1", sizes(line([s], 100), bad)), { code: "23514" });
    assert.deepEqual(errors(await options("owner", id, "1", sizes(line([s], 100), line([m], 5000, { onHand: -1 })))),
      { "combinations.1.onHand": "below_held" });
    assert.deepEqual([await read("owner", id), await facts(id), await count("souqak.combination_values")], before);
  });

  await t.test("a SKU is unique in its store, and two combinations can swap theirs", async () => {
    const [one, two] = [await product(), await product("draft")];
    await saved(one, "0", sizes(line([s], 1, { sku: "X-1" }), line([m], 1, { sku: "X-2" })));
    const swapped = await saved(one, "1", sizes(line([s], 1, { sku: "X-2" }), line([m], 1, { sku: "X-1" })));
    assert.deepEqual(swapped.combinations.map(c => c.sku), ["X-2", "X-1"]);
    assert.deepEqual(errors(await options("owner", two, "0", sizes(line([s]), line([m], 1, { sku: "x-1" })))),
      { "combinations.1.sku": "taken" });
    // Free again once its combination is no longer offered, and never taken by another store.
    await saved(one, "2", sizes(line([s], 1, { sku: "X-2" })));
    await saved(two, "0", sizes(line([s], 1, { sku: "x-1" })));
    const theirs = await term("attribute", "Sizes", { values: [value("S")] }, "other");
    await saved(await product("draft", "other"), "0",
      { options: [theirs.id], combinations: [line([theirs.values[0].id], 1, { sku: "X-1" })] }, "other");
  });

  await t.test("a combination that is dropped is remembered, and comes back as itself", async () => {
    const id = await product();
    const [small, medium] = (await saved(id, "0", sizes(line([s], 5000, { onHand: 5 }), line([m], 900, { onHand: 5 })))).combinations;
    await move(medium.id, 2, "hold");
    await saved(id, "1", sizes(line([s], 5000)));
    const dropped = await saleLine(id, medium.id);
    assert.deepEqual([dropped.state, dropped.label_en, (await facts(id)).price_halalas], ["gone", "M", 5000]);
    // Nobody new gets it, but the order that is being paid can finish.
    assert.equal(await move(medium.id, 1, "hold"), "gone");
    assert.equal(await move(medium.id, 1, "sell"), "ok");
    const back = (await saved(id, "2", sizes(line([s], 5000), line([m], 900)))).combinations[1];
    assert.deepEqual([back.id, back.onHand, back.held], [medium.id, 1, 1]);
    // An old page that still shows the number from before cannot set it.
    assert.equal((await setStock("owner", id, [{ id: medium.id, onHand: 5, stockRevision: medium.stockRevision }])).outcome, "stock_changed");
    // Without options again: the price stays, and a line without an option is right again.
    await saved(id, "3", { options: [], combinations: [] });
    assert.deepEqual([(await saleLine(id)).state, (await saleLine(id, small.id)).state, (await facts(id)).price_halalas],
      ["sold_out", "gone", 900]);
    assert.equal((await saved(id, "4", sizes(line([s], 5000, { onHand: 4 })))).combinations[0].onHand, 4);
  });

  await t.test("a value or attribute in use stays, one that is only remembered goes", async () => {
    const fit = await term("attribute", "Shape", { values: [value("Slim"), value("Wide")] });
    const [slim, wide] = fit.values;
    const id = await product();
    const shapes = (...lines) => ({ options: [fit.id], combinations: lines });
    const [first] = (await saved(id, "0", shapes(line([slim.id], 5000, { onHand: 2 }), line([wide.id])))).combinations;
    const keep = values => change("owner", fit.id, "1", "edit", form("attribute", "Shape", { values }));
    const again = v => value(v.nameAr, v.nameEn, { id: v.id });
    assert.deepEqual(await keep([again(wide)]), { outcome: "in_use", id: slim.id, uses: 1 });
    assert.equal((await change("owner", fit.id, "1", "delete", null)).outcome, "in_use");
    assert.deepEqual(errors(await change("owner", fit.id, "1", "edit",
      form("attribute", "Shape", { forOptions: false, values: fit.values.map(again) }))), { forOptions: "in_use" });
    await move(first.id, 1, "hold");
    await saved(id, "1", shapes(line([wide.id])));
    // Somebody is paying for it.
    assert.equal((await keep([again(wide)])).outcome, "in_use");
    await move(first.id, 1, "release");
    assert.equal((await keep([again(wide)])).outcome, "ok");
    assert.deepEqual([(await saleLine(id, first.id)).state, await move(first.id, 1, "return")], ["gone", "gone"]);
    await saved(id, "2", { options: [], combinations: [] });
    assert.equal((await change("owner", fit.id, "2", "delete", null)).outcome, "ok");
  });

  await t.test("a product without options gets its stock number and can be sold", async () => {
    const id = await product();
    const count = (person, onHand, stockRevision, store) => setStock(person, id, [{ id: null, onHand, stockRevision }], store);
    for (const person of ["reader", "writer", "nobody"]) assert.deepEqual(await count(person, 3, "0"), { outcome: "denied" }, person);
    assert.deepEqual(await count("other", 3, "0"), { outcome: "missing" });
    assert.deepEqual(await count("other", 3, "0", "shop-a"), { outcome: "denied" });
    assert.equal((await saleLine(id)).state, "sold_out");

    const first = await count("counter", 5, "0");
    assert.deepEqual([first.outcome, first.product.stock], ["ok", { onHand: 5, held: 0, stockRevision: "1" }]);
    assert.deepEqual([(await saleLine(id)).state, (await saleLine(id)).available], ["ok", 5]);
    const changed = { outcome: "stock_changed", errors: { "stock.0.onHand": "changed" } };
    assert.deepEqual(await count("owner", 9, "0"), changed, "somebody counted first");
    await basket(id);
    assert.equal(await reserve(id), "reserved");
    assert.equal((await saleLine(id)).available, 3);
    assert.deepEqual(await count("owner", 9, "1"), changed, "a sale in between");
    // Goods on hold for an open order cannot be counted away.
    const held = (await read("owner", id)).product.stock;
    assert.deepEqual(held, { onHand: 5, held: 2, stockRevision: "2" });
    assert.deepEqual(errors(await count("owner", 1, "2")), { "stock.0.onHand": "below_held" });
    assert.deepEqual((await count("owner", 2, "2")).product.stock, { onHand: 2, held: 2, stockRevision: "3" });
    assert.equal((await saleLine(id)).state, "sold_out");
    assert.equal((await count("owner", 8, "3")).product.stock.onHand, 8);
    const { history } = await read("owner", id);
    assert.deepEqual(history.map(one => [one.actor, one.action]), [["owner", "stock"], ["owner", "stock"], ["counter", "stock"]]);

    // With sizes the goods are counted there, and the product itself takes no number.
    const sized = await saved(id, "0", sizes(line([s], 5000, { onHand: 1 })));
    assert.equal(sized.stock, null);
    assert.deepEqual(errors(await count("owner", 4, "4")), { "stock.0.id": "required" });
  });

  await t.test("each action has its permission, and only in the own store", async () => {
    const [shown, draft, gone] = [await product(), await product("draft"), await product("archived")];
    const fields = sizes(line([s], 700));
    const made = await saved(shown, "0", sizes(line([s], 700, { onHand: 2 })));
    const [{ id: small, stockRevision }] = made.combinations;
    // A writer changes a draft, but neither what shoppers see nor a stock number.
    assert.equal((await options("writer", draft, "0", fields)).outcome, "ok");
    assert.deepEqual(await options("writer", shown, "1", fields), { outcome: "denied" });
    assert.deepEqual(await options("writer", draft, "1", sizes(line([m], 700, { onHand: 1 }))), { outcome: "denied" });
    // A person who counts changes the number, also of a published product, and nothing else.
    assert.equal((await setStock("counter", shown, [{ id: small, onHand: 3, stockRevision }])).outcome, "ok");
    for (const person of ["reader", "counter", "nobody"])
      assert.deepEqual(await options(person, draft, "1", fields), { outcome: "denied" }, person);
    for (const person of ["reader", "writer", "nobody"])
      assert.deepEqual(await setStock(person, shown, []), { outcome: "denied" }, person);
    assert.deepEqual(await read("nobody", shown), { outcome: "denied" });

    assert.deepEqual(await options("other", shown, "1", fields), { outcome: "missing" });
    assert.deepEqual(await setStock("other", shown, [{ id: small, onHand: 0, stockRevision }]), { outcome: "missing" });
    assert.deepEqual(await read("other", shown), { outcome: "missing" });
    for (const person of ["other", "shopper", null]) {
      assert.deepEqual(await options(person, shown, "1", fields, "shop-a"), { outcome: "denied" }, person);
      assert.deepEqual(await setStock(person, shown, [], "shop-a"), { outcome: "denied" }, person);
      assert.deepEqual(await read(person, shown, "shop-a"), { outcome: "denied" }, person);
    }
    // One product cannot be reached through another one.
    assert.deepEqual(errors(await setStock("owner", draft, [{ id: small, onHand: 0, stockRevision }])), { "stock.0.id": "missing" });
    for (const answer of [await options("owner", gone, "0", fields), await setStock("owner", gone, [])])
      assert.deepEqual(answer, { outcome: "archived" });
    assert.equal((await stock(small)).on_hand, 3);
  });

  await t.test("one stock number for all combinations, when the setting says so", async () => {
    const id = await product();
    const [small, medium] = (await saved(id, "0", sizes(line([s], 5000, { onHand: 5 }), line([m])))).combinations;
    const setting = on => db.query("UPDATE souqak.option_settings SET stock_per_option=$1", [on]);
    await move(small.id, 1, "hold");
    await assert.rejects(setting(false), { code: "55006" });
    // Every hold of the tests before this one ends first.
    await db.exec("UPDATE souqak.product_combinations SET held=0");
    await setting(false);
    assert.equal(await move(small.id, 1, "hold"), "short");
    await db.query("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,'shop-a',4,1)", [id]);
    assert.deepEqual([await move(small.id, 3, "hold"), await move(medium.id, 2, "hold")], ["ok", "short"]);
    assert.deepEqual([(await saleLine(id, medium.id)).available, (await saleLine(id, small.id)).available], [1, 1]);
    assert.deepEqual([await move(small.id, 1, "release"), await move(small.id, 2, "sell"), await move(medium.id, 1, "return")],
      ["ok", "ok", "ok"]);
    assert.deepEqual(await row("SELECT on_hand::int, held::int, hold_count::int, revision::int FROM inventory.stock WHERE product_id=$1", [id]),
      { on_hand: 3, held: 0, hold_count: 0, revision: 5 });
    assert.deepEqual(errors(await setStock("owner", id, [{ id: small.id, onHand: 1, stockRevision: small.stockRevision }])),
      { "stock.0.onHand": "not_supported" });
    const shared = (await read("owner", id)).product;
    assert.deepEqual([shared.stockPerOption, shared.stock], [false, { onHand: 3, held: 0, stockRevision: "5" }]);
    assert.equal((await setStock("owner", id, [{ id: null, onHand: 6, stockRevision: "5" }])).product.stock.onHand, 6);
    await setting(true);
  });

  await t.test("only a vendor sells, and the vendor's list counts the combinations", async () => {
    await db.exec(`INSERT INTO souqak.stores (id, active, kind) VALUES ('shop-s',true,'supplier')`);
    await db.query(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar,
      description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      VALUES ('p-trade','shop-s','p-trade',true,'x','x','x','x','fashion','Plain',1,1,0,'Shop',0)`);
    assert.equal((await saleLine("p-trade")).state, "gone");
    // A supplier counts with a right of its own; the vendor's name opens nothing there.
    for (const [who, permissions] of [["trader", ["supplier.stock.write"]], ["wrong", ["vendor.stock.write"]]]) {
      await db.query("INSERT INTO souqak.identities (user_id) VALUES ($1)", [who]);
      await db.query("INSERT INTO souqak.memberships VALUES ($1,'shop-s',true,$2)", [who, permissions]);
    }
    const count = who => ask(who, "set_option_stock($1,$2::jsonb)",
      ["p-trade", JSON.stringify([{ id: null, onHand: 40, stockRevision: "0" }])], "shop-s");
    assert.equal((await count("wrong")).outcome, "denied");
    assert.equal((await count("trader")).product.stock.onHand, 40);
    const id = await product();
    await saved(id, "0", sizes(line([s], 5000, { onHand: 3 }), line([m], 5000, { onHand: 4 })));
    assert.equal(Number((await row("SELECT on_hand FROM souqak.product_stock WHERE product_id=$1", [id])).on_hand), 7);
  });

  await t.test("while Souqak approves, new words wait again, numbers do not", async () => {
    const id = await product();
    const made = await saved(id, "0", sizes(line([s], 5000, { onHand: 3 })));
    const cut = await term("attribute", ["التفصيل", "Tailoring"], { values: [value("ض", "Slim")] });
    const brand = await term("brand", ["نسيج", "Weave"]);
    const worn = await product();
    await saved(worn, "0", { options: [cut.id], combinations: [line([cut.values[0].id])] });
    const plain = await product();
    const branded = await product();
    await details(branded, "0", { brandId: brand.id });
    const added = await product();
    const first = await saved(added, "0", sizes(line([s])));
    await db.exec("INSERT INTO souqak.listing_review_switch (is_on, actor) VALUES (true,'test')");
    const state = async which => { const p = await facts(which); return [p.published, p.waiting]; };
    const counted = await saved(id, made.revision, sizes(line([s], 5500, { sku: "NEW-SKU", onHand: 9,
      stockRevision: made.combinations[0].stockRevision })));
    assert.equal(counted.combinations[0].priceMinor, 5500);
    await details(id, counted.revision, { sku: "BASE", weightGrams: 400, lengthMm: 10 });
    assert.deepEqual(await state(id), [true, false]);
    assert.equal((await setStock("counter", plain, [{ id: null, onHand: 5, stockRevision: "0" }])).outcome, "ok");
    await details(plain, "0", { sku: "PLAIN" });
    assert.deepEqual(await state(plain), [true, false]);
    await saved(added, first.revision, sizes(line([s]), line([m])));
    assert.deepEqual(await state(added), [false, true]);
    const renamed = form("attribute", ["التفصيل", "Tailoring"], { values: [{ ...value("ض", "Narrow"), id: cut.values[0].id }] });
    assert.equal((await change("owner", cut.id, cut.revision, "edit", renamed)).outcome, "ok");
    assert.deepEqual(await state(worn), [false, true]);
    assert.equal((await change("owner", brand.id, brand.revision, "edit", form("brand", ["غزل", "Spin"]))).outcome, "ok");
    assert.deepEqual(await state(branded), [false, true]);
    await db.exec("INSERT INTO souqak.listing_review_switch (is_on, actor) VALUES (false,'test')");
  });

  await t.test("a picture is one of the product's own, or of the term's own store", async () => {
    const file = async (store, parent) => {
      const id = "f-" + randomUUID();
      await db.query(`INSERT INTO souqak.files (id, merchant_id, purpose, parent_id, position, name, media_type, bytes,
        sha256, storage_key, uploaded_by, upload_key) VALUES ($1,$2,'product-picture',$3,1,'a.png','image/png',1,
        repeat('a',64),gen_random_uuid(),'owner',gen_random_uuid())`, [id, store, parent]);
      return id;
    };
    const id = await product();
    const own = await file("shop-a", id);
    const elsewhere = await file("shop-a", await product());
    const foreign = await file("shop-b", id);
    for (const pictureId of [elsewhere, foreign]) {
      assert.deepEqual(errors(await options("owner", id, "0", sizes(line([s], 5000, { pictureId })))),
        { "combinations.0.pictureId": "missing" });
    }
    assert.equal((await saved(id, "0", sizes(line([s], 5000, { pictureId: own })))).combinations[0].pictureId, own);
    for (const field of ["pictureId", "bannerId"]) {
      assert.deepEqual(errors(await change("owner", newId(), null, "create", form("brand", "Loom " + field, { [field]: foreign }))),
        { [field]: "missing" });
    }
    assert.equal((await term("brand", "Loom", { pictureId: own, bannerId: elsewhere })).pictureId, own);
  });

  await t.test("details of a product without options, and what guests read", async () => {
    const category = await term("category", ["رجال", "Men"]);
    const tag = await term("tag", ["صيفي", "Summer"]);
    const id = await product();
    const saved1 = await details(id, "0", { categoryId: category.id, tagIds: [tag.id], sku: "ONE-1", weightGrams: 400,
      lengthMm: 100, widthMm: 50, heightMm: 20, warnings: [], specifications: [
        { attributeId: size.id, valueId: m },
        { labelAr: "قطن", labelEn: "Cotton", yes: true, groupAr: "الخامة", groupEn: "Material" }] });
    assert.deepEqual([saved1.revision, saved1.sku, saved1.weightGrams, saved1.tagIds, saved1.warnings,
      saved1.specifications.map(x => x.textEn ?? x.yes)], ["1", "ONE-1", 400, [tag.id], [], ["M", true]]);
    assert.equal((await facts(id)).category, category.slug);
    // Only what is sent changes, and the same words again change nothing.
    assert.equal((await details(id, "1", { sku: "ONE-1" })).revision, "1");
    assert.deepEqual(errors(await ask("owner", "save_product_details($1,$2::bigint,$3::jsonb)",
      [await product(), "0", JSON.stringify({ sku: "one-1" })])), { sku: "taken" });
    const guest = async which => (await as(null, "SELECT souqak.public_product($1) AS answer", [which], "")).rows[0].answer;
    const seen = await guest(id);
    assert.deepEqual([seen.soldOut, seen.brand, seen.categories.map(c => c.nameEn), seen.tags.map(x => x.nameEn),
      seen.warnings], [true, null, ["Men"], ["Summer"], []]);
    assert.ok(!JSON.stringify(seen).includes("onHand"));
    assert.equal(await guest(await product("draft")), null);
    assert.equal(await guest("p-trade"), null);
    const found = (await as(null, "SELECT souqak.public_filter_facts() AS answer", [], "")).rows[0].answer;
    assert.deepEqual(found.products.find(x => x.slug === id).choices, [{ soldOut: true, pairs: ["size:m"] }]);
    assert.ok(!found.products.some(x => x.slug === "p-trade"));
    const tree = (await as(null, "SELECT souqak.public_categories($1) AS answer", ["shop-a"], "")).rows[0].answer;
    assert.ok(tree.some(c => c.id === category.id));
    // Used terms and values stay, and taking a category back writes the neutral word.
    assert.equal((await change("owner", category.id, category.revision, "delete", null)).outcome, "in_use");
    await details(id, "1", { categoryId: null, warnings: null });
    assert.equal((await facts(id)).category, "uncategorized");
    assert.equal((await read("owner", id)).product.warnings, null);
  });

  await t.test("a deleted draft takes its options along", async () => {
    const id = await product("draft");
    const before = await count("souqak.combination_values");
    await saved(id, "0", both([line([s, blue]), line([m, black])]));
    await db.query("DELETE FROM souqak.products WHERE id=$1", [id]);
    assert.equal(await count("souqak.combination_values"), before);
    assert.equal(await count(`souqak.product_details WHERE product_id='${id}'`), 0);
  });

  await t.test("what the server sends is what the database takes", async () => {
    const actor = { accountId: "owner", merchantId: "shop-a",
      memberships: [{ userId: "owner", merchantId: "shop-a", active: true, permissions: people.owner[1] }],
      query: (sql, values) => as("owner", sql, values) };
    const good = answer => { assert.equal(answer.ok, true, JSON.stringify(answer)); return answer.value; };
    const length = { kind: "attribute", nameAr: "الطول", nameEn: "Length", values: [{ nameAr: "قصير", nameEn: "Short" }] };
    const key = randomUUID();
    const made = good(await createTerm(actor, length, key));
    // A second click finds the same term, for an attribute and for a brand.
    assert.equal(good(await createTerm(actor, length, key)).id, made.id);
    const brandKey = randomUUID(), brand = { kind: "brand", nameAr: "خيط", nameEn: "Thread", website: "https://example.com" };
    const thread = good(await createTerm(actor, brand, brandKey));
    assert.equal(good(await createTerm(actor, brand, brandKey)).id, thread.id);
    assert.equal(good(await changeTerm(actor, made.id, "publish", made.revision)).status, "published");
    assert.equal(good(await readTerm(actor, made.id)).history.length, 2);
    assert.ok(good(await listTerms(actor, { kind: "attribute", q: "leng", from: "2000-01-01" })).total === 1);
    const id = await product();
    const sold = good(await saveOptions(actor, id, "options", "0", { options: [made.id],
      combinations: [{ valueIds: [made.values[0].id], priceMinor: 100, onHand: 2, stockRevision: "1" }] }));
    good(await saveOptions(actor, id, "stock", undefined,
      [{ id: sold.combinations[0].id, onHand: 4, stockRevision: sold.combinations[0].stockRevision }]));
    const full = good(await saveOptions(actor, id, "details", "1", { brandId: thread.id, tagIds: [], weightGrams: 5,
      warnings: [{ titleAr: "أ", titleEn: "a", textAr: "ب", textEn: "b" }],
      specifications: [{ attributeId: made.id, valueId: made.values[0].id },
        { labelAr: "أ", labelEn: "a", textAr: "ب", textEn: "b" }] }));
    assert.equal(full.warnings.length, 1);
    assert.equal(good(await readOptions(actor, id)).product.combinations[0].onHand, 4);
    const guest = createPublicOptions((sql, values) => as(null, sql, values, ""), "http://127.0.0.1:3000");
    const visit = async (read, address) => (await guest(new Request("http://127.0.0.1:3000/api/x",
      { headers: { host: "127.0.0.1:3000" } }), read, address)).json();
    assert.equal((await visit("product", id)).result.brand, null);
    const listed = (await visit("filters")).result.products.find(found => found.slug === id);
    assert.deepEqual(listed.choices, [{ soldOut: false, pairs: ["length:short"] }]);
    assert.ok((await visit("categories", "shop-a")).result.length);
  });

  await t.test("the app calls a few functions and reaches no table", async () => {
    const { rows } = await db.query(`SELECT name, role FROM unnest($1::text[]) AS name,
      unnest(ARRAY['public','app_login','sq_guest','sq_shopper','sq_accounts','sq_publish','sq_member']) AS role
      WHERE has_function_privilege(role, name, 'EXECUTE') ORDER BY name, role`, [shop.made]);
    assert.deepEqual(rows.map(found => `${found.role} ${found.name}`).sort(),
      [...open, ...shown, "shopper_basket_option_lines()"].map(name => "app_login souqak." + name).sort());
    const tables = ["catalog_terms", "attribute_values", "product_details", "product_tags", "product_specifications", "product_warnings", "product_options",
      "product_combinations", "combination_values", "catalog_history", "option_settings"];
    const reach = await db.query(`SELECT t, role FROM unnest($1::text[]) AS t,
      unnest(ARRAY['public','app_login','sq_guest','sq_shopper','sq_accounts','sq_publish','sq_member']) AS role
      WHERE has_table_privilege(role, 'souqak.' || t, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
        OR has_any_column_privilege(role, 'souqak.' || t, 'SELECT, INSERT, UPDATE, REFERENCES')`, [tables]);
    assert.deepEqual(reach.rows, []);
    const open_ = await db.query(`SELECT relname FROM pg_class WHERE relnamespace='souqak'::regnamespace
      AND relname = ANY($1) AND NOT relrowsecurity`, [tables]);
    assert.deepEqual(open_.rows, []);
    assert.equal((await change("owner", newId(), null, "create", form("tag", "Last"))).outcome, "ok");
  });
});
