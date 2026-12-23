// A product sold in options, from the basket to a cancelled order. Run with:
// node --test tests/product-options-orders.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { changeBasket, clearBasket, readBasket } from "../lib/server/shopper-basket.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const home = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null,
  building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" };
const attribute = "t-00000000-0000-4000-8000-000000000001";
const values = ["a-00000000-0000-4000-8000-000000000001", "a-00000000-0000-4000-8000-000000000002"];
const [small, medium] = ["v-00000000-0000-4000-8000-000000000001", "v-00000000-0000-4000-8000-000000000002"];

test("a product with options is bought one combination at a time", async t => {
  const app = await embeddedApp(t);
  const { admin, db, a } = app;
  const one = async (sql, params) => (await admin(sql, params))[0];
  await admin(`INSERT INTO souqak.catalog_terms (id, merchant_id, kind, slug, name_ar, name_en, description_ar,
    description_en, display, for_options, published, revision) VALUES ('${attribute}','shop-a','attribute','size','مقاس','Size',
    '','','buttons',true,true,1)`);
  for (const [at, [ar, en]] of [["صغير", "S"], ["وسط", "M"]].entries()) {
    await admin(`INSERT INTO souqak.attribute_values (id, attribute_id, merchant_id, slug, name_ar, name_en, position)
      VALUES ($1,$2,'shop-a',$3,$4,$5,$6)`, [values[at], attribute, en.toLowerCase(), ar, en, at + 1]);
  }
  await admin(`INSERT INTO souqak.product_options VALUES ('shop-a-cup','shop-a',$1,1)`, [attribute]);
  for (const [at, [id, price, onHand]] of [[small, 300, 5], [medium, 500, 2]].entries()) {
    await admin(`INSERT INTO souqak.product_combinations (id, product_id, merchant_id, value_key, price_halalas,
      original_halalas, currency, on_hand, position) VALUES ($1,'shop-a-cup','shop-a',$2,$3,$3,'SAR',$4,$5)`,
      [id, values[at], price, onHand, at + 1]);
    await admin("INSERT INTO souqak.combination_values VALUES ($1,'shop-a',$2,$3)", [id, attribute, values[at]]);
  }

  const person = { accountId: a.id, transaction: work => db.transaction({ personId: a.id }, work) };
  const read = async () => (await readBasket(person)).value;
  const change = async input => changeBasket(person, (await read()).revision, input);
  const put = (optionId, quantity, slug = "shop-a-cup") =>
    change({ type: "quantity", slug, quantity, ...(optionId && { optionId }) });
  const ask = async (sql, params) => (await db.query({ personId: a.id }, sql, params)).rows[0].answer;
  const address = { id: randomUUID(), revision: "1" };
  assert.equal((await ask("SELECT souqak.add_address($1,$2::jsonb,false,20) AS answer",
    [address.id, JSON.stringify(home)])).outcome, "ok");
  const choice = JSON.stringify({ delivery: "express", method: "card", address });
  const review = (wanted = choice) => ask("SELECT souqak.review_checkout($1::jsonb) AS answer", [wanted]);
  const place = async (choice_ = choice) => {
    const seen = await review(choice_);
    const placed = await ask("SELECT souqak.place_order($1,$2,$3::jsonb) AS answer",
      [randomUUID(), seen.review.review, choice_]);
    assert.equal(placed.outcome, "ok", JSON.stringify(placed));
    return placed.order;
  };
  const pay = (id, result) => ask("SELECT souqak.settle_simulated_payment($1,$2) AS answer", [id, result]);
  const goods = async () => (await admin(
    "SELECT on_hand::int, held::int FROM souqak.product_combinations ORDER BY id")).map(row => [row.on_hand, row.held]);
  const plain = () => one("SELECT on_hand::int, held::int FROM inventory.stock WHERE product_id='shop-a-cup'");

  await t.test("the basket takes a named combination only, with its own price and words", async () => {
    assert.equal((await put(null, 1)).code, "choose_option");
    assert.equal((await put("v-00000000-0000-4000-8000-000000000009", 1)).code, "not_for_sale");
    assert.equal((await put(small, 2)).ok, true);
    assert.equal((await put(medium, 3)).ok, true);
    const basket = await read();
    assert.deepEqual(basket.items.map(i => [i.slug, i.optionId, i.optionEn, i.quantity, i.priceMinor, i.availability]), [
      ["shop-a-cup", small, "S", 2, 300, "sufficient"], ["shop-a-cup", medium, "M", 3, 500, "insufficient"],
    ]);
    assert.equal(basket.itemsMinor, 2100);
    assert.equal((await put(medium, 1)).ok, true);
    assert.equal((await put(null, 1, "shop-b-cup")).ok, true, "a product without options is as before");
  });

  await t.test("saving a product with two lines saves it once", async () => {
    for (let i = 0; i < 2; i++)
      assert.equal((await ask("SELECT souqak.set_saved('shop-a-cup',true) AS answer")).outcome, "ok");
    assert.equal((await one("SELECT count(*)::int AS n FROM souqak.shopper_items WHERE saved")).n, 1);
    assert.equal((await ask("SELECT souqak.set_saved('shop-a-cup',false) AS answer")).outcome, "ok");
    assert.equal((await read()).items.length, 3);
  });

  const before = await goods();
  const shelf = await plain();

  await t.test("an abandoned payment gives each combination back", async () => {
    const order = await place();
    assert.deepEqual(await goods(), [[5, 2], [2, 1]]);
    assert.deepEqual(await plain(), shelf, "the count of the product itself is not used");
    const lines = order.stores[0].lines.map(l => [l.optionEn, l.optionAr, l.quantity, l.unitPriceMinor]);
    assert.deepEqual(lines, [["S", "صغير", 2, 300], ["M", "وسط", 1, 500]]);
    assert.equal((await pay(order.id, "abandoned")).outcome, "ok");
    assert.deepEqual(await goods(), before);
  });

  await t.test("only the ticked size is reviewed, held and paid, the other stays in the basket", async () => {
    const ticked = (...lines) => JSON.stringify({ ...JSON.parse(choice), lines });
    const one = { slug: "shop-a-cup", optionId: medium };
    const seen = (await review(ticked(one))).review;
    assert.deepEqual(seen.lines.map(l => [l.optionId, l.optionAr, l.optionEn]), [[medium, "وسط", "M"]]);
    assert.equal((await review(ticked({ slug: "shop-a-cup", optionId: null }))).outcome, "empty", "the product alone chooses no size");
    assert.equal((await review(ticked({ slug: "shop-b-cup", optionId: null }))).review.lines.length, 1);
    const order = await place(ticked(one));
    assert.deepEqual(await goods(), [[5, 0], [2, 1]]);
    assert.deepEqual(order.stores.flatMap(s => s.lines.map(l => [l.optionId, l.optionAr, l.optionEn])), [[medium, "وسط", "M"]]);
    const other = await ask("SELECT souqak.place_order($1,$2,$3::jsonb) AS answer", [randomUUID(), seen.review, ticked({ ...one, optionId: small })]);
    assert.equal(other.outcome, "open");
    assert.equal((await pay(order.id, "abandoned")).outcome, "ok");
    assert.deepEqual(await goods(), before);
    const swapped = await ask("SELECT souqak.place_order($1,$2,$3::jsonb) AS answer", [randomUUID(), seen.review, ticked({ ...one, optionId: small })]);
    assert.equal(swapped.outcome, "changed", "a size that was not reviewed is not ordered");
    assert.deepEqual((await read()).items.length, 3);
  });

  await t.test("a paid order sells each combination, and cancelling a part returns it", async () => {
    const order = await place();
    assert.equal((await pay(order.id, "succeeded")).outcome, "ok");
    assert.deepEqual(await goods(), [[3, 0], [1, 0]]);
    assert.deepEqual((await read()).items, []);
    await admin("UPDATE souqak.shopper_order_stores SET status='cancelled' WHERE order_id=$1 AND merchant_id='shop-a'",
      [order.id]);
    assert.deepEqual(await goods(), before);
    assert.deepEqual(await plain(), shelf);
  });

  await t.test("a combination that ran out stops the order and leaves nothing behind", async () => {
    await put(medium, 2);
    await admin("UPDATE souqak.product_combinations SET on_hand=1 WHERE id=$1", [medium]);
    const seen = await review();
    assert.equal(seen.review.review, null);
    assert.deepEqual(seen.review.lines.map(l => l.availability), ["insufficient"]);
    const placed = await ask("SELECT souqak.place_order($1,$2,$3::jsonb) AS answer", [randomUUID(), "x", choice]);
    assert.equal(placed.outcome, "changed");
    assert.deepEqual(await goods(), [[5, 0], [1, 0]]);
    await clearBasket(person, (await read()).revision);
  });

  await t.test("options that come after the product was put in the basket: choose, and nothing to pay", async () => {
    const without = "UPDATE souqak.product_combinations SET retired_at=";
    await admin(`${without}now()`);
    await admin("UPDATE inventory.stock SET on_hand=9 WHERE product_id='shop-a-cup'");
    assert.equal((await put(null, 2)).ok, true);
    assert.equal((await put(null, 1, "shop-b-cup")).ok, true);
    const words = async () => {
      const basket = await read(), { review: seen } = await review();
      const order = seen.lines.map(l => [l.slug, l.availability]).sort();
      assert.deepEqual(basket.items.map(i => [i.slug, i.availability]), order, "basket and order say the same");
      return { basket, seen, word: basket.items[0].availability };
    };
    const first = await words();
    assert.deepEqual([first.word, first.basket.count, first.seen.review !== null], ["sufficient", 3, true]);

    await admin(`${without}NULL`);
    const now = await words();
    const other = now.basket.items[1];
    assert.deepEqual([now.word, now.basket.count, now.basket.itemsMinor, now.seen.review],
      ["choose", 1, other.priceMinor, null]);
    await admin("UPDATE inventory.stock SET on_hand=0 WHERE product_id='shop-a-cup'");
    assert.equal((await words()).word, "choose", "whatever the stock of the product itself is");
    assert.equal((await put(null, 1)).code, "choose_option");
    assert.equal((await put(null, null)).ok, true, "it can be taken out");
    await clearBasket(person, (await read()).revision);
  });

  await t.test("a retired combination can only be taken out", async () => {
    await put(small, 1);
    await admin("UPDATE souqak.product_combinations SET retired_at=now() WHERE id=$1", [small]);
    const [item] = (await read()).items;
    assert.deepEqual([item.availability, item.priceMinor, item.optionEn], ["unavailable", null, "S"]);
    assert.equal((await put(small, 2)).code, "not_for_sale");
    assert.equal((await put(small, null)).ok, true);
    assert.deepEqual((await read()).items, []);
  });
});
