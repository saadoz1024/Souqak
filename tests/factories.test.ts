// S014 and S015: the addresses, the words that change with a number, and the heart after a lost answer.
import assert from "node:assert/strict";
import test from "node:test";
import { countDays, countFactories, countUnits, factoriesAddress, factoryAddress, heartWords, newRequestAddress, readFactories, setHeart, shown } from "../lib/factories.ts";

const read = (query: string) => readFactories(new URLSearchParams(query));

test("only a usable address counts", () => {
  assert.deepEqual(read(""), { search: "", page: "1", size: "10" });
  assert.deepEqual(read("search=%20wood%0A%20&page=3&size=20"), { search: "wood", page: "3", size: "20" });
  for (const page of ["0", "-1", "1.5", "abc", "999999999"]) assert.equal(read("page=" + page).page, "1");
  assert.equal(read("size=1000").size, "10");
});

test("a long search is cut to what the server takes, without half an emoji", () => {
  assert.equal(read("search=" + "a".repeat(300)).search.length, 100);
  assert.equal(read("search=" + encodeURIComponent("a".repeat(99) + "\u{1F3ED}")).search, "a".repeat(99));
});

test("a change starts again at page 1, a page number does not lose the search", () => {
  const now = read("search=wood&page=3&size=20");
  assert.equal(factoriesAddress("store-a", now, { search: "steel" }), "/supplier/factories?store=store-a&search=steel&size=20");
  assert.equal(factoriesAddress("store-a", now, { page: "4" }), "/supplier/factories?store=store-a&search=wood&page=4&size=20");
  assert.equal(factoriesAddress("store-a", read("")), "/supplier/factories?store=store-a");
});

test("what is written into an address cannot leave its place", () => {
  assert.equal(factoryAddress("store-a", "../x?y"), "/supplier/factories/..%2Fx%3Fy?store=store-a");
  assert.equal(newRequestAddress("store-a", "f&g=1"), "/supplier/manufacturing/new?store=store-a&factory=f%26g%3D1");
  assert.equal(newRequestAddress("store-a"), "/supplier/manufacturing/new?store=store-a");
});

test("one language is enough for a name", () => {
  assert.equal(shown({ ar: "مصنع مخترع", en: "" }, "en"), "مصنع مخترع");
  assert.equal(shown({ ar: " ", en: "Invented factory" }, "ar"), "Invented factory");
  assert.equal(shown(null, "ar"), "");
});

test("the Arabic word changes with the number", () => {
  assert.deepEqual([1, 2, 3, 10, 11, 99, 100, 103].map(n => countDays(n, "ar")),
    ["يوم واحد", "يومان", "3 أيام", "10 أيام", "11 يومًا", "99 يومًا", "100 يوم", "103 أيام"]);
  assert.deepEqual([1, 2, 1000].map(n => countDays(n, "en")), ["1 day", "2 days", "1,000 days"]);
  assert.equal(countFactories(12, "ar"), "12 مصنعًا");
  assert.equal(countUnits(100, "ar"), "100 قطعة");
});

test("a heart is asked once more only when nobody knows whether it was saved", async () => {
  const sent: { address: string; body: unknown; account: string | null }[] = [];
  const answering = (...answers: (Response | null)[]) => async (address: string, init: RequestInit) => {
    sent.push({ address, body: JSON.parse(String(init.body)), account: new Headers(init.headers).get("X-Souqak-Account") });
    const next = answers.shift();
    if (!next) throw Error("the line is dead");
    return next;
  };
  const saved = await setHeart("invented-account", "store-a", "factory-a", true, answering(null, Response.json({ result: { favorite: true } })));
  assert.equal(saved.ok, true);
  assert.deepEqual(sent, Array(2).fill({ address: "/api/supplier/favorite-factories/store-a", body: { factory: "factory-a", favorite: true }, account: "invented-account" }));
  sent.length = 0;
  const refused = await setHeart("invented-account", "store-a", "factory-a", true, answering(Response.json({ error: { code: "denied" } }, { status: 403 })));
  assert.equal(refused.ok, false);
  assert.equal(sent.length, 1);
  assert.notEqual(heartWords("denied", "en"), heartWords("anything else", "en"));
});
