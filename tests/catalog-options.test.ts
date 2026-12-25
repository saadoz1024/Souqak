import assert from "node:assert/strict";
import { test } from "node:test";
import { GET as categoriesRoute } from "../app/api/catalog/categories/[store]/route.ts";
import { GET as filtersRoute } from "../app/api/catalog/filters/route.ts";
import { GET as offerRoute } from "../app/api/catalog/options/[slug]/route.ts";
import { POST as optionsRoute } from "../app/api/vendor/product-options/[store]/[product]/route.ts";
import { POST as termRoute } from "../app/api/vendor/taxonomy/[store]/[term]/route.ts";
import { POST as termsRoute } from "../app/api/vendor/taxonomy/[store]/route.ts";
import { availableValues, chooseCombination, matchingSpecs, specCounts, type FilterFacts } from "../lib/option-choice.ts";
import type { Actor } from "../lib/server/catalog-input.ts";
import { createProductOptions, createPublicOptions, saveOptions, validateDetails, validateOptions,
  validateStock } from "../lib/server/product-options.ts";
import { changeTerm, createTaxonomy, createTerm, listTerms, validateTerm } from "../lib/server/taxonomy.ts";

const origin = "http://127.0.0.1:3000";
const uuid = "00000000-0000-4000-8000-00000000000a";
const [term, value, combination, file] = ["t", "a", "v", "f"].map(prefix => `${prefix}-${uuid}`);
const all = ["vendor.taxonomy.read", "vendor.taxonomy.write", "vendor.taxonomy.publish", "vendor.taxonomy.delete",
  "vendor.catalog.read", "vendor.catalog.write", "vendor.stock.write"];

function actor(answer: Record<string, unknown>, permissions = all) {
  const calls: unknown[][] = [];
  const member: Actor = {
    accountId: "user-a", merchantId: "shop-a",
    memberships: [{ userId: "user-a", merchantId: "shop-a", active: true, permissions }],
    query: async (sql, values = []) => { calls.push([sql, ...values]); return { rows: [{ answer }], rowCount: 1 }; },
  };
  return { member, calls };
}

function request(body?: unknown, method = "POST", search = "", from = origin) {
  return new Request(`${origin}/api/x${search}`, {
    method, headers: { host: "127.0.0.1:3000", origin: from, "content-type": "application/json" },
    ...(method === "POST" && { body: JSON.stringify(body) }),
  });
}

test("without a database every new route stays closed", async () => {
  const params = <T>(given: T) => ({ params: Promise.resolve(given) });
  const answers = await Promise.all([
    termsRoute(request({}), params({ store: "shop-a" })),
    termRoute(request({}), params({ store: "shop-a", term })),
    optionsRoute(request({}), params({ store: "shop-a", product: "p" })),
    offerRoute(request(undefined, "GET"), params({ slug: "p" })),
    filtersRoute(request(undefined, "GET")),
    categoriesRoute(request(undefined, "GET"), params({ store: "shop-a" })),
  ]);
  assert.deepEqual(answers.map(found => found.status), [404, 404, 404, 404, 404, 404]);
});

test("a term: every wrong field is named, and only its kind's fields are taken", () => {
  assert.deepEqual(validateTerm({ kind: "attribute", nameAr: " المقاس ", nameEn: "Size",
    values: [{ nameAr: "أزرق", nameEn: "Blue", colour: "#0000FF" }] }), { fields: {
    kind: "attribute", status: "draft", nameAr: "المقاس", nameEn: "Size", descriptionAr: "", descriptionEn: "",
    parentId: null, slug: null, display: "dropdown", forOptions: true, pictureId: null, bannerId: null,
    website: null, values: [{ colour: "#0000ff", nameAr: "أزرق", nameEn: "Blue" }] } });
  assert.deepEqual(validateTerm({ kind: "category", nameEn: "x".repeat(201), display: "buttons", website: "a.com",
    slug: "A b", pictureId: "p1", other: 1 }), { errors: {
    other: "not_supported", display: "not_supported", slug: "invalid", website: "invalid",
    nameEn: "too_long", pictureId: "invalid" } });
  assert.deepEqual(validateTerm({ kind: "attribute", nameAr: "a", nameEn: "a" }), { errors: { values: "required" } });
  assert.deepEqual(validateTerm({ kind: "attribute", nameAr: "a", nameEn: "a", values: [{ nameAr: "x", colour: "red" }, { nameEn: " " }] }),
    { errors: { "values.0.colour": "invalid", "values.1.nameAr": "required" } });
});

