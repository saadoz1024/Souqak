// What the investor's pages work out for themselves (lib/investor.ts): addresses, words for a missing figure, and calls whose answer got lost.
import assert from "node:assert/strict";
import test from "node:test";
import { amountLines, canWithdraw, compareAddress, enquiryWords, exportComparison, figure, findStores, gapWords, leftOutWords, nameOf, readChosen, readPeriod, readStoresAddress,
  reasonWords, refusalWords, refused, runs, sendEnquiry, setWatched, shortDay, shortMoney, storeAddress, storesAddress, storesQuestion, withdraw, type Letter } from "../lib/investor.ts";

const letter: Letter = { key: "00000000-0000-4000-8000-000000000001", store: "test-store", interest: "partnership", amount: "100000", goal: "A second branch", message: "An invented question" };
const enquiry = { id: "e1", state: "new", revision: "1" };
type Asked = { address: string; init: RequestInit };
/** Answers once, and keeps what it was asked. */
const server = (status: number, body: unknown, asked: Asked[] = []) => async (address: string, init: RequestInit) => {
  asked.push({ address, init });
  return new Response(body === undefined ? "<html>" : JSON.stringify(body), { status });
};
const broken = async () => { throw new TypeError("no connection"); };

test("the list's address keeps what was chosen and drops what nobody can choose", () => {
  const read = (words: string) => readStoresAddress(new URLSearchParams(words));
  assert.deepEqual(read(""), { search: "", category: "", city: "", watched: "", sort: "newest", page: "1", size: "10" });
  assert.deepEqual(read("search=%20Oud%20&city=Riyadh&watched=1&sort=sales&page=3&size=20"),
    { search: "Oud", category: "", city: "Riyadh", watched: "1", sort: "sales", page: "3", size: "20" });
  assert.deepEqual(read("watched=yes&sort=oldest&page=-2&size=5000"), read(""));
  assert.equal(read("search=" + "a".repeat(300)).search.length, 100);
});

test("a change starts again at page 1, and the way back reads the same", () => {
  const now = readStoresAddress(new URLSearchParams("search=Oud&sort=growth&page=4&size=20"));
  const next = new URL(storesAddress("mine", now, { city: "الرياض" }), "http://local");
  assert.equal(next.pathname, "/investor/stores");
  assert.deepEqual([...next.searchParams.keys()].sort(), ["city", "search", "size", "sort", "store"]);
  assert.deepEqual(readStoresAddress(next.searchParams), { ...now, city: "الرياض", page: "1" });
  assert.equal(new URL(storesAddress("mine", now, { page: "2" }), "http://local").searchParams.get("page"), "2");
  assert.equal(storesAddress("", readStoresAddress(new URLSearchParams())), "/investor/stores");
  assert.deepEqual(storesQuestion(readStoresAddress(new URLSearchParams())), { sort: "newest", page: "1", size: "10" });
});

test("one to four different stores are compared, in one of three periods", () => {
  assert.deepEqual(readChosen("a,b,a,../c,D,b-2,c,d,e"), ["a", "b", "b-2", "c"]);
  assert.deepEqual(readChosen(null), []);
  assert.equal(compareAddress("mine", ["a", "b"], "7"), "/investor/compare?store=mine&stores=a,b&days=7");
  assert.equal(compareAddress("mine", []), "/investor/compare?store=mine");
  assert.equal(storeAddress("mine", "a", "90"), "/investor/stores/a?store=mine&days=90");
  assert.deepEqual([null, "7", "8", "90"].map(readPeriod), ["30", "7", "30", "90"]);
});

test("a missing figure says why and is never a zero", () => {
  assert.equal(figure({ value: null, reason: "closed" }, "money", "en"), null);
  assert.equal(figure({ value: 0 }, "money", "en"), "0 SAR");
  assert.equal(figure({ value: 1234550 }, "money", "ar"), "12,345.50 ر.س");
  assert.deepEqual([12.34, -3, 0].map(value => figure({ value }, "growth", "en")), ["+12.3%", "-3%", "0%"]);
  assert.equal(figure({ value: 3.2 }, "rate", "en"), "3.2%");
  const reasons = ["closed", "locked", "no_data", "no_period_before", "not_counted", "too_few_stores", "too_few_orders"] as const;
  for (const lang of ["ar", "en"] as const) assert.equal(new Set(reasons.map(reason => reasonWords(reason, lang))).size, reasons.length);
  assert.equal(leftOutWords(undefined, "ar"), "");
  assert.equal(new Set([1, 2, 3, 11].map(weeks => leftOutWords(weeks, "ar"))).size, 4);
});

test("one language is enough for a name", () => {
  assert.deepEqual([nameOf({ ar: "متجر", en: "" }, "en"), nameOf({ ar: "", en: "Shop" }, "ar"), nameOf({ ar: "متجر", en: "Shop" }, "en")], ["متجر", "Shop", "Shop"]);
});

