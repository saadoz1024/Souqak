// The Next development server of tests/spec-catalog-browser.mjs, in a process of its own: Next's file watcher
// can outlive close(), so the test ends this whole process instead of waiting for it.
import { once } from "node:events";
import { createServer } from "node:http";
import { queryCatalog } from "../../lib/public-catalog.ts";
import { entries, restricted, serveSpecCatalogImage } from "./spec-catalog-products.mjs";

// The test has ended or was stopped from outside.
process.on("disconnect", () => process.exit(1));

for (const name of Object.keys(process.env)) if (/^(SOUQAK_|RENDER|VERCEL)/.test(name)) delete process.env[name];

let state = { revision: "a", withdrawn: [], factsFail: false };
const visible = () => entries.filter(({ slug }) => !state.withdrawn.includes(slug));
const value = (valueSlug, position) => ({ slug: "color", valueSlug, position, nameAr: "اللون", nameEn: "Color",
  valueAr: valueSlug, valueEn: valueSlug, colour: null });
const facts = () => ({
  attributes: [value("blue", 1), value("red", 2)],
  products: visible().map(({ slug }) => ({ slug,
    choices: [{ soldOut: false, pairs: [slug === "cup-red" ? "color:red" : "color:blue"] }] })),
});
const unused = async () => { throw new Error("Not part of this test"); };

const server = createServer();
server.listen(0, "127.0.0.1");
await once(server, "listening");
const { port } = server.address();
const origin = `http://127.0.0.1:${port}`;
Object.assign(process.env, { NEXT_TELEMETRY_DISABLED: "1", SOUQAK_DASHBOARD_ORIGIN: origin, SOUQAK_ORIGIN: origin,
  SOUQAK_LOCAL_CATALOG: "local",
  SOUQAK_DATABASE_URL: "postgres://synthetic.invalid/none" }); // Never opened: souqakDatabase answers instead.
globalThis.souqakCatalogRead = async () => {
  const items = visible();
  return { revision: state.revision, query: (params) => queryCatalog([...items, ...restricted], params) };
};
globalThis.souqakDatabase = Promise.resolve({ transaction: unused, forAccount: () => unused, close: async () => {},
  async query(_person, sql) {
    if (!sql.includes("public_filter_facts") || state.factsFail) throw new Error("Synthetic read failure");
    return { rows: [{ answer: facts() }] };
  } });
const { default: next } = await import("next");
const app = next({ dev: true, webpack: true, hostname: "127.0.0.1", port, httpServer: server, quiet: true });

process.on("message", async ({ id, change, close }) => {
  try {
    if (change) state = { ...state, ...change };
    if (close) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await app.close();
    }
    process.send({ id });
  } catch (error) {
    process.send({ id, error: error.message });
  }
});
await app.prepare();
const handle = app.getRequestHandler();
server.on("request", (request, response) => {
  if (!serveSpecCatalogImage(request, response)) void handle(request, response);
});
process.send({ port });
