// The payment without a browser: one try makes at most one order, and the page never says more than the server.
import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { methods } from "../lib/checkout.ts";
import {
  clock, couponWords, endTestPayment, endTry, findOrder, isTest, methodWords, nameOrder, noOrderWords, noteAway, paidWith, payWords, pauseBefore, placeOrder,
  readOrder, startPayment, stateOf, stateWords, stuckWords, sumRows, sumWords, townWords, tryKey, waitWords, wasAway, whyNotPay, type Placed, type Placing, type PayProblem,
} from "../lib/payment.ts";
import type { Review } from "../lib/server/checkout-submission.ts";
import type { Order } from "../lib/server/orders.ts";

const arabic = /[\u0600-\u06ff]/;
const order = (more = {}) => ({ id: "ord-261225-abcdefgh", number: "SQ-1", status: "awaiting_payment", paidAt: null, heldUntil: "2026-12-25T12:30:00Z", payment: { provider: "company", method: "card" }, stores: [], ...more }) as unknown as Order;
const what: Placing = { review: "f".repeat(64), lines: [{ slug: "chair", optionId: null }], delivery: "standard", method: "card", coupon: "SAVE",
  address: { id: "a1", revision: "4", city: "Riyadh" } as Placing["address"], billing: { id: "b1", revision: "2" } };

type Sent = { path: string; body: Record<string, unknown> | null; account: string | null };
/** Answers one after the other. "lost" breaks the connection. */
function server(...answers: (Response | "lost")[]) {
  const sent: Sent[] = [];
  const send = async (path: string, init?: RequestInit) => {
    sent.push({ path, body: init?.body ? JSON.parse(init.body as string) : null, account: new Headers(init?.headers).get("x-souqak-account") });
    const answer = answers.shift();
    assert.ok(answer, "one call too many: " + path);
    if (answer === "lost") throw TypeError("offline");
    return answer;
  };
  return { sent, send };
}
const says = (error: string, status: number, more = {}) => Response.json({ error, ...more }, { status });
const gives = (result: unknown) => Response.json({ result });
const codeOf = (placed: Placed) => "problem" in placed ? placed.problem.code : "order";

function storage(open = true) {
  const kept = new Map<string, string>(), closed = () => { throw Error("closed"); };
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: open
    ? { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) }
    : { getItem: closed, setItem: closed, removeItem: closed } });
}
beforeEach(() => { storage(); endTry(); });

test("the order names the account, the sum on the screen and the versions of both addresses", async () => {
  const { sent, send } = server(gives(order()));
  const key = tryKey("me");
  assert.equal(codeOf(await placeOrder("me", what, send)), "order");
  assert.deepEqual(sent, [{ path: "/api/shopper/orders", account: "me", body: { key, review: what.review, lines: what.lines, delivery: "standard", method: "card", coupon: "SAVE",
    address: { id: "a1", revision: "4" }, billing: { id: "b1", revision: "2" } } }]);
  assert.notEqual(tryKey("me"), key, "its order is known, so the next try is a new one");
});

test("a lost answer is looked up with its own key and never sent a second time", async () => {
  const { sent, send } = server("lost", gives(order()));
  const key = tryKey("me");
  assert.equal(codeOf(await placeOrder("me", what, send)), "order");
  assert.deepEqual(sent.map(({ path }) => path), ["/api/shopper/orders", "/api/shopper/checkout/" + key]);
  assert.equal(sent[1].body, null, "looking changes nothing");
});

test("while nobody knows, the key stays", async () => {
  const key = tryKey("me");
  const lost = server("lost", "lost", says("unavailable", 503), says("missing", 404), gives(order()));
  assert.equal(codeOf(await placeOrder("me", what, lost.send)), "unconfirmed");
  assert.equal(codeOf(await findOrder("me", lost.send)), "unconfirmed", "a server that cannot look says nothing about the order");
  assert.equal(codeOf(await findOrder("me", lost.send)), "not_placed");
  assert.equal(codeOf(await placeOrder("me", what, lost.send)), "order");
  assert.equal(lost.sent.at(-1)!.body!.key, key, "the first request may still arrive, so the same key goes again");
});

