import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import type { QuotePreview } from "../lib/supplier-quote-preview-contract.ts";

const hooks = registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    if (url.endsWith(".tsx")) {
      const fileName = fileURLToPath(url);
      return {
        format: "module", shortCircuit: true,
        source: ts.transpileModule(readFileSync(fileName, "utf8"), {
          fileName, compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext },
        }).outputText,
      };
    }
    return nextLoad(url, context);
  },
});
const { SupplierQuoteEditor } = await import("../components/dashboards/supplier-quote-preview.tsx");
hooks.deregister();

const preview: QuotePreview = {
  quoteId: "quote-boxes", revision: "a".repeat(64), result: { status: "missing-price" },
  lines: [{
    id: "line-1", label: { ar: "علبة تجريبية", en: "Sample box" },
    quantity: 2, unitPriceHalalas: null, quantityEditable: false, unitPriceEditable: true,
  }],
};

test("the same authorized editor renders labelled controls in Arabic RTL and English LTR", () => {
  for (const lang of ["ar", "en"] as const) {
    const html = renderToStaticMarkup(createElement(SupplierQuoteEditor, {
      lang, preview, calculate: async () => null,
    }));
    assert.match(html, new RegExp('lang="' + lang + '" dir="' + (lang === "ar" ? "rtl" : "ltr") + '"'));
    assert.match(html, lang === "ar" ? /علبة تجريبية/ : /Sample box/);
    assert.match(html, lang === "ar" ? /السعر غير متوفر/ : /Missing unit price/);
    const decimalInput = html.match(/<input\b[^>]*\sinputMode="decimal"[^>]*>/)?.[0];
    assert.ok(decimalInput, "renders a decimal input");
    const inputId = decimalInput.match(/\sid="([^"]+)"/)?.[1];
    assert.ok(inputId, "the decimal input has an id");
    const priceLabel = [...html.matchAll(/<label\b[^>]*\sfor="([^"]+)"[^>]*>([^<]+)<\/label>/g)]
      .find(([, targetId]) => targetId === inputId);
    assert.equal(priceLabel?.[2], lang === "ar" ? "سعر الوحدة (ر.س)" : "Unit price (SAR)");
    assert.equal((html.match(/<input\b/g) ?? []).length, 1);
    assert.equal((html.match(/<textarea\b/g) ?? []).length, 2);
    assert.match(html, lang === "ar" ? /مراجعة الشروط/ : /Review terms/);
    assert.doesNotMatch(html, /action=|href=|name="notes"|name="delivery"/);
  }
});
