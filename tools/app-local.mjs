// The real app on a new embedded database with invented people and products. For screen checks on this PC.
//
//   node tools/app-local.mjs [port] [--dev] [check.mjs]
//
// Without --dev it needs a finished `npm run build`. The database lives in memory and ends with the
// process. A check file runs in this process as `default({ origin, people, as })`, because the passwords
// of the test people exist only here. It ends the app when it is done.
import { rmSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { drawPictures } from "../tests/fixtures/product-pictures.mjs";
import { addShopProducts } from "../tests/fixtures/shop-products.mjs";
import { sampleTeam } from "../tests/fixtures/sample-team.mjs";
import { addReadyOrders } from "../tests/fixtures/ready-orders.mjs";
import { openTestPeople } from "../tests/fixtures/test-people.mjs";
import { addApplicants } from "../tests/fixtures/vendor-applicants.mjs";

const { values: { dev = false }, positionals } =
  parseArgs({ allowPositionals: true, options: { dev: { type: "boolean" } } });
const check = positionals.find(name => name.endsWith(".mjs"));
const port = Number(positionals.find(name => /^\d+$/.test(name)) ?? 3150);
const hostname = "127.0.0.1";
const origin = `http://${hostname}:${port}`;

process.env.NODE_ENV = dev ? "development" : "production";
process.env.NEXT_TELEMETRY_DISABLED = "1";
process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
const { people, as, addPerson, database, close } = await openTestPeople({ origin });
// In a store of their own, so that the vendor's list shows the test products with our own pictures.
await addShopProducts(as, "test-two");
await addApplicants({ as, addPerson, database });
// Only for the check of the product panel: they change the stock that the other checks count.
if (process.env.SOUQAK_ORDERS === "ready") await addReadyOrders({ people, database, as });
// The staff page has no database functions yet: a sample in memory, only here.
globalThis.souqakVendorTeam = sampleTeam({ store: "test-one", me: people.vendor.accountId });
// Only while this runs (Git ignores them there): the real app must not carry test pictures.
// SOUQAK_PICTURES=ready: several of these run side by side, and who started them draws and removes the pictures.
const pictures = process.env.SOUQAK_PICTURES === "ready" ? [] : await drawPictures(fileURLToPath(new URL("../public/design/", import.meta.url)));
process.once("exit", () => { for (const file of pictures) rmSync(file, { force: true }); });

const { default: next } = await import("next");
const app = next({ dev, hostname, port, webpack: true });
await app.prepare();
const handle = app.getRequestHandler();
const server = createServer((request, response) => void handle(request, response));
await new Promise((done, failed) => server.once("error", failed).listen(port, hostname, done))
  // Next would end this process with 0, and a check that never ran would look passed.
  .catch(error => { console.error("Not started: " + error.message); process.exit(1); });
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
