import assert from "node:assert/strict";
import { test } from "node:test";
import { askedStates, daysWords, minorOf, months, quotesAddress, readQuotes, statuses, tabNames, tabOf, tabs, totals } from "../lib/supplier-quotes.ts";
import { countPieces, day, money } from "../lib/supplier-format.ts";

const read = (query: string) => readQuotes(new URLSearchParams(query));

test("each state of a quote stands in exactly one tab", () => {
  assert.deepEqual(tabNames.flatMap(tab => [...tabs[tab].holds]).sort(), [...statuses].sort());
  for (const status of statuses) assert.ok((tabs[tabOf(status)].holds as readonly string[]).includes(status));
});

test("an address is read back as it was written, and unknown values count as not chosen", () => {
  const asked = { search: "Najd 12", tab: "progress", status: "", month: "2026-12", page: "3", size: "20", quote: "q-2026-00012" } as const;
  assert.deepEqual(readQuotes(new URL("http://x" + quotesAddress("sup-one", asked, { page: "3" })).searchParams), asked);
  assert.deepEqual(read("tab=__proto__&status=paid&month=2026-13&page=0&size=7&quote=../1"),
    { search: "", tab: "new", status: "", month: "", page: "1", size: "10", quote: "" });
  assert.equal(read("tab=new&status=accepted").tab, "done", "a chosen state decides the tab");
  assert.equal(askedStates(read("tab=ended")), "expired,declined");
  assert.equal(askedStates(read("status=draft")), "draft");
});

test("a change of the list starts again at page 1", () => {
  assert.equal(quotesAddress("sup-one", read("page=4&search=a"), { search: "b" }), "/supplier/quotes?store=sup-one&search=b");
});

test("months are counted in Riyadh", () => {
  const list = months(Date.parse("2026-12-31T22:00:00Z"));
  assert.equal(list[0], "2027-01");
  assert.equal(list.length, 12);
  assert.equal(list[11], "2026-02");
  assert.match(day("2026-12-31T22:00:00Z", "en"), /01 January 2027/);
});

test("amounts and counts are written for both languages", () => {
  assert.equal(money(123450, "en"), "1,234.50 SAR");
  assert.equal(money(500000, "ar"), "5,000 ر.س");
  assert.equal(countPieces(1, "en"), "1 piece");
  assert.equal(countPieces(3, "ar"), "3 قطع");
  assert.equal(countPieces(30, "ar"), "30 قطعة");
  assert.equal(daysWords(5, 7, "ar"), "5 - 7 أيام");
  assert.equal(daysWords(1, 1, "en"), "1 day");
});

test("a missing or unclear amount is never counted as zero", () => {
  assert.equal(minorOf("24,50"), null);
  assert.equal(minorOf("١٬٢٣٤٫٥"), 123450);
  const line = { productId: "a", optionId: null, nameAr: "", nameEn: "", quantity: "2", price: "10" };
  const terms = { validUntil: "", days: "", shipping: "5", discount: "", notes: "" };
  assert.equal(totals({ lines: [line], terms }).total, 2500);
  assert.equal(totals({ lines: [line, { ...line, price: "" }], terms }).total, null);
});
