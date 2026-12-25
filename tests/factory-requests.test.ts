// F002 and F003, what a factory was asked to make: the addresses of the list, the quote, the refusal, the plan and the handover.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { errorWords, groups, groupWords, mayPlan, mayQuote, mostSteps, nextStep, offerWords, planOf, quoteOf, readHandover, readPlan, readQuote, readReason, readRequests, requestAddress, requestsAddress, requestsQuery, underWay } from "../lib/factory-requests.ts";
import { changeManufacturing, listManufacturing, type Batch, type FactoryRequest, type Offer } from "../lib/server/manufacturing.ts";
import type { Member } from "../lib/server/request.ts";

const id = "00000000-0000-4000-8000-000000000001", sql = readFileSync(new URL("../db/migrations/2026-12-24-20-manufacturing.sql", import.meta.url), "utf8");
const read = (query: string) => readRequests(new URLSearchParams(query));
const states = Object.keys(offerWords) as Offer["status"][];
/** The words between quotes in the database's own text. */
const listed = (pattern: RegExp) => [...(pattern.exec(sql)?.[1] ?? assert.fail(String(pattern))).matchAll(/'(\w+)'/g)].map(([, name]) => name!);

/** A factory that may do everything. What reaches the database is kept. */
function maker() {
  const asked: unknown[] = [];
  const member: Member = {
    accountId: "test-account", merchantId: "test-store",
    memberships: [{ userId: "test-account", merchantId: "test-store", active: true, permissions: ["factory.request.read", "factory.request.quote", "factory.request.reject", "factory.production.plan", "factory.production.handover"] }],
    query: async (_, values = []) => { asked.push(JSON.parse(String(values.at(-1)))); return { rows: [{ answer: { outcome: "ok" } }], rowCount: 1 }; },
    transaction: async () => assert.fail("one statement is enough"),
  };
  return { member, asked };
}
/** The fields of a form as the server passes them on, after its own checks. */
async function taken(action: string, form: ReturnType<typeof readPlan>) {
  assert.ok("fields" in form, JSON.stringify(form));
  const { member, asked } = maker(), answer = await changeManufacturing("factory", member, id, { action, key: id, revision: "1", ...form.fields });
  assert.ok(answer.ok, JSON.stringify(answer));
  return asked[0];
}
const wrong = (form: ReturnType<typeof readPlan>) => "errors" in form ? form.errors : assert.fail("nothing is wrong: " + JSON.stringify(form));

const both = { ar: "قص", en: "Cutting" }, batch = {
  id, number: 1, status: "planned", revision: "3", quantity: 120, plannedOn: "2027-01-12",
  steps: [{ number: 1, name: both, line: "Line A", startsOn: "2027-01-05", endsOn: "2027-01-08" }, { number: 2, name: { ar: "", en: "Packing" }, line: null, startsOn: "2027-01-09", endsOn: "2027-01-12" }],
} as Batch;

test("an address counts only with a group, a month and a product that the server takes", async () => {
  assert.deepEqual(read(""), { search: "", stage: "", page: "1", size: "20", month: "", sku: "" });
  assert.deepEqual(read("search=%20noor%0A&status=review&month=2026-12&sku=%20chair-1%0A&page=3&size=50"), { search: "noor", stage: "review", page: "3", size: "20", month: "2026-12", sku: "chair-1" });
  for (const status of ["rejected", "closed", "NEW", "constructor", "new,review"]) assert.equal(read("status=" + status).stage, "", status);
  for (const month of ["2026-13", "2026-00", "2026-1", "1926-12", "2026-12-01", "x2026-12"]) assert.equal(read("month=" + month).month, "", month);
  assert.equal(read("sku=" + "a".repeat(70)).sku.length, 64);
  // The longest words and each group, asked for real: the server refuses an unknown one with 400.
  for (const group of groups) {
    const { member, asked } = maker(), now = read(`status=${group}&month=2026-12&page=99999&search=${"b".repeat(120)}&sku=${"a".repeat(70)}`);
    assert.ok((await listManufacturing("factory", member, requestsQuery(now))).ok, group);
    assert.deepEqual(asked, [{ status: group, q: "b".repeat(100), month: "2026-12", page: "99999", sku: "a".repeat(64) }]);
  }
});

test("a change starts again at page 1 and keeps the month and the product, a page number loses nothing", () => {
  const now = read("search=noor&status=review&month=2026-12&sku=chair-1&page=3"), to = (change = {}) => requestsAddress("test-store", now, change), start = "/factory/requests?store=test-store";
  assert.equal(to({ stage: "new" }), start + "&search=noor&status=new&month=2026-12&sku=chair-1");
  assert.equal(to({ page: "4" }), start + "&search=noor&status=review&page=4&month=2026-12&sku=chair-1");
  assert.equal(to({ month: "", sku: "a&status=new" }), start + "&search=noor&status=review&sku=a%26status%3Dnew");
  assert.equal(to({ search: "", stage: "", month: "", sku: "" }), start);
  assert.deepEqual(read(to({ page: "4" }).split("?")[1]!), { ...now, page: "4" });
  assert.deepEqual([now, read("")].map(one => String(requestsQuery(one))), ["q=noor&status=review&page=3&month=2026-12&sku=chair-1", "page=1"]);
  assert.equal(requestAddress("test-store", "../x"), "/factory/requests/..%2Fx?store=test-store");
});

