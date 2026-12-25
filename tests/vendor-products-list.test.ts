// The vendor's product list (V056), drawn from its page on without a browser: the uploaded picture, a name in one language,
// and the ways into the product form. The server's answers are made up here.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import "./fixtures/draw.ts";

type Lang = "ar" | "en";
type Given = { lang: Lang; businesses: object[]; items: object[] };
const at = globalThis as unknown as { listGiven: Given };
const page = new URL("../app/(store)/vendor/products/page.tsx", import.meta.url).href;
const stand = (code: string) => "data:text/javascript," + encodeURIComponent(code);

// What stands around the list: Next, the session, the shop and the frame. The page and the list itself are the real ones.
const around: Record<string, string> = {
  "next/headers": `export const headers = async () => new Headers();
    export const cookies = async () => ({ get: name => name === "souqak-lang" ? { value: listGiven.lang } : undefined, getAll: () => [] });`,
  "next/navigation": `export const redirect = to => { throw Error("sent to " + to); };`,
  "lib/server/request": `export const app = async () => ({ who: { businesses: async () => listGiven.businesses, member: async (_, merchantId) => ({ accountId: "made-up-person", merchantId }) } });`,
  "lib/server/products": `export const listProducts = async ({ merchantId }) => ({ ok: true, value: { store: { id: merchantId }, items: listGiven.items, total: listGiven.items.length, page: 1, size: 10, categories: ["home"],
    counts: { all: listGiven.items.length, published: 1, waiting: 0, draft: 0, archived: 0, outOfStock: 0 } } });`,
  "lib/dashboard-server": `export const publicSnapshot = async () => ({ query: () => ({ items: [] }) });`,
  "lib/visitor": `export const shopVisitor = async () => ({ person: null, basket: null });`,
  "components/store/dashboard": `export const Dashboard = ({ children }) => children;`,
};
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL !== page) return next(specifier, context);
    const code = around[specifier.replace(/^(?:\.\.\/)+/, "")];
    if (code) return { shortCircuit: true, url: stand(code) };
    const file = [".tsx", ".ts"].map(end => new URL(specifier + end, page)).find(url => specifier.startsWith(".") && existsSync(url));
    return next(file?.href ?? specifier, context);
  },
});

const all = ["read", "write", "publish", "archive"];
async function draw(lang: Lang, items: object[], { rights = all, active = true } = {}) {
  at.listGiven = { lang, items, businesses: [{ id: "made-up-store", name: { ar: "متجر مختلق", en: "Made-up store" }, active, permissions: rights.map(right => "vendor.catalog." + right) }] };
  const { default: ProductsPage } = await import(page);
  return renderToStaticMarkup(await ProductsPage({ searchParams: Promise.resolve({ store: "made-up-store" }) })).replaceAll("&amp;", "&");
}
const product = (id: string, more: object = {}) => ({ id, number: 990001, slug: id, status: "published", refusal: null, nameAr: "كوب مختلق", nameEn: "Made-up cup", category: "home",
  priceMinor: 1100, originalPriceMinor: 1100, currency: "SAR", revision: "1", stock: 3, sku: null, pictureId: null, ...more });
