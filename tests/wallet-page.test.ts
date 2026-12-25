// The wallet (V018, V020, S012), taking money out of it (V019, S013) and the investor's plan (I004) without a browser. The money rules come
// first: only the one owner takes money out, the password is asked, and a lost answer never takes the same money twice.
// What the server itself refuses is in tests/money.test.ts, tests/money.mjs and tests/owner-takes-money.mjs. Every value here is invented.
import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Send } from "../lib/vendor-documents.ts";
import { day, money } from "../lib/supplier-orders.ts";
import { amount, amountError, attemptFor, changedFigures, changePlan, chartLines, compareDays, historyQuestion, lastMonths, lineKinds, lineStates, movedToday, newerThan, previewWithdrawal, readLost, settleLost, readWalletAddress, readWalletNow,
  saveDestination, statementHref, suggestions, takeOut, walletAddress, type Attempt, type History, type InvestorPlan as Plan, type Overview, type PlanPage, type Preview, type Wallet, type Withdrawal } from "../lib/wallet.ts";
import { component } from "./fixtures/draw.ts";

const { WalletPage } = await component("store/wallet");
const { Withdraw, againWords, changedWords, closedWords, daysWords, madeWords } = await component("store/withdraw");
const { InvestorPlan } = await component("store/investor-plan");
const draw = (part: unknown, props: object) => renderToStaticMarkup(createElement(part as never, props));
const arabic = /[\u0600-\u06ff]/, languages = ["ar", "en"] as const, kinds = ["vendor", "supplier"] as const;
const asText = (words: string) => words.replaceAll("'", "&#x27;");
const buttons = (html: string) => [...html.matchAll(/<button\b[^>]*>(.*?)<\/button>/gs)].map(([, inside]) => inside!.replace(/<[^>]*>/g, ""));

const now = Date.parse("2026-12-25T10:00:00Z"), days = Array.from({ length: 30 }, (_, n) => ({ day: new Date(now - (29 - n) * 86_400_000).toISOString().slice(0, 10), amountMinor: n * 1_000 }));
const wallet: Wallet = { availableMinor: 100_000, feeMinor: 500, releaseDays: 3, withdrawClosed: null, withdrawals: [],
  destination: { label: "Invented account", bankName: "Bank of Nowhere", lastFour: "0000", revision: "4" } };
const overview: Overview = { asOf: "2026-12-25T10:00:00Z", availableMinor: 100_000, onTheWayMinor: 2_500, inTransferMinor: 0, earnedMinor: 435_000, earnedTodayMinor: 0, changePercent: null,
  last30: days, previous30: days.map(day => ({ ...day, amountMinor: 0 })) };
const history: History = { page: 1, size: 10, total: 1, states: { available: 1 }, lines: [
  { id: "line-1", kind: "sale", state: "available", source: null, orderId: "order-1", number: "100001", withdrawalId: null, amountMinor: 12_345, at: "2026-12-24T10:00:00Z" }] };
const page = (more = {}) => draw(WalletPage, { lang: "en", kind: "vendor", account: "me", store: "test-store", address: readWalletAddress(new URLSearchParams()), overview, history, wallet, now, ...more });
const sheet = (more = {}) => draw(Withdraw, { lang: "en", kind: "vendor", account: "me", store: "test-store", wallet, view: "amount", close() {}, ...more });

/** Answers as souqak.money_withdraw does: the password comes first, then the key, then the newest withdrawal the person had seen, then the amount. `lose`: so many answers are lost after the work is done. */
function bank(availableMinor = 100_000) {
  const shop = { availableMinor, lose: 0, made: [] as (Withdrawal & { key: string })[], asked: [] as { address: string; init: RequestInit }[] };
  const work = (init: RequestInit): [status: number, body: object] => {
    if (init.method === "GET") return [200, { result: { ...wallet, availableMinor: shop.availableMinor, withdrawals: shop.made.map(({ key: _, ...one }) => one).reverse() } }];
    const { key, amountMinor, password, seen } = JSON.parse(init.body as string), old = shop.made.find(one => one.key === key);
    if (password !== "invented-password") return [403, { error: "wrong", field: "password" }];
    if (old) return old.amountMinor === amountMinor ? [200, { result: old }] : [409, { error: "conflict" }];
    if (seen === undefined) return [400, { error: "invalid", fields: { seen: "required" } }];
    if (seen !== (shop.made.at(-1)?.id ?? null)) return [409, { error: "stale" }];
    if (amountMinor > shop.availableMinor) return [400, { error: "invalid", fields: { amountMinor: "too_much" } }];
    const one = { key, id: "withdrawal-" + (shop.made.length + 1), amountMinor, feeMinor: 500, receiveMinor: amountMinor - 500, state: "in_transfer" as const,
      label: "Invented account", bankName: "Bank of Nowhere", lastFour: "0000", requestedAt: "2026-12-25T10:00:00Z" };
    shop.availableMinor -= amountMinor;
    shop.made.push(one);
    return [200, { result: one }];
  };
  const send: Send = async (address, init) => {
    shop.asked.push({ address, init });
    const [status, body] = work(init);
    if (shop.lose > 0) { shop.lose--; throw new TypeError("no connection"); }
    return new Response(JSON.stringify(body), { status });
  };
  return Object.assign(shop, { send, posts: () => shop.asked.filter(({ init }) => init.method === "POST").length });
}
const take = (attempt: Attempt, send: Send, password = "invented-password") => takeOut("me", "vendor", "test-store", attempt, password, send);
const lost = (withdrawals: readonly Withdrawal[] = []) => readLost("me", "vendor", "test-store", withdrawals);

