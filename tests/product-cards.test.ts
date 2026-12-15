import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import type { Shop } from "../components/products";
import type { Product } from "../lib/catalog.ts";

// Render the production components locally. CSS modules supply class names in Next.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && context.parentURL?.startsWith("file:")) {
      const url = new URL(specifier, context.parentURL);
      for (const extension of [".tsx", ".ts"]) {
        if (!/\.[a-z]+$/i.test(url.pathname) && existsSync(fileURLToPath(url) + extension))
          return nextResolve(url.href + extension, context);
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith(".css"))
      return { format: "module", source: "export default {};", shortCircuit: true };
    if (url.endsWith(".tsx")) {
      const fileName = fileURLToPath(url);
      const { outputText } = ts.transpileModule(readFileSync(fileName, "utf8"), {
        fileName,
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext },
      });
      return { format: "module", source: outputText, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
const { useBasket } = await import("../components/basket");
const { Cards, Results } = await import("../components/products");
const { ProductCompare } = await import("../components/product-compare");
hooks.deregister();

const tea: Product = {
  slug: "synthetic-tea",
  name: { en: "Synthetic tea", ar: "شاي تجريبي" },
  description: { en: "Test product", ar: "منتج تجريبي" },
  category: "snacks",
  brand: "Test Brand",
  store: "market",
  priceHalalas: 1234,
  originalHalalas: 2000,
  rating: 4.6,
  image: "/design/synthetic-tea.webp",
};
const plain: Product = {
  ...tea,
  slug: "synthetic-plain",
  name: { en: "Plain tea", ar: "شاي سادة" },
  store: "unknown-store",
  originalHalalas: 1234,
  rating: 0,
};

function renderCards(
  lang: Shop["lang"],
  surface: "results" | "section",
  quantity = 0,
) {
  const products = [tea, plain];
  function Fixture() {
    const basket = useBasket(products);
    if (quantity) basket.items = { [tea.slug]: quantity };
    basket.saved = [tea.slug];
    return createElement(Cards, {
      shop: { lang, products, basket, go: () => {} },
      list: products,
      surface,
    });
  }
  return renderToStaticMarkup(createElement(Fixture)).match(/<article\b.*?<\/article>/g)!;
}

test("cards show a localized seller and rating only when the catalog supplies them", () => {
  for (const [lang, seller, rating] of [
    ["en", "Wow Market", "Rating 4.6 out of 5"],
    ["ar", "سوق واو", "التقييم 4.6 من 5"],
  ] as const) {
    const [rated, unrated] = renderCards(lang, "results");
    assert.ok(rated.includes(seller), "the known seller is visible");
    assert.ok(rated.includes(rating), "the rating announces its scale");
    assert.doesNotMatch(unrated, /unknown-store|Wow Market|سوق واو|aria-label="(?:Rating|التقييم)/);
    assert.match(rated, /data-testid="product-price" data-halalas="1234"/);
    assert.match(rated, /<del><bdi>20\.00 /);
    assert.doesNotMatch(unrated, /<del>|38%/);
  }
});

test("the cart action shows its purpose and the existing cart limit", () => {
  const [available] = renderCards("en", "section");
  assert.match(available, /aria-label="Add to cart Synthetic tea"[^>]*>.*?<\/svg><span>Add to cart<\/span>/);
  assert.match(available, /aria-label="Favorite Synthetic tea" aria-pressed="true"/);
  assert.doesNotMatch(available, /data-testid="compare-/);

  const [limited] = renderCards("ar", "results", 99);
  assert.match(limited, /aria-label="وصلت للحد الأقصى شاي تجريبي"[^>]* disabled="">.*?<\/svg><span>وصلت للحد الأقصى<\/span>/);
  assert.match(limited, /data-testid="compare-synthetic-tea"/);
});

test("results offer a localized list view alongside the default grid", () => {
  for (const [lang, grid, list] of [
    ["en", "Grid view", "List view"],
    ["ar", "عرض شبكي", "عرض قائمة"],
  ] as const) {
    const products = [tea, plain];
    function Fixture() {
      return createElement(Results, {
        shop: { lang, products, basket: useBasket(products), go: () => {} },
        list: products,
        params: new URLSearchParams(),
        retry: () => {},
      });
    }
    const page = renderToStaticMarkup(createElement(Fixture));
    assert.ok(page.includes(`aria-label="${grid}" aria-pressed="true"`), "grid starts selected");
    assert.ok(page.includes(`aria-label="${list}" aria-pressed="false"`), "list view is available");
  }
});

test("the purchase control describes the existing quantity of that item", () => {
  const [inCart, outsideCart] = renderCards("en", "results", 3);
  const quantityId = inCart.match(/aria-describedby="([^"]+)"/)?.[1];
  assert.ok(quantityId, "add to cart references the item quantity");
  const buttonEnd = inCart.indexOf("</button>", inCart.indexOf(`aria-describedby="${quantityId}"`));
  assert.ok(
    inCart.indexOf(`id="${quantityId}"`) > buttonEnd,
    "the visible quantity describes the action without becoming part of its visible label",
  );
  assert.match(inCart, /In cart: <\/span><bdi dir="ltr">3<\/bdi>/);
  assert.doesNotMatch(outsideCart, /aria-describedby|In cart:/);
});

test("comparison identifies the lower price and shows both catalog photos", () => {
  const other = { ...plain, image: "/design/synthetic-plain.webp", priceHalalas: 1500, rating: 4.8 };
  const render = (pair: [Product, Product]) =>
    renderToStaticMarkup(createElement(ProductCompare, { pair, lang: "en", onClose: () => {} }));
  const compared = render([tea, other]);
  assert.match(compared, /<img src="\/design\/synthetic-tea\.webp" alt=""[^>]*>/);
  assert.match(compared, /<img src="\/design\/synthetic-plain\.webp" alt=""[^>]*>/);
  assert.match(compared, /<bdi>12\.34 SAR<\/bdi>.*?Lower price.*?<\/td><td><bdi>15\.00 SAR<\/bdi>/);
  assert.match(compared, /<bdi>4\.8 \/ 5<\/bdi>.*?Higher rating/);
  assert.doesNotMatch(render([tea, plain]), /Lower price|Higher rating/);
});