const rows = (html: string) => html.split("<tbody")[1]!.split("<tr ").slice(1);
const found = (html: string, pattern: RegExp) => [...html.matchAll(pattern)].map(([, part]) => part!);
const pictures = (html: string) => found(html, /<img src="([^"]*)"/g), links = (html: string) => found(html, /<a [^>]*?href="([^"]*)"/g);

test("a row shows the uploaded picture, asked for in the name of this store, and never a drawing that has the product's name", async () => {
  // A drawing with this very name exists, so the old way would find it.
  const drawing = readdirSync(new URL("../public/design/", import.meta.url)).find(file => /^[a-z0-9]+\.webp$/.test(file));
  assert.ok(drawing, "without a drawing this case says nothing");
  const slug = drawing.replace(".webp", "");
  const [uploaded, draft, bare] = rows(await draw("en", [product("cup-1", { slug, pictureId: "made-up-picture-1" }), product("cup-2", { slug, status: "draft", pictureId: "made-up-picture-2" }), product("cup-3", { slug })]));
  assert.deepEqual(pictures(uploaded!), ["/api/files/made-up-picture-1?as=made-up-store"]);
  assert.deepEqual(pictures(draft!), ["/api/files/made-up-picture-2?as=made-up-store"], "a draft's own picture too");
  assert.deepEqual(pictures(bare!), [], "no upload, no picture");
  assert.match(bare!, /<svg[^>]*lucide-image-off/, "but a sign that there is none");
});

test("a name in one language stands on both pages, wherever the row says it", async () => {
  for (const lang of ["ar", "en"] as const) {
    const [arabic, english, both] = rows(await draw(lang, [product("cup-1", { nameEn: "" }), product("cup-2", { nameAr: "" }), product("cup-3")]));
    for (const [row, name] of [[arabic!, "كوب مختلق"], [english!, "Made-up cup"], [both!, lang === "ar" ? "كوب مختلق" : "Made-up cup"]] as const) {
      assert.ok(row.includes(`title="${name}"><bdi>${name}</bdi>`), `${lang}: ${name}`);
      const spoken = found(row, /aria-label="([^"]*)"/g);
      assert.equal(spoken.length, 5, "the tick, the switch and three actions");
      for (const label of spoken) assert.ok(label.endsWith(": " + name), `${lang}: "${label}"`);
    }
  }
});

test("every row opens its own product in the form, and the head opens a new one", async () => {
  const items = ["published", "draft", "waiting"].map((status, n) => product("cup-" + n, { status }));
  for (const lang of ["ar", "en"] as const) {
    const html = await draw(lang, items);
    for (const [n, row] of rows(html).entries()) assert.deepEqual(links(row), [`/vendor/products/cup-${n}?store=made-up-store`]);
    assert.deepEqual(links(html.split("<ul")[0]!), ["/vendor/products/new?store=made-up-store"]);
  }
  for (const file of ["[product]", "new"]) assert.ok(existsSync(new URL(`../app/(store)/vendor/products/${file}/page.tsx`, import.meta.url)), file);
  // The form answers "archived" to an archived product.
  assert.deepEqual(links(rows(await draw("en", [product("cup-1", { status: "archived" })]))[0]!), []);
});

test("only the right to write opens the form", async () => {
  const without = await draw("en", [product("cup-1")], { rights: ["read", "publish", "archive"] });
  assert.doesNotMatch(without, /Add product|Edit: |products\/(?:new|cup-1)/);
  const only = await draw("en", [product("cup-1")], { rights: ["read", "write"] });
  assert.deepEqual(links(only).filter(to => /products\/\w/.test(to)), ["/vendor/products/new?store=made-up-store", "/vendor/products/cup-1?store=made-up-store"]);
  assert.doesNotMatch(only, /Select all/, "writing is not publishing");
});

test("a closed store shows both ways grey, with the reason", async () => {
  for (const [lang, add, edit, reason] of [["ar", "إضافة منتج", "تعديل: كوب مختلق", "ولا يمكن إضافة منتج أو تعديله"], ["en", "Add product", "Edit: Made-up cup", "not add, change, publish or delete"]] as const) {
    const html = await draw(lang, [product("cup-1")], { active: false });
    assert.deepEqual(links(html).filter(to => /products\/\w/.test(to)), [], "the form could never be saved");
    const grey = found(html, /(<button [^>]*disabled=""[^>]*aria-describedby="closed-note"[^>]*>(?:(?!<\/button>).)*)/g);
    assert.ok(grey.some(button => button.includes(`<span>${add}</span>`)) && grey.some(button => button.includes(`aria-label="${edit}"`)), lang);
    assert.ok(/id="closed-note">([^<]*)/.exec(html)![1]!.includes(reason), lang);
  }
});