/** The storage of one tab. */
const box = new Map<string, string>();
const storage = { getItem: (name: string) => box.get(name) ?? null, setItem: (name: string, value: string) => { box.set(name, value); }, removeItem: (name: string) => { box.delete(name); } };
beforeEach(() => { box.clear(); Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: storage }); });

// ------------------------------------------------------------------------------------------------ The money rules

test("only the one owner takes money out: anybody else reads why, and finds no button for it", () => {
  const reasons = ["no_right", "owner_only", "several_owners", "no_owner", "no_record", "owner_not_active"] as const;
  for (const lang of languages) for (const kind of kinds) {
    const words = lang === "ar" ? ["سحب الرصيد", "طلب سحب", "إعدادات الدفع", "تغيير الحساب"] : ["Withdraw balance", "Request withdrawal", "Payment settings", "Change the account"];
    const moves = (more: Partial<Wallet>) => buttons(page({ lang, kind, wallet: { ...wallet, ...more } })).filter(text => words.some(word => text.includes(word)));
    // The numbers are fixed, so that a button under a new name cannot slip past the next lines.
    assert.equal(moves({}).length, kind === "vendor" ? 4 : 1, `${lang} ${kind}: the owner finds every button`);
    assert.equal(moves({ availableMinor: 500 }).length, kind === "vendor" ? 2 : 0, "the fee would take everything: only the account can be changed");
    for (const withdrawClosed of reasons) {
      assert.deepEqual(moves({ withdrawClosed }), [], `${lang} ${kind} ${withdrawClosed}`);
      assert.ok(page({ lang, kind, wallet: { ...wallet, withdrawClosed } }).includes(asText(closedWords(withdrawClosed, lang))), `${lang} ${kind} ${withdrawClosed} says why`);
    }
  }
  for (const reason of reasons) assert.ok(arabic.test(closedWords(reason, "ar")) && !arabic.test(closedWords(reason, "en")), reason);
});

test("the password is asked before money moves and before the bank account changes, and a wrong one moves nothing", async () => {
  for (const view of ["amount", "account"]) for (const lang of languages)
    assert.equal(sheet({ lang, view }).match(/<input\b[^>]*type="password"[^>]*>/g)?.length, 1, `${lang} ${view}`);
  const shop = bank(), one = attemptFor(null, 20_000, []);
  assert.deepEqual(await take(one, shop.send, "another"), { ok: false, code: "wrong", fields: {} });
  assert.deepEqual([shop.made.length, shop.availableMinor, lost()], [0, 100_000, null]);
  assert.equal((await take(one, shop.send)).ok, true);
  assert.deepEqual(shop.asked.map(({ init }) => JSON.parse(init.body as string)), ["another", "invented-password"].map(password => ({ key: one.key, amountMinor: 20_000, password, seen: null })));
  const asked: RequestInit[] = [];
  await saveDestination("me", "supplier", "test-store", "4", { label: "Invented", bankName: "Bank of Nowhere", lastFour: "0000" }, "invented-password",
    async (_, init) => { asked.push(init); return new Response(JSON.stringify({ result: wallet.destination })); });
  assert.deepEqual(JSON.parse(asked[0]!.body as string), { revision: "4", label: "Invented", bankName: "Bank of Nowhere", lastFour: "0000", password: "invented-password" });
});

