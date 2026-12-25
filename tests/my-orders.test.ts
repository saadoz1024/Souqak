// The shopper's own order without a browser: what a press sends, what the answer means, and the words.
import assert from "node:assert/strict";
import test from "node:test";
import { cancelPart, day, doneBy, partProblemWords, partSteps, partWords, pressWords, receivePart, type PartAnswer, type PartProblem } from "../lib/my-orders.ts";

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

const read = (status: string) => ({ stores: [{ merchantId: "other", status: "new" }, { merchantId: "about", status }] }) as unknown as NonNullable<Parameters<typeof pressWords>[1]>;
const problem = (code: PartProblem): PartAnswer => ({ problem: code });

test("what the server has saved is said, also when the order cannot be read after it", () => {
  for (const [act, before, after, words] of [["received", "shipped", "completed", /It is saved that you received/], ["cancel", "new", "cancelled", /The order is cancelled/]] as const) {
    // Not read, or read by somebody who was quicker.
    for (const now of [null, read(before), read(after)]) assert.match(pressWords({ order: null }, now, act, "about", "en"), words);
    // No answer to the press, but the order tells.
    assert.match(pressWords(problem("unconfirmed"), read(after), act, "about", "en"), words);
    assert.equal(pressWords(problem("unconfirmed"), read(before), act, "about", "en"), partProblemWords("unconfirmed", act, "en"));
  }
});

test("while nobody knows, the page says so and never that nothing was saved", () => {
  for (const act of ["cancel", "received"] as const) for (const lang of ["ar", "en"] as const) {
    const words = pressWords(problem("unconfirmed"), null, act, "about", lang);
    assert.equal(arabic.test(words), lang === "ar", words);
    assert.match(words, lang === "ar" ? /لا نعرف بعد/ : /We do not know yet.*Look at the order first/);
    assert.notEqual(words, partProblemWords("unconfirmed", act, lang));
    // "This is how it stands now" is only true for an order that was read.
    for (const code of ["stale", "state"] as const) assert.deepEqual([pressWords(problem(code), null, act, "about", lang), pressWords(problem(code), read("accepted"), act, "about", lang)], [words, partProblemWords(code, act, lang)]);
    // The server's own no needs no second read.
    for (const code of ["denied", "unavailable"] as const) assert.equal(pressWords(problem(code), null, act, "about", lang), partProblemWords(code, act, lang));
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

test("too late is the store's doing only where the store has confirmed", () => {
  for (const lang of ["ar", "en"] as const) {
    const confirmed = partProblemWords("too_late", "cancel", lang), words = pressWords(problem("too_late"), read("new"), "cancel", "about", lang);
    assert.equal(pressWords(problem("too_late"), read("accepted"), "cancel", "about", lang), confirmed);
    // Still new: a digital code of it went out. Not read again: nobody knows which of the two it was.
    assert.match(words, lang === "ar" ? /^لم يعد إلغاء هذا الطلب ممكنًا\.$/ : /^This order cannot be cancelled any more\.$/);
    assert.equal(pressWords(problem("too_late"), null, "cancel", "about", lang), words);
    // After "Order received" nothing was to be cancelled, whatever the order looks like now.
    for (const now of [null, read("new"), read("accepted"), read("shipped")])
      assert.equal(pressWords(problem("too_late"), now, "received", "about", lang), partProblemWords("unconfirmed", "received", lang));
  }
});

test("every state has its own words in both languages", () => {
  const problems = ["stale", "too_late", "denied", "unconfirmed"] as const;
  for (const [n, lang] of (["ar", "en"] as const).entries()) {
    const states = Object.values(partWords).map(words => words[n]);
    const refusals = (["cancel", "received"] as const).map(act => problems.map(problem => partProblemWords(problem, act, lang)));
    for (const all of [states, refusals[0]]) assert.equal(new Set(all).size, all.length);
    // Only a cancel can come too late: for "Order received" it is one more refusal that saved nothing, and the other three differ.
    assert.deepEqual([refusals[1][1], new Set(refusals[1]).size], [refusals[1][3], 3]);
    for (const words of [...states, ...refusals.flat()]) assert.equal(arabic.test(words), lang === "ar", words);
    // What stays true for both, and what must not be mixed up.
    assert.equal(refusals[0][0], refusals[1][0]);
    for (const k of [2, 3]) assert.notEqual(refusals[0][k], refusals[1][k]);
  }
});
