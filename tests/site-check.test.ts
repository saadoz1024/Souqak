// What a website page may hold: lib/site-blocks.ts, lib/site-check.ts and the ready pages.
import assert from "node:assert/strict";
import { test } from "node:test";
import { blocks, limits, look, root, type Field, type Fields } from "../lib/site-blocks.ts";
import { checkSitePage } from "../lib/site-check.ts";
import { siteTemplates } from "../lib/site-templates.ts";

let made = 0;
const block = (type: string, props: object = {}) => ({ type, props: { id: `b${++made}`, ...props } });
const page = (...content: unknown[]) => ({ root: { props: { accent: "#674096" } }, content });
const errors = (raw: unknown) => {
  const checked = checkSitePage(raw);
  return "errors" in checked ? checked.errors : null;
};
/** The mistakes of one block, without the path of the block. */
const inBlock = (type: string, props: object) => Object.fromEntries(Object.entries(errors(page(block(type, props))) ?? {})
  .map(([path, code]) => [path.replace("content.0.props.", ""), code]));

/** One value that each kind of field takes. */
const sample = (field: Field): unknown => {
  switch (field.kind) {
    case "text": return "نص";
    case "number": return field.max;
    case "choice": return field.of[0];
    case "yes": return true;
    case "colour": return "#0a1b2c";
    case "moment": return "2026-12-31T21:00:00.000Z";
    case "picture": return { file: "f-1" };
    case "link": return { kind: "home" };
    case "products": return [{ product: "cup" }];
    case "list": return [full(field.of), full(field.of)];
    case "slot": return [];
  }
};
const full = (fields: Fields): object => Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, sample(field)]));

test("every block takes every field of the list, and comes back unchanged", () => {
  const whole = { root: { props: full(root) },
    content: Object.entries(blocks).map(([type, fields]) => block(type, { ...full(fields), look: { all: full(look), phone: full(look) } })) };
  assert.deepEqual(checkSitePage(whole), { value: whole });
  assert.equal(whole.content.length, 33);
  // Nothing chosen: left out or null.
  const bare = { root: {}, content: Object.entries(blocks).map(([type, fields]) =>
    block(type, Object.fromEntries(Object.keys(fields).map(name => [name, null])))) };
  assert.equal(errors(bare), null);
  assert.equal(errors(page(...Object.keys(blocks).map(type => block(type)))), null);
  assert.equal(errors({ ...page(), zones: {} }), null, "what Puck adds by itself");
});

test("the two names the database looks for mean nothing else", () => {
  const names = (fields: Fields): string[] => Object.entries(fields)
    .flatMap(([name, field]) => [name, ...(field.kind === "list" ? names(field.of) : [])]);
  for (const fields of [root, look, ...Object.values(blocks) as Fields[]])
    for (const name of ["product", "file", "contact", "id"]) assert.ok(!names(fields).includes(name), name);
});

test("unknown blocks and fields are refused by name", () => {
  assert.deepEqual(errors(page(block("Html", { value: "x" }))), { "content.0.type": "not_supported" });
  assert.deepEqual(errors(page({ type: "constructor", props: { id: "a" } })), { "content.0.type": "not_supported" });
  assert.deepEqual(errors(page({ props: { id: "a" } })), { "content.0.type": "required" });
  assert.deepEqual(inBlock("Heading", { value: "x", css: "color:red", dangerouslySetInnerHTML: { __html: "x" } }),
    { css: "not_supported", dangerouslySetInnerHTML: "not_supported" });
  assert.deepEqual(inBlock("Heading", { look: { all: { zIndex: 1 }, tablet: {} } }),
    { "look.all.zIndex": "not_supported", "look.tablet": "not_supported" });
  assert.deepEqual(inBlock("Trust", { rows: [{ title: "x", html: "y" }] }), { "rows.0.html": "not_supported" });
  assert.deepEqual(errors({ ...page(), script: "x", zones: { "a:b": [] } }), { script: "not_supported", zones: "not_supported" });
  assert.deepEqual(errors({ root: { props: { accent: "#ffffff", name: "My name" } }, content: [] }), { "root.props.name": "not_supported" });
  assert.deepEqual(errors(JSON.parse('{"root":{"props":{"__proto__":{"x":1}}},"content":[]}')), Object.fromEntries([["root.props.__proto__", "not_supported"]]));
  assert.deepEqual(errors(page({ ...block("Line"), onClick: "x" })), { "content.0.onClick": "not_supported" });
});

