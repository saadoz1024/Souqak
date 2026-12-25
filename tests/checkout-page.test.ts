// The checkout without a browser: what it keeps, what it sends and its words.
import assert from "node:assert/strict";
import test from "node:test";
import { addAddress, askReview, bookWords, draftOf, editAddress, fieldWords, keepChoice, problemWords, readAddresses, readChoice, shownPhone, whenWords, whyNot, type BookProblem, type Problem } from "../lib/checkout.ts";
import type { Address } from "../lib/server/addresses.ts";
import type { Review } from "../lib/server/checkout-submission.ts";

const arabic = /[\u0600-\u06ff]/;
const address = { id: "a1", revision: "4", country: "SA", firstName: "A", lastName: "B", region: "riyadh", city: "Riyadh", district: "Olaya", building: null,
  buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Street", isDefault: true } as unknown as Address;
const payment = { method: "card" as const, billing: null, coupon: "" };
const choice = { lines: [{ slug: "chair", optionId: null }], delivery: "express" as const, address: "a1", ...payment };

test("the review names the account, the ticked lines and the version of the address on the screen", async () => {
  let asked: [string, RequestInit] | undefined;
  const answer = await askReview("me", choice, address, async (path, init) => { asked = [path, init!]; return Response.json({ result: { totalMinor: 5, lines: [], deliveries: [] } }); });
  assert.deepEqual(answer, { review: { totalMinor: 5, lines: [], deliveries: [] } });
  assert.equal(asked![0], "/api/shopper/checkout");
  assert.equal(new Headers(asked![1].headers).get("x-souqak-account"), "me");
  assert.deepEqual(JSON.parse(asked![1].body as string), { lines: choice.lines, delivery: "express", address: { id: "a1", revision: "4" } });
  await askReview("me", { ...choice, coupon: "SAVE" }, null, async (path, init) => { asked = [path, init!]; return Response.json({}); });
  assert.deepEqual(JSON.parse(asked![1].body as string), { lines: choice.lines, delivery: "express", coupon: "SAVE" });
});

test("only the server's own answer counts", async () => {
  const review = async (send: () => Promise<Response>) => await askReview("me", choice, null, send) as { problem: Problem };
  for (const body of [{}, { result: {} }, { result: null }]) assert.equal((await review(async () => Response.json(body))).problem.code, "unavailable", "a 200 from somebody else is no review");
  assert.equal((await review(async () => { throw TypeError("offline"); })).problem.code, "unavailable");
  assert.equal((await review(async () => new Response("<html>"))).problem.code, "unavailable");
  assert.equal((await review(async () => Response.json({}))).problem.code, "unavailable");
  assert.equal((await review(async () => Response.json({ error: "other_account" }, { status: 409 }))).problem.code, "other_account");
  assert.equal((await review(async () => Response.json({ error: "invalid", fields: { "address.shortAddress": "required" } }, { status: 400 }))).problem.code, "short_address");
  assert.equal((await review(async () => Response.json({ error: "invalid", fields: { lines: "invalid" } }, { status: 400 }))).problem.code, "unavailable");
  const book = async (send: () => Promise<Response>) => (await addAddress("me", "key", draftOf(), send) as { problem: BookProblem }).problem;
  assert.equal(await book(async () => { throw TypeError("offline"); }), "unconfirmed");
  assert.equal(await book(async () => new Response("<html>", { status: 502 })), "unconfirmed");
  assert.equal(await book(async () => Response.json({ error: "unavailable" }, { status: 503 })), "failed");
  assert.equal(await book(async () => Response.json({}, { status: 200 })), "failed");
  assert.equal(((await readAddresses("me", async () => { throw TypeError("offline"); })) as { problem: BookProblem }).problem, "failed", "reading saves nothing");
});

test("editing keeps what the form does not show", async () => {
  let body: { address: { district: string; phone: string }; revision: string } | undefined;
  await editAddress("me", address, draftOf(address), async (_path, init) => { body = JSON.parse(init!.body as string); return Response.json({ result: { addresses: [address] } }); });
  assert.deepEqual([body!.revision, body!.address.district, body!.address.phone], ["4", "Olaya", "500000000"]);
});

test("without a kept choice everything in the basket goes on", () => {
  assert.deepEqual(readChoice("me", choice.lines), { lines: choice.lines, delivery: "standard", address: null, ...payment });
});

test("what one person chose is not the next one's", () => {
  const store = new Map<string, string>(), before = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) } });
  try {
    const mine = { lines: [{ slug: "chair", optionId: null }], delivery: "express" as const, address: "one", method: "paypal" as const, billing: "two", coupon: "SAVE" };
    const theirs = [{ slug: "sweater", optionId: null }];
    keepChoice("me", mine);
    assert.deepEqual(readChoice("me", theirs), mine);
    for (const owner of ["you", null]) assert.deepEqual(readChoice(owner, theirs), { lines: theirs, delivery: "standard", address: null, ...payment });
    store.set("souqak.checkout", JSON.stringify({ owner: "me", method: "cash", billing: 7, coupon: null }));
    assert.deepEqual(readChoice("me", theirs), { lines: theirs, delivery: "standard", address: null, ...payment }, "what is not ours is left out");
  } finally {
    if (before) Object.defineProperty(globalThis, "sessionStorage", before); else delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
  }
});

test("a price that is missing is never free, and the first reason is said", () => {
  const review = (more = {}) => ({ shippingMinor: 0, payment: "simulated", lines: [{ availability: "sufficient" }], ...more }) as Review;
  assert.match(whyNot(review(), false, "en")!, /Add an address/);
  assert.match(whyNot(review({ lines: [{ availability: "choose" }] }), true, "en")!, /cannot be ordered/);
  assert.match(whyNot(review({ shippingMinor: null }), true, "en")!, /another shipping type/);
  assert.match(whyNot(review({ payment: null }), true, "en")!, /not available here/);
  assert.equal(whyNot(review(), true, "en"), null);
});

test("every state has its own words in both languages", () => {
  const codes = ["open", "empty", "stale", "short_address", "cannot_order", "too_many", "signed_out", "other_account", "denied", "unavailable"] as const;
  const books = ["invalid", "stale", "missing", "full", "signed_out", "other_account", "denied", "unconfirmed", "failed"] as const;
  for (const lang of ["ar", "en"] as const) {
    const all = [...codes.map(code => problemWords({ code }, lang)), ...books.map(code => bookWords(code, lang)), fieldWords("phone", "invalid", lang), fieldWords("region", "required", lang)];
    assert.equal(new Set(all).size, all.length);
    for (const words of all) assert.equal(arabic.test(words), lang === "ar", words);
  }
  assert.equal(shownPhone("+966501234567"), "+966 50 123 4567");
  assert.equal(whenWords({ daysMin: 5, daysMax: 7, businessDays: true, orderBefore: null } as never, "en"), "5–7 business days");
  assert.equal(whenWords({ daysMin: 0, daysMax: 0, businessDays: false, orderBefore: "12:00" } as never, "en"), "Orders before 12:00");
});
