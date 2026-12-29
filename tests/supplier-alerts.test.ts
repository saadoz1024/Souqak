import assert from "node:assert/strict";
import { test } from "node:test";
import { alertsAddress, moment, periodStart, readAlerts } from "../lib/supplier-alerts.ts";

const read = (query: string) => readAlerts(new URLSearchParams(query));
const one = "0a000000-0000-4000-8000-000000000001", two = "0a000000-0000-4000-8000-000000000002";
const none = { status: "", period: "", before: "", alert: "", search: "", page: "1", size: "20" };

test("an address is read back as it was written, and unknown values count as not chosen", () => {
  const asked = { ...none, status: "unread", period: "30", before: one, alert: two };
  assert.deepEqual(readAlerts(new URL("http://x" + alertsAddress("sup-one", asked, {})).searchParams), asked);
  assert.deepEqual(read("status=__proto__&period=8&before=1&alert=../x&page=4&search=a"), none);
});

test("another status or period starts at the newest alert, and opening one stays where it is", () => {
  const now = read(`status=read&before=${one}`);
  assert.equal(alertsAddress("sup-one", now, { period: "7" }), "/supplier/notifications?store=sup-one&status=read&period=7");
  assert.equal(alertsAddress("sup-one", now, { alert: two }), `/supplier/notifications?store=sup-one&status=read&before=${one}&alert=${two}`);
});

test("a period begins at midnight in Riyadh and holds today", () => {
  const before = Date.parse("2026-12-31T20:59:59Z"), after = Date.parse("2026-12-31T21:00:00Z");
  assert.equal(periodStart("", before), null);
  assert.equal(periodStart("1", before), "2026-12-31T00:00:00+03:00");
  assert.equal(periodStart("1", after), "2027-01-01T00:00:00+03:00");
  assert.equal(periodStart("7", after), "2026-12-26T00:00:00+03:00");
  assert.equal(periodStart("90", after), "2026-10-04T00:00:00+03:00");
});

test("a time is written in Riyadh in both languages", () => {
  assert.match(moment("2026-12-31T21:05:00Z", "en"), /01 January 2027.*00:05/);
  assert.match(moment("2026-12-31T21:05:00Z", "ar"), /2027/);
});