test("every state of the database has its words, and each one is found through a group of the list", () => {
  const kept = listed(/CREATE TABLE manufacturing\.offers[^;]*?CHECK \(status IN \(([^)]+)\)/), over = listed(/WHEN o\.status IN \(([^)]+)\) THEN 'cancelled' ELSE 'progress'/);
  assert.deepEqual([...states].sort(), [...kept].sort());
  assert.deepEqual([...underWay].sort(), kept.filter(status => !["new", "completed", ...over].includes(status)).sort());
  assert.deepEqual([...groups].sort(), [...kept.filter(status => !over.includes(status)), "progress", "cancelled"].sort());
  for (const status of [...underWay, "new", "completed"] as const) if (status !== "progress" && status !== "cancelled") assert.equal(groupWords[status], offerWords[status], status);
  const arabic = /[\u0600-\u06ff]/, all = [...Object.values(groupWords), ...Object.values(offerWords)];
  for (const [ar, en] of all) assert.ok(arabic.test(ar) && !arabic.test(en), `${ar} / ${en}`);
  assert.deepEqual([0, 1].map(lang => new Set(states.map(status => offerWords[status][lang])).size), [states.length, states.length]);
});

test("a request can be priced or refused exactly as long as the database allows it", () => {
  const open = listed(/'review', 'ready', 'quote', 'reject'\) THEN\s+IF offer\.status NOT IN \(([^)]+)\)/);
  assert.deepEqual(states.filter(mayQuote).sort(), [...open].sort());
});

test("a quote starts from the last one, and a first one from the quantity that was asked for", () => {
  const start = (quote: object | null, quantity: number | null = 500) => quoteOf({ quote, specification: { quantity } } as FactoryRequest);
  assert.deepEqual([start(null), start(null, null)], [{ quantity: "500", total: "", readyOn: "", notes: "" }, { quantity: "", total: "", readyOn: "", notes: "" }]);
  assert.deepEqual(start({ quantity: 450, totalMinor: 125050, readyOn: "2027-01-10", notes: null }), { quantity: "450", total: "1250.50", readyOn: "2027-01-10", notes: "" });
});

test("a quote reaches the server whole, in Arabic or English digits", async () => {
  const quote = (change = {}) => readQuote({ quantity: "٥٠٠", total: "1,250.5", readyOn: "2027-01-10", notes: " two\nlines ", ...change }, "2027-01-10");
  assert.deepEqual(await taken("quote", quote()), { quantity: 500, totalMinor: 125050, currency: "SAR", readyOn: "2027-01-10", notes: "two\nlines" });
  assert.deepEqual(await taken("quote", quote({ total: "٠٫٠١", notes: "  " })), { quantity: 500, totalMinor: 1, currency: "SAR", readyOn: "2027-01-10" });
  assert.deepEqual(wrong(quote({ quantity: " ", total: "", readyOn: "" })), { quantity: "required", totalMinor: "required", readyOn: "required" });
  assert.deepEqual(wrong(quote({ quantity: "1.5", total: "0", readyOn: "2027-01-09" })), { quantity: "invalid", totalMinor: "invalid", readyOn: "past" });
  assert.deepEqual(wrong(quote({ quantity: "10000001", total: "-5" })), { quantity: "invalid", totalMinor: "invalid" });
});

test("a refusal needs its reason, on the screen as on the server", async () => {
  assert.deepEqual(await taken("reject", readReason(" No line\nis free ")), { reason: "No line\nis free" });
  assert.deepEqual(wrong(readReason(" \n")), { reason: "required" });
  const { member, asked } = maker(), answer = await changeManufacturing("factory", member, id, { action: "reject", key: id, revision: "1" });
  assert.deepEqual([answer, asked], [{ ok: false, code: "invalid", errors: { reason: "required" } }, []]);
});

test("what is left can be planned as long as the database allows it", () => {
  const open = listed(/IF offer\.status NOT IN \(([^)]+)\) THEN\s+RETURN jsonb_build_object\('outcome', 'status', 'status', offer\.status\);\s+END IF;\s+IF batch\.id/);
  assert.deepEqual(states.filter(status => mayPlan({ status, unplanned: 1 })).sort(), [...open].sort());
  assert.deepEqual([0, null].map(unplanned => mayPlan({ status: "accepted", unplanned })), [false, false]);
});

