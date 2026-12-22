// The search page's way to the database: app login, row rules, public view, snapshot, results.
import assert from "node:assert/strict";
import test from "node:test";
import { catalogGet, publicSnapshot } from "../lib/dashboard-server.ts";
import { createDatabase } from "../lib/server/db.ts";
import { searchResults } from "../lib/search-results.ts";
import { addShopProducts } from "./fixtures/shop-products.mjs";
import { openTestPeople } from "./fixtures/test-people.mjs";

test("search reads published products of open stores from the app's database", async t => {
  const origin = "http://127.0.0.1:3999";
  const { as, close } = await openTestPeople({ origin });
  t.after(close);
  const samples = await addShopProducts(as);
  await as(null, `INSERT INTO souqak.products VALUES
    ('closed-lamp','test-closed','closed-lamp',true,'مصباح','Lamp','و','T','home','Brand',1,1,1,'x',1),
    ('draft-lamp','test-one','draft-lamp',false,'مصباح','Lamp','و','T','home','Brand',1,1,1,'x',1)`);

  const headers = new Headers({ host: "127.0.0.1:3999" });
  const get = (query, host = "127.0.0.1:3999") => catalogGet(new Request(origin + "/api/catalog" + query, { headers: { host } }));
  const read = async () => (await publicSnapshot(headers)).query(new URLSearchParams()).items;

  const all = await read();
  const { rows: [{ count }] } = { rows: await as(null, "SELECT count(*)::int AS count FROM souqak.public_catalog") };
  assert.equal(all.length, count);
  assert.ok(samples > 0 && all.length >= samples + 10);
  assert.doesNotMatch(JSON.stringify(all), /closed-lamp|draft-lamp|cost|merchant|published/);
  // The vendor's draft and archived product stay out of the shop.
  for (const hidden of ["test-one-product-11", "test-one-product-12"]) assert.ok(!all.some(p => p.slug === hidden), hidden);

  for (const words of ["Test product", "منتج تجريبي"]) {
    const found = searchResults(all, new URLSearchParams({ q: words, sort: "price-asc" }));
    assert.equal(found.total, 10, words);
    assert.equal(found.items[0].priceHalalas, 1000);
  }
  const pages = searchResults(all, new URLSearchParams()).pages;
  assert.ok(pages > 1);
  const seen = Array.from({ length: pages }, (_, i) => searchResults(all, new URLSearchParams({ page: String(i + 1) })).items).flat();
  assert.equal(new Set(seen.map(p => p.slug)).size, all.length);
  assert.equal(searchResults(all, new URLSearchParams("q=zzzz")).nothing, true);

  const answer = await get("?q=Test+product");
  assert.equal(answer.status, 200);
  assert.equal((await answer.json()).count, 10);
  assert.equal((await get("", "evil.example")).status, 403);

  // A store that closes disappears at the next request.
  await as(null, "UPDATE souqak.stores SET active=false WHERE id='test-one'");
  assert.equal((await read()).length, count - samples - 10);

  globalThis.souqakDatabase = Promise.resolve(createDatabase({
    connect: async () => { throw Error("connection lost"); }, on() {}, async end() {},
  }));
  await assert.rejects(publicSnapshot(headers), /Catalog unavailable/);
  assert.equal((await get("?q=Test")).status, 503, "a failed search is not an empty one");
});