test("after a lost answer the same request is sent once more, and the money is taken once", async () => {
  const shop = bank(), one = attemptFor(null, 20_000, []);
  shop.lose = 1;
  const answer = await take(one, shop.send);
  assert.equal(answer.ok && answer.value.id, "withdrawal-1");
  assert.deepEqual(shop.asked.filter(({ init }) => init.method === "POST").map(({ init }) => JSON.parse(init.body as string).key), [one.key, one.key]);
  assert.deepEqual([shop.made.length, shop.availableMinor, lost()], [1, 80_000, null]);
});

test("a withdrawal of the same amount from another device never passes for a request that did not arrive", async () => {
  const shop = bank(), one = attemptFor(null, 20_000, []), cut: Send = async (address, init) => { if (init.method === "POST") throw new TypeError("no connection"); return shop.send(address, init); };
  await take(attemptFor(null, 20_000, []), shop.send);
  const answer = await take(one, cut), list = shop.made.map(({ key: _, ...other }) => other);
  assert.deepEqual([answer.ok, one.lost, lost(list)?.key], [false, true, one.key], "in the window and after the page was loaded again");
  const early = await settleLost("me", "vendor", "test-store", lost(list)!, shop.send);
  assert.deepEqual([early.ok && early.value.alike?.id, early.ok && !!early.value.waitUntil, lost(list)?.key], ["withdrawal-1", true, one.key]);
  // Only the key decides: sent again it is a request of its own, and that withdrawal is newer than its list. So nothing is taken.
  const second = await take(lost(list)!, shop.send);
  assert.deepEqual([second.ok || second.code, shop.made.length, lost()], ["stale", 1, null]);
});

test("the window says what became of the request, also when it was paid or cancelled in the meantime", () => {
  for (const lang of languages) {
    const [moving, paid, cancelled] = (["in_transfer", "paid", "cancelled"] as const).map(state => madeWords({ state, amountMinor: 20_000 }, lang).join(" "));
    assert.equal(new Set([moving, paid, cancelled]).size, 3);
    assert.match(moving!, lang === "ar" ? /قيد التحويل/ : /in transfer/);
    assert.match(paid!, lang === "ar" ? /تم الدفع/ : /already been paid/);
    assert.ok(cancelled!.includes(money(20_000, lang)) && !/قيد التحويل|in transfer/.test(cancelled! + paid!));
    const again = [true, false].flatMap(alike => ["13:05", null].map(clock => againWords(alike, clock, lang)));
    assert.equal(new Set(again).size, 4);
    for (const text of [moving!, paid!, cancelled!, ...again]) assert.equal(arabic.test(text), lang === "ar", text);
    assert.deepEqual(again.map(text => text.includes("13:05")), [true, false, true, false]);
    assert.ok(!/لم يُسحب شيء|nothing was taken/.test(again[1]!), "with a withdrawal in the list nobody says that nothing was taken");
  }
});

test("a fee that changed since the page was loaded is shown before any money moves", async () => {
  const asked: string[] = [], says = (feeMinor: number, status = 200): Send => async (address, init) => { asked.push(init.method + " " + address);
    return new Response(JSON.stringify(status === 200 ? { result: { amountMinor: 20_000, feeMinor, receiveMinor: 20_000 - feeMinor, availableMinor: 90_000 } } : { error: "unavailable" }), { status }); };
  const seen = { feeMinor: 500, receiveMinor: 19_500, availableMinor: 90_000 }, ask = (send: Send, one = seen, lost = false) => changedFigures("me", "supplier", "test-store", { amountMinor: 20_000, lost }, one, send);
  assert.deepEqual(await ask(says(500)), { ok: true, value: null });
  assert.deepEqual(await ask(says(700)), { ok: true, value: { amountMinor: 20_000, feeMinor: 700, receiveMinor: 19_300, availableMinor: 90_000 } });
  assert.equal((await ask(says(500), { ...seen, receiveMinor: 19_400 })).ok, true);
  assert.notEqual(((await ask(says(500), { ...seen, receiveMinor: 19_400 })) as { value: unknown }).value, null, "what arrives counts too");
  const other = await ask(says(500), { ...seen, availableMinor: 100_000 });
  assert.equal(other.ok && other.value?.availableMinor, 90_000, "a balance that changed is shown too");
  assert.deepEqual(await ask(says(500), { ...seen, availableMinor: 100_000 }, true), { ok: true, value: null }, "but not for a request in doubt: its own money may be missing already");
  assert.equal((await ask(says(700), seen, true) as { value: Preview | null }).value?.feeMinor, 700, "its fee still counts");
  assert.equal((await ask(says(500, 503))).ok, false);
  assert.deepEqual([...new Set(asked)], ["GET /api/supplier/money/test-store/withdrawals?amount=20000"]);
});