test("options, details and stock name the line that is wrong", () => {
  const line = { valueIds: [value], priceMinor: 100 };
  assert.deepEqual(validateOptions({ options: [term], combinations: [line] }), { fields: { options: [term],
    combinations: [{ valueIds: [value], priceMinor: 100, originalPriceMinor: 100, sku: null, pictureId: null }] } });
  assert.deepEqual(validateOptions({ options: [term], combinations: [
    { valueIds: [], priceMinor: 5, originalPriceMinor: 4, currency: "USD", pictureId: file, onHand: -1 }] }),
    { errors: { "combinations.0.valueIds": "invalid", "combinations.0.originalPriceMinor": "below_price",
      "combinations.0.currency": "invalid", "combinations.0.onHand": "invalid" } });
  assert.deepEqual(validateDetails({ sku: " ", warnings: null, categoryId: null }),
    { fields: { categoryId: null, sku: null, warnings: null } });
  assert.deepEqual(validateDetails({ weightGrams: 0, tagIds: ["x"], specifications: [
    { labelAr: "a", labelEn: "a" }, { attributeId: term, valueId: value, yes: true }, { valueId: value }],
    warnings: [{ titleAr: "a" }] }), { errors: {
    weightGrams: "invalid", "tagIds.0": "invalid", "specifications.0.textAr": "required",
    "specifications.1.yes": "not_supported", "specifications.2.attributeId": "required",
    "specifications.2.textAr": "required", "specifications.2.labelAr": "required", "warnings.0.textAr": "required" } });
  assert.deepEqual(validateStock([{ id: combination, onHand: 1 }]),
    { errors: { "stock.0.stockRevision": "required" } });
  assert.deepEqual(validateStock([{ onHand: 4, stockRevision: "0" }]), { lines: [{ id: null, onHand: 4, stockRevision: "0" }] });
  assert.deepEqual(validateStock([{ id: "p-1", onHand: 4, stockRevision: "0" }]), { errors: { "stock.0.id": "invalid" } });
});

test("each action asks for its own right before the database is asked", async () => {
  const { member, calls } = actor({ outcome: "ok" }, ["vendor.catalog.read"]);
  const codes = await Promise.all([
    createTerm(member, {}, uuid), changeTerm(member, term, "delete", "1"), listTerms(member, { kind: "tag" }),
    saveOptions(member, "p", "options", "0", {}), saveOptions(member, "p", "details", "0", {}),
    saveOptions(member, "p", "stock", undefined, []),
  ]);
  assert.deepEqual(codes.map(found => !found.ok && found.code), Array(6).fill("denied"));
  assert.equal(calls.length, 0);
});

test("the database's answers reach the screen in the one form", async () => {
  const send = async (outcome: Record<string, unknown>) => {
    const { member, calls } = actor(outcome);
    const handler = createProductOptions(() => member, origin);
    const answer = await handler(request({ action: "stock", fields: [] }), "shop-a", "p");
    assert.equal(calls.length, 1);
    return [answer.status, await answer.json()];
  };
  assert.deepEqual(await send({ outcome: "ok", product: { a: 1 } }), [200, { result: { a: 1 } }]);
  assert.deepEqual(await send({ outcome: "stale", revision: "3" }), [409, { error: "stale", revision: "3" }]);
  assert.deepEqual(await send({ outcome: "stock_changed", errors: { "stock.0.onHand": "changed" } }),
    [409, { error: "stock_changed", field: "stock.0.onHand" }]);
  assert.deepEqual(await send({ outcome: "invalid", errors: { "stock.0.id": "missing" } }),
    [400, { error: "invalid", fields: { "stock.0.id": "missing" } }]);
  assert.deepEqual(await send({ outcome: "surprise" }), [503, { error: "unavailable" }]);
});

test("routes refuse another origin, nobody signed in and unknown names", async () => {
  const { member, calls } = actor({ outcome: "ok" });
  const terms = createTaxonomy(() => member, origin);
  assert.equal((await terms(request({}, "POST", "", "https://elsewhere.example"), "shop-a")).status, 403);
  assert.equal((await createTaxonomy(() => null, origin)(request(undefined, "GET"), "shop-a")).status, 401);
  assert.equal((await terms(request({ key: uuid, term: {}, store: "shop-b" }), "shop-a")).status, 400);
  assert.equal((await terms(request(undefined, "GET", "?kind=tag&sort=name"), "shop-a")).status, 400);
  assert.equal(calls.length, 0);
  assert.equal((await terms(request({ key: uuid, term: { kind: "tag", nameAr: "a", nameEn: "a" } }), "shop-a")).status, 201);
  assert.equal(calls[0]![1], `t-${uuid}`);
});