test("numbers, choices, colours and moments", () => {
  assert.deepEqual(inBlock("Space", { size: 301 }), { size: "invalid" });
  for (const size of [-1, "40", "", Infinity, true, [1], {}]) assert.deepEqual(inBlock("Space", { size }), { size: "invalid" }, String(size));
  assert.deepEqual(inBlock("Products", { count: 1.5, row: 7 }), { count: "invalid", row: "invalid" });
  assert.deepEqual(inBlock("Heading", { level: "h4" }), { level: "invalid" });
  for (const bg of ["red", "#fff", "#ffffff;x", "url(x)", "#12345g", 1])
    assert.deepEqual(inBlock("Line", { look: { all: { bg } } }), { "look.all.bg": "invalid" }, String(bg));
  assert.equal(errors(page(block("Line", { look: { phone: { bg: "#ABCDEF", hide: true } } }))), null);
  assert.deepEqual(inBlock("Line", { look: { all: { font: "x;}" } } }), { "look.all.font": "invalid" });
  for (const endsAt of ["tomorrow", "2026-12-31", 5, "2026-13-01T00:00:00Z"])
    assert.deepEqual(inBlock("SqDeals", { endsAt }), { endsAt: "invalid" }, String(endsAt));
  assert.deepEqual(inBlock("SqHeader", { search: "yes" }), { search: "invalid" });
});

test("a number keeps three decimals, so a page cannot grow in the database", () => {
  const kept = checkSitePage(page(block("Line", { look: { all: { op: 5e-324, lh: 1.23456, rot: -0.0001, pt: 12 } } })));
  assert.ok("value" in kept);
  assert.equal(JSON.stringify(kept.value.content[0]!.props.look), '{"all":{"pt":12,"lh":1.235,"op":0,"rot":0}}');
});

test("text in one or two languages", () => {
  assert.equal(errors(page(block("Heading", { value: "" }), block("Heading", { value: { ar: "أ", en: "" } }), block("Words", { value: "a\nb" }))), null);
  assert.deepEqual(inBlock("Heading", { value: { ar: "أ", fr: "x" } }), { "value.fr": "not_supported" });
  assert.deepEqual(inBlock("Heading", { value: "x".repeat(201) }), { value: "too_long" });
  assert.deepEqual(inBlock("Heading", { value: "a\nb" }), { value: "invalid" });
  assert.deepEqual(inBlock("Heading", { value: "a\u0000" }), { value: "invalid" });
  assert.deepEqual(inBlock("Heading", { value: 5 }), { value: "invalid" });
  // Kept as the letters a person wrote. The page shows it as text, never as HTML.
  const kept = checkSitePage(page(block("Heading", { value: "<b>1 < 2</b>" })));
  assert.equal("value" in kept && kept.value.content[0]!.props.value, "<b>1 < 2</b>");
});

test("a link leads to a known place and never to an address", () => {
  for (const to of [{ kind: "home" }, { kind: "product", product: "cup" }, { kind: "category", category: "kitchen" },
    { kind: "policy", policy: "returns" }, { kind: "section", section: "b1" }, { kind: "basket" }, { kind: "branches" },
    { kind: "contact", contact: "phone" }, { kind: "contact", contact: "whatsapp" }, { kind: "contact", contact: "email" }, null])
    assert.equal(errors(page(block("Button", { to }))), null, JSON.stringify(to));
  assert.deepEqual(inBlock("Button", { to: "https://example.invalid" }), { to: "invalid" });
  assert.deepEqual(inBlock("Button", { to: { kind: "url", url: "javascript:x" } }), { "to.url": "not_supported", "to.kind": "invalid" });
  assert.deepEqual(inBlock("Button", { to: { kind: "product" } }), { "to.product": "required" });
  assert.deepEqual(inBlock("Button", { to: { kind: "product", product: "../x" } }), { "to.product": "invalid" });
  assert.deepEqual(inBlock("Button", { to: { kind: "product", product: "javascript:x" } }), { "to.product": "invalid" });
  assert.deepEqual(inBlock("Button", { to: { kind: "home", product: "cup" } }), { "to.product": "not_supported" });
  assert.deepEqual(inBlock("Button", { to: { kind: "toString" } }), { "to.kind": "invalid" });
  // The number or address itself is never typed into a block, and only what the store page saves can be chosen.
  assert.deepEqual(inBlock("Button", { to: { kind: "contact" } }), { "to.contact": "required" });
  for (const contact of ["fax", "+966500000000", "https://wa.me/966500000000"])
    assert.deepEqual(inBlock("Button", { to: { kind: "contact", contact } }), { "to.contact": "invalid" });
  const entry = { title: "x", to: { kind: "home" } };
  assert.equal(errors(page(block("Header", { links: Array(12).fill(entry) }))), null);
  assert.deepEqual(inBlock("Header", { links: Array(13).fill(entry) }), { links: "too_many" });
  assert.deepEqual(inBlock("Header", { links: [{ ...entry, to: "https://example.invalid" }] }), { "links.0.to": "invalid" });
});