test("every call names the account, and asks the investor's own business", async () => {
  const asked: Asked[] = [];
  await setWatched("me", "mine", "other", true, server(200, { result: {} }, asked));
  await findStores("me", "mine", "عود", server(200, { result: { stores: [] } }, asked));
  await withdraw("me", "mine", { id: "e1", revision: "3" }, server(200, { result: { ...enquiry, state: "withdrawn" } }, asked));
  assert.deepEqual(asked.map(({ address }) => address.split("?")[0]), ["/api/investor/watchlist/mine", "/api/investor/stores/mine", "/api/investor/enquiries/mine/e1"]);
  assert.deepEqual(asked.map(({ init }) => new Headers(init.headers).get("X-Souqak-Account")), ["me", "me", "me"]);
  assert.deepEqual(JSON.parse(asked[0]!.init.body as string), { store: "other", watched: true });
  assert.deepEqual(JSON.parse(asked[2]!.init.body as string), { action: "withdraw", revision: "3" });
  assert.equal(new URLSearchParams(asked[1]!.address.split("?")[1]).get("search"), "عود");
});

test("a lost answer to a letter is a doubt, and to a question or a file a failure", async () => {
  for (const send of [broken, server(502, undefined), server(200, {}), server(200, { result: { id: "e1", state: "gone" } })])
    assert.equal(await sendEnquiry("me", "mine", letter, send), "unconfirmed");
  for (const send of [broken, server(502, undefined), server(200, { result: {} })]) {
    assert.equal(await findStores("me", "mine", "", send), "failed");
    assert.equal(await exportComparison("me", "mine", ["a", "b"], "30", "ar", send), "failed");
  }
  assert.deepEqual(await sendEnquiry("me", "mine", letter, server(200, { result: enquiry })), enquiry);
});

test("the server's refusals are told in words, each in its own", async () => {
  const codes = ["denied", "missing", "stale", "invalid", "used", "signed_out", "other_account", "messages_closed", "investors_closed"] as const;
  for (const code of codes) assert.equal(await sendEnquiry("me", "mine", letter, server(409, { error: code })), code);
  assert.equal(await sendEnquiry("me", "mine", letter, server(500, { error: "failed" })), "failed");
  assert.equal(await sendEnquiry("me", "mine", letter, server(429, { error: "something_new" })), "failed");
  for (const lang of ["ar", "en"] as const) assert.equal(new Set([...codes, "unconfirmed", "failed"].map(code => refusalWords(code as "failed", lang))).size, codes.length + 2);
  assert.equal(refused("denied"), true);
  assert.equal(refused(enquiry), false);
});

test("the chart draws no line over a missing week, and a zero is a week with a figure", () => {
  assert.deepEqual(runs([5, 0, null, 7, null, null, 1, 2]), [[0, 1], [3], [6, 7]]);
  assert.deepEqual([runs([null, null]), runs([]), runs([3])], [[], [], [[0]]]);
});

test("the chart's lines are round amounts from zero that hold the highest week", () => {
  // In halalas: 100 is one riyal.
  assert.deepEqual(amountLines(0), [0, 100, 200, 300, 400]);
  assert.deepEqual(amountLines(1_234_500), [0, 500_000, 1_000_000, 1_500_000]);
  assert.deepEqual(amountLines(10_000), [0, 2_500, 5_000, 7_500, 10_000]);
  for (let riyals = 1; riyals < 5_000_000; riyals = riyals * 3 + 1) {
    const lines = amountLines(riyals * 100);
    assert.ok(lines.at(-1)! >= riyals * 100 && lines.length >= 3 && lines.length <= 5, riyals + " riyals: " + lines);
    assert.equal(new Set(lines.map(shortMoney)).size, lines.length, "two lines read the same: " + lines.map(shortMoney));
  }
  assert.deepEqual([shortMoney(1_250_000), shortMoney(0), shortDay("2026-12-06", "en"), shortDay("2026-12-06", "ar")], ["12.5K", "0", "6 Dec", "6 ديسمبر"]);
});

test("a week without revenue says why, and how many there are", () => {
  const weeks = (...reasons: (string | null)[]) => reasons.map(reason => ({ salesMinor: reason ? { value: null, reason: reason as "closed" } : { value: 100 } }));
  assert.equal(gapWords(weeks(null, null), "en"), "");
  assert.equal(gapWords(weeks("closed", "closed"), "en"), "Not shared by the store");
  assert.equal(gapWords(weeks(null, "too_few_orders"), "en"), "1 week has no figure: Too few orders");
  assert.equal(gapWords(weeks("no_data", "too_few_orders", "no_data", null), "en"), "3 weeks have no figure: No data, Too few orders");
  const counted = [1, 2, 3, 11].map(count => gapWords(weeks(null, ...Array(count).fill("no_data")), "ar").split(":")[0]);
  assert.deepEqual(counted, ["أسبوع واحد بلا رقم", "أسبوعان بلا رقم", "3 أسابيع بلا رقم", "11 أسبوعاً بلا رقم"]);
});

test("only an open enquiry can be taken back", () => {
  assert.deepEqual(["new", "read", "answered", "declined", "withdrawn"].filter(state => canWithdraw({ state })), ["new", "read", "answered"]);
  assert.deepEqual([enquiryWords("read", "ar"), enquiryWords("read", "en"), enquiryWords("other", "en")], ["مقروء", "Read", ""]);
});
