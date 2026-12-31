import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import test from "node:test";
import { isProduct } from "../lib/catalog.ts";
import { queryCatalog } from "../lib/public-catalog.ts";
import { entries, restricted, serveSpecCatalogImage } from "./fixtures/spec-catalog-products.mjs";

test("the specification fixture projects six products and excludes valid restricted rows", () => {
  const rows = [...entries, ...restricted];
  assert.ok(rows.every(isProduct));
  const { count, items } = queryCatalog(rows, new URLSearchParams());
  assert.equal(count, 6);
  assert.deepEqual(items.map(({ slug }) => slug), ["cup-one", "cup-two", "cup-three", "cup-four", "cup-five", "cup-red"]);
  for (const { slug } of restricted) {
    assert.deepEqual(queryCatalog(rows, new URLSearchParams({ product: slug })), { count: 0, items: [] });
  }
});

test("the six public fixture image URLs return the tracked WebP bytes", async (t) => {
  const server = createServer((request, response) => {
    if (!serveSpecCatalogImage(request, response)) response.writeHead(404).end();
  });
  server.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  const request = (path, method = "GET") => fetch(origin + path, { method, signal: AbortSignal.timeout(5000) });
  const cup = readFileSync(new URL("../public/design/cup.webp", import.meta.url));
  for (const { image } of entries) {
    const response = await request(image);
    assert.equal(response.status, 200, image);
    assert.equal(response.headers.get("content-type"), "image/webp");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), cup);
  }
  for (const path of [...restricted.map(({ image }) => image), "/design/cup.webp", "/design/unrelated.webp"]) {
    assert.equal((await request(path)).status, 404, path);
  }
  assert.equal((await request(entries[0].image, "POST")).status, 404);
});