test("products and pictures are ids, never a copy", () => {
  assert.deepEqual(inBlock("Products", { products: [{ product: "cup", price: 1, name: "x" }] }),
    { "products.0.price": "not_supported", "products.0.name": "not_supported" });
  assert.deepEqual(inBlock("Products", { products: [{ product: "cup" }, { product: "cup" }] }), { products: "duplicate" });
  assert.deepEqual(inBlock("Products", { products: Array.from({ length: 25 }, (_, n) => ({ product: `p-${n}` })) }), { products: "too_many" });
  for (const pic of ["data:image/png;base64,AAAA", "https://example.invalid/a.png", { src: "x" }])
    assert.ok(Object.keys(inBlock("Picture", { pic })).length, JSON.stringify(pic));
  const many = (kind: string, from: number) => block("Products", { products: Array.from({ length: 24 }, (_, n) => ({ product: `${kind}-${from + n}` })) });
  assert.equal(errors(page(many("p", 0), many("p", 24), many("p", 48))), null);
  assert.deepEqual(errors(page(many("p", 0), many("p", 24), many("p", 48), many("p", 72))), { products: "too_many" });
});

test("block ids are there, clean and different, also inside slots", () => {
  assert.deepEqual(errors(page({ type: "Line", props: {} })), { "content.0.props.id": "required" });
  assert.deepEqual(errors(page({ type: "Line", props: { id: "a}b" } })), { "content.0.props.id": "invalid" });
  const same = { type: "Line", props: { id: "same" } };
  assert.deepEqual(errors(page(same, block("Box", { items: [same] }))), { "content.1.props.items.0.props.id": "duplicate" });
  assert.deepEqual(errors(page(null, "x", [])), { "content.0.type": "required", "content.1.type": "required", "content.2.type": "required" });
});

test("size, number of blocks and depth", () => {
  const deep = (levels: number): object => block("Box", { items: levels > 1 ? [deep(levels - 1)] : [] });
  assert.equal(errors(page(deep(limits.depth))), null);
  const path = "content.0" + ".props.items.0".repeat(limits.depth - 1) + ".props.items";
  assert.deepEqual(errors(page(deep(limits.depth + 1))), { [path]: "too_many" });
  const lines = (count: number) => Array.from({ length: count }, () => block("Line"));
  assert.equal(errors(page(...lines(limits.blocks))), null);
  assert.deepEqual(errors(page(...lines(limits.blocks + 1))), { content: "too_many" });
  assert.deepEqual(errors(page(block("Box", { items: lines(100) }), block("Box", { items: lines(100) }))),
    { "content.1.props.items.98": "too_many", "content.1.props.items.99": "too_many" });
  assert.deepEqual(errors(page(...Array.from({ length: 45 }, () => block("Words", { value: "x".repeat(4900) })))), { data: "too_long" });
  assert.equal(Object.keys(errors(page(...Array.from({ length: 200 }, () => ({ type: "x" })))) ?? {}).length, 50, "a short answer");
  for (const raw of [undefined, null, "", "x", 5, [], {}, { content: {} }]) assert.ok(errors(raw), JSON.stringify(raw));
});

test("the ready pages pass their own check, name no product and carry no design of a store", () => {
  assert.deepEqual(siteTemplates.map(one => one.id), ["souqak", "motion", "calm"]);
  for (const { id, name, about, data } of siteTemplates) {
    assert.deepEqual(checkSitePage(data), { value: data }, id);
    assert.ok(name.ar && name.en && about.ar && about.en);
    assert.doesNotMatch(JSON.stringify(data), /"(?:product|file)":/, id);
  }
});
