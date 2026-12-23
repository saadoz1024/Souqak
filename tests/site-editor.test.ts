// The parts of the website editor without a screen: names, CSS, two languages, and telling two pages apart.
import assert from "node:assert/strict";
import { test } from "node:test";
import { blocks, contacts, look, policies, root, targets, type Field, type Fields } from "../lib/site-blocks.ts";
import { lookCss, onAccent, readable } from "../lib/site-css.ts";
import { blockShapes } from "../lib/site-shapes.ts";
import { pageOf, productsOn, samePage, savedWords, say, write, written } from "../lib/site-editor.ts";
import { blockGroups, blockWords, choiceWords, contactWords, fieldWords, lookGroups, lookWords, mistakeWords, nameOf, policyWords, targetWords } from "../lib/site-words.ts";

const each = (fields: Fields, visit: (name: string, field: Field) => void) => {
  for (const [name, field] of Object.entries(fields)) {
    visit(name, field);
    if (field.kind === "list") each(field.of, visit);
  }
};

test("everything a page can hold has a name in both languages, and no name is left over", () => {
  const seen = new Set<string>(), choices = new Set<string>();
  const visit = (owner: string) => (name: string, field: Field) => {
    seen.add(fieldWords[`${owner}.${name}`] ? `${owner}.${name}` : name);
    if (field.kind === "choice") field.of.forEach(one => choices.add(one));
  };
  each(root, visit("root"));
  for (const [type, fields] of Object.entries(blocks)) each(fields, visit(type));
  for (const field of Object.values(look)) if (field.kind === "choice") field.of.forEach(one => choices.add(one));
  const names = (words: object) => Object.keys(words).sort();
  assert.deepEqual(names(fieldWords), [...seen].sort());
  assert.deepEqual(names(choiceWords), [...choices].sort());
  assert.deepEqual(names(lookWords), names(look));
  assert.deepEqual(lookGroups.flatMap(group => group.fields).sort(), names(look));
  assert.deepEqual(names(blockWords), names(blocks));
  assert.deepEqual(blockGroups.flatMap(group => group.blocks).sort(), names(blocks), "each block stands once in the list to add from");
  assert.deepEqual([names(targetWords), names(policyWords), names(contactWords)], [names(targets), [...policies].sort(), [...contacts].sort()]);
  for (const words of [blockWords, fieldWords, choiceWords, lookWords, targetWords, policyWords, contactWords])
    for (const [name, { ar, en }] of Object.entries(words)) assert.ok(ar.trim() && en.trim(), name);
});

test("design options become CSS, and nothing else does", () => {
  assert.equal(lookCss("a", { all: { pt: 20, col: "#0A1b2c", hide: false }, phone: { hide: true } }),
    ".b-a{padding-block-start:20px;color:#0A1b2c}@media(max-width:600px){.b-a{display:none!important}}");
  assert.equal(lookCss("a", { all: { bg: "red;}body{display:none", fs: "20", pt: 9999, font: "x", hov: "constructor", made: 1 } }), "");
  assert.equal(lookCss("</style><script>", { all: { gap: 4 } }), ".b-stylescript{gap:4px}");
  assert.equal(lookCss("a", null), "");
});

test("what phones switch off stays off phones, and stays on elsewhere", () => {
  const css = lookCss("a", { all: { hide: true, sh: 30, ent: "rise", hov: "lift", pt: 4 }, phone: { hide: false, sh: 0, ent: "none", hov: "none" } });
  assert.equal(css, ".b-a{padding-block-start:4px}@media not all and (max-width:600px){.b-a{box-shadow:0 10px 30px #16152433;animation:shop-rise .7s both;display:none!important}.b-a:hover{translate:0 -8px}}");
  // Another movement replaces the first one. Both together would lift and grow.
  assert.equal(lookCss("a", { all: { hov: "lift" }, phone: { hov: "grow" } }), "@media not all and (max-width:600px){.b-a:hover{translate:0 -8px}}@media(max-width:600px){.b-a:hover{scale:1.05}}");
  assert.equal(lookCss("a", { all: { hide: true, sh: 30 }, phone: { pt: 4 } }), ".b-a{box-shadow:0 10px 30px #16152433;display:none!important}@media(max-width:600px){.b-a{padding-block-start:4px}}", "without a choice for phones the rule holds everywhere");
});

