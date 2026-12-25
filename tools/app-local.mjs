// The real app on a new embedded database with invented people and products. For screen checks on this PC.
//
//   node tools/app-local.mjs [port] [--dev] [check.mjs]
//
// Without --dev it needs a finished `npm run build`. The database lives in memory and ends with the
// process. A check file runs in this process as `default({ origin, people, as })`, because the passwords
// of the test people exist only here. It ends the app when it is done.
// SOUQAK_TEST_UPLOADS=1 puts the simulated storage and virus scanner in front of the app, so that documents
// can be sent. Without it uploads are closed, as in the real app.
import { randomBytes } from "node:crypto";
import { rmSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { drawPictures } from "../tests/fixtures/product-pictures.mjs";
import { addShopProducts } from "../tests/fixtures/shop-products.mjs";
import { addReadyOrders } from "../tests/fixtures/ready-orders.mjs";
import { addStaff } from "../tests/fixtures/staff.mjs";
import { openTestPeople } from "../tests/fixtures/test-people.mjs";
import { openTestUploads } from "../tests/fixtures/test-uploads.mjs";
import { addApplicants } from "../tests/fixtures/vendor-applicants.mjs";

const { values: { dev = false }, positionals } =
  parseArgs({ allowPositionals: true, options: { dev: { type: "boolean" } } });
const check = positionals.find(name => name.endsWith(".mjs"));
const port = Number(positionals.find(name => /^\d+$/.test(name)) ?? 3150);
const hostname = "127.0.0.1";
const origin = `http://${hostname}:${port}`;

// First of all: a port that is taken ends this here with an error, before it draws the pictures and later removes them
// from under the run that has the port. It used to end with 0 although no check ran.
let started = false;
const server = createServer((request, response) => {
  if (!started) return void response.writeHead(503).end();
  answer(request, response).catch(error => { console.error(error); response.destroy(); });
});
await new Promise((done, failed) => server.once("error", failed).listen(port, hostname, done)).catch(error => {
  console.error(`No check ran: ${origin} cannot be opened (${error.code}).`);
  process.exit(1);
});

process.env.NODE_ENV = dev ? "development" : "production";
process.env.NEXT_TELEMETRY_DISABLED = "1";
process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
// The invented delivery company, or no parcel can be made. Its secret is new at every start. SOUQAK_DELIVERY= (empty) shows the pages without one.
process.env.SOUQAK_DELIVERY ??= "test";
if (process.env.SOUQAK_DELIVERY) process.env.SOUQAK_DELIVERY_NOTICE_SECRET ??= randomBytes(32).toString("hex");
const { people, as, addPerson, database, close } = await openTestPeople({ origin });
// In a store of their own, so that the vendor's list shows the test products with our own pictures.
await addShopProducts(as, "test-two");
const applicants = await addApplicants({ as, addPerson, database });
// Only for the check of the product panel: they change the stock that the other checks count.
if (process.env.SOUQAK_ORDERS === "ready") await addReadyOrders({ people, database, as });
await addStaff({ people, database, as });
const uploads = process.env.SOUQAK_TEST_UPLOADS === "1" ? await openTestUploads({ as }) : null;
// Only while this runs (Git ignores them there): the real app must not carry test pictures.
// SOUQAK_PICTURES=ready: several of these run side by side, and who started them draws and removes the pictures.
const pictures = process.env.SOUQAK_PICTURES === "ready" ? [] : await drawPictures(fileURLToPath(new URL("../public/design/", import.meta.url)));
process.once("exit", () => { for (const file of pictures) rmSync(file, { force: true }); });

const { default: next } = await import("next");
const app = next({ dev, hostname, port, webpack: true });
// The open port would keep this running after a failed start, such as one without a build.
await app.prepare().catch(error => { console.error(error); process.exit(1); });
const handle = app.getRequestHandler();
async function answer(request, response) {
  if (!uploads || !/^\/api\/(files|applications)\//.test(request.url)) return handle(request, response);
  const headers = new Headers(Object.entries(request.headers).filter(([, value]) => typeof value === "string"));
  const hasBody = !["GET", "HEAD"].includes(request.method);
  const found = await uploads.answer(new Request(origin + request.url, { method: request.method, headers, ...(hasBody && { body: Readable.toWeb(request), duplex: "half" }) }));
  if (!found) return handle(request, response);
  response.writeHead(found.status, Object.fromEntries(found.headers));
  response.end(Buffer.from(await found.arrayBuffer()));
}
started = true;
console.log("Ready: " + origin);

async function stop() {
  server.closeAllConnections();
  await new Promise(done => server.close(done));
  await app.close();
  await uploads?.close();
  await close();
}
if (check) {
  try {
    await (await import(pathToFileURL(resolve(check)).href)).default({ origin, people, as, addPerson, database, applicants, uploads });
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
  await stop();
  process.exit();
}
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void stop().then(() => process.exit()));
