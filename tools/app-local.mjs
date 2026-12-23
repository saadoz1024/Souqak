// The real app on a new embedded database with invented people and products. For screen checks on this PC.
//
//   node tools/app-local.mjs [port] [--dev] [check.mjs]
//
// Without --dev it needs a finished `npm run build`. The database lives in memory and ends with the
// process. A check file runs in this process as `default({ origin, people, as })`, because the passwords
// of the test people exist only here. It ends the app when it is done.
import { copyFileSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { addShopProducts } from "../tests/fixtures/shop-products.mjs";
import { openTestPeople } from "../tests/fixtures/test-people.mjs";

const { values: { dev = false }, positionals } =
  parseArgs({ allowPositionals: true, options: { dev: { type: "boolean" } } });
const check = positionals.find(name => name.endsWith(".mjs"));
const port = Number(positionals.find(name => /^\d+$/.test(name)) ?? 3150);
const hostname = "127.0.0.1";
const origin = `http://${hostname}:${port}`;

process.env.NODE_ENV = dev ? "development" : "production";
process.env.NEXT_TELEMETRY_DISABLED = "1";
process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
const { people, as, close } = await openTestPeople({ origin });
// In a store of their own, so that the vendor's list shows the test products with our own pictures.
await addShopProducts(as, "test-two");
const drawings = new URL("../tests/fixtures/pictures/", import.meta.url);
const shown = readdirSync(drawings).filter(name => name.endsWith(".webp"))
  .map(name => [new URL(name, drawings), new URL("../public/design/" + name, import.meta.url)]);
// Only while this runs (Git ignores them there): the real app must not carry test pictures.
for (const [from, to] of shown) copyFileSync(from, to);
process.once("exit", () => { for (const [, to] of shown) rmSync(fileURLToPath(to), { force: true }); });

const { default: next } = await import("next");
const app = next({ dev, hostname, port, webpack: true });
await app.prepare();
const handle = app.getRequestHandler();
const server = createServer((request, response) => void handle(request, response));
await new Promise((done, failed) => server.once("error", failed).listen(port, hostname, done));
console.log("Ready: " + origin);

async function stop() {
  server.closeAllConnections();
  await new Promise(done => server.close(done));
  await app.close();
  await close();
}
if (check) {
  try {
    await (await import(pathToFileURL(resolve(check)).href)).default({ origin, people, as });
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
  await stop();
  process.exit();
}
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void stop().then(() => process.exit()));