test("only the first unfinished step can move, and none once the batch is ready", () => {
  const after = (status: Batch["status"], ...finished: (string | null)[]) => nextStep({ status, steps: finished.map((finishedAt, n) => ({ ...batch.steps[0]!, number: n + 1, finishedAt })) });
  assert.deepEqual([after("planned", null, null), after("started", "2027-01-06", null), after("started", "2027-01-06", "2027-01-07")], [1, 2, undefined]);
  for (const status of ["ready", "handed_over", "received", "dropped"] as const) assert.equal(after(status, null), undefined, status);
});

test("a plan starts with what is not planned yet, and a changed one with its own steps in the reader's language", () => {
  assert.deepEqual(planOf(null, 80, "en", "2027-01-05"), { quantity: "80", steps: [{ name: "", line: "", startsOn: "2027-01-05", endsOn: "" }] });
  const lines = [{ line: "Line A", startsOn: "2027-01-05", endsOn: "2027-01-08" }, { line: "", startsOn: "2027-01-09", endsOn: "2027-01-12" }];
  // The second name has an empty Arabic word: the English one is shown.
  assert.deepEqual(planOf(batch, 80, "ar"), { quantity: "120", steps: [{ name: "قص", ...lines[0] }, { name: "Packing", ...lines[1] }] });
  assert.equal(planOf(batch, 80, "en").steps[0]!.name, "Cutting");
});

test("a name that was not touched keeps both languages, a new one is sent in the language of the page", async () => {
  const now = planOf(batch, 80, "en"), change = (steps: object[]) => readPlan({ quantity: "1,200", steps: steps as typeof now.steps }, batch, "en"), [first, second] = now.steps;
  assert.deepEqual(change([first!, second!]), { fields: { batch: id, quantity: 1200, steps: [{ name: both, line: "Line A", startsOn: "2027-01-05", endsOn: "2027-01-08" }, { name: { ar: "", en: "Packing" }, startsOn: "2027-01-09", endsOn: "2027-01-12" }] } });
  assert.deepEqual(change([{ ...first, name: " Sewing ", line: " " }]), { fields: { batch: id, quantity: 1200, steps: [{ name: { en: "Sewing" }, startsOn: "2027-01-05", endsOn: "2027-01-08" }] } });
  assert.deepEqual(readPlan({ quantity: "80", steps: [{ ...first!, name: "قص", line: "" }] }, null, "ar"), { fields: { quantity: 80, steps: [{ name: { ar: "قص" }, startsOn: "2027-01-05", endsOn: "2027-01-08" }] } });
  assert.deepEqual(await taken("plan", change(Array(mostSteps).fill(first))), { batch: id, quantity: 1200, steps: Array(mostSteps).fill({ name: both, line: "Line A", startsOn: "2027-01-05", endsOn: "2027-01-08" }) });
});

test("each wrong field of a plan is named by its step, as the server names it", async () => {
  const good = { name: "Cutting", line: "", startsOn: "2027-01-05", endsOn: "2027-01-05" }, form = { quantity: "0", steps: [good, { ...good, name: " ", endsOn: "2027-01-04" }, { ...good, startsOn: "", endsOn: "" }] };
  assert.deepEqual(wrong(readPlan(form, null, "en")), { quantity: "invalid", "steps.1.name": "required", "steps.1.endsOn": "order", "steps.2.startsOn": "required", "steps.2.endsOn": "required" });
  const { member } = maker(), steps = form.steps.map(({ line: _, ...step }) => ({ ...step, name: step.name.trim() ? both : null }));
  const answer = await changeManufacturing("factory", member, id, { action: "plan", key: id, revision: "1", quantity: 1, steps });
  assert.deepEqual(!answer.ok && "errors" in answer && answer.errors, { "steps.1.name": "required", "steps.2.startsOn": "required", "steps.2.endsOn": "required" });
});

test("no more is handed over than the batch holds", async () => {
  assert.deepEqual(await taken("handover", readHandover(batch, { quantity: "١٢٠", notes: " " })), { batch: id, quantity: 120 });
  assert.deepEqual(await taken("handover", readHandover(batch, { quantity: "1", notes: " two boxes " })), { batch: id, quantity: 1, notes: "two boxes" });
  assert.deepEqual(["121", "0", ""].map(quantity => wrong(readHandover(batch, { quantity, notes: "" })).quantity), ["too_high", "invalid", "required"]);
});

test("each error of a field says what to do, and an unknown one never shows its code", () => {
  const codes = ["required", "past", "order", "too_high", "too_long"], arabic = /[\u0600-\u06ff]/;
  for (const lang of ["ar", "en"] as const) {
    const said = [...codes, "constructor"].map(code => errorWords(code, lang));
    assert.equal(new Set(said).size, said.length);
    assert.ok(said.every(words => arabic.test(words) === (lang === "ar")), lang);
    assert.equal(errorWords("invalid", lang), said.at(-1));
  }
});
