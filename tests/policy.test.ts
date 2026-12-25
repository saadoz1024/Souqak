// The four information pages: their texts, and the pages drawn on the server without Next, in both languages.
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { HelpContact } from "../lib/help.ts";
import { policyDraft, policyOrder, policyParts, policyTexts } from "../lib/policy.ts";
import { storefrontPages } from "../lib/storefront-pages.ts";
import { component } from "./fixtures/draw.ts";

const { PolicyPage } = await component("store/policy-page");
const languages = ["ar", "en"] as const;
const contacts: HelpContact[] = [
  { slot: "help-phone", contact: "+966 11 000 0000", title: { ar: "الهاتف", en: "Phone" }, hours: null },
  { slot: "help-email", contact: "help@example.test", title: { ar: "البريد", en: "Mail" }, hours: null },
];
const header = { products: null, categories: [], visitor: "out", owner: null, first: null, here: "/about" };
const draw = (page: string, lang: string, reached = contacts) =>
  renderToStaticMarkup(createElement(PolicyPage, { lang, page, header, contacts: reached })) as string;

test("every page has a text in both languages, with the same parts", () => {
  assert.deepEqual([...policyOrder].sort(), Object.keys(storefrontPages).sort());
  for (const page of policyOrder) {
    const [ar, en] = languages.map(lang => policyTexts[page][lang]);
    assert.equal(ar.sections.length, en.sections.length, page);
    assert.ok(en.sections.length > 1, page);
    for (const text of [ar, en].flatMap(({ intro, sections }) => [intro, ...sections.flatMap(one => [one.title, one.text])]))
      assert.ok(text.trim() === text && text.length > 2, `${page}: ${text}`);
  }
});

test("a name in braces becomes a link to that page, and an unknown one is refused", () => {
  assert.deepEqual(policyParts("See {returns}.", "en"), ["See ", { page: "returns", name: "Returns and Refunds Policy" }, "."]);
  assert.deepEqual(policyParts("{terms}", "ar"), [{ page: "terms", name: "الشروط والأحكام" }]);
  assert.throws(() => policyParts("{shipping}", "en"), /No page for \{shipping\}/);
});

test("the about page no longer says that nobody can order", () => {
  assert.doesNotMatch(JSON.stringify(policyTexts.about), /unavailable in this preview|غير متاحة في هذه المعاينة/);
});

for (const lang of languages) test(`the four pages in ${lang}`, () => {
  for (const page of policyOrder) {
    const html = draw(page, lang);
    assert.doesNotMatch(html, /MISSING-|[{}]|undefined/, page);
    assert.equal(html.split("<h1>").length, 2, page);
    assert.ok(html.includes(`<h1>${storefrontPages[page][lang]}</h1>`), page);
    assert.equal(html.includes(lang === "ar" ? "مسودة للمراجعة" : "Draft for review"), policyDraft, page);
    // The page itself is marked in the list of the four, and only it.
    assert.deepEqual([...html.matchAll(/href="\/(\w+)" aria-current="page"/g)].map(m => m[1]), [page]);
    for (const { title } of policyTexts[page][lang].sections) assert.ok(html.includes(`<h2>${title.replaceAll("&", "&amp;")}</h2>`), title);
  }
});

test("the footer links only to pages that exist, and shows the contacts that staff published", () => {
  const html = draw("terms", "en");
  const footer = html.slice(html.indexOf("<footer"));
  assert.deepEqual([...footer.matchAll(/href="([^"]+)"/g)].map(m => m[1]), ["/", "/help", "/account/orders", "/returns",
    "/help#contact", "/search", "/about", "/terms", "/privacy", "/vendor/start", "tel:+966110000000", "mailto:help@example.test"]);
  assert.doesNotMatch(footer, /Subscribe|Flash|Careers/);
  assert.doesNotMatch(draw("terms", "en", []), /tel:|mailto:|example/);
});

test("a contact that is neither a number nor an address is words, not a link", () => {
  const odd = (slot: HelpContact["slot"], contact: string) => draw("terms", "en", [{ ...contacts[0], slot, contact }]);
  assert.match(odd("help-phone", "٠١١ ٠٠٠ ٠٠٠٠"), /href="tel:0110000000"/);
  assert.doesNotMatch(odd("help-phone", "ask at the desk"), /tel:/);
  assert.doesNotMatch(odd("help-email", "help@example.test?bcc=x@example.test"), /mailto:/);
});
