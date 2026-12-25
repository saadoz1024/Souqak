// Giving things back, without a browser: the store's page and the shopper's window.
import assert from "node:assert/strict";
import test from "node:test";
import { arrived, askedReturns, askReturn, reasons, reasonWords, returnsAddress, returnStates, returnWords, stepReturn, wanted, withdrawReturn } from "../lib/returns.ts";

const back = { id: "ret-1", revision: "2", lines: [] };
function server(status: number, body: unknown) {
  const asked: { path: string; body: unknown }[] = [];
  return { asked, send: async (path: string, init: RequestInit = {}) => { asked.push({ path, body: JSON.parse(String(init.body ?? "null")) }); return Response.json(body, { status }); } };
}

test("the address of the page keeps the store, the state, the page and one open return", () => {
  const query = (address: string) => askedReturns(Object.fromEntries(new URL(address, "http://x").searchParams));
  assert.deepEqual(query(returnsAddress("oak", { status: "asked", page: 2, open: "ret-1" })), { store: "oak", status: "asked", page: 2, open: "ret-1" });
  assert.deepEqual(askedReturns({ store: ["a", "b"], status: "lost", page: "0" }), { store: "", status: null, page: 1, open: "" });
});

test("what arrived may be less than what was asked back, never more", () => {
  const lines = [{ line: 1, quantity: 2 }];
  assert.deepEqual(arrived(lines, { 1: { good: "١", damaged: "0" } }), [{ line: 1, good: 1, damaged: 0 }]);
  assert.equal(arrived(lines, { 1: { good: "2", damaged: "1" } }), null);
  assert.equal(arrived(lines, { 1: { good: "", damaged: "1" } }), null);
  assert.equal(arrived(lines, {}), null);
});

test("a shopper asks for at least one piece and no more than what is left", () => {
  const lines = [{ line: 1, left: 2 }, { line: 2, left: 1 }];
  assert.deepEqual(wanted(lines, { 1: "2" }), [{ line: 1, quantity: 2 }]);
  assert.equal(wanted(lines, { 1: "3" }), null);
  assert.equal(wanted(lines, { 1: "1", 2: "x" }), null);
  assert.equal(wanted(lines, {}), null);
});

test("each step names the version that was seen, and a lost answer is not called done", async () => {
  const { asked, send } = server(200, { result: back });
  assert.deepEqual(await stepReturn("me", "oak", back, { action: "refuse", reason: "Worn" }, send), { value: back });
  assert.deepEqual(asked[0], { path: "/api/vendor/returns/oak/ret-1", body: { action: "refuse", reason: "Worn", revision: "2" } });
  await askReturn("me", "ord-1", { key: "k", merchantId: "oak", lines: [{ line: 1, quantity: 1 }], reason: "other", words: "  " }, send);
  assert.deepEqual(asked[1]!.body, { key: "k", merchantId: "oak", lines: [{ line: 1, quantity: 1 }], reason: "other", words: null });
  await withdrawReturn("me", back, send);
  assert.deepEqual(asked[2], { path: "/api/shopper/returns/ret-1", body: { revision: "2" } });
  assert.deepEqual(await withdrawReturn("me", back, async () => { throw new TypeError("offline"); }), { problem: "unconfirmed" });
  assert.deepEqual(await withdrawReturn("me", back, server(409, { error: "state" }).send), { problem: "state" });
});

test("every state and reason has words in both languages", () => {
  for (const [ar, en] of [...returnStates.map(name => returnWords[name].words), ...reasons.map(name => reasonWords[name])]) {
    assert.match(ar, /^[\u0600-\u06ff\s]+$/);
    assert.match(en, /^[A-Za-z ]+$/);
  }
});