test("without storage the look still asks for the key that was sent", async () => {
  storage(false);
  const { sent, send } = server("lost", says("missing", 404));
  assert.equal(codeOf(await placeOrder("me", what, send)), "not_placed");
  assert.equal(sent[1].path, "/api/shopper/checkout/" + sent[0].body!.key);
});

test("a reload keeps the key, another account never gets it", () => {
  const key = tryKey("me");
  assert.equal(tryKey("me"), key);
  assert.notEqual(tryKey("you"), key);
  assert.notEqual(tryKey("me"), key);
});

test("a refusal keeps the key, a key that is used up is given back", async () => {
  const key = tryKey("me");
  for (const [error, status] of [["changed", 409], ["open", 409], ["empty", 409], ["stale", 409], ["missing", 404], ["cannot_order", 409], ["denied", 403], ["payment_closed", 503], ["unavailable", 503]] as const) {
    const { sent, send } = server(says(error, status));
    assert.equal(codeOf(await placeOrder("me", what, send)), error);
    assert.equal(sent.length, 1);
    assert.equal(tryKey("me"), key, error);
  }
  assert.equal(codeOf(await placeOrder("me", what, server(says("conflict", 409)).send)), "conflict");
  assert.notEqual(tryKey("me"), key);
});

test("a refusal brings what the page needs to go on", async () => {
  const open = await placeOrder("me", what, server(says("open", 409, { order: order() })).send) as { problem: PayProblem };
  assert.equal(open.problem.order?.number, "SQ-1");
  const changed = await placeOrder("me", what, server(says("changed", 409, { review: { totalMinor: 7 } })).send) as { problem: PayProblem };
  assert.equal(changed.problem.review?.totalMinor, 7);
  const stale = await placeOrder("me", what, server(says("stale", 409, { field: "billing" })).send) as { problem: PayProblem };
  assert.equal(stale.problem.field, "billing");
});

test("only the server's own answer counts", async () => {
  // Each of them may stand before our server, so the order is looked up.
  for (const strange of [gives(null), gives({}), gives({ id: "ord" }), new Response("<html>", { status: 502 }), says("bad_gateway", 502), says("invalid", 400), Response.json({}, { status: 408 })]) {
    assert.equal(codeOf(await placeOrder("me", what, server(strange, says("missing", 404)).send)), "not_placed");
  }
  assert.equal(codeOf(await readOrder("me", "ord-1", server("lost").send)), "unconfirmed");
  assert.equal(codeOf(await endTestPayment("me", "ord-1", "succeeded", server("lost").send)), "unconfirmed");
});

test("the way to the payment company is an address or nothing", async () => {
  const start = (answer: Response | "lost") => startPayment("me", "ord-1", server(answer).send);
  assert.deepEqual(await start(gives({ url: "https://pay.example/1" })), { url: "https://pay.example/1" });
  assert.deepEqual(await start(gives({ url: null })), { url: null });
  for (const strange of ["lost", gives({}), gives(null), gives({ url: "javascript:alert(1)" }), gives({ url: "//pay.example" }), gives(order())] as const)
    assert.deepEqual(await start(strange), { problem: { code: "unconfirmed" } });
  const over = await start(says("conflict", 409, { order: order({ status: "expired" }) })) as { problem: PayProblem };
  assert.deepEqual([over.problem.code, over.problem.order?.status], ["conflict", "expired"]);
});

test("who was sent away is known for that order only", () => {
  assert.equal(wasAway("one"), false);
  noteAway("one");
  assert.deepEqual([wasAway("one"), wasAway("two")], [true, false]);
  storage(false);
  noteAway("one");
  assert.equal(wasAway("one"), false);
});

test("an order is paid only when the server has its moment", () => {
  const paidAt = "2026-12-25T12:20:00Z";
  for (const status of ["new", "accepted", "shipped", "completed", "cancelled"] as const) assert.equal(stateOf({ status, paidAt }), "paid");
  assert.equal(stateOf({ status: "awaiting_payment", paidAt: null }), "waiting");
  assert.equal(stateOf({ status: "payment_failed", paidAt: null }), "failed");
  assert.equal(stateOf({ status: "abandoned", paidAt: null }), "abandoned");
  assert.equal(stateOf({ status: "expired", paidAt: null }), "expired");
  assert.equal(stateOf({ status: "new", paidAt: null }), "abandoned", "never paid without that moment");
  assert.deepEqual([0, 5, 15].map(pauseBefore), [2_000, 5_000, 15_000]);
});