test("words stay readable with every store colour", () => {
  const light = (hex: string) => { const [r, g, b] = [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255).map(one => one <= 0.04045 ? one / 12.92 : ((one + 0.055) / 1.055) ** 2.4); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
  const contrast = (a: string, b: string) => { const [low, high] = [light(a), light(b)].sort((x, y) => x - y); return (high! + 0.05) / (low! + 0.05); };
  assert.deepEqual([onAccent("#674096"), onAccent("#ffe600"), onAccent("#000000"), onAccent("#ffffff")], ["#ffffff", "#161524", "#ffffff", "#161524"]);
  const steps = ["00", "33", "66", "99", "cc", "ff"];
  for (const r of steps) for (const g of steps) for (const b of steps) {
    const hex = "#" + r + g + b;
    assert.ok(contrast(onAccent(hex), hex) >= 4.2, `${onAccent(hex)} on ${hex}`);
    for (const ground of ["#ffffff", "#eceef3"]) assert.ok(contrast(readable(hex), ground) >= 4.5, `${readable(hex)} on ${ground}`);
  }
  assert.equal(readable("#674096"), "#674096", "a colour that can be read stays as it is");
});

test("a saved time tells its day, unless that is today", () => {
  const now = new Date("2026-12-23T20:30:00Z"); // 23:30 in Riyadh
  assert.equal(savedWords("2026-12-23T09:05:00Z", "en", now), "12:05");
  assert.equal(savedWords("2026-12-22T20:59:00Z", "en", now), "22 December 2026, 23:59");
  assert.equal(savedWords("2026-12-22T21:00:00Z", "en", now), "00:00", "the day begins in Riyadh, not in London");
  assert.match(savedWords("2026-12-20T09:05:00Z", "ar", now), /^20 ديسمبر 2026.*، .*12:05/);
  assert.equal(savedWords(null, "ar", now), "");
});

test("the products of a page are found in lists, in links and inside boxes", () => {
  const link = (product: string) => ({ to: { kind: "product", product } });
  assert.deepEqual(productsOn([{ type: "Products", props: { id: "a", products: [{ product: "p1" }, { product: "p2" }] } },
    { type: "Box", props: { id: "b", items: [{ type: "Button", props: { id: "c", ...link("p3") } }, { type: "SqTiles", props: { id: "d", rows: [link("p1"), { to: null }] } }] } }]), ["p1", "p2", "p3"]);
});

test("every block has a small picture of its own", () => {
  assert.deepEqual(Object.keys(blockShapes).sort(), Object.keys(blocks).sort());
  assert.equal(new Set(Object.values(blockShapes).map(shape => JSON.stringify(shape))).size, Object.keys(blocks).length, "no two look the same");
  for (const [name, shape] of Object.entries(blockShapes)) for (const piece of shape) if (piece.length !== 2) assert.ok(piece[2] >= 0 && piece[2] + piece[4] <= 44, name + " stays inside its picture");
});

test("a missing value of a yes-or-no field means one thing everywhere", () => {
  // Card in components/site/views.tsx shows the price unless it is switched off.
  assert.equal((blocks.Products.price as { on?: boolean }).on, true);
});

test("a text in one language never pretends to be the other one", () => {
  assert.deepEqual(write("", "ar", "كرسي"), { ar: "كرسي", en: "" });
  assert.deepEqual(write("Both", "ar", "كرسي"), { ar: "كرسي", en: "Both" });
  assert.equal(written({ ar: "كرسي", en: "" }, "en"), "");
  assert.equal(say({ ar: "كرسي", en: "" }, "en"), "كرسي", "a shopper reads the other language");
  assert.deepEqual([say(null, "ar"), say(undefined, "en"), written(null, "ar")], ["", "", ""]);
});

test("the same page is the same in any order and with fields left empty", () => {
  const page = { root: { props: { accent: "#674096" } }, content: [{ type: "Line", props: { id: "a", look: { all: { pt: 1, pb: 2 } } } }] };
  assert.ok(samePage(page, { content: [{ props: { look: { all: { pb: 2, pt: 1 }, phone: null }, id: "a" }, type: "Line" }], root: { props: { accent: "#674096", fontAr: undefined } } }));
  assert.ok(!samePage(page, { ...page, content: [] }));
  const state = { root: { props: {} }, content: [{ type: "Line", props: { id: "a" } }], zones: {} };
  const copy = pageOf(state);
  state.content[0]!.props.id = "b";
  assert.deepEqual(copy, { root: { props: {} }, content: [{ type: "Line", props: { id: "a" } }] });
});

test("a mistake is told with the names on the screen", () => {
  const page = { root: { props: {} }, content: [{ type: "Columns", props: { first: [{ type: "Button", props: {} }] } }] };
  assert.equal(mistakeWords("content.0.props.first.0.props.value.ar", "too_long", page, "ar"), "زر، النص: أطول من المسموح");
  assert.equal(mistakeWords("content.0.props.look.phone.pt", "invalid", page, "en"), "Two columns, Inside, top: is not a valid value");
  assert.equal(mistakeWords("data", "too_long", page, "en"), "The page is too long");
  assert.equal(nameOf(fieldWords, "accent", "en", "root"), "Store colour");
});
