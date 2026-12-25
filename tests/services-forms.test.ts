// The commission, the discount code and the calendar of the service pages, without a browser. Invented values only.
import assert from "node:assert/strict";
import test from "node:test";
import { makeCoupon, noCoupon, readCoupon, readRate, saveRate, startCoupon } from "../lib/affiliate.ts";
import { answerBooking, answerWords, askFor, freeDays, monthName, nextMonth, readMonth, timeName, today, weekDays, weeks } from "../lib/bookings.ts";
import {
  addProvider, addTime, addWords, changeProvider, checkProvider, draftErrors, draftOf, providerFieldWords, providerForm, providerWords, readProvidersAsked, removeTime, socialLink,
  staffProviderPage, staffProvidersPage, timeAfter,
} from "../lib/services.ts";

const limits = { least: 5, most: 30 }, now = new Date("2027-01-10T09:00:00Z");
const answers = (...list: (unknown | null)[]) => {
  const sent: { address: string; method?: string; body: unknown }[] = [];
  const send = async (address: string, init: RequestInit) => {
    sent.push({ address, method: init.method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const next = list.shift();
    if (next === null) throw new TypeError("lost");
    if (typeof next === "string") return Response.json({ error: next }, { status: 409 });
    return Response.json({ result: next });
  };
  return { sent, send };
};

test("a commission is a whole percentage inside the limits", () => {
  assert.deepEqual(["5", " 15 %", "٣٠", "۱۵٪"].map(text => readRate(text, limits)), [5, 15, 30, 15]);
  assert.deepEqual(["", "4", "31", "15.5", "-5", "x", "0015"].map(text => readRate(text, limits)), [null, null, null, null, null, null, null]);
});

test("a discount code: riyals become halalas, and every wrong box is named", () => {
  const good = { ...noCoupon, name: "Test", code: " TEST ", value: "20", startsOn: "2027-01-10", endsOn: "2027-01-20" };
  assert.deepEqual(readCoupon(good, now), { coupon: { name: "Test", code: "TEST", kind: "percent", value: 20, currency: "SAR", startsOn: "2027-01-10", endsOn: "2027-01-20" } });
  const amount = readCoupon({ ...good, kind: "amount", value: "١٩٫٩٩", useLimit: "100" }, now);
  assert.ok("coupon" in amount && amount.coupon.value === 1999 && amount.coupon.useLimit === 100);
  assert.deepEqual(readCoupon(noCoupon, now), { errors: { name: "required", code: "required", value: "required", startsOn: "required", endsOn: "required" } });
  assert.deepEqual(readCoupon({ ...good, value: "101", useLimit: "0", endsOn: "2027-01-09" }, now), { errors: { value: "invalid", useLimit: "invalid", endsOn: "before_start" } });
  assert.deepEqual(readCoupon({ ...good, startsOn: "2027-01-01", endsOn: "2027-01-09" }, now), { errors: { endsOn: "past" } });
});

test("a lost answer is looked up, and never sent as something new", async () => {
  const saved = answers(null, { rate: 15, revision: "2", ...limits });
  assert.equal((await saveRate("test-account", "test-store", 15, "1", saved.send)).ok, true);
  assert.deepEqual(saved.sent.map(({ method }) => method), ["POST", "GET"]);
  const lost = answers(null, { rate: 10, revision: "1", ...limits });
  assert.deepEqual(await saveRate("test-account", "test-store", 15, "1", lost.send), { ok: false, code: "unconfirmed", fields: {} });
  const coupon = answers(null, { coupon: { id: "c", code: "TEST", status: "draft" } });
  await makeCoupon("test-account", "test-store", "test-key", {} as never, coupon.send);
  const draft = { id: "c", code: "TEST", status: "draft", revision: "1" };
  const started = answers(null, { coupon: { ...draft, status: "running" } }, null, { coupon: draft });
  assert.deepEqual([await startCoupon("a", "s", draft, started.send), await startCoupon("a", "s", draft, started.send)].map(({ ok }) => ok), [true, false]);
  const booking = answers(null, { id: "b" });
  await askFor("test-account", "test-store", "test-model", { key: "test-key", time: "t", session: "ads" }, booking.send);
  for (const { sent } of [coupon, booking]) assert.deepEqual(sent[0], sent[1]);
});

test("the calendar is a true one, in Riyadh", () => {
  assert.equal(today(new Date("2026-12-31T21:30:00Z")), "2027-01-01");
  assert.deepEqual([readMonth("2027-03", now), readMonth("2026-12", now), readMonth("2027-13", now), readMonth(undefined, now)], ["2027-03", "2027-01", "2027-01", "2027-01"]);
  assert.deepEqual([nextMonth("2026-12", 1), nextMonth("2027-01", -1)], ["2027-01", "2026-12"]);
  // 1 January 2027 is a Friday, the last place of a week that begins on Saturday.
  assert.deepEqual(weeks("2027-01")[0], [null, null, null, null, null, null, "2027-01-01"]);
  assert.deepEqual(weeks("2027-02").flat().filter(Boolean).length, 28);
  assert.equal(weekDays("en")[0]!.long, "Saturday");
  assert.match(monthName("2027-01", "ar"), /يناير.*2027/);
  assert.deepEqual(["00:00", "09:30", "12:00", "14:00"].map(time => timeName(time, "en")), ["12:00 am", "9:30 am", "12:00 pm", "2:00 pm"]);
});

test("only free times are shown, and only days that have one", () => {
  const time = (id: string, free: boolean) => ({ id, startsAt: "", time: "09:00", free });
  assert.deepEqual(freeDays([{ date: "2027-01-11", times: [time("a", true), time("b", false)] }, { date: "2027-01-12", times: [time("c", false)] }]),
    [{ date: "2027-01-11", times: [time("a", true)] }]);
});

// ---- Souqak's team
const words = (say: (code: string, lang: "ar" | "en") => string, codes: string[]) => {
  for (const lang of ["ar", "en"] as const) {
    const all = codes.map(code => say(code, lang));
    assert.equal(new Set([...all, say("anything else", lang)]).size, codes.length + 1);
  }
};

test("the team's answer to a booking goes once more after a lost one, with the reason only when there is one", async () => {
  const lost = answers(null, { state: "declined" });
  assert.equal((await answerBooking("a", "b 1", "decline", "3", "No time", lost.send)).ok, true);
  assert.deepEqual(lost.sent[0], { address: "/api/staff/bookings/b%201", method: "POST", body: { action: "decline", revision: "3", reason: "No time" } });
  assert.deepEqual(lost.sent[1], lost.sent[0]);
  const confirmed = answers({ state: "confirmed" });
  await answerBooking("a", "b", "confirm", "3", undefined, confirmed.send);
  assert.deepEqual(confirmed.sent.map(({ body }) => body), [{ action: "confirm", revision: "3" }]);
  const refused = answers("store_stopped", { state: "confirmed" });
  assert.deepEqual(await answerBooking("a", "b", "confirm", "3", undefined, refused.send), { ok: false, code: "store_stopped", fields: {} });
  assert.equal(refused.sent.length, 1);
});

test("every refusal has words of its own in both languages", () => {
  const shared = ["stale", "invalid", "missing", "expired", "denied", "signed_out", "other_account", "unconfirmed"];
  words(answerWords, [...shared, "store_stopped", "own"]);
  assert.equal(answerWords("closed", "en"), answerWords("stale", "en"));
  words(providerWords, [...shared, "closed", "not_ready", "reused", "taken"]);
  words(providerFieldWords, ["name", "summary", "about", "city", "tags", "links", "experienceYears", "agreedOn", "agreement"]);
  assert.equal(providerFieldWords("links.instagram", "en"), providerFieldWords("links", "en"));
});

test("a second press on list, or a lost answer, reads the person before anything is said", async () => {
  const one = { id: "p", revision: "3" }, at = (revision: string, state: string) => ({ id: "p", revision, state });
  const press = async (action: "list" | "take_off", ...list: unknown[]) => { const { sent, send } = answers(...list), got = await checkProvider("a", one, action, action === "list" ? undefined : "Why", send); return [got.ok || got.code, sent.length]; };
  assert.deepEqual(await press("list", "stale", at("4", "listed")), [true, 2]);
  assert.deepEqual(await press("list", null, at("4", "listed")), [true, 2]);
  assert.deepEqual(await press("take_off", "stale", at("4", "off")), [true, 2]);
  // Somebody changed the words, so nobody has looked at them as they are now.
  assert.deepEqual(await press("list", "stale", at("4", "waiting")), ["stale", 2]);
  assert.deepEqual(await press("list", "stale", at("5", "listed")), ["stale", 2]);
  assert.deepEqual(await press("list", null, at("3", "waiting")), ["unconfirmed", 2]);
  assert.deepEqual(await press("list", null, null), ["unconfirmed", 2]);
  assert.deepEqual(await press("list", "not_ready", at("4", "listed")), ["not_ready", 1]);
});

const draft = { ...draftOf(null), nameAr: " اسم تجريبي ", summaryEn: "Invented", tags: [{ ar: "أزياء", en: "" }], tag: "Perfume, أزياء", instagram: "@test.name", gender: "female" as const, years: "٥", agreedOn: "2026-12-01", agreement: "File 1" };
test("the form goes whole, and a company's form without what belongs to a person", () => {
  assert.deepEqual(providerForm(draft), {
    name: { ar: "اسم تجريبي", en: "" }, summary: { ar: "", en: "Invented" }, about: null, city: null, tags: [{ ar: "أزياء", en: "" }, { ar: "", en: "Perfume" }], languages: [],
    links: { instagram: "https://www.instagram.com/test.name" }, featured: false, gender: "female", experienceYears: 5, agreedOn: "2026-12-01", agreement: "File 1",
  });
  const { gender, experienceYears, agreedOn, agreement } = providerForm({ ...draft, kind: "company" });
  assert.deepEqual([gender, experienceYears, agreedOn, agreement], [null, null, null, null]);
  assert.deepEqual(draftErrors(draftOf(null)), { name: "required", summary: "required" });
  assert.deepEqual(draftErrors({ ...draft, years: "81", agreement: " " }), { experienceYears: "invalid", agreement: "required" });
  assert.deepEqual([draftErrors({ ...draft, agreedOn: "" }), draftErrors({ ...draft, kind: "company", years: "x", agreedOn: "" })], [{ agreedOn: "required" }, {}]);
  assert.deepEqual(draftOf({ ...providerForm(draft), kind: "model" }).instagram, "https://www.instagram.com/test.name");
});

test("an account is written as the server takes it, and what is no account stays as typed", () => {
  assert.deepEqual(["name", "@name", "instagram.com/name/", "https://www.instagram.com/name?igsh=1"].map(text => socialLink("instagram", text)), Array(4).fill("https://www.instagram.com/name"));
  assert.deepEqual([socialLink("tiktok", "tiktok.com/@a.b"), socialLink("youtube", "@a-b")], ["https://www.tiktok.com/@a.b", "https://www.youtube.com/@a-b"]);
  assert.deepEqual([socialLink("instagram", " "), socialLink("instagram", "https://example.com/name"), socialLink("youtube", "youtube.com/channel/UC1")], [null, "https://example.com/name", "youtube.com/channel/UC1"]);
  assert.deepEqual(addWords([{ ar: "", en: "Fashion" }], "fashion، عطور,  two  words "), [{ ar: "", en: "Fashion" }, { ar: "عطور", en: "" }, { ar: "", en: "two words" }]);
});

test("a saved form is recognised after a lost answer, and the words of somebody else are not", async () => {
  const form = providerForm(draft), saved = { ...form, summary: { en: "Invented", ar: "" }, id: "p", revision: "4", state: "waiting" }, one = { id: "p", revision: "3" };
  assert.equal((await changeProvider("a", one, form, answers(null, saved).send)).ok, true);
  for (const other of [{ ...saved, summary: { ar: "", en: "Other" } }, { ...saved, revision: "5" }, { ...saved, revision: "3" }]) assert.equal((await changeProvider("a", one, form, answers("stale", other).send)).ok, false);
  const fresh = answers(null, saved);
  assert.equal((await addProvider("a", "key", "model", form, fresh.send)).ok, true);
  assert.deepEqual(fresh.sent[1], fresh.sent[0]);
  assert.equal(fresh.sent[0]!.address, "/api/staff/providers");
});

test("a time that was added or taken off before the answer was lost is found again", async () => {
  const wanted = { date: "2027-02-01", time: "10:00", minutes: 60 }, stands = { times: [{ ...wanted, id: "t", held: null }] }, none = { times: [] };
  const got = async (list: unknown[], act: (send: never) => Promise<{ ok: boolean }>) => { const { sent, send } = answers(...list); return [(await act(send as never)).ok, sent.at(-1)!.address]; };
  const month = "/api/staff/providers/p/times?month=2027-02", add = (send: never) => addTime("a", "p", wanted, send), remove = (send: never) => removeTime("a", "p", { id: "t", date: wanted.date }, send);
  assert.deepEqual([await got([null, stands], add), await got([null, none], add)], [[true, month], [false, month]]);
  assert.deepEqual([await got([null, none], remove), await got(["missing", none], remove), await got([null, stands], remove)], [[true, month], [true, month], [false, month]]);
  assert.deepEqual([timeAfter(wanted), timeAfter({ ...wanted, time: "09:45", minutes: 90 }), timeAfter({ ...wanted, time: "23:30", minutes: 30 })], ["11:00", "11:15", ""]);
});

test("the addresses of the team's list", () => {
  assert.deepEqual([staffProvidersPage(), staffProvidersPage({ state: "off", kind: "model", search: "a b", page: 2 }), staffProviderPage("p", "2027-02")],
    ["/staff/providers", "/staff/providers?state=off&kind=model&search=a+b&page=2", "/staff/providers?one=p&month=2027-02"]);
  assert.deepEqual(readProvidersAsked({ state: "x", kind: "y", page: "0" }), { state: "waiting", kind: "", search: "", page: 1 });
});