test("two tabs with the same list take the money once, and the second one hears that its list is old", async () => {
  const shop = bank(), [first, second] = [attemptFor(null, 20_000, []), attemptFor(null, 20_000, [])], answers = await Promise.all([take(first, shop.send), take(second, shop.send)]);
  assert.deepEqual(answers.map(one => one.ok || one.code), [true, "stale"]);
  assert.deepEqual([shop.made.length, shop.availableMinor, second.lost, lost()], [1, 80_000, false, null], "nothing is in doubt afterwards");
  const list = shop.made.map(({ key: _, ...one }) => one).reverse(), next = attemptFor(null, 20_000, list);
  assert.equal(newerThan(second, { withdrawals: list })?.id, "withdrawal-1");
  assert.deepEqual([newerThan(next, { withdrawals: list }), newerThan(next, { withdrawals: [] })], [null, null]);
  assert.notEqual(next.key, second.key);
  assert.equal((await take(next, shop.send)).ok, true, "whoever saw the newer one may take money again");
  assert.deepEqual([shop.made.length, JSON.parse(shop.asked.at(-1)!.init.body as string).seen], [2, "withdrawal-1"]);
  assert.equal((await take(attemptFor(null, 10_000, [...shop.made].reverse()), shop.send)).ok, true, "the newest of several goes along");
});

test("a lost request never takes the money after another tab did, also when it arrives late", async () => {
  const shop = bank(), sent: RequestInit[] = [], cut: Send = async (_, init) => { sent.push(init); throw new TypeError("no connection"); }, one = attemptFor(null, 20_000, []);
  assert.equal((await take(one, cut)).ok, false);
  assert.equal((await take(attemptFor(null, 20_000, []), shop.send)).ok, true, "a new tab knows nothing of it");
  const list = shop.made.map(({ key: _, ...made }) => made);
  storage.setItem("souqak.withdrawal.me.vendor.test-store", JSON.stringify(one));
  const kept = lost(list)!, answer = await take(kept, shop.send);
  assert.deepEqual([kept.key, answer.ok || answer.code, kept.lost, lost(list)], [one.key, "stale", false, null], "it is sent with the list it was made from, and the doubt is over");
  assert.equal((await shop.send("late", sent[0]!)).status, 409);
  assert.deepEqual([shop.made.length, shop.availableMinor], [1, 80_000]);
});

test("the window says why nothing was taken, and never says so of a request in doubt", () => {
  const newer = { amountMinor: 20_000, requestedAt: "2026-12-25T10:05:00Z" }, says = (one: Partial<Parameters<typeof changedWords>[0]>, lang: "en" | "ar" = "en") => changedWords({ newer: null, fee: false, doubt: false, ...one }, lang);
  for (const lang of ["en", "ar"] as const) for (const part of ["200", "13:05", "25"]) assert.ok(says({ newer }, lang).includes(part), `${lang}: ${part}`);
  assert.match(says({ newer }), /^Nothing was taken now\. .* newer withdrawal .* only if you want another/);
  assert.match(says({ fee: true }), /fee has changed, and nothing was taken/);
  assert.match(says({}), /balance has changed, and nothing was taken/);
  assert.doesNotMatch(says({ fee: true, doubt: true }), /nothing was taken/i);
  assert.doesNotMatch(says({ fee: true, doubt: true }, "ar"), /لم يُسحب شيء/);
  assert.equal(new Set([{ newer }, { fee: true }, {}, { fee: true, doubt: true }].flatMap(one => [says(one), says(one, "ar")])).size, 8);
});

test("an earlier withdrawal of the same amount is not taken for the lost one", async () => {
  const shop = bank();
  await take(attemptFor(null, 20_000, []), shop.send);
  const before = shop.made.map(({ key: _, ...one }) => one), second = attemptFor(null, 20_000, before);
  // This request never arrives; the list shows the earlier one only.
  const answer = await take(second, async (address, init) => { if (init.method === "POST") throw new TypeError("no connection"); return shop.send(address, init); });
  assert.deepEqual([answer.ok, second.lost, shop.made.length], [false, true, 1]);
});

