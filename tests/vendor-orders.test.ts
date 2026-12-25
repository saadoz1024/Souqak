// The address, the words and the calls of the store's orders (V011, V012). The list itself: tests/store-orders.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Locale } from "../lib/catalog.ts";
import type { Parcel } from "../lib/server/fulfilment.ts";
import { addressLines, beforeDiscount, countOf, exportOrders, fileStatus, lateWords, lineWords, listAddress, moveOrder, parcelWords, periods, periodWords, place, readAddress, readOrder, readPieces, refusalWords,
  stages, stageWords, stepsOf, tabOf, takeStep, unpacked, type Attempt, type Destination, type OrderDetails, type Refusal, type Rights } from "../lib/vendor-orders.ts";

const id = "ord-251225-7k3m9qab";
const all: Rights = { accept: true, ship: true, export: true };
const parcel = (lines: Parcel["lines"], shippedAt: string | null = null): Parcel =>
  ({ number: "SQ-1", madeAt: "2026-12-25T09:00:00Z", shippedAt, lines, steps: [], simulated: true });
const lines = [{ line: 1, quantity: 3 }, { line: 2, quantity: 1 }] as OrderDetails["lines"];
const answer = (body: unknown, status = 200) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

test("the address holds what was chosen, and an old or a wrong one still opens", () => {
  const start = readAddress(new URLSearchParams());
  assert.deepEqual(start, { search: "", stage: "", days: "", page: "1", size: "10", order: "" });
  assert.equal(listAddress("shop-a", start), "/vendor/orders?store=shop-a");
  const chosen = { search: "أحمد 5", stage: "in_progress", days: "30", page: "3", size: "20", order: id };
  assert.deepEqual(readAddress(new URL(listAddress("shop-a", chosen, { page: "3" }), "http://x").searchParams), chosen);
  assert.deepEqual(readAddress(new URLSearchParams({ stage: "unpaid", days: "8", page: "0", size: "11", order: "../x", search: " a\u0000\uD800 " })), { ...start, search: "a" });
  assert.equal(readAddress(new URLSearchParams({ search: "x".repeat(300) })).search.length, 100);
});
test("every change but a page number starts at page 1", () => {
  const now = { ...readAddress(new URLSearchParams()), page: "4" };
  assert.equal(listAddress("shop-a", now, { stage: "new" }), "/vendor/orders?store=shop-a&stage=new");
  assert.equal(listAddress("shop-a", now, { page: "5" }), "/vendor/orders?store=shop-a&page=5");
});

test("a tab stands for its stages, and its number is their sum", () => {
  assert.deepEqual(["", ...stages, "in_progress"].map(tabOf), ["", "new", "in_progress", "in_progress", "in_progress", "completed", "cancelled", "in_progress"]);
  const counts = { new: 2, being_prepared: 3, shipped: 4, cancelled: 1 };
  assert.deepEqual([countOf(counts, "new"), countOf(counts, "in_progress"), countOf(counts, "completed"), countOf(counts, "cancelled")], [2, 7, 0, 1]);
});

