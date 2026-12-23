// The parts of the website editor without a screen: names, CSS, two languages, and telling two pages apart.
import assert from "node:assert/strict";
import { test } from "node:test";
import { blocks, contacts, look, policies, root, targets, type Field, type Fields } from "../lib/site-blocks.ts";
import { lookCss } from "../lib/site-css.ts";
import { pageOf, samePage, say, write, written } from "../lib/site-editor.ts";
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