test("a lost answer never takes the money twice, also after the window was closed or the page was loaded again", async () => {
  const shop = bank();
  shop.lose = 2;
  const first = attemptFor(null, 20_000, []), answer = await take(first, shop.send);
  assert.deepEqual([answer, first.lost, shop.made.length], [{ ok: false, code: "unconfirmed", fields: {} }, true, 1]);
  // In the same window: another amount cannot slip in either.
  assert.equal(attemptFor(first, 30_000, []), first);
  // A new window over a page that still shows the old list.
  const again = lost();
  assert.deepEqual([again?.key, again?.amountMinor, again?.lost], [first.key, 20_000, true]);
  assert.match(sheet(), /never taken twice/);
  assert.match(sheet().match(/<input\b[^>]*id="withdraw-amount"[^>]*>/)![0], /(?=.*readOnly="")(?=.*value="200")/);
  const second = await take(attemptFor(again, 20_000, []), shop.send);
  assert.equal(second.ok && second.value.id, "withdrawal-1");
  assert.deepEqual([shop.posts(), shop.made.length, shop.availableMinor, lost()], [3, 1, 80_000, null]);
});

test("the request is kept before it is sent, because the page can be gone before the answer", async () => {
  let kept: Attempt | null = null;
  const one = attemptFor(null, 20_000, []);
  await take(one, async () => { kept ??= lost(); throw new TypeError("no connection"); });
  assert.equal(kept!.key, one.key);
  assert.equal(readLost("another", "vendor", "test-store", []), null, "another person in this tab");
  assert.equal(readLost("me", "vendor", "other-store", []), null, "another store");
  box.set([...box.keys()][0]!, "{not ours");
  assert.equal(lost(), null);
});

test("only a clear answer about the request ends the doubt", async () => {
  const shop = bank(), gone: Send = async () => { throw new TypeError("no connection"); }, one = attemptFor(null, 20_000, []);
  await take(one, gone);
  // A wrong password is refused before the server looks for the request, so it says nothing about the first try.
  assert.equal((await take(one, shop.send, "another")).ok, false);
  assert.deepEqual([one.lost, lost()?.key], [true, one.key]);
  for (const [status, error] of [[401, "signed_out"], [429, "too_many"], [403, "denied"], [503, "unavailable"], [409, "other_account"]] as const) {
    await take(one, async () => new Response(JSON.stringify({ error }), { status }));
    assert.equal(lost()?.key, one.key, error);
  }
  shop.availableMinor = 10_000;
  const answer = await take(one, shop.send);
  assert.deepEqual([answer.ok ? null : answer.fields, one.lost, lost()], [{ amountMinor: "too_much" }, false, null]);
  assert.notEqual(attemptFor(one, 10_000, []).key, one.key, "another amount is another request");
  // A withdrawal of its amount in the list ends the doubt only when the request can no longer arrive.
  await take(one, gone);
  const made = { ...wallet, id: "late", amountMinor: 20_000 } as unknown as Withdrawal;
  assert.deepEqual([lost()?.key, lost([made])?.key], [one.key, one.key]);
  const [[where, text]] = [...box] as [[string, string]];
  box.set(where, JSON.stringify({ ...JSON.parse(text), sentAt: Date.now() - 11 * 60_000 }));
  assert.deepEqual([lost()?.key, lost([made])], [one.key, null]);
});

test("a request that never arrived can be given up, but never while it may still be on its way", async t => {
  t.mock.timers.enable({ apis: ["Date"], now });
  const shop = bank(), minutes = (n: number) => t.mock.timers.setTime(now + n * 60_000), offers = () => buttons(sheet()).includes("Start a new request");
  const cut: Send = async (address, init) => { if (init.method === "POST") throw new TypeError("no connection"); return shop.send(address, init); };
  const settle = (send: Send = shop.send) => settleLost("me", "vendor", "test-store", lost()!, send);
  assert.equal(offers(), false, "nothing is in doubt");
  await take(attemptFor(null, 20_000, []), cut);
  const { key } = lost()!;
  assert.ok(offers(), "the window offers a new start next to the same request");

  // It may arrive yet: its key and amount stay, and asking moves nothing.
  minutes(9);
  const early = await settle();
  assert.deepEqual([early.ok && early.value.waitUntil, early.ok && early.value.alike, lost()?.key, shop.posts()], [now + 10 * 60_000, null, key, 0]);
  // Sent once more with the same key: from then on it may be on its way again.
  await take(lost()!, cut);
  minutes(18);
  await settle();
  assert.equal(lost()?.key, key);
  // No answer from the server is no answer about the request.
  minutes(30);
  assert.equal((await settle(async () => { throw new TypeError("no connection"); })).ok, false);
  assert.equal(lost()?.key, key);
  // Long after, the server's list does not have it: a new request, with its own key and another amount.
  const late = await settle();
  assert.deepEqual([late.ok && late.value.waitUntil, late.ok && late.value.alike, lost(), offers()], [null, null, null, false]);
  const next = attemptFor(lost(), 30_000, []);
  assert.notEqual(next.key, key);
  assert.equal((await take(next, shop.send)).ok, true);
  assert.deepEqual([shop.made.length, shop.availableMinor], [1, 70_000]);
});

