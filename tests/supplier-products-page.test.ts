// The supplier's product list (S009), drawn from its page on without a browser: which picture stands beside a product.
// The server's answers are made up here. What the database answers is in tests/supplier-products-list.mjs.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import "./fixtures/draw.ts";

const at = globalThis as unknown as { listGiven: { lang: string; items: object[] } };
const page = new URL("../app/(store)/supplier/products/page.tsx", import.meta.url).href;
// What stands around the list: Next, the session and the frame. The page and the list itself are the real ones.
const around: Record<string, string> = {
  "next/headers": `export const headers = async () => new Headers();
    export const cookies = async () => ({ get: name => name === "souqak-lang" ? { value: listGiven.lang } : undefined, getAll: () => [] });`,
  "next/navigation": `export const redirect = to => { throw Error("sent to " + to); };`,
  "lib/server/supplier-page": `export const supplierHeader = async () => ({});
    export const openSupplier = async (_, id) => ({ kind: "open", member: { accountId: "made-up-person", merchantId: id },
      business: { id, name: { ar: "مورّد مختلق", en: "Made-up supplier" }, active: true, permissions: ["read", "write", "publish", "archive"].map(right => "supplier.catalog." + right) } });`,
  "lib/server/products": `export const listSupplierProducts = async ({ merchantId }) => ({ ok: true, value: { store: { id: merchantId }, items: listGiven.items, total: listGiven.items.length, page: 1, size: 10,
    categories: ["home"], counts: { all: listGiven.items.length, published: 1, waiting: 0, draft: 0, archived: 0, outOfStock: 0, low: 0, totalStock: 0 } } });`,
  "components/store/supplier-frame": `export const SupplierFrame = ({ children }) => children, SupplierChoice = () => null, SupplierNotice = () => null;`,
};
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL !== page) return next(specifier, context);
    const code = around[specifier.replace(/^(?:\.\.\/)+/, "")];
    if (code) return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(code) };
    const file = [".tsx", ".ts"].map(end => new URL(specifier + end, page)).find(url => specifier.startsWith(".") && existsSync(url));
    return next(file?.href ?? specifier, context);
  },
});

/** The page waits for its content, which this way of drawing cannot do. */
const content = (node: any): any => node?.type?.name === "Content" ? node : [node?.props?.children].flat().map(one => one && content(one)).find(Boolean);
async function rows(lang: string, items: object[]) {
  at.listGiven = { lang, items };
  const { default: Page } = await import(page), inside = content(await Page({ searchParams: Promise.resolve({ store: "made-up-supplier" }) }));
  return renderToStaticMarkup(await inside.type(inside.props)).replaceAll("&amp;", "&").split("<tbody")[1]!.split("<tr ").slice(1);
}
const product = (id: string, more: object) => ({ id, number: 990001, slug: id, status: "published", refusal: null, nameAr: "كوب مختلق", nameEn: "Made-up cup", category: "home",
  priceMinor: 1100, originalPriceMinor: 1100, currency: "SAR", revision: "1", stock: 3, sku: null, pictureId: null, minimum: 1, low: false, ...more });
const pictures = (row: string) => [...row.matchAll(/<img src="([^"]*)"/g)].map(([, src]) => src);

test("a supplier's product shows its uploaded picture, opened for this supplier, and never one that only its link suggests", async () => {
  for (const lang of ["ar", "en"]) {
    // The slug of the last one has a picture among the samples.
    const drawn = await rows(lang, [product("p-1", { pictureId: "file-1" }), product("p-2", { pictureId: "file-2", status: "draft" }), product("p-3", {}), product("p-4", { slug: "chair" })]);
    assert.deepEqual(drawn.map(pictures), [["/api/files/file-1?as=made-up-supplier"], ["/api/files/file-2?as=made-up-supplier"], [], []], lang);
  }
});