test("what is in no parcel yet", () => {
  assert.deepEqual(unpacked({ lines, parcels: [] }), lines);
  assert.deepEqual(unpacked({ lines, parcels: [parcel([{ line: 1, quantity: 1 }]), parcel([{ line: 1, quantity: 1 }, { line: 2, quantity: 1 }], "2026-12-25T10:00:00Z")] }), [{ line: 1, quantity: 1 }]);
  assert.deepEqual(unpacked({ lines, parcels: [parcel(lines)] }), []);
});
test("the next steps follow the stage, the parcels and the person's rights", () => {
  const waiting = [parcel([{ line: 1, quantity: 1 }])], left = [parcel([{ line: 1, quantity: 1 }], "2026-12-25T10:00:00Z")];
  assert.deepEqual(stepsOf({ stage: "new", parcels: [] }, all), ["accept", "decline"]);
  assert.deepEqual(stepsOf({ stage: "being_prepared", parcels: waiting }, all), ["pack", "ship", "decline"]);
  assert.deepEqual(stepsOf({ stage: "being_prepared", parcels: left }, all), ["pack", "ship"], "nothing is rejected once a parcel has left");
  assert.deepEqual(stepsOf({ stage: "ready_to_ship", parcels: waiting }, all), ["ship", "decline"]);
  for (const stage of ["shipped", "completed", "cancelled"] as const) assert.deepEqual(stepsOf({ stage, parcels: left }, all), [], stage);
  assert.deepEqual(stepsOf({ stage: "new", parcels: [] }, { ...all, accept: false }), []);
  assert.deepEqual(stepsOf({ stage: "being_prepared", parcels: [] }, { ...all, ship: false }), ["decline"]);
});
test("pieces as they are typed", () => {
  assert.deepEqual(["", " ", "0", "3", " ٢ ", "03"].map(typed => readPieces(typed, 3)), [0, 0, 0, 3, 2, 3]);
  assert.deepEqual(["4", "-1", "1.5", "a", "1e3", "9999999"].map(typed => readPieces(typed, 3)), [null, null, null, null, null, null]);
});

test("where the parcels go", () => {
  const to: Destination = { country: "SA", name: "Test Person", firstName: "Test", lastName: "Person", region: "eastern", city: "الدمام", district: "الشاطئ", building: "19-A",
    buildingType: "apartment", postalCode: "32411", shortAddress: null, fullAddress: "شارع الخليج\nبجانب البحر" };
  assert.equal(place(to, "ar"), "الدمام، المنطقة الشرقية");
  assert.equal(place({ city: "Riyadh", region: "riyadh" }, "en"), "Riyadh", "a city with the name of its region stands there once");
  assert.deepEqual(addressLines(to, "ar"), ["شارع الخليج\nبجانب البحر", "شقة 19-A · الشاطئ", "الدمام، المنطقة الشرقية 32411"]);
  assert.deepEqual(addressLines({ ...to, city: "Dammam", district: null, building: null, buildingType: "other" }, "en"), ["شارع الخليج\nبجانب البحر", "Dammam, Eastern Province 32411"]);
  // The Saudi National Address short code, once the server gives it (T2.8).
  assert.deepEqual(addressLines({ ...to, shortAddress: "RRRD2929" }, "ar"), [...addressLines(to, "ar"), "العنوان الوطني المختصر: RRRD2929"]);
  assert.equal(addressLines({ ...to, shortAddress: "RRRD2929" }, "en").at(-1), "Short National Address: RRRD2929");
  assert.deepEqual(addressLines({ ...to, shortAddress: null }, "ar"), addressLines(to, "ar"), "no empty line for an address without one");
});
test("the price before the discount", () => assert.equal(beforeDiscount({ totalMinor: 18000, discountMinor: 4000 }), 22000));

const attempt: Attempt = { action: "pack", key: "k1", revision: "4", lines: [{ line: 1, quantity: 2 }] };
const move = (send: () => Promise<Response>) => moveOrder("me", "shop-a", id, attempt, send);