test("a request that did arrive stands in the list when somebody wants to start again, and is not made twice", async t => {
  t.mock.timers.enable({ apis: ["Date"], now });
  const shop = bank();
  // Neither of its two answers comes back.
  await take(attemptFor(null, 20_000, []), async (address, init) => { if (init.method === "POST") await shop.send(address, init); throw new TypeError("no connection"); });
  const settle = async () => { const answer = await settleLost("me", "vendor", "test-store", lost()!, shop.send); return answer.ok && [answer.value.alike?.id, answer.value.waitUntil]; };
  assert.deepEqual([await settle(), !!lost()], [["withdrawal-1", now + 10 * 60_000], true]);
  t.mock.timers.setTime(now + 11 * 60_000);
  assert.deepEqual([await settle(), lost(), shop.posts(), shop.made.length], [["withdrawal-1", null], null, 2, 1]);
});

test("without the tab's storage the key still lives as long as the window", async () => {
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, get() { throw new Error("closed"); } });
  const shop = bank(), one = attemptFor(null, 20_000, []);
  shop.lose = 2;
  await take(one, shop.send);
  assert.equal((await take(attemptFor(one, 20_000, []), shop.send)).ok, true);
  assert.equal(shop.made.length, 1);
});

// ------------------------------------------------------------------------------------------------ Amounts

test("an amount is above the fee and never above what is there, in either kind of digits", () => {
  const words = ["", " ", "a hundred", "1,000.555", "5", "5.01", "٢٠٠", "1000", "1000.01", "-20"];
  assert.deepEqual(words.map(typed => amountError(typed, wallet)), ["empty", "empty", "invalid", "invalid", "too_small", null, null, null, "too_much", "invalid"]);
});

test("the suggested amounts are round, at most four, and all of it", () => {
  assert.deepEqual(suggestions(wallet), [10_000, 20_000, 50_000, 100_000]);
  assert.deepEqual(suggestions({ availableMinor: 10_000_000, feeMinor: 500 }), [500_000, 1_000_000, 2_000_000, 5_000_000, 10_000_000]);
  assert.deepEqual([suggestions({ availableMinor: 500, feeMinor: 500 }), suggestions({ availableMinor: -5, feeMinor: 0 }), suggestions({ availableMinor: 501, feeMinor: 500 })], [[], [], [501]]);
});

test("every call names the account and the store's own address", async () => {
  const { send, asked } = bank();
  await readWalletNow("me", "supplier", "test-store", send);
  await previewWithdrawal("me", "vendor", "test-store", 20_000, send);
  assert.deepEqual(asked.map(({ address }) => address), ["/api/supplier/money/test-store/withdrawals", "/api/vendor/money/test-store/withdrawals?amount=20000"]);
  assert.deepEqual(asked.map(({ init }) => new Headers(init.headers).get("X-Souqak-Account")), ["me", "me"]);
  assert.equal(statementHref("vendor", "test-store", "2026-12-01", "2026-12-25"), "/api/vendor/money/test-store/statement?from=2026-12-01&to=2026-12-25");
});

// ------------------------------------------------------------------------------------------------ The page

test("the address keeps what was chosen and drops what the server would refuse", () => {
  const read = (words: string) => readWalletAddress(new URLSearchParams(words)), none = read("");
  assert.deepEqual(none, { period: "all", state: "", kind: "", month: "", page: "1", size: "10" });
  assert.deepEqual(read("period=decade&state=gone&kind=gift&month=2026-13&page=0&size=51"), none);
  const chosen = read("period=week&state=in_transfer&kind=withdrawal&month=2026-02&page=3&size=20");
  assert.deepEqual(read(walletAddress("vendor", "test-store", chosen, { page: "3" }).split("?")[1]!), chosen);
  assert.equal(walletAddress("supplier", "test-store", chosen, { state: "paid", kind: "" }), "/supplier/wallet?store=test-store&period=week&state=paid&month=2026-02&size=20");
  assert.equal(walletAddress("vendor", ""), "/vendor/wallet");
  assert.deepEqual([historyQuestion(none), historyQuestion(chosen)], [{ page: "1", size: "10" }, { page: "3", size: "20", state: "in_transfer", kind: "withdrawal", month: "2026-02" }]);
});

