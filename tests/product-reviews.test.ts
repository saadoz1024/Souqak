// The reviews of a product page without a server. Run: node --test tests/product-reviews.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { countRatings, countReviews, dayWords, firstAsked, lineShare, mayEdit, readReviews, reviewWords, saveReview, voteOn } from "../lib/product-reviews.ts";
import type { OwnReview, Reviews } from "../lib/server/reviews.ts";

type Call = { address: string; init?: RequestInit };
function server(...answers: (Response | Error)[]) {
  const calls: Call[] = [];
  const send = (async (address: string, init?: RequestInit) => {
    calls.push({ address, init });
    const answer = answers.shift();
    if (!answer || answer instanceof Error) throw answer ?? new Error("no answer left");
    return answer;
  }) as typeof fetch;
  return { calls, send };
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const own = (stars: number, text: string | null) => ({ id: "review-1", stars, text, revision: "3" }) as OwnReview;
const answer = (mine: OwnReview | null) => json(200, { result: { ratings: 1, list: [{ id: "review-9", vote: true }], mine: { review: mine, mayWrite: !mine } } });
const lost = new Error("lost");

test("the list is asked for by score, order and page, for the account of the page", async () => {
  const { calls, send } = server(answer(null));
  const found = await readReviews("person-1", "gold ring", { stars: 4, sort: "helpful", page: 2 }, send) as Reviews;
  assert.equal(calls[0]!.address, "/api/reviews/gold%20ring?sort=helpful&page=2&stars=4");
  assert.equal(new Headers(calls[0]!.init!.headers).get("X-Souqak-Account"), "person-1");
  assert.deepEqual([found.mine!.mayWrite, found.list[0]!.vote], [true, true]);
});

test("a page drawn for a guest shows nothing of an account", async () => {
  const { calls, send } = server(answer(own(5, "Mine")));
  const found = await readReviews(null, "ring", firstAsked, send) as Reviews;
  assert.equal(calls[0]!.address, "/api/reviews/ring?sort=newest&page=1");
  assert.deepEqual([found.mine, found.list[0]!.vote], [null, null]);
});

test("reviews that cannot be read are not an empty list", async () => {
  assert.deepEqual(await readReviews(null, "ring", firstAsked, server(json(503, { error: "stores_closed" })).send), { problem: "stores_closed" });
  assert.deepEqual(await readReviews(null, "ring", firstAsked, server(lost).send), { problem: "failed" });
});

test("a first review goes to the product, a change to the review with its version", async () => {
  const first = server(json(201, { result: { review: own(4, null) } }));
  assert.deepEqual(await saveReview("person-1", "ring", null, { stars: 4, text: "  " }, first.send), { review: own(4, null) });
  assert.equal(first.calls.length, 1);
  assert.equal(first.calls[0]!.address, "/api/reviews/ring");
  assert.equal(first.calls[0]!.init!.body, JSON.stringify({ stars: 4 }));
  const change = server(json(200, { result: { review: own(5, "Good") } }));
  await saveReview("person-1", "ring", own(4, null), { stars: 5, text: " Good " }, change.send);
  assert.equal(change.calls[0]!.address, "/api/shopper/reviews/review-1");
  assert.equal(change.calls[0]!.init!.body, JSON.stringify({ action: "edit", revision: "3", stars: 5, text: "Good" }));
});

test("a refused review is named and not read again", async () => {
  for (const code of ["not_received", "exists", "stale", "closed", "other_account"] as const) {
    const { calls, send } = server(json(409, { error: code }));
    assert.deepEqual(await saveReview("person-1", "ring", null, { stars: 4, text: "" }, send), { problem: code });
    assert.equal(calls.length, 1);
  }
});

test("after a lost answer only what the server holds counts as saved", async () => {
  assert.deepEqual(await saveReview("person-1", "ring", null, { stars: 4, text: "Good" }, server(lost, answer(own(4, "Good"))).send), { review: own(4, "Good") });
  assert.deepEqual(await saveReview("person-1", "ring", own(2, "Bad"), { stars: 4, text: "Good" }, server(lost, answer(own(2, "Bad"))).send), { problem: "failed" });
  assert.deepEqual(await saveReview("person-1", "ring", null, { stars: 4, text: "Good" }, server(lost, answer(null)).send), { problem: "failed" });
  assert.deepEqual(await saveReview("person-1", "ring", null, { stars: 4, text: "Good" }, server(lost, lost).send), { problem: "unconfirmed" });
});

test("a review can be changed until its time ends, unless it is hidden", () => {
  const review = { ...own(4, null), hiddenReason: null, editableUntil: "2026-01-10T10:00:00Z" } as OwnReview, end = Date.parse("2026-01-10T10:00:00Z");
  assert.deepEqual([mayEdit(review, end - 1), mayEdit(review, end), mayEdit({ ...review, hiddenReason: "Rude" }, end - 1)], [true, false, false]);
});

test("a vote is given, turned and taken back", async () => {
  for (const [helpful, body] of [[true, { action: "vote", helpful: true }], [false, { action: "vote", helpful: false }], [null, { action: "vote" }]] as const) {
    const { calls, send } = server(json(200, { result: { review: { id: "review-9", helpful: 1 } } }));
    assert.deepEqual(await voteOn("person-1", "review-9", helpful, send), { review: { id: "review-9", helpful: 1 } });
    assert.equal(calls[0]!.init!.body, JSON.stringify(body));
  }
  assert.deepEqual(await voteOn("person-1", "review-9", true, server(lost).send), { problem: "unconfirmed" });
  assert.deepEqual(await voteOn("person-1", "review-9", true, server(json(409, { error: "own" })).send), { problem: "own" });
});

test("numbers and days are said in both languages", () => {
  assert.deepEqual([1, 2, 5, 11, 100, 2404].map(count => countReviews(count, "ar")),
    ["مراجعة واحدة", "مراجعتان", "5 مراجعات", "11 مراجعة", "100 مراجعة", "2,404 مراجعات"]);
  assert.deepEqual([1, 2, 11, 1405].map(count => countRatings(count, "ar")), ["تقييم واحد", "تقييمان", "11 تقييمًا", "1,405 تقييمات"]);
  assert.deepEqual([countReviews(1, "en"), countRatings(0, "en")], ["1 review", "0 ratings"]);
  // Late in the evening in London is the next day in Riyadh.
  assert.equal(dayWords("2025-09-14T22:30:00Z", "ar"), "15 سبتمبر 2025");
  assert.equal(dayWords("2025-09-14T22:30:00Z", "en"), "15 September 2025");
});

test("a line is a share of all ratings", () => {
  assert.deepEqual([lineShare(843, 1405), lineShare(0, 10), lineShare(0, 0)], [60, 0, 0]);
});

test("every problem has its own words in both languages", () => {
  const all = ["signed_out", "other_account", "denied", "missing", "own", "not_received", "exists", "stale", "hidden", "closed", "stores_closed", "failed", "unconfirmed"] as const;
  assert.equal(new Set(all.flatMap(problem => [reviewWords(problem, "ar"), reviewWords(problem, "en")])).size, all.length * 2);
});