test("a guest read that finds nothing is missing, not empty", async () => {
  const guest = createPublicOptions(async () => ({ rows: [{ answer: null }], rowCount: 1 }), origin);
  assert.equal((await guest(request(undefined, "GET"), "product", "p")).status, 404);
  assert.equal((await guest(request(undefined, "GET"), "product", "Not an address")).status, 404);
  assert.equal((await guest(request(undefined, "POST"), "filters")).status, 405);
});

const offer = {
  options: [{ slug: "size", values: [{ id: "s" }, { id: "m" }] }, { slug: "colour", values: [{ id: "blue" }, { id: "red" }] }],
  combinations: [
    { valueIds: ["s", "blue"], soldOut: false }, { valueIds: ["m", "blue"], soldOut: true },
    { valueIds: ["m", "red"], soldOut: false },
  ],
};

test("choosing names one combination or says why not", () => {
  assert.deepEqual(chooseCombination(offer, { size: "s" }), { state: "incomplete", missing: ["colour"] });
  assert.equal(chooseCombination(offer, { size: "s", colour: "blue" }).state, "found");
  assert.equal(chooseCombination(offer, { size: "m", colour: "blue" }).state, "sold_out");
  assert.equal(chooseCombination(offer, { size: "s", colour: "red" }).state, "not_offered");
  assert.deepEqual([...availableValues(offer, { colour: "blue" }, "size")], ["s"]);
  assert.deepEqual([...availableValues(offer, { size: "m", colour: "blue" }, "colour")], ["red"]);
});

test("filters count what choosing would show, and one combination must meet all of it", () => {
  const known = (slug: string, valueSlug: string, position: number) => ({ slug, valueSlug, position,
    nameAr: slug, nameEn: slug, valueAr: valueSlug, valueEn: valueSlug, colour: null });
  const facts: FilterFacts = {
    attributes: [known("size", "m", 2), known("size", "s", 1), known("colour", "blue", 1), known("colour", "red", 2),
      known("fit", "slim", 1)],
    products: [
      { slug: "one", choices: [{ soldOut: false, pairs: ["size:s", "colour:blue"] },
        { soldOut: false, pairs: ["size:m", "colour:red"] }] },
      { slug: "two", choices: [{ soldOut: false, pairs: ["size:m", "colour:blue"] }] },
    ],
  };
  const chosen = new URLSearchParams("spec=size:m&spec=colour:blue");
  assert.deepEqual([...matchingSpecs(facts, chosen)], ["two"]);
  assert.deepEqual([...matchingSpecs(facts, new URLSearchParams())], ["one", "two"]);
  assert.deepEqual(specCounts(facts, chosen).map(group => [group.slug,
    group.values.map(v => [v.value, v.count, v.chosen])]), [
    ["size", [["s", 1, false], ["m", 1, true]]], ["colour", [["blue", 1, true], ["red", 1, false]]]]);
  assert.deepEqual(specCounts(facts, new URLSearchParams(), new Set(["two"])).flatMap(g => g.values.map(v => v.count)),
    [1, 1]);
});

test("a list of terms can start with the oldest, and knows no other order", async () => {
  const sent: Record<string, unknown>[] = [];
  const reader = { accountId: "u", merchantId: "stall", memberships: [{ userId: "u", merchantId: "stall", active: true, permissions: ["vendor.taxonomy.read"] }],
    query: async (_: string, values?: unknown[]) => {
      sent.push(JSON.parse(String(values![0])));
      return { rows: [{ answer: { outcome: "ok", items: [], total: 0 } }], rowCount: 1 };
    } };
  for (const input of [{ kind: "brand" }, { kind: "brand", sort: "oldest" }]) assert.equal((await listTerms(reader, input)).ok, true);
  assert.deepEqual(sent.map(({ sort }) => sort), [null, "oldest"]);
  for (const sort of ["newest", "OLDEST", 1]) {
    assert.deepEqual(await listTerms(reader, { kind: "brand", sort }), { ok: false, code: "invalid", errors: { sort: "invalid" } });
  }
  assert.equal(sent.length, 2, "a wrong order never reaches the database");
});
