// The commission, the discount code and the calendar of the service pages, without a browser. Invented values only.
import assert from "node:assert/strict";
import test from "node:test";
import { makeCoupon, noCoupon, readCoupon, readRate, saveRate, startCoupon } from "../lib/affiliate.ts";
import { askFor, freeDays, monthName, nextMonth, readMonth, timeName, today, weekDays, weeks } from "../lib/bookings.ts";

const limits = { least: 5, most: 30 }, now = new Date("2027-01-10T09:00:00Z");
const answers = (...list: (unknown | null)[]) => {
  const sent: { address: string; method?: string; body: unknown }[] = [];
  const send = async (address: string, init: RequestInit) => {
    sent.push({ address, method: init.method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const next = list.shift();
    if (next === null) throw new TypeError("lost");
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
