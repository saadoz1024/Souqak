// "New arrivals" and the picture of a category, with and without Souqak's approval, on embedded PostgreSQL.
// Every step is a function that the screens use. Run with: node --test tests/store-arrivals.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { decideListing, setListingReview } from "../lib/server/listings.ts";
import { changeProduct, createProduct } from "../lib/server/products.ts";
import { publicArrivals, publicStore, publishPage, savePage } from "../lib/server/store-settings.ts";
import { openDatabase } from "./fixtures/settings-database.mjs";

// The switch of lib/server/access-switches.ts, off by default.
process.env.SOUQAK_PUBLIC_STORES = "1";

const rights = ["vendor.store.read", "vendor.store.write", "vendor.store.publish",
  "vendor.catalog.read", "vendor.catalog.write", "vendor.catalog.publish"];
const granted = ["staff.listing.review", "staff.listing.manage"];
const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };

test("a product is new from the day shoppers first see it", async t => {
  const { db, as, member, guest } = await openDatabase({ owner: ["stall", rights] });
  t.after(() => db.close());
  await db.query("INSERT INTO souqak.identities (user_id) VALUES ('judge')");
  await db.query("INSERT INTO souqak.staff VALUES ('judge',true,$1)", [granted]);
  const owner = member("owner");
  const judge = { accountId: "judge", granted, query: (sql, values) => as("judge", null, sql, values) };
  good(await savePage(owner, "0", { profile: { handle: "stall", name: { ar: "كشك", en: "Stall" } } }));
  good(await publishPage(owner, "1"));

  const names = new Map();
  const words = name => ({ nameAr: name, nameEn: name, descriptionAr: "وصف", descriptionEn: "Fictional", priceMinor: 1200, currency: "SAR" });
  const make = async name => {
    const product = good(await createProduct(owner, words(name), randomUUID()));
    names.set(product.slug, name);
    return product;
  };
  const change = async (product, step, fields) => good(await changeProduct(owner, product.id, step, product.revision, fields));
  const decide = async (product, action, reason) => good(await decideListing(judge, product.id, product.revision, action, reason));
  const arrivals = async () => {
    const { total, products } = good(await publicArrivals(guest, "stall", null, 1));
    assert.equal(total, products.length);
    return products.map(one => names.get(one.slug));
  };
  /** The product whose picture stands for the category. A new product has no category of its own yet, so there is one. */
  const onCard = async () => {
    const { categories } = good(await publicStore(guest, "stall"));
    assert.equal(categories.length, 1);
    return names.get(categories[0].image.match(/^\/design\/(.+)\.webp$/)[1]);
  };
  const steps = async product => (await db.query(
    "SELECT action FROM souqak.product_history WHERE product_id = $1 ORDER BY id", [product.id])).rows.map(row => row.action);
  const daysPass = (product, days) => db.query(
    "UPDATE souqak.product_history SET at = at - make_interval(days => $2) WHERE product_id = $1", [product.id, days]);

  let lamp, cup;
  await t.test("the store publishes it itself", async () => {
    lamp = await change(await make("Lamp"), "publish");
    assert.deepEqual(await steps(lamp), ["create", "publish"]);
    assert.deepEqual(await arrivals(), ["Lamp"]);
    assert.equal(await onCard(), "Lamp");
    await daysPass(lamp, 10);
  });

  await t.test("Souqak approves it: new from then on, not while it waits", async () => {
    good(await setListingReview(judge, true));
    cup = await change(await make("Cup"), "publish");
    assert.equal(cup.status, "waiting");
    assert.deepEqual(await arrivals(), ["Lamp"]);
    cup = await decide(cup, "approve");
    assert.deepEqual(await steps(cup), ["create", "send", "approve"]);
    assert.deepEqual(await arrivals(), ["Cup", "Lamp"]);
    assert.equal(await onCard(), "Cup");
  });

  await t.test("a refused product is not new", async () => {
    await decide(await change(await make("Plate"), "publish"), "refuse", "Blurred picture");
    assert.deepEqual(await arrivals(), ["Cup", "Lamp"]);
  });

  await t.test("new words need a second approval, and do not make an old product new", async () => {
    await daysPass(cup, 31);
    assert.deepEqual(await arrivals(), ["Lamp"]);
    names.set(cup.slug, "Tall cup");
    cup = await change(cup, "edit", words("Tall cup"));
    assert.equal(cup.status, "waiting");
    cup = await decide(cup, "approve");
    assert.deepEqual(await steps(cup), ["create", "send", "approve", "edit", "approve"]);
    assert.deepEqual(await arrivals(), ["Lamp"]);
    assert.equal(await onCard(), "Lamp");
  });

  await t.test("published by the store long ago, hidden, now approved: not new either", async () => {
    await daysPass(lamp, 21);
    lamp = await decide(await change(await change(lamp, "unpublish"), "publish"), "approve");
    assert.deepEqual(await steps(lamp), ["create", "publish", "unpublish", "send", "approve"]);
    assert.deepEqual(await arrivals(), []);
  });
});
