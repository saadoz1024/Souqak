// The shopper's own order without a browser: what a press sends, what the answer means, and the words.
import assert from "node:assert/strict";
import test from "node:test";
import { cancelPart, day, doneBy, partProblemWords, partSteps, partWords, receivePart, type PartAnswer } from "../lib/my-orders.ts";

const arabic = /[\u0600-\u06ff]/;
const part = { merchantId: "about", revision: "7", nameEn: "Never sent" };
const says = (error: string, status: number) => Response.json({ error }, { status });
const codeOf = (answer: PartAnswer) => "problem" in answer ? answer.problem : "saved";

test("a press names the account, the store and the version on the screen, and nothing else", async () => {
  const sent: { path: string; method?: string; body: unknown; account: string | null }[] = [];
  const send = (result: unknown) => async (path: string, init?: RequestInit) => {
    sent.push({ path, method: init?.method, body: JSON.parse(init!.body as string), account: new Headers(init!.headers).get("x-souqak-account") });
    return Response.json({ result });
  };
  const now = { id: "ord-1", stores: [] };
  assert.deepEqual(await cancelPart("me", "ord-1", part, send({ cancelled: ["about"], kept: [], order: now })), { order: now });
  assert.deepEqual(await receivePart("me", "ord/1", part, send({ stores: [] })), { order: null }, "that answer is about the parcels, not the order");
  const body = { merchantId: "about", revision: "7" };
  assert.deepEqual(sent, [
    { path: "/api/shopper/orders/ord-1/cancel", method: "POST", body, account: "me" },
    { path: "/api/shopper/orders/ord%2F1/received", method: "POST", body, account: "me" },
  ]);
});

test("only a refusal of our own server says that nothing was saved", async () => {
  for (const act of [cancelPart, receivePart]) {
    for (const [error, status] of [["stale", 409], ["too_late", 409], ["state", 409], ["missing", 404], ["denied", 403], ["signed_out", 401], ["other_account", 409], ["unavailable", 503]] as const)
      assert.equal(codeOf(await act("me", "ord-1", part, async () => says(error, status))), error);
    for (const strange of [says("bad_gateway", 502), new Response("<html>", { status: 502 }), Response.json({}), Response.json({ result: null }), Response.json({ result: "yes" }), Response.json({ result: {} }, { status: 202 })])
      assert.equal(codeOf(await act("me", "ord-1", part, async () => strange)), "unconfirmed");
    assert.equal(codeOf(await act("me", "ord-1", part, async () => { throw TypeError("offline"); })), "unconfirmed");
  }
});

test("a moment is a day in Riyadh, and a day stays that day", () => {
  assert.equal(day("2026-12-25T21:30:00Z", "en"), "26 December 2026");
  assert.equal(day("2026-12-25", "en"), "25 December 2026");
  assert.equal(day("2026-12-27", "ar"), "27 ديسمبر 2026");
});

test("a cancelled part has no steps, and a finished press is known by its state", () => {
  assert.deepEqual(partSteps, ["new", "accepted", "shipped", "completed"]);
  assert.deepEqual(doneBy, { cancel: "cancelled", received: "completed" });
});

test("every state has its own words in both languages", () => {
  const problems = ["stale", "too_late", "denied", "unconfirmed"] as const;
  for (const [n, lang] of (["ar", "en"] as const).entries()) {
    const states = Object.values(partWords).map(words => words[n]);
    const refusals = (["cancel", "received"] as const).map(act => problems.map(problem => partProblemWords(problem, act, lang)));
    for (const all of [states, ...refusals]) assert.equal(new Set(all).size, all.length);
    for (const words of [...states, ...refusals.flat()]) assert.equal(arabic.test(words), lang === "ar", words);
    // What stays true for both, and what must not be mixed up.
    assert.equal(refusals[0][0], refusals[1][0]);
    for (const k of [2, 3]) assert.notEqual(refusals[0][k], refusals[1][k]);
  }
});
