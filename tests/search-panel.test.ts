import assert from "node:assert/strict";
import { test } from "node:test";
import type { Send } from "../lib/notices.ts";
import { brandsOf, dropTerm, keepTerm, readTerms, searchable, searchPage, shown, suggest } from "../lib/search-panel.ts";

function server(status: number, body: unknown) {
  const asked: { address: string; init: RequestInit }[] = [];
  const send: Send = async (address, init) => { asked.push({ address, init }); return new Response(JSON.stringify(body), { status }); };
  return { asked, send };
}
const item = (slug: string, ar: string | null, en: string | null, brand: string | null = null) => ({ slug, name: { ar, en }, brand });

test("only words that the server takes are searched", () => {
  assert.equal(searchable("  invented   shoe "), "invented shoe");
  for (const nothing of ["", "   ", "!?", "ـــ"]) assert.equal(searchable(nothing), null);
  assert.equal(searchable("x".repeat(300))!.length, 100);
});

test("the address of the results carries only what was chosen", () => {
  assert.equal(searchPage({}), "/search");
  assert.equal(searchPage({ term: "a&b=c", category: "home" }), "/search?category=home&q=a%26b%3Dc");
  assert.equal(searchPage({ category: "", brand: "Invented & Co" }), "/search?brand=Invented+%26+Co");
});

test("suggestions are real products, each name once, in the language they have, and at most six", async () => {
  const items = [item("one", "حذاء مختلق", "Invented shoe"), item("two", "حذاء مختلق", "Other"), item("three", null, "Only English"), item("four", " ", null),
    ...Array.from({ length: 9 }, (_, at) => item("more-" + at, "مختلق " + at, null))];
  const { asked, send } = server(200, { items, count: items.length });
  const found = await suggest("حذاء", "fashion", "ar", send);
  assert.equal(asked[0]!.address, "/api/catalog?" + new URLSearchParams({ q: "حذاء", category: "fashion" }));
  assert.deepEqual(found!.slice(0, 2), [{ slug: "one", name: "حذاء مختلق" }, { slug: "three", name: "Only English" }]);
  assert.equal(found!.length, shown);
});

test("no answer is not the same as no product", async () => {
  assert.deepEqual(await suggest("invented", "", "en", server(200, { items: [], count: 0 }).send), []);
  assert.equal(await suggest("invented", "", "en", server(503, { items: [] }).send), null);
  assert.equal(await brandsOf("home", server(200, { other: 1 }).send), null);
});

test("the brands of a category: each once, sorted, without empty ones", async () => {
  const { asked, send } = server(200, { items: [item("a", null, "A", "Zeta-invented"), item("b", null, "B", "alpha-invented"), item("c", null, "C", "Zeta-invented"), item("d", null, "D", " ")] });
  assert.deepEqual(await brandsOf("home", send), ["alpha-invented", "Zeta-invented"]);
  assert.equal(asked[0]!.address, "/api/catalog?category=home");
});

test("the history is read and changed for one account, one word at a time", async () => {
  const { asked, send } = server(200, { result: { terms: ["invented"] } });
  const options = { account: "account-invented", send };
  assert.deepEqual(await readTerms(options), { ok: true, value: { terms: ["invented"] } });
  await keepTerm("new", options);
  await dropTerm("old", options);
  assert.deepEqual(asked.map(({ init }) => init.body && JSON.parse(String(init.body))), [undefined, { term: "new" }, { remove: "old" }]);
  assert.ok(asked.every(({ init }) => new Headers(init.headers).get("X-Souqak-Account") === "account-invented"));
  assert.equal((await readTerms({ account: null, send: server(200, { result: { terms: [1] } }).send })).ok, false);
});