test("months and days are those of Riyadh", () => {
  const months = lastMonths(Date.parse("2026-01-31T21:30:00Z"));
  assert.deepEqual([months[0], months[1], months[2], months.at(-1), months.length], ["2026-02", "2026-01", "2025-12", "2025-03", 12]);
  const one = (requestedAt: string, state: Withdrawal["state"] = "in_transfer") => ({ requestedAt, state, amountMinor: 700 }) as Withdrawal;
  assert.equal(movedToday([one("2026-12-24T21:30:00Z"), one("2026-12-24T20:30:00Z"), one("2026-12-25T09:00:00Z", "paid"), one("2026-12-25T09:00:00Z", "cancelled")], now), 700);
  assert.equal(movedToday([], now), 0);
  assert.equal(movedToday(Array(100).fill(one("2026-12-25T09:00:00Z")), now), null, "the list may not hold the whole day");
});

test("against nothing there is no percentage", () => {
  const sum = (...amounts: number[]) => amounts.map(amountMinor => ({ day: "2026-12-01", amountMinor }));
  assert.deepEqual([compareDays(sum(300, -100), sum(100)), compareDays(sum(100), sum(-100)), compareDays(sum(5), sum(0, 0)), compareDays([], [])],
    [{ sum: 200, percent: 100 }, { sum: 100, percent: 200 }, { sum: 5, percent: null }, { sum: 0, percent: null }]);
});

test("the chart's lines are round, hold every day, and go below zero for refunds", () => {
  for (const amounts of [[29_000], [1], [123_456, 5], [-4_000, 9_000], [-700], [999_999_999]]) {
    const lines = chartLines(amounts);
    assert.ok(lines[0]! <= Math.min(0, ...amounts) && lines.at(-1)! >= Math.max(0, ...amounts) && lines.includes(0) && lines.length <= 7, `${amounts}: ${lines}`);
  }
  for (const last30 of [days, days.map(day => ({ ...day, amountMinor: 0 })), days.map(day => ({ ...day, amountMinor: -day.amountMinor }))])
    assert.doesNotMatch(page({ overview: { ...overview, last30 } }), /NaN|Infinity/);
});

