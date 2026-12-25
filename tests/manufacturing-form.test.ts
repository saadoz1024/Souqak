// S016 to S018: what the form of a manufacturing request sends, refuses and says.
import assert from "node:assert/strict";
import test from "node:test";
import { checkForm, errorsOf, errorWords, fieldsOf, fileProblem, filesAddress, formAddress, formOf, mayRepeat, requestAddress, saveRequest, sizeWords, stepOf, unitsOf, type Factory } from "../lib/manufacturing.ts";
import type { Specification } from "../lib/server/manufacturing.ts";

const maker: Factory = { id: "test-maker", available: true, name: { ar: "مصنع تجريبي", en: "Test maker" } };
const picture = "f-00000000-0000-4000-8000-000000000001", plan = "f-00000000-0000-4000-8000-000000000002";
const before: Specification = { category: { ar: "كراسي", en: "Chairs" }, productType: { ar: "كرسي", en: "Chair" }, sku: "TEST-1", quantity: 100, color: null, sizes: null, print: null, fabric: null,
  notes: null, speed: null, packaging: "basic", requirements: null, wishedOn: "2031-01-02", picture, files: [plan] };

test("a quantity is a whole number, also with Arabic digits, and a comma only stands between thousands", () => {
  assert.deepEqual(["100", " ١٠٠ ", "1,500", "١٬٥٠٠", "10000000"].map(unitsOf), [100, 100, 1500, 1500, 10_000_000]);
  assert.deepEqual(["", "0", "1,5", "1.5", "-3", "10000001", "100 pieces"].map(unitsOf), Array(7).fill(null));
});

test("a word goes out in the language it was written in, and one that was not touched keeps both", () => {
  const empty = { ...formOf(null, [maker], "en"), category: " Tables ", quantity: "20" };
  assert.deepEqual(fieldsOf(empty, [], null, "en").category, { en: "Tables" });
  const kept = fieldsOf({ ...formOf(before, [maker], "ar"), productType: "طاولة" }, [picture, plan], before, "ar");
  assert.deepEqual([kept.category, kept.productType], [before.category, { ar: "طاولة" }]);
});

test("a saved draft loses nothing that this form does not show, and the picture is no second file", () => {
  const kept = fieldsOf(formOf(before, [maker], "ar"), [picture, plan], before, "ar");
  assert.deepEqual([kept.sku, kept.wishedOn, kept.speed, kept.picture, kept.files, kept.factories], ["TEST-1", "2031-01-02", null, picture, [plan], ["test-maker"]]);
});

test("a draft may have gaps, a request that is sent may not", () => {
  const empty = formOf(null, [], "en");
  assert.deepEqual(checkForm(empty, false), {});
  assert.deepEqual(checkForm({ ...empty, quantity: "many" }, false), { quantity: "invalid" });
  assert.deepEqual(checkForm(empty, true), { factories: "required", category: "required", productType: "required", quantity: "required", packaging: "required" });
  assert.deepEqual(checkForm(formOf({ ...before, speed: "fast" }, [{ id: "test-gone", available: false }], "en"), true), { factories: "unavailable" });
});

test("what the server says about a part of a field stands at the field, and nothing else gets a place", () => {
  assert.deepEqual(errorsOf({ "category.en": "required", "factories.0": "unavailable", revision: "invalid", constructor: "invalid" }), { category: "required", factories: "unavailable" });
  assert.deepEqual(["factories", "notes", "packaging", "revision"].map(stepOf), [1, 2, 3, undefined]);
  assert.notEqual(errorWords("factories", "unavailable", "en"), errorWords("files", "unavailable", "en"));
});

test("a file that cannot be taken is refused before it is sent, and only a failed way is repeated", () => {
  const limits = { mediaTypes: ["application/pdf", "image/png"], maxBytes: 1000, maxTotalBytes: null, maxFiles: 2 };
  const say = (type: string, size: number, there = 0) => fileProblem({ type, size }, limits, there);
  assert.deepEqual([say("image/png", 1000), say("text/html", 10), say("image/png", 1001), say("image/png", 0), say("image/png", 10, 2)], [null, "type", "size", "empty", "many"]);
  assert.deepEqual(["unconfirmed", "size"].map(mayRepeat), [true, false]);
  assert.deepEqual([sizeWords(10, "en"), sizeWords(26_214_400, "en")], ["1 KB", "25 MB"]);
});

test("what is written into an address cannot leave its place", () => {
  assert.equal(formAddress("test-store", { factory: "a&store=b" }), "/supplier/manufacturing/new?store=test-store&factory=a%26store%3Db");
  assert.equal(requestAddress("test-store", "../x"), "/supplier/manufacturing/..%2Fx?store=test-store");
  assert.equal(filesAddress("test-store", null), "/api/files/of/test-store/manufacturing-attachment");
});

test("a new request goes to the store, a saved one to itself, and a lost answer is told apart from a refusal", async () => {
  const seen: string[] = [], saved = { id: "test-request", number: "TEST-1", status: "draft", revision: "1" };
  const ask = (id: string | null, answer: () => Response) => saveRequest("test-account", "test-store", { id, wanted: "draft", body: { key: "test-key" } }, async (address, { body }) => { seen.push(address + " " + body); return answer(); });
  assert.deepEqual(await ask(null, () => Response.json({ result: saved }, { status: 201 })), { ok: true, value: saved });
  assert.deepEqual(await ask("test-request", () => Response.json({ error: "stale", revision: "2" }, { status: 409 })), { ok: false, code: "stale", fields: {} });
  assert.deepEqual(await ask("test-request", () => { throw Error("the line is cut"); }), { ok: false, code: "unconfirmed", fields: {} });
  assert.deepEqual(seen.slice(0, 2), ['/api/supplier/manufacturing/test-store {"key":"test-key"}', '/api/supplier/manufacturing/test-store/test-request {"key":"test-key"}']);
});
