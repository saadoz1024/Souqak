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
// What the lists add to each: nobody entered a stock number, so everything is sold out.
const marks = { storeId: "shop-a", storeAr: "shop", storeEn: "shop", soldOut: true, hasOptions: false, ratings: 0,
  storeVerified: false, storeLogo: null };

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
      const expected = filterProducts(products, usable).map(p => ({ ...p, ...marks }));
      assert.deepEqual(found.items, expected.slice(0, 18), query);
      assert.equal(found.total, expected.length, query);
    }
  });

  await t.test("a store is chosen by its id, and by the old word until no page sends it", async () => {
    const shopA = { id: "shop-a", ar: "shop", en: "shop" };
    for (const query of ["store=shop-a", "store=shop"]) {
      const found = await search(query);
      assert.deepEqual([found.total, found.store], [40, shopA], query);
    }
    assert.deepEqual((await search("store=shop-a&q=nothing-has-this")).store, shopA, "the filter keeps its name");
    for (const query of ["", "store=nobody"]) assert.equal((await search(query)).store, null, query);
    // Another store writes the first one's id and its word on a product.
    await db.query(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar,
      description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      SELECT slug, 'shop-b', slug, true, 'كوب', 'Cup', 'x', 'x', 'home', 'Dell', 100, 100, 5, word, 0
      FROM (VALUES ('b-id', 'shop-a'), ('b-word', 'shop')) w(slug, word)`);
    assert.equal((await search("store=shop-a")).total, 40, "an id is never read as a word");
    const both = await search("store=shop");
    assert.deepEqual([both.total, both.store], [41, null], "a word that fits two stores names neither");
    assert.deepEqual((await search("store=shop-b")).items.map(p => p.slug), ["b-id", "b-word"]);
    await db.query("DELETE FROM souqak.products WHERE merchant_id = 'shop-b' AND id IN ('b-id', 'b-word')");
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
    assert.deepEqual((await publicProducts(guest, ["p-00"]))[0], { ...products[0], ...marks });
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

  await t.test("the store's name in both languages, and sold out as yes or no", async () => {
    const soldOut = async slug => {
      const [one] = await publicProducts(guest, [slug]);
      const page = (await guest("SELECT souqak.public_product($1) AS answer", [slug])).rows[0].answer;
      assert.equal(one.soldOut, page.soldOut, "the list and the product page agree");
      const listed = (await search("max=60")).items.find(item => item.slug === slug);
      if (listed) assert.equal(listed.soldOut, one.soldOut, "and the search");
      return one.soldOut;
    };
    const plain = await shop.product("published", "owner", 5000);
    assert.equal(await soldOut(plain), true, "a stock number that nobody entered");
    await db.query("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,'shop-a',2,1)", [plain]);
    assert.equal(await soldOut(plain), false);
    await db.query("UPDATE inventory.stock SET held = 2 WHERE product_id = $1", [plain]);
    assert.equal(await soldOut(plain), true, "all pieces are held for orders");

    const size = await shop.term("attribute", ["الطول", "Length"], { values: [value("ق", "Short"), value("ط", "Long")] });
    const chosen = await shop.product("published", "owner", 5000);
    const answer = await shop.options("owner", chosen, "0", { options: [size.id], combinations: size.values.map((v, i) =>
      ({ valueIds: [v.id], priceMinor: 5000, originalPriceMinor: 5000, sku: null, pictureId: null, onHand: i })) });
    assert.equal(answer.outcome, "ok", JSON.stringify(answer));
    assert.equal(await soldOut(chosen), false, "one of two sizes is left");
    await db.query("UPDATE souqak.product_combinations SET held = on_hand WHERE product_id = $1", [chosen]);
    assert.equal(await soldOut(chosen), true);
    // The setting changes only while no goods are on hold.
    await db.query("UPDATE souqak.product_combinations SET held = 0 WHERE product_id = $1", [chosen]);
    await db.query("UPDATE inventory.stock SET held = 0 WHERE product_id = $1", [plain]);
    await db.query("UPDATE souqak.option_settings SET stock_per_option = false");
    assert.equal(await soldOut(chosen), true, "one number for the product, and nobody entered it");
    await db.query("UPDATE souqak.option_settings SET stock_per_option = true");

    // A page that was published gives both names. The word of the filter stays.
    await db.exec(`CREATE OR REPLACE FUNCTION souqak.order_store_name(store text) RETURNS TABLE (name_ar text, name_en text)
      LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS 'SELECT ''أرز'', ''Cedar'''`);
    const [one] = await publicProducts(guest, [plain]);
    assert.deepEqual([one.store, one.storeAr, one.storeEn], ["Shop", "أرز", "Cedar"]);
    const listed = (await search("store=Shop")).items.find(item => item.slug === plain);
    assert.deepEqual([listed.store, listed.storeAr, listed.storeEn], ["Shop", "أرز", "Cedar"]);
    assert.deepEqual((await search("store=shop-a")).store, { id: "shop-a", ar: "أرز", en: "Cedar" });
    assert.ok(!JSON.stringify(one).match(/onHand|on_hand|held/));
    const labels = async slugs => (await guest("SELECT * FROM souqak.public_labels($1::text[])", [slugs])).rows;
    assert.deepEqual(await labels(["draft", "p-trade", "gone"]), [], "nothing about a product that is not for sale");
  });
});
