// Loopback-only preview of the V039 draft. It adds no app route and no dependency:
// TypeScript transpiles each module and a small CommonJS registry links them in memory.
import { readFileSync, realpathSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../..");
const port = Number(process.env.V039_PORT ?? 3939);
const modules = [];
const ids = new Map();

function add(file) {
  if (ids.has(file)) return ids.get(file);
  const id = modules.length;
  ids.set(file, id);
  modules.push("");
  if (file.endsWith(".css")) {
    // The isolated page has one stylesheet, so class names map to themselves.
    modules[id] =
      "module.exports = new Proxy({}, { get: (_, key) => key === '__esModule' ? false : key });";
    return id;
  }
  let code = readFileSync(file, "utf8");
  if (/\.tsx?$/.test(file)) {
    code = ts.transpileModule(code, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
      fileName: file,
    }).outputText;
  }
  const load = createRequire(file);
  modules[id] = code.replace(
    /\brequire\(["']([^"']+)["']\)/g,
    (_, name) => "require(" + add(realpathSync(load.resolve(name))) + ")",
  );
  return id;
}

const entry = add(resolve(here, "entry.tsx"));
const script = `const process = { env: { NODE_ENV: "production" } };
const cache = [], modules = [${modules.map((code) => `(module, exports, require) => {\n${code}\n}`).join(",\n")}];
function require(id) {
  if (!cache[id]) { cache[id] = { exports: {} }; modules[id](cache[id], cache[id].exports, require); }
  return cache[id].exports;
}
require(${entry});`;

const font = resolve(root, "node_modules/@fontsource-variable/alexandria");
const fontCss = readFileSync(resolve(font, "index.css"), "utf8").replaceAll(
  "./files/",
  "/font/",
);
const styles =
  fontCss +
  "body{margin:0}" +
  readFileSync(resolve(here, "../vendor-shipping-v039.module.css"), "utf8");
const page = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>V039 synthetic draft</title>
<link rel="stylesheet" href="/styles.css"><link rel="icon" href="data:,"></head>
<body><div id="root"></div><script src="/app.js"></script></body></html>`;

createServer((request, response) => {
  const path = new URL(request.url, "http://127.0.0.1").pathname;
  const face = /^\/font\/([\w-]+\.woff2)$/.exec(path);
  let body, type;
  try {
    if (path === "/") [body, type] = [page, "text/html; charset=utf-8"];
    else if (path === "/app.js")
      [body, type] = [script, "text/javascript; charset=utf-8"];
    else if (path === "/styles.css")
      [body, type] = [styles, "text/css; charset=utf-8"];
    else if (face)
      [body, type] = [
        readFileSync(resolve(font, "files", face[1])),
        "font/woff2",
      ];
  } catch {
    body = undefined;
  }
  response.writeHead(body === undefined ? 404 : 200, {
    "Content-Type": type ?? "text/plain",
    // The draft has nowhere to send anything.
    "Content-Security-Policy":
      "default-src 'self'; connect-src 'none'; form-action 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'",
  });
  response.end(body ?? "Not found");
}).listen(port, "127.0.0.1", () =>
  console.log(`V039 draft: http://127.0.0.1:${port}/?lang=ar`),
);