test("the rows are the total, and a missing charge is not free", () => {
  for (const [itemsMinor, savingsMinor, discountMinor, shippingMinor, taxMinor] of [[1000, 0, 0, 0, 0], [184425, 9527, 2000, 1500, 0], [500, 1, 500, 0, 75]]) {
    const rows = sumRows({ itemsMinor, savingsMinor, discountMinor, shippingMinor, taxMinor });
    // The same sum as in db/migrations/2026-12-24-16-orders.sql.
    assert.equal(rows.reduce((all, { minor }) => all + minor!, 0), itemsMinor - discountMinor + shippingMinor + taxMinor);
  }
  const missing = sumRows({ itemsMinor: null, savingsMinor: null, discountMinor: 0, shippingMinor: null, taxMinor: null });
  assert.deepEqual(missing, [{ name: "items", minor: null }, { name: "shipping", minor: null }]);
});

test("an order is named by its first product", () => {
  const named = (count: number, lang: "ar" | "en") => nameOrder({ stores: [{ lines: Array.from({ length: count }, () => ({ nameAr: "كرسي", nameEn: "Chair" })) }] }, lang);
  assert.deepEqual([1, 2, 3, 12].map(count => named(count, "en")), ["Chair", "Chair and 1 other", "Chair and 2 others", "Chair and 11 others"]);
  assert.deepEqual([0, 1, 2, 3, 4, 12, 101].map(count => named(count, "ar")),
    ["", "كرسي", "كرسي ومنتج آخر", "كرسي ومنتجان آخران", "كرسي و3 منتجات أخرى", "كرسي و11 منتجًا آخر", "كرسي و100 منتج آخر"]);
  const half = (nameAr: string, nameEn: string, lang: "ar" | "en") => nameOrder({ stores: [{ lines: [{ nameAr, nameEn }, { nameAr, nameEn }] }] }, lang);
  assert.deepEqual([half("كرسي", "", "en"), half("", "Chair", "ar")], ["كرسي and 1 other", "Chair ومنتج آخر"], "a name nobody translated stands in the language it has");
  assert.equal(clock("2026-12-25T21:30:00Z"), "00:30", "the same time in every browser");
});

test("every state has its own words in both languages", () => {
  const codes = ["changed", "open", "empty", "stale", "cannot_order", "too_many", "signed_out", "other_account", "denied", "payment_closed", "conflict", "unavailable", "not_placed", "unconfirmed"] as const;
  const coupons = ["ok", "below_minimum", "not_applicable", "not_started", "used_by_you", "used_up", "ended", "unknown", "too_many", "denied", "unavailable"];
  const states = ["waiting", "paid", "failed", "abandoned", "expired"] as const;
  for (const lang of ["ar", "en"] as const) {
    const all = [...codes.map(code => payWords({ code }, lang)), ...coupons.map(outcome => couponWords({ outcome }, lang)),
      ...states.flatMap(state => Object.values(stateWords(state, order(), lang)))];
    assert.equal(new Set(all).size, all.length);
    for (const words of all) assert.equal(arabic.test(words), lang === "ar", words);
  }
  assert.match(couponWords({ outcome: "below_minimum", minimumMinor: 20000, basketMinor: 15050 }, "en"), /200\.00 SAR.*150\.50 SAR/);
  assert.match(couponWords({ outcome: "ok", discountMinor: 500 }, "en"), /5\.00 SAR/);
  for (const [ar, en] of [...methods.map(method => methodWords[method]), ...Object.values(sumWords)]) assert.deepEqual([arabic.test(ar), arabic.test(en)], [true, false]);
});

test("where nobody can pay, a waiting order says so and never \"try again\"", () => {
  const closed = { payment: null, coupon: null, lines: [] } as unknown as Review;
  for (const [lang, again] of [["ar", /حاول مرة أخرى/], ["en", /Try again/]] as const) {
    for (const what of ["company", "succeeded", "failed", "abandoned"] as const) {
      assert.equal(stuckWords("payment_closed", what, lang), whyNotPay(closed, lang), "the words of the step before");
      assert.doesNotMatch(stuckWords("payment_closed", what, lang), again);
      // Anything else may pass.
      for (const code of ["unconfirmed", "unavailable"] as const) assert.match(stuckWords(code, what, lang), again);
    }
    assert.notEqual(stuckWords("unavailable", "company", lang), stuckWords("unavailable", "failed", lang));
  }
});

