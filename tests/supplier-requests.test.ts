// A supplier's own manufacturing requests: the addresses of the list, what can be done now, one step, and the words.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Batch, Offer, Side } from "../lib/server/manufacturing.ts";
import { batchWords, countOf, eventStep, eventWords, listAddress, listQuery, lookAgain, makerOf, mayEnd, missingOf, offerWords, readList, stages, stageWords, stepRefusal, takeStep } from "../lib/supplier-requests.ts";

const read = (query: string) => readList(new URLSearchParams(query), stages);
const offer = (status: Offer["status"], ...batches: Batch["status"][]) => ({ status, batches: batches.map(one => ({ status: one })) }) as Offer;

test("an address counts only with a state that this list has, and a list always gives 20", () => {
  assert.deepEqual(read(""), { search: "", stage: "", page: "1", size: "20" });
  assert.deepEqual(read("search=%20chair%0A&status=sent&page=3&size=50"), { search: "chair", stage: "sent", page: "3", size: "20" });
  for (const status of ["quoted", "SENT", "constructor", "sent,draft"]) assert.equal(read("status=" + status).stage, "", status);
  assert.equal(readList(new URLSearchParams("status=quoted"), ["quoted"]).stage, "quoted");
});

test("a change starts again at page 1, a page number loses nothing, and the server is asked with its own names", () => {
  const now = read("search=chair&status=sent&page=3"), to = (change = {}) => listAddress("/supplier/manufacturing", "test-store", now, change);
  assert.equal(to({ stage: "draft" }), "/supplier/manufacturing?store=test-store&search=chair&status=draft");
  assert.equal(to({ page: "4" }), "/supplier/manufacturing?store=test-store&search=chair&status=sent&page=4");
  assert.equal(to({ search: "a&status=draft", stage: "" }), "/supplier/manufacturing?store=test-store&search=a%26status%3Ddraft");
  assert.deepEqual([now, read("")].map(one => String(listQuery(one))), ["q=chair&status=sent&page=3", "page=1"]);
});

test("the factory that makes it is the one whose quote was accepted, until the end", () => {
  for (const status of ["accepted", "production", "completed"] as const) assert.equal(makerOf([offer("closed"), offer(status)])?.status, status);
  assert.equal(makerOf([offer("quoted"), offer("rejected"), offer("closed")]), undefined);
});

test("a request can be ended once something was received and nothing is under way", () => {
  assert.deepEqual([mayEnd(offer("production", "received")), mayEnd(offer("production", "received", "planned", "dropped"))], [true, true]);
  for (const under of ["started", "ready", "handed_over"] as const) assert.equal(mayEnd(offer("production", "received", under)), false, under);
  assert.deepEqual([undefined, offer("accepted"), offer("production", "planned"), offer("completed", "received")].map(mayEnd), [false, false, false, false]);
});

test("what is missing is counted, and numbers that cannot be true give none", () => {
  assert.deepEqual([missingOf(100, 100, 0), missingOf(100, 90, 4), missingOf(100, 0, 0)], [0, 6, 100]);
  assert.deepEqual([missingOf(100, 100, 1), missingOf(100, null, 0), missingOf(100, 0, null)], [null, null, null]);
});

test("a received count may be 0 and is written like every quantity", () => {
  assert.deepEqual(["0", "٠", " 12 ", "١٬٥٠٠", "1,500", "10,000,000"].map(countOf), [0, 0, 12, 1500, 1500, 10_000_000]);
  assert.deepEqual(["", "-1", "1.5", "1,5", "10000001", "many"].map(countOf), Array(6).fill(null));
});

test("a step goes to its own side, store and request, whole and with its key", async () => {
  const sent: unknown[] = [], step = { action: "receive", key: "test-key", revision: "7", batch: "test-batch", accepted: 3, damaged: 0 };
  const take = (side: Side, id: string, answer: Response) => takeStep(side, "test-account", "test-store", id, step, async (address, { method, body, headers }) => {
    sent.push([method, address, JSON.parse(String(body)), new Headers(headers).get("X-Souqak-Account")]);
    return answer;
  });
  assert.deepEqual(await take("supplier", "../x", Response.json({ result: null })), { ok: true, value: null });
  assert.deepEqual(await take("factory", "test-request", Response.json({ error: "stale", revision: "8" }, { status: 409 })), { ok: false, code: "stale", fields: {} });
  assert.deepEqual(sent, [["POST", "/api/supplier/manufacturing/test-store/..%2Fx", step, "test-account"], ["POST", "/api/factory/manufacturing/test-store/test-request", step, "test-account"]]);
});

test("every step that the database keeps has its own words, and anything else is said without its code", () => {
  // The database's own list, so a step that is added there needs words here. A deleted draft has no history left.
  const sql = readFileSync(new URL("../db/migrations/2026-12-24-20-manufacturing.sql", import.meta.url), "utf8"), list = /\baction IN \(([^)]+)\)/.exec(sql)?.[1] ?? "";
  const kept = [...list.matchAll(/'(\w+)'/g)].map(([, name = ""]) => name).filter(name => name !== "delete");
  assert.ok(kept.includes("create") && kept.includes("handover"), list);
  for (const lang of ["ar", "en"] as const) {
    const general = eventWords({ action: "constructor", detail: {} }, lang);
    assert.deepEqual(kept.filter(action => eventWords({ action, detail: {} }, lang) === general), []);
  }
  assert.equal(eventWords({ action: "constructor", detail: {} }, "en"), "The request was updated");
  assert.deepEqual([{ batch: 2 }, { batch: "2" }].map(detail => eventWords({ action: "handover", detail }, "en")), ["Goods handed over (batch 2)", "Goods handed over"]);
});

test("a line of the history names the step of the plan it is about", () => {
  // Written by the database with every start and finish, in one language or in both.
  const names = [{ batch: 1, step: 1, name: { ar: "قص", en: "Cutting" } }, { batch: 1, step: 2, name: { en: "Assembly" } }, { batch: 1 }, {}].map(detail => ({ detail }));
  assert.deepEqual(names.map(line => eventStep(line, "ar")), ["قص", "Assembly", "", ""]);
  assert.deepEqual(names.map(line => eventStep(line, "en")), ["Cutting", "Assembly", "", ""]);
  const sql = readFileSync(new URL("../db/migrations/2026-12-24-20-manufacturing.sql", import.meta.url), "utf8");
  assert.match(sql, /'batch', batch\.position, 'step', work\.position, 'name', work\.name/);
});

test("a refusal says what to do, and only a request that moved on is looked at again", () => {
  const codes = ["denied", "missing", "stale", "status", "order", "expired", "under_way", "nothing_received", "invalid", "signed_out", "unconfirmed"];
  const said = [...codes, "constructor"].map(code => stepRefusal(code, "en"));
  assert.equal(new Set(said).size, said.length);
  assert.equal(stepRefusal("unavailable", "en"), said.at(-1));
  assert.deepEqual([...codes, "unavailable"].filter(lookAgain), ["missing", "stale", "status", "order"]);
});

test("Arabic words stand in the Arabic place and English ones in the English place", () => {
  const arabic = /[\u0600-\u06ff]/;
  for (const [ar, en] of [stageWords, offerWords, batchWords].flatMap(words => Object.values(words))) assert.ok(arabic.test(ar) && !arabic.test(en), `${ar} / ${en}`);
  for (const code of ["denied", "stale", "expired", "unconfirmed", "unavailable"]) assert.ok(arabic.test(stepRefusal(code, "ar")) && !arabic.test(stepRefusal(code, "en")), code);
});
