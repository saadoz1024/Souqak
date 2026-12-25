// The addresses and words of the service pages, without a browser. Invented names only.
import assert from "node:assert/strict";
import test from "node:test";
import { affiliatePage, bookingsPage, failureWords, inWords, isKind, kindPage, kinds, kindWords, lastPage, providerPage, readAsked, servicesPage, socialLinks, yearsWords } from "../lib/services.ts";

test("every address carries the store, and only what was chosen", () => {
  assert.equal(servicesPage("store-one"), "/vendor/services?store=store-one");
  assert.equal(affiliatePage("store-one"), "/vendor/services/affiliate?store=store-one");
  assert.equal(bookingsPage("store-one"), "/vendor/services/bookings?store=store-one");
  assert.equal(bookingsPage("store-one", 3), "/vendor/services/bookings?store=store-one&page=3");
  assert.equal(kindPage("store-one", "model"), "/vendor/services/model?store=store-one");
  assert.equal(kindPage("store-one", "company", "a & b", 2), "/vendor/services/company?store=store-one&search=a+%26+b&page=2");
  assert.equal(providerPage("store-one", "model", "test-model"), "/vendor/services/model/test-model?store=store-one");
  assert.equal(providerPage("store-one", "model", "a/b?c", "2027-01"), "/vendor/services/model/a%2Fb%3Fc?store=store-one&month=2027-01");
  // What stands in the address of a page comes from anybody.
  assert.equal(new URL(servicesPage("x&store=y#z"), "https://souqak.test").searchParams.get("store"), "x&store=y#z");
});

test("the three kinds of the server, and nothing else", () => {
  assert.deepEqual([...kinds], ["company", "model", "influencer"]);
  for (const kind of kinds) for (const words of Object.values(kindWords[kind])) assert.ok(words.ar && words.en);
  for (const other of ["models", "Model", "affiliate", "bookings", "toString", "", undefined]) assert.equal(isKind(other), false);
});

test("a missing language is never made up", () => {
  assert.deepEqual(inWords({ ar: "اسم", en: "Name" }, "en"), { text: "Name", lang: "en" });
  assert.deepEqual(inWords({ ar: "اسم", en: " " }, "en"), { text: "اسم", lang: "ar" });
  assert.deepEqual(inWords({ en: "Name" }, "ar"), { text: "Name", lang: "en" });
  assert.equal(inWords({ ar: "", en: "" }, "ar"), null);
  assert.equal(inWords(null, "ar"), null);
});

test("social pages: three networks, only over https", () => {
  assert.deepEqual(socialLinks({ youtube: "https://www.youtube.com/@test", instagram: "https://www.instagram.com/test" }).map(({ key }) => key), ["instagram", "youtube"]);
  assert.deepEqual(socialLinks({ tiktok: "javascript:alert(1)", instagram: "http://www.instagram.com/test", other: "https://souqak.test" }), []);
});

test("what an address asks for is cut to what the server reads", () => {
  assert.deepEqual(readAsked({}), { search: "", page: 1 });
  assert.deepEqual(readAsked({ search: "  one  ", page: "4" }), { search: "one", page: 4 });
  for (const page of ["0", "-1", "1.5", "x", "1000000", ["2", "3"]]) assert.equal(readAsked({ page }).page, 1);
  assert.equal(readAsked({ search: "a".repeat(140) }).search.length, 100);
  assert.equal(readAsked({ search: ["a", "b"] }).search, "");
  assert.deepEqual([[0, 12], [12, 12], [13, 12]].map(([total, size]) => lastPage(total!, size!)), [1, 1, 2]);
});

test("years and failures in both languages", () => {
  assert.deepEqual([0, 1, 2, 3, 10, 11].map(years => yearsWords(years, "ar")), ["أقل من سنة", "سنة واحدة", "سنتان", "3 سنوات", "10 سنوات", "11 سنة"]);
  assert.deepEqual([0, 1, 5].map(years => yearsWords(years, "en")), ["Less than a year", "1 year", "5 years"]);
  // Nobody may read "saved" where nobody knows, and a closed service is named as closed.
  assert.match(failureWords("unconfirmed", "en"), /do not know/);
  assert.match(failureWords("booking_closed", "en"), /closed now/);
  assert.equal(failureWords("something_new", "ar"), "لم يُحفظ. حاول مرة أخرى.");
});
