// Loopback-only viewer for this private fixture. It serves three read-only files and nothing else.
// Usage: node fixtures/v052-vendor-investment-store-details/preview.mjs  (PORT overrides 4652)
import { createReadStream, existsSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";

const local = (path) => fileURLToPath(new URL(path, import.meta.url));
const font = (subset) =>
  local(
    `../../node_modules/@fontsource-variable/alexandria/files/alexandria-${subset}-wght-normal.woff2`,
  );
const files = new Map([
  ["/", [local("index.html"), "text/html; charset=utf-8"]],
  ["/fonts/arabic.woff2", [font("arabic"), "font/woff2"]],
  ["/fonts/latin.woff2", [font("latin"), "font/woff2"]],
]);

export function start(port = 4652) {
  const server = createServer((request, response) => {
    if (request.method !== "GET") return response.writeHead(405).end();
    const file = files.get(new URL(request.url, "http://localhost").pathname);
    if (!file || !existsSync(file[0])) return response.writeHead(404).end();
    response.writeHead(200, {
      "content-type": file[1],
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    createReadStream(file[0]).pipe(response);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await start(Number(process.env.PORT ?? 4652));
  console.log(`http://127.0.0.1:${server.address().port}/?lang=ar`);
}
