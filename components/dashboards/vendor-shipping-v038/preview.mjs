// Renders the panel to static HTML files. No server, route, network or client script.
// Usage: node components/dashboards/vendor-shipping-v038/preview.mjs <output folder>
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);

async function loadPanel() {
  const source = await readFile(
    new URL("./shipping-panel.tsx", import.meta.url),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  // Class names are used unhashed because this page holds nothing but the panel.
  const classNames = new Proxy(
    {},
    {
      get: (_, key) =>
        key === "__esModule" ? false : key === "default" ? classNames : key,
    },
  );
  const module = { exports: {} };
  new Function("require", "module", "exports", outputText)(
    (name) => (name.endsWith(".module.css") ? classNames : require(name)),
    module,
    module.exports,
  );
  return module.exports.VendorShippingPanel;
}

async function fontFaces() {
  let css = "";
  for (const name of ["alexandria", "inter"]) {
    const entry = require.resolve(`@fontsource-variable/${name}`);
    const sheet = await readFile(entry, "utf8");
    css += await inline(sheet, resolve(entry, ".."));
  }
  return css;
}

async function inline(sheet, folder) {
  let result = sheet;
  for (const [match, path] of sheet.matchAll(/url\((\.\/files\/[^)]+)\)/g)) {
    const data = await readFile(resolve(folder, path));
    result = result.replace(
      match,
      `url(data:font/woff2;base64,${data.toString("base64")})`,
    );
  }
  return result;
}

export async function renderPreview(outputFolder) {
  const Panel = await loadPanel();
  const styles = await readFile(
    new URL("./shipping-panel.module.css", import.meta.url),
    "utf8",
  );
  const fonts = await fontFaces();
  await mkdir(outputFolder, { recursive: true });
  const files = {};
  for (const language of ["ar", "en"]) {
    const direction = language === "ar" ? "rtl" : "ltr";
    // The blank header and sidebar areas only place the panel where the source frame
    // has it at 1440 wide. They are not part of the component.
    const html = `<!doctype html>
<html lang="${language}" dir="${direction}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>V038 ${language}</title>
<style>${fonts}
html, body { margin: 0; }
body { font-family: "Alexandria Variable", "Inter Variable", Tahoma, sans-serif; }
.frame { min-height: 100vh; display: grid; grid-template-columns: minmax(0, 1fr); }
@media (min-width: 1440px) {
  .frame { grid-template-columns: 271px minmax(0, 1fr); grid-template-rows: 160px 1fr; }
  .top { grid-column: 1 / -1; border-bottom: 1px solid #eef0f4; }
  .side { border-inline-end: 1px solid #eef0f4; }
}
@media (max-width: 1439px) { .top, .side { display: none; } }
${styles}</style></head>
<body><div class="frame"><div class="top"></div><div class="side"></div><main style="min-width:0;display:grid">${renderToStaticMarkup(createElement(Panel, { language }))}</main></div></body></html>`;
    files[language] = join(outputFolder, `v038-${language}.html`);
    await writeFile(files[language], html);
  }
  return files;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv[2])
    throw new Error("Give an output folder outside the repository.");
  console.log(
    Object.values(await renderPreview(resolve(process.argv[2]))).join("\n"),
  );
}