test("both pages are drawn in both languages, say that the money is a trial, and have a name for every line", () => {
  for (const lang of languages) for (const kind of kinds) {
    const lines = lineKinds.flatMap(name => lineStates.map(state => ({ ...history.lines[0]!, id: name + state, kind: name, state })));
    for (const html of [page({ lang, kind }), page({ lang, kind, history: { ...history, total: 0, lines: [] }, wallet: { ...wallet, destination: null } }), page({ lang, kind, history: { ...history, total: 25, size: 50, lines } }),
      sheet({ lang, kind }), sheet({ lang, kind, view: "account" }), sheet({ lang, kind, wallet: { ...wallet, destination: null } })]) {
      assert.doesNotMatch(html, /MISSING-|undefined|NaN|\[object/);
      assert.match(html, lang === "ar" ? /أموال تجريبية/ : /Trial money/);
      if (lang === "en") assert.doesNotMatch(html, arabic);
    }
  }
  assert.deepEqual([1, 2, 3, 11, 103].map(count => daysWords(count, "ar")), ["يوم واحد", "يومين", "3 أيام", "11 يومًا", "103 أيام"]);
});

/** An amount as a reader sees it from left to right, with "$" for the Arabic currency. As in a browser, the first letter with a direction decides
 * on which side the line begins; what is set apart (U+2066 to U+2069) stays whole and decides nothing. */
const seen = (text: string) => {
  const parts = text.replace("ر.س", "$").match(/\u2066[^\u2069]*\u2069|\d[\d.,]*|./gu)!, first = parts.find(part => /^[$\p{L}\u200e]/u.test(part));
  return (first === "$" ? parts.reverse() : parts).join("").replace(/[\u200e\u2066\u2069]/g, "");
};

test("an amount has one form on the whole page: the currency keeps its side, and a minus stands in front of the number", () => {
  assert.deepEqual([5_050, -5_050, -123_450].map(minor => seen(amount(minor, "ar"))), ["$ 50.50", "$ -50.50", "$ -1,234.50"]);
  assert.equal(seen(amount(-5_050, "en")), "-50.50 SAR");
  const lines = [12_345, -5_050].map((amountMinor, n) => ({ ...history.lines[0]!, id: `line-${n}`, amountMinor }));
  for (const lang of languages) {
    const html = page({ lang, history: { ...history, total: 2, lines }, overview: { ...overview, earnedMinor: 700_150, earnedTodayMinor: -5_050 } });
    const times = (minor: number) => html.split(`<bdi>${amount(minor, lang)}</bdi>`).length - 1;
    assert.deepEqual([times(700_150), times(12_345), times(-5_050)], [1, 1, 2], `${lang}: a card, a line of the table, and less than nothing in both`);
  }
});

// ------------------------------------------------------------------------------------------------ The investor's plan

const plan = (id: "basic" | "plus", more: Partial<Plan> = {}): Plan => ({ id, nameAr: id === "basic" ? "الأساسية" : "المتقدمة", nameEn: id === "basic" ? "Basic" : "Plus",
  featuresAr: ["لوحة التحكم"], featuresEn: ["Dashboard"], monthlyMinor: 0, yearlyMinor: 0, recommended: false, ...more });
const current: NonNullable<PlanPage["current"]> = { planId: "basic", period: "month", renewsOn: "2027-01-25", endsOn: null, nextPlanId: null, nextPeriod: null };
const plans = (more: Partial<PlanPage> = {}): PlanPage => ({ revision: "3", plans: [plan("basic"), plan("plus")], current: null, ...more });
const drawn = (start: PlanPage, lang = "en") => draw(InvestorPlan, { lang, account: "me", store: "test-investor", start });

test("a price nobody has decided is said to be open, and is never free or a zero", () => {
  for (const lang of languages) {
    const html = drawn(plans(), lang);
    assert.equal(html.match(lang === "ar" ? /السعر لم يُحدَّد بعد/g : /Price not set yet/g)?.length, 2);
    assert.match(html, lang === "ar" ? /لم تُحدَّد الأسعار بعد\. لا تدفع شيئًا الآن/ : /The prices are not decided yet\. You pay nothing now/);
    assert.doesNotMatch(html, /free|مجان|<bdi>|MISSING-|undefined/i);
    if (lang === "en") assert.doesNotMatch(html, arabic);
  }
  const priced = plan("basic", { monthlyMinor: 1_100, yearlyMinor: 11_100 });
  assert.ok(drawn(plans({ plans: [priced] })).includes(`<bdi>${money(1_100, "en")}</bdi> <small>every month`));
  assert.ok(drawn(plans({ plans: [priced], current: { ...current, period: "year" } })).includes(`<bdi>${money(11_100, "en")}</bdi> <small>every year`));
  assert.match(drawn(plans({ plans: [] })), /No plans are offered/);
});

test("the plan page says what runs, what comes and what ends, and only a plan that runs on can be stopped", () => {
  const last = day("2027-01-25", "en"), moving = drawn(plans({ current: { ...current, nextPlanId: "plus", nextPeriod: "month" } })), ending = drawn(plans({ current: { ...current, endsOn: "2027-01-25" } }));
  assert.deepEqual(buttons(drawn(plans())), ["Choose Basic", "Choose Plus"]);
  assert.deepEqual(buttons(drawn(plans({ current }))), ["This is your plan", "Choose Plus", "Stop the plan"]);
  assert.deepEqual([buttons(moving), buttons(ending)], [["Stay on Basic", "Already chosen", "Stop the plan"], ["Stay on Basic", "Choose Plus"]]);
  assert.ok(moving.includes(`You move to the Plus plan (monthly) on ${last}.`) && ending.includes(`It ends on ${last}.`));
});

test("a lost or a late answer about the plan is read again and never shown as done", async () => {
  const before = plans({ current }), after = plans({ revision: "4", current: { ...current, nextPlanId: "plus", nextPeriod: "month" } }), asked: RequestInit[] = [];
  const yes = () => new Response(JSON.stringify({ result: after })), no = (status: number, error: string) => () => new Response(JSON.stringify({ error }), { status });
  const ask = (post: (() => Response) | null, read: (() => Response) | null) => changePlan("me", "test-investor", before, { action: "choose", planId: "plus", period: "month" }, async (_, init) => {
    asked.push(init);
    const answer = init.method === "POST" ? post : read;
    if (!answer) throw new TypeError("no connection");
    return answer();
  });
  assert.deepEqual(await ask(yes, null), { now: after, code: null });
  const { key, ...sent } = JSON.parse(asked[0]!.body as string);
  assert.deepEqual([sent, /^[0-9a-f-]{36}$/.test(key)], [{ revision: "3", action: "choose", planId: "plus", period: "month" }, true]);
  for (const post of [null, no(503, "unconfirmed"), no(409, "stale"), no(409, "unknown_plan"), no(404, "missing")]) {
    assert.deepEqual(await ask(post, yes), { now: after, code: "read_again" });
    assert.deepEqual(await ask(post, null), { now: before, code: "reload" });
  }
  asked.length = 0;
  assert.deepEqual([await ask(no(403, "denied"), yes), asked.length], [{ now: before, code: "denied" }, 1]);
});