test("money that comes too late goes back, and the page says so", () => {
  for (const [lang, back] of [["ar", /وإذا خُصم منك مبلغ فسيعود إليك\.$/], ["en", /If money was taken, it goes back to you\.$/]] as const) {
    assert.match(stateWords("expired", order(), lang).text, back);
    assert.doesNotMatch(stateWords("expired", order({ payment: { provider: "simulated", method: "card" } }), lang).text, back, "a test payment takes no money");
  }
});

test("the button is off for one true reason, and on only with the fingerprint of the sum", () => {
  const review = (more = {}) => ({ payment: "simulated", review: "f".repeat(64), coupon: null, shippingMinor: 0, lines: [{ availability: "sufficient" }], ...more }) as Review;
  assert.equal(whyNotPay(review(), "en"), null);
  assert.equal(whyNotPay(review({ coupon: { outcome: "ok", discountMinor: 500 } }), "en"), null);
  assert.match(whyNotPay(review({ payment: null }), "en")!, /Payment is not available here/);
  assert.match(whyNotPay(review({ review: null, lines: [{ availability: "choose" }] }), "en")!, /cannot be ordered/);
  assert.match(whyNotPay(review({ review: null, shippingMinor: null }), "en")!, /another shipping type/);
  assert.equal(whyNotPay(review({ review: null, coupon: { outcome: "ended" } }), "en"), "This code has ended.", "the code stops it, not the payment");
  assert.match(whyNotPay(review({ payment: null }), "ar")!, arabic);
});

test("while nobody knows the result, each wait says something else", () => {
  const waits = ["test", "start", "away", "late"] as const, held = order({ heldUntil: "2026-12-25T21:30:00Z" });
  for (const lang of ["ar", "en"] as const) {
    const all = waits.flatMap(wait => Object.values(waitWords(wait, held, lang)));
    assert.equal(new Set(all).size, 8);
    for (const words of all) assert.equal(arabic.test(words), lang === "ar", words);
    assert.match(waitWords("start", held, lang).text, /SQ-1.*00:30/, "the time in Riyadh");
    assert.match(waitWords("late", held, lang).text, /00:30/);
  }
  assert.match(waitWords("late", held, "en").text, /do not pay again/);
  assert.match(waitWords("test", held, "en").text, /no money is taken/);
  assert.deepEqual(waitWords("away", held, "en"), stateWords("waiting", held, "en"));
});

test("a page without its order says why, and never whose order it is", () => {
  const reasons = ["closed", "missing", "denied", "unavailable", "signed_out", "other_account"] as const;
  for (const lang of ["ar", "en"] as const) {
    const all = reasons.map(why => noOrderWords(why, lang));
    assert.equal(new Set(all).size, reasons.length);
    for (const words of all) assert.equal(arabic.test(words), lang === "ar", words);
  }
  assert.equal(noOrderWords("missing", "en"), "We cannot find this order in your account.");
});

test("where an order goes names each place once", () => {
  assert.equal(townWords({ district: "Al Olaya", city: " Dammam ", region: "eastern" }, "en"), "Al Olaya, Dammam, Eastern Province");
  assert.equal(townWords({ district: "", city: "Riyadh", region: "riyadh" }, "en"), "Riyadh");
  assert.equal(townWords({ district: "العليا", city: "الدمام", region: "eastern" }, "ar"), "العليا، الدمام، المنطقة الشرقية");
  assert.equal(townWords({ district: 7, city: null, region: "atlantis" }, "en"), "");
});

test("a payment without money is called a test, a real one never", () => {
  assert.deepEqual(["simulated", "test", "none", "moyasar"].map(isTest), [true, true, false, false]);
  assert.deepEqual([paidWith({ provider: "moyasar", method: "apple_pay" }, "en"), paidWith({ provider: "moyasar", method: "card" }, "ar")], ["Apple Pay", "بطاقة بنكية"]);
  assert.deepEqual([paidWith({ provider: "none", method: "card" }, "en"), paidWith({ provider: "none", method: "card" }, "ar")], ["Nothing to pay", "لا شيء للدفع"]);
});
