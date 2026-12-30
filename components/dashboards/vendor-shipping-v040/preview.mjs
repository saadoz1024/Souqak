// Writes self-contained Arabic and English pages that open from disk.
// Usage: node components/dashboards/vendor-shipping-v040/preview.mjs <folder outside the repository>
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const require = createRequire(import.meta.url);

async function loadScreen() {
  const built = join(root, "node_modules/.cache/vendor-shipping-v040");
  await mkdir(built, { recursive: true });
  for (const name of ["fixture.ts", "add-carrier.tsx"]) {
    const { outputText } = ts.transpileModule(
      await readFile(join(here, name), "utf8"),
      {
        fileName: name,
        compilerOptions: {
          jsx: ts.JsxEmit.ReactJSX,
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
        },
      },
    );
    // Outside Next, a CSS module is just its own class names.
    const code = outputText
      .replace(
        /import styles from "\.\/add-carrier\.module\.css";/,
        "const styles = new Proxy({}, { get: (_, key) => key });",
      )
      .replace('"./fixture"', '"./fixture.mjs"');
    await writeFile(join(built, name.replace(/\.tsx?$/, ".mjs")), code);
  }
  const entry = pathToFileURL(join(built, "add-carrier.mjs")).href;
  const module = await import(`${entry}?${Date.now()}`);
  return { screen: module.VendorShippingAddCarrier, built };
}

async function fontFaces() {
  const sheet = require.resolve("@fontsource-variable/alexandria/index.css");
  let css = await readFile(sheet, "utf8");
  for (const [match, path] of css.matchAll(/url\(([^)]+\.woff2)\)/g)) {
    const data = await readFile(join(dirname(sheet), path));
    css = css.replace(
      match,
      `url(data:font/woff2;base64,${data.toString("base64")})`,
    );
  }
  return css;
}

export async function writePreview(target) {
  const out = resolve(target);
  if (!relative(root, out).startsWith("..")) {
    throw new Error("Choose a folder outside the repository.");
  }
  const { screen, built } = await loadScreen();
  const css =
    (await fontFaces()) +
    (await readFile(join(here, "add-carrier.module.css"), "utf8"));
  await mkdir(out, { recursive: true });
  const pages = {};
  for (const locale of ["ar", "en"]) {
    const markup = renderToStaticMarkup(createElement(screen, { locale }));
    const title =
      locale === "ar"
        ? "معاينة: إضافة شركة شحن"
        : "Preview: add shipping company";
    pages[locale] = join(out, `${locale}.html`);
    await writeFile(
      pages[locale],
      `<!doctype html>
<html lang="${locale}" dir="${locale === "ar" ? "rtl" : "ltr"}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>body{margin:0}${css}</style>
</head>
<body>${markup}</body>
</html>
`,
    );
  }
  await rm(built, { recursive: true, force: true });
  return pages;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error("Give an output folder.");
  console.log(await writePreview(process.argv[2]));
}