test("a step goes out once, as it is, for the person of the page", async () => {
  let sent: { address: string; init: RequestInit } | undefined;
  const order = { id, stage: "ready_to_ship", revision: "5" };
  const moved = await moveOrder("me", "shop-a", id, attempt, async (address, init) => { sent = { address, init }; return Response.json({ result: order }); });
  assert.deepEqual(moved, order);
  assert.equal(sent!.address, `/api/vendor/orders/shop-a/${id}`);
  assert.equal(sent!.init.method, "POST");
  assert.deepEqual(JSON.parse(sent!.init.body as string), attempt);
  assert.ok(Object.values(sent!.init.headers as Record<string, string>).includes("me"), "the server compares the account");
});
test("a refusal keeps its reason", async () => {
  for (const code of ["denied", "missing", "stale", "state", "conflict", "invalid", "signed_out", "other_account"] as const)
    assert.equal(await move(answer({ error: code }, 409)), code);
  assert.equal(await move(answer({ error: "busy" }, 429)), "failed");
  assert.equal(await move(answer("", 404)), "failed");
});
test("without a clear answer nobody says that it failed", async () => {
  assert.equal(await move(async () => { throw new TypeError("network"); }), "unconfirmed");
  assert.equal(await move(answer("<html>Bad gateway</html>", 502)), "unconfirmed");
  assert.equal(await move(answer({ error: "unconfirmed" }, 503)), "unconfirmed");
  assert.equal(await move(answer("not JSON")), "unconfirmed");
  assert.equal(await move(answer({ result: { id: "ord-251225-00000000", stage: "new" } })), "unconfirmed", "the answer is about another order");
  assert.equal(await move(answer({ result: { id, stage: "unknown" } })), "unconfirmed");
});
test("an order that cannot be read is not shown", async () => {
  assert.equal(await readOrder("me", "shop-a", id, answer({ error: "missing" }, 404)), null);
  assert.equal(await readOrder("me", "shop-a", id, async () => { throw new TypeError("network"); }), null);
  assert.deepEqual(await readOrder("me", "shop-a", id, answer({ result: { id, stage: "new" } })), { id, stage: "new" });
});

test("a product written in one language keeps its name on the page of the other", () => {
  const both = { nameAr: "كوب", nameEn: "Cup", optionAr: "كبير", optionEn: "Large" }, ar = { name: "كوب", option: "كبير" }, en = { name: "Cup", option: "Large" };
  assert.deepEqual([lineWords(both, "ar"), lineWords(both, "en")], [ar, en]);
  for (const lang of ["ar", "en"] as const) {
    assert.deepEqual(lineWords({ ...both, nameEn: "", optionEn: "" }, lang), ar, lang);
    assert.deepEqual(lineWords({ ...both, nameAr: "", optionAr: "" }, lang), en, lang);
    assert.equal(lineWords({ ...both, optionAr: null, optionEn: null }, lang).option, "", "no option, nothing to show");
  }
});

const number = "#" + id.toUpperCase(), now = { id, stage: "cancelled", revision: "9" };
const lost = async (): Promise<Response> => { throw new TypeError("network"); };
/** Takes a step against a server that answers so. The person closes the order while the request of the kind `during` is on its way. */
async function take(post: () => Promise<Response>, get: () => Promise<Response>, { during = "", lang = "en" as Locale } = {}) {
  let open = true;
  return takeStep("me", "shop-a", { id, number }, attempt, lang, () => open, async (_, { method = "GET" }) => {
    if (method === during) open = false;
    return (method === "POST" ? post : get)();
  });
}

