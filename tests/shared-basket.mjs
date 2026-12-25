// The basket on the app's one database, on embedded PostgreSQL.
// Run with: node --test tests/shared-basket.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createDatabaseShopperBasketReader } from "../lib/server/shopper-basket-reader.ts";
import { basketListings, changeBasket, clearBasket, readBasket } from "../lib/server/shopper-basket.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

test("basket of a signed-in person", async t => {
  const app = await embeddedApp(t);
  const { admin, auth, a, b, db } = app;
  // What lib/server/request.ts gives a route: the person and their transaction.
  const person = id => ({ accountId: id, transaction: work => db.transaction({ personId: id }, work) });
  const alice = person(a.id);
  const bob = person(b.id);
  const quantity = (slug, count, selection) => ({ type: "quantity", slug, quantity: count, ...selection && { selection } });
  const save = (slug, saved) => ({ type: "save", slug, saved });
  const value = async answer => {
    const result = await answer;
    assert.equal(result.ok, true, JSON.stringify(result));
    return result.value;
  };
  const cupA = { productId: "shop-a-cup", merchantId: "shop-a" };
  const cupB = { productId: "shop-b-cup", merchantId: "shop-b" };
  const empty = { revision: "0", currency: "SAR", items: [], count: 0, itemsMinor: 0, savingsMinor: 0 };
  const stored = async () => admin(`SELECT account_id, slug, quantity, saved FROM souqak.shopper_items
    ORDER BY account_id, slug`);
  const revisions = async () => Object.fromEntries(
    (await admin("SELECT account_id, revision::int FROM souqak.shopper_baskets")).map(r => [r.account_id, r.revision]));

  await t.test("a new basket is empty, and a first item carries what the screen shows", async () => {
    assert.deepEqual(await value(readBasket(alice)), empty);
    assert.deepEqual(await value(changeBasket(alice, "0", quantity("shop-a-cup", 2))), {
      revision: "1", currency: "SAR", count: 2, itemsMinor: 202, savingsMinor: 18,
      items: [{
        slug: "shop-a-cup", ...cupA, nameAr: "a", nameEn: "b", storeName: "store", storeAr: "store", storeEn: "store",
        storeVerified: false, storeLogo: null, image: "/design/shop-a-cup.webp", priceMinor: 101, originalPriceMinor: 110,
        quantity: 2, saved: false, availability: "sufficient",
      }],
    });
    const more = await value(changeBasket(alice, "1", quantity("shop-a-cup", 8)));
    assert.equal(more.items[0].availability, "insufficient");
    // Pieces held for somebody's unpaid order are not available, as in checkout.
    await admin("UPDATE inventory.stock SET held = on_hand WHERE product_id = 'shop-a-cup'");
    assert.equal((await value(readBasket(alice))).items[0].availability, "out-of-stock");
    await admin("UPDATE inventory.stock SET held = 0 WHERE product_id = 'shop-a-cup'");
    assert.equal((await value(changeBasket(alice, "2", save("shop-b-cup", true)))).items[1].availability, null);
  });

  await t.test("a person reaches only their own basket, on the server and in the database", async () => {
    assert.deepEqual(await value(readBasket(bob)), empty);
    await value(clearBasket(bob, "0"));
    assert.equal((await value(readBasket(alice))).count, 8, "clearing one basket leaves the other");
    const rows = await db.query({ personId: b.id }, "SELECT * FROM souqak.shopper_items");
    assert.deepEqual(rows.rows, []);
    const changed = await db.query({ personId: b.id },
      "UPDATE souqak.shopper_items SET quantity = 1 WHERE account_id = $1", [a.id]);
    assert.equal(changed.rowCount ?? 0, 0);
    await assert.rejects(db.query({ personId: b.id },
      "INSERT INTO souqak.shopper_baskets(account_id) VALUES ($1)", [a.id]), { code: "42501" });
    // A person the database does not know, and an ID that says another person than the transaction.
    assert.deepEqual(await readBasket(person("nobody-here")), { ok: false, code: "denied" });
    assert.deepEqual(await readBasket({ accountId: a.id, transaction: bob.transaction }), { ok: false, code: "denied" });
    assert.deepEqual(await readBasket(person("Not An Id")), { ok: false, code: "denied" });
  });

  await t.test("wrong input says which field, and changes nothing", async () => {
    const before = await stored();
    for (const [revision, change, errors] of [
      [undefined, quantity("shop-a-cup", 1), { revision: "required" }],
      ["-1", quantity("shop-a-cup", 1), { revision: "invalid" }],
      ["3", undefined, { change: "required" }],
      ["3", { type: "other" }, { change: "invalid" }],
      ["3", quantity("Cup", 1), { slug: "invalid" }],
      ["3", quantity("shop-a-cup", 0), { quantity: "invalid" }],
      ["3", quantity("shop-a-cup", 100), { quantity: "invalid" }],
      ["3", { type: "quantity", slug: "shop-a-cup" }, { quantity: "required" }],
      ["3", save("shop-a-cup", 1), { saved: "invalid" }],
      ["3", quantity("shop-a-cup", 1, { productId: "x" }), { selection: "invalid" }],
      ["3", { ...quantity("shop-a-cup", 1), accountId: b.id }, { change: "invalid" }],
      ["3", { type: "merge", id: randomUUID(), items: [] }, { items: "invalid" }],
      ["3", { type: "merge", id: randomUUID(), items: [{ slug: "shop-a-cup", quantity: 1, saved: false }] },
        { selection: "required" }],
    ]) assert.deepEqual(await changeBasket(alice, revision, change), { ok: false, code: "invalid", errors },
      JSON.stringify(change));
    assert.deepEqual(await clearBasket(alice, 3), { ok: false, code: "invalid", errors: { revision: "invalid" } });
    assert.deepEqual(await basketListings(alice, []), { ok: false, code: "invalid", errors: { slugs: "invalid" } });
    assert.deepEqual(await stored(), before);
  });

  await t.test("double click, edit conflict and a product that is not for sale leave nothing behind", async () => {
    const [items, versions] = [await stored(), await revisions()];
    const twice = await Promise.all([1, 2].map(() => changeBasket(alice, "3", quantity("shop-a-cup", 3))));
    assert.deepEqual(twice.map(r => r.ok ? r.value.revision : r), ["4", { ok: false, code: "stale", revision: "4" }]);
    await value(changeBasket(alice, "4", quantity("shop-a-cup", 8)));
    assert.deepEqual(await clearBasket(alice, "4"), { ok: false, code: "stale", revision: "5" });
    assert.deepEqual(await stored(), items);
    assert.equal((await revisions())[a.id], versions[a.id] + 2);
    for (const slug of ["shop-a-draft", "no-such-thing"])
      assert.deepEqual(await changeBasket(alice, "5", quantity(slug, 1)), { ok: false, code: "not_for_sale", field: slug });
    assert.deepEqual(await changeBasket(alice, "5", quantity("shop-a-cup", 1, cupB)),
      { ok: false, code: "not_for_sale", field: "shop-a-cup" });
    // A write from stale content on a basket that was never written.
    assert.equal((await changeBasket(person(b.id), "9", quantity("shop-a-cup", 1))).code, "stale");
    assert.deepEqual(await stored(), items);
    assert.equal((await revisions())[a.id], 5);
  });

  await t.test("merge after showing the listings, only once", async () => {
    const { listings } = await value(basketListings(bob, ["shop-b-cup", "shop-a-cup", "shop-a-draft", "gone"]));
    assert.deepEqual(listings.map(l => [l.slug, l.productId, l.merchantId, l.priceMinor]),
      [["shop-a-cup", "shop-a-cup", "shop-a", 101], ["shop-b-cup", "shop-b-cup", "shop-b", 101]]);
    const merge = { type: "merge", id: randomUUID(), items: [
      { slug: "shop-a-cup", quantity: 2, saved: false, selection: cupA },
      { slug: "shop-b-cup", quantity: null, saved: true, selection: cupB },
    ] };
    const merged = await value(changeBasket(bob, "1", merge));
    assert.deepEqual([merged.revision, merged.count], ["2", 2]);
    assert.deepEqual(await changeBasket(bob, "2", merge), { ok: false, code: "used" });
    assert.deepEqual(await changeBasket(alice, "5", merge), { ok: false, code: "used" });
    assert.equal((await revisions())[a.id], 5);
  });

  await t.test("a product taken off sale can only be removed, and clearing keeps what is saved", async () => {
    await value(changeBasket(alice, "5", save("shop-a-cup", true)));
    await admin("UPDATE souqak.products SET published = false WHERE id = 'shop-a-cup'");
    const gone = (await value(readBasket(alice))).items[0];
    assert.deepEqual([gone.nameEn, gone.image, gone.priceMinor, gone.quantity, gone.availability],
      [null, null, null, 8, "unavailable"]);
    assert.deepEqual(await changeBasket(alice, "6", quantity("shop-a-cup", 1)),
      { ok: false, code: "not_for_sale", field: "shop-a-cup" });
    const cleared = await value(clearBasket(alice, "6"));
    assert.deepEqual([cleared.revision, cleared.count, cleared.items.map(i => [i.slug, i.quantity, i.saved])],
      ["7", 0, [["shop-a-cup", null, true], ["shop-b-cup", null, true]]]);
    const removed = await value(changeBasket(alice, "7", save("shop-a-cup", false)));
    assert.deepEqual(removed.items.map(i => i.slug), ["shop-b-cup"]);
    await admin("UPDATE souqak.products SET published = true WHERE id = 'shop-a-cup'");
  });

  await t.test("an unanswered COMMIT is unconfirmed, never a failure", async () => {
    app.loseNextCommit = true;
    assert.deepEqual(await changeBasket(alice, "8", quantity("shop-a-cup", 1)), { ok: false, code: "unconfirmed" });
    // It was saved, which the person finds out by reading.
    assert.equal((await value(readBasket(alice))).revision, "9");
  });

  await t.test("the reader of the older sign-in runs on the same database", async () => {
    const read = createDatabaseShopperBasketReader(auth, () => true, db);
    assert.deepEqual((await read(a.session)).items.map(i => i.slug), ["shop-a-cup", "shop-b-cup"]);
  });
});
