// The public search in the database on embedded PostgreSQL. Run with: node --test tests/catalog-search.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { filterProducts } from "../lib/filters.ts";
import { createPublicProducts, publicProducts, searchCatalog } from "../lib/server/catalog-search.ts";
import { shops, value } from "./fixtures/product-options.mjs";

const brands = ["Apple", "Dell", "HP"];
// Forty products as in the app's own search test: 100, 200 ... 4000 riyals, brands and ratings in turn.
const products = Array.from({ length: 40 }, (_, i) => ({
  slug: "p-" + String(i).padStart(2, "0"), name: { ar: "كوب " + i, en: (i % 5 ? "Cup " : "Test product ") + i },
  description: { ar: i % 7 ? "وصف" : "قَهْوَة", en: "Text" }, category: i < 30 ? "home" : "baby",
  brand: brands[i % 3], priceHalalas: (i + 1) * 10000, originalHalalas: i % 4 ? (i + 1) * 10000 : (i + 1) * 12500,
  rating: (i % 10) / 2, store: "shop", image: `/design/p-${String(i).padStart(2, "0")}.webp`,
}));

test("public search", async t => {
  const shop = await shops(t);
  const { db } = shop;
  for (const p of products) {
    await db.query(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar,
      description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      VALUES ($1,'shop-a',$1,true,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,0)`, [p.slug, p.name.ar, p.name.en,
      p.description.ar, p.description.en, p.category, p.brand, p.priceHalalas, p.originalHalalas, p.rating, p.store]);
  }
  await db.query(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar,
    description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
    VALUES ('draft','shop-a','draft',false,'كوب','Cup','x','x','home','Ghost',100,100,5,'shop',0)`);
  const guest = (sql, values) => shop.as(null, sql, values, "");
  const search = query => searchCatalog(guest, new URLSearchParams(query));

  await t.test("the same products in the same order as the app's own filters", async () => {
    for (const query of ["", "q=cup", "q=CUP", "q=قهوه", "category=baby", "store=shop", "store=nobody", "min=500",
      "max=2,500", "min=٥٠٠&max=900", "brand=Dell", "discount=any", "discount=15", "discount=25", "rating=4.5",
      "rating=3", "discount=99", "sort=price-desc", "sort=price-asc&q=cup", "sort=rating", "min=abc", "min=5&max=1"]) {
      const params = new URLSearchParams(query);
      // The app's page drops a price it cannot read, and filters with the rest.
      const usable = new URLSearchParams(params);
      const found = await searchCatalog(guest, params);
      if (found.badPrice) for (const name of ["min", "max"]) usable.delete(name);
      const expected = filterProducts(products, usable);
      assert.deepEqual(found.items, expected.slice(0, 18), query);
      assert.equal(found.total, expected.length, query);
    }
  });

  await t.test("pages hold 18, and a page that does not exist leads to a real one", async () => {
    const pages = await Promise.all([1, 2, 3].map(page => search("page=" + page)));
    assert.deepEqual(pages.map(r => [r.total, r.page, r.pages, r.items.length]),
      [[40, 1, 3, 18], [40, 2, 3, 18], [40, 3, 3, 4]]);
    assert.equal(new Set(pages.flatMap(r => r.items.map(p => p.slug))).size, 40);
    for (const [page, real] of [["99", 3], ["0", 1], ["-1", 1], ["x", 1], ["1.5", 1]])
      assert.equal((await search("page=" + page)).page, real, page);
  });

  await t.test("each word must be somewhere, in any order", async () => {
    const found = await search("q=product+test");
    assert.equal(found.total, 8);
    assert.equal((await search("q=apple+test+nothing")).total, 0);
    assert.equal((await search("q=apple+test")).total, 3);
    assert.deepEqual([(await search("q=zzzz")).nothing, (await search("q=cup&max=1")).nothing,
      (await search("q=cup&max=1")).total], [true, false, 0]);
  });

  await t.test("each number is what choosing it would give, with the other filters kept", async () => {
    const query = "category=home&brand=Dell&stars=2&stars=4&max=2500";
    const counts = await search(query);
    const total = async change => {
      const next = new URLSearchParams(query);
      change(next);
      return (await searchCatalog(guest, next)).total;
    };
    for (const { name, count } of counts.brands)
      assert.equal(await total(next => next.set("brand", name)), count, name);
    for (const { level, count } of counts.stars)
      assert.equal(await total(next => next.set("stars", String(level))), count, "stars " + level);
    for (const { limit, count } of counts.discounts)
      assert.equal(await total(next => next.set("discount", limit)), count, limit);
    assert.deepEqual((await search("")).priceCounts, [4, 21, 15]);
    assert.equal((await search("brand=Apple&brand=HP")).total, 27);
  });

  await t.test("the price picture is the app's, and only real brands are listed", async () => {
    const { priceSteps } = await search("");
    // Twelve steps of 325,000 halalas... from the cheapest to the dearest.
    assert.equal(priceSteps.length, 12);
    assert.equal(priceSteps[0].from, 10000);
    assert.equal(priceSteps.reduce((sum, step) => sum + step.count, 0), 40);
    assert.deepEqual((await search("brand=Dell&max=100")).brands.find(b => b.name === "Dell"), { name: "Dell", count: 0 });
    assert.deepEqual((await search("brand=Ghost")).brands.map(b => b.name).includes("Ghost"), false);
    assert.equal((await search("brand=Ghost")).total, 0);
    assert.deepEqual((await search("")).categories.map(c => c.slug), ["baby", "home"]);
    assert.equal((await search("q=zzzz")).priceSteps.length, 0);
  });

  await t.test("attributes: or inside one, and between them, met by one combination", async () => {
    const colour = await shop.term("attribute", ["اللون", "Colour"], { values: [value("أحمر", "Red"), value("أزرق", "Blue")] });
    const size = await shop.term("attribute", ["المقاس", "Size"], { values: [value("ص", "S"), value("م", "M")] });
    const [red, blue] = colour.values.map(v => v.id), [small, medium] = size.values.map(v => v.id);
    const offer = async (price, ...chosen) => {
      const id = await shop.product("published", "owner", price);
      const answer = await shop.options("owner", id, "0", { options: [colour.id, size.id],
        combinations: chosen.map(valueIds => ({ valueIds, priceMinor: price, originalPriceMinor: price,
          sku: null, pictureId: null, onHand: 1 })) });
      assert.equal(answer.outcome, "ok", JSON.stringify(answer));
      return id;
    };
    const redSmall = await offer(5000, [red, small], [blue, medium]);
    const redMedium = await offer(6000, [red, medium]);
    const slugs = async query => (await search(query)).items.map(p => p.slug).sort();
    assert.deepEqual(await slugs("spec=colour:red"), [redSmall, redMedium].sort());
    assert.deepEqual(await slugs("spec=colour:red&spec=colour:blue"), [redSmall, redMedium].sort());
    assert.deepEqual(await slugs("spec=colour:red&spec=size:m"), [redMedium]);
    assert.deepEqual(await slugs("spec=colour:green"), []);
    const found = await search("spec=colour:red&spec=size:m&spec=colour:green");
    const counts = attribute => found.specs.find(s => s.attribute === attribute).values.map(v => [v.value, v.count]);
    assert.deepEqual(counts("colour"), [["red", 1], ["blue", 1]], "the colours of size M, without the unknown one");
    assert.deepEqual(counts("size"), [["s", 1], ["m", 1]], "the sizes that exist in red");
  });

  await t.test("the basket's products: those for sale, never an empty list on failure", async () => {
    const asked = ["p-01", "draft", "p-00", "gone"];
    assert.deepEqual((await publicProducts(guest, asked)).map(p => p.slug), ["p-00", "p-01"]);
    assert.deepEqual((await publicProducts(guest, ["p-00"]))[0], products[0]);
    const origin = "http://127.0.0.1:3000";
    const ask = (query, run = guest) => createPublicProducts(run, origin)(new Request(origin + "/api/catalog/products" + query,
      { headers: { host: "127.0.0.1:3000" } }));
    const good = await ask("?slug=p-02");
    assert.deepEqual([good.status, (await good.json()).result?.length], [200, 1]);
    for (const query of ["", "?slug=A", "?" + Array(101).fill("slug=p-00").join("&")])
      assert.equal((await ask(query)).status, 400, query.slice(0, 20));
    const down = await ask("?slug=p-00", async () => { throw Error("down"); });
    assert.equal(down.status >= 500, true);
    await assert.rejects(searchCatalog(async () => { throw Error("down"); }, new URLSearchParams()));
  });
});