test("only what was read just now is called how the order stands now", async () => {
  for (const code of ["stale", "state", "conflict"] as const) {
    const refused = answer({ error: code }, 409);
    assert.deepEqual(await take(refused, answer({ result: now })), { order: now, refusal: code, late: "" });
    for (const unread of [lost, answer({ error: "unavailable" }, 503), answer({ result: { ...now, id: "ord-251225-00000000" } })])
      assert.deepEqual(await take(refused, unread), { order: null, refusal: "changed", late: "" }, code);
  }
  assert.doesNotMatch(refusalWords("changed", "ar"), /هذه حالته الآن/);
  assert.doesNotMatch(refusalWords("changed", "en"), /how it stands now/);
  assert.match(refusalWords("changed", "ar"), /أغلقه ثم افتحه مرة أخرى/);
  assert.match(refusalWords("changed", "en"), /Close it, then open it again/);
});
test("a step that was done, and a refusal without a change, read nothing more", async () => {
  let reads = 0;
  const never = async () => { reads++; return Response.json({ result: now }); };
  assert.deepEqual(await take(answer({ result: now }), never), { order: now, refusal: null, late: "" });
  assert.deepEqual(await take(answer({ error: "denied" }, 403), never), { order: null, refusal: "denied", late: "" });
  assert.deepEqual(await take(lost, never), { order: null, refusal: "unconfirmed", late: "" });
  assert.equal(reads, 0);
});
test("a no or a lost answer reaches the list when the order was closed meanwhile", async () => {
  const stale = answer({ error: "stale" }, 409), read = answer({ result: now });
  const changed = `Order \u2068${number}\u2069: The order changed before you saved. Open it to see how it stands now.`;
  assert.deepEqual(await take(stale, read, { during: "POST" }), { order: now, refusal: "stale", late: changed });
  assert.equal((await take(stale, read, { during: "GET" })).late, changed, "closed while the order was read again");
  assert.equal((await take(stale, lost, { during: "GET" })).late, changed, "and it could not be read");
  assert.equal((await take(lost, lost, { during: "POST" })).late, `Order \u2068${number}\u2069: The connection broke, so the change may have been saved. Open it to see how it stands now.`);
  assert.equal((await take(answer({ error: "denied" }, 403), lost, { during: "POST", lang: "ar" })).late, `الطلب \u2068${number}\u2069: ${refusalWords("denied", "ar")}`);
  assert.equal((await take(read, lost, { during: "POST" })).late, "", "what was done shows in its row");
});

test("the file takes the search, the status and the days of the list", async () => {
  const bodies: unknown[] = [], file = { filename: "orders.csv", csv: "a", rows: 1, limited: false };
  const send = async (address: string, init: RequestInit) => { assert.equal(address, "/api/vendor/reports/shop-a/orders-export"); bodies.push(JSON.parse(init.body as string)); return Response.json({ result: file }); };
  assert.deepEqual(await exportOrders("me", "shop-a", "ar", { search: "أحمد", stage: "in_progress", from: "2026-12-19", to: "2026-12-25" }, send), file);
  await exportOrders("me", "shop-a", "en", { search: "", stage: "", from: null, to: null }, send);
  assert.deepEqual(bodies, [{ language: "ar", search: "أحمد", status: "processing", from: "2026-12-19", to: "2026-12-25" }, { language: "en" }]);
  assert.deepEqual(["", ...stages].map(fileStatus), ["", "new", "accepted", "accepted", "shipped", "completed", "cancelled"]);
  assert.equal(await exportOrders("me", "shop-a", "en", { search: "", stage: "", from: null, to: null }, answer({ error: "denied" }, 403)), "denied");
  assert.equal(await exportOrders("me", "shop-a", "en", { search: "", stage: "", from: null, to: null }, answer({ result: {} })), "failed");
});

test("everything has its words in both languages", () => {
  const refusals: Refusal[] = ["denied", "missing", "stale", "state", "conflict", "changed", "invalid", "unconfirmed", "signed_out", "other_account", "failed"];
  for (const refusal of refusals) {
    const late = [lateWords(number, refusal, "ar"), lateWords(number, refusal, "en")];
    // Isolated, as <bdi> does it: otherwise the # stands on the wrong side of the number in Arabic.
    assert.ok(late[0]!.startsWith(`الطلب \u2068${number}\u2069: `) && late[1]!.startsWith(`Order \u2068${number}\u2069: `), "the list names the order");
    assert.doesNotMatch(late.join(), /هذه حالته الآن|This is how it stands|أغلقه|Close it/, "the order is closed already");
    assert.match(refusalWords(refusal, "ar"), /[\u0600-\u06FF].*\.$/su, refusal);
    assert.match(refusalWords(refusal, "en"), /^[A-Z][^\u0600-\u06FF]*\.$/su, refusal);
  }
  for (const words of [...Object.values(stageWords), ...periods.map(days => periodWords[days]), ...Object.values(parcelWords)]) {
    assert.match(words[0], /[\u0600-\u06FF]/u);
    assert.doesNotMatch(words[1], /[\u0600-\u06FF]/u);
  }
});
