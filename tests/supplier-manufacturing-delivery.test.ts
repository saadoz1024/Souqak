// Delivery and packaging of the manufacturing draft: which days and texts may be saved.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkDelivery, readDay } from "../lib/supplier-manufacturing-delivery.ts";
import { checkDraft, draftInput, formOf, type DraftForm } from "../lib/supplier-manufacturing-draft.ts";
import { today } from "../lib/supplier-quotes.ts";

const empty = formOf(null), now = { today: "2026-12-29", savedWish: null };
const wish = (wishedOn: string, day: { today: string; savedWish: string | null } = now) => checkDelivery({ ...empty, wishedOn }, day).wishedOn;

test("nothing filled in is fine, and so is every choice", () => {
  assert.deepEqual(checkDelivery(empty, now), {});
  for (const speed of ["", "economy", "normal", "fast"] as const) for (const packaging of ["", "none", "custom", "basic"] as const)
    assert.deepEqual(checkDelivery({ ...empty, speed, packaging }, now), {});
});

test("only a day of the calendar, from today on", () => {
  for (const day of ["2026-12-29", "2026-12-30", "2028-02-29", "2199-12-31"]) assert.equal(wish(day), undefined, day);
  for (const day of ["2027-02-29", "2027-04-31", "2027-13-01", "2027-00-10", "2027-1-5", "2200-01-01", "0027-01-01", "tomorrow"]) assert.equal(wish(day), "invalid", day);
  for (const day of ["2026-12-28", "2000-01-01"]) assert.equal(wish(day), "past", day);
});

test("today is the day in Riyadh, also at 21:30 UTC", () => {
  const before = today(Date.parse("2026-12-29T20:59:59Z")), after = today(Date.parse("2026-12-29T21:30:00Z"));
  assert.deepEqual([before, after], ["2026-12-29", "2026-12-30"]);
  assert.equal(wish("2026-12-29", { today: before, savedWish: null }), undefined);
  // Chosen at 23:59 and saved after midnight.
  assert.equal(wish("2026-12-29", { today: after, savedWish: null }), "past");
});

test("a saved day that has passed stays, but no other day that has passed", () => {
  const day = { today: "2026-12-29", savedWish: "2026-12-20" };
  assert.deepEqual(checkDraft({ ...empty, wishedOn: "2026-12-20", quantity: "5" }, day), {});
  assert.deepEqual([wish("2026-12-21", day), wish("2026-12-19", day), wish("2026-12-29", day), wish("", day)], ["past", "past", undefined, undefined]);
});

test("a typed day counts in all three kinds of digits, and a half-typed one is no day", () => {
  for (const typed of ["1/3/2027", "01/03/2027", " 1-3-2027 ", "1.3.2027", "1 / 3 / 2027", "2027-03-01", "2027/3/1", "١/٣/٢٠٢٧", "٢٠٢٧-٠٣-٠١", "۱/۳/۲۰۲۷", "\u200F١/٣/٢٠٢٧\u200F"])
    assert.equal(readDay(typed), "2027-03-01", typed);
  assert.deepEqual([readDay(""), readDay("  "), readDay("\u200F")], ["", "", ""]);
  assert.equal(readDay("29/2/2028"), "2028-02-29");
  for (const typed of ["1", "1/3", "1/3/", "1/3/27", "1/3/202", "29/2/2027", "31/4/2027", "3/13/2027", "0/3/2027", "1/3-2027", "1/3/2027/", "-1/3/2027", "2027-3-2027", "1/3/20277", "1 March 2027", "بكرة"])
    assert.equal(readDay(typed), "invalid", typed);
});

test("requirements: 2,000 characters with line breaks", () => {
  const says = (requirements: string) => checkDelivery({ ...empty, requirements }, now).requirements;
  for (const text of ["a".repeat(2000), "📦".repeat(2000), "  " + "ب".repeat(2000) + "\n", "سطر\r\nLine two\n\nثالث", " \n "]) assert.equal(says(text), undefined);
  assert.equal(says("a".repeat(2001)), "too_long");
  assert.equal(says("📦".repeat(2001)), "too_long");
  for (const text of ["bell\u0007", "a\tb", "\ud800", "\ufffd"]) assert.equal(says(text), "invalid");
});

test("not filled in and no packaging are saved as two different things", () => {
  const packed = (packaging: DraftForm["packaging"]) => draftInput({ ...empty, packaging }, null)!.packaging;
  assert.deepEqual([packed(""), packed("none")], [null, "none"]);
});
