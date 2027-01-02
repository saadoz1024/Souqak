// The real app on a new embedded database with invented people and products. For screen checks on this PC.
//
//   node tools/app-local.mjs [port] [--dev] [check.mjs]
//
// Without --dev it needs a finished `npm run build`. The database lives in memory and ends with the
// process. A check file runs in this process as `default({ origin, people, as })`, because the passwords
// of the test people exist only here. It ends the app when it is done.
// SOUQAK_TEST_UPLOADS=1 puts the simulated storage and virus scanner in front of the app, so that documents
// can be sent. Without it uploads are closed, as in the real app.
// SOUQAK_TEST_PG_BIN=<PostgreSQL 17 bin folder> uses a temporary native PostgreSQL in the place of the embedded one.
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { sessionCookie } from "../lib/server/session-cookie.ts";
import { vendorReviewMembership } from "../lib/server/vendor-review.ts";
import { drawPictures } from "../tests/fixtures/product-pictures.mjs";
import { addShopProducts } from "../tests/fixtures/shop-products.mjs";
import { openTestPeople } from "../tests/fixtures/test-people.mjs";
import { openTestUploads } from "../tests/fixtures/test-uploads.mjs";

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
const { people, as, addPerson, database, close } = await openTestPeople({ origin, native: process.env.SOUQAK_TEST_PG_BIN });
const rejectionFixtures = new Map();
const admitFactoryRejection = process.env.SOUQAK_TEST_FACTORY_REJECTION === "1" &&
  process.env.SOUQAK_DATABASE_URL === "embedded" ? (person, store) => {
    if (!Object.values(people).includes(person) || !["test-one", "test-two", "test-three"].includes(store))
      throw Error("Factory rejection requires a person and store from the local fixture");
    const stores = rejectionFixtures.get(person.accountId) ?? new Set();
    stores.add(store);
    rejectionFixtures.set(person.accountId, stores);
  } : undefined;
if (admitFactoryRejection) globalThis.souqakFactoryRejectionFixture = {
  origin, database: globalThis.souqakDatabase,
  admits: (account, store) => rejectionFixtures.get(account)?.has(store) === true,
};
// Only a check running in this process can supply synthetic rights or a session selection.
let vendorReviewControls;
if (check && process.env.SOUQAK_DATABASE_URL === "embedded") {
  const selections = new Map();
  const registrations = new Map();
  const registrationKey = (accountId, merchantId, action, parentId) => JSON.stringify([
    accountId, merchantId, action, parentId,
  ]);
  function checkFixture(person, merchantId) {
    if (!Object.values(people).includes(person) || !["test-one", "test-two", "test-three", "test-closed"].includes(merchantId))
      throw Error("Vendor review requires a person and store from the local fixture");
  }
  globalThis.souqakVendorReview = Object.freeze({
    database: globalThis.souqakDatabase,
    selected(session) {
      const selection = selections.get(session);
      return selection?.version ? selection : undefined;
    },
    registration: (accountId, merchantId, action, parentId) =>
      registrations.get(registrationKey(accountId, merchantId, action, parentId)),
  });
  vendorReviewControls = {
    async selectVendorReview({ person, cookie, merchantId }) {
      checkFixture(person, merchantId);
      const session = sessionCookie(origin).read(new Headers({ cookie }));
      if (!session) throw Error("Vendor review requires a fixture session cookie");
      const accountId = person.accountId;
      const pending = { accountId, merchantId, generation: randomUUID() };
      selections.set(session, pending);
      const version = await vendorReviewMembership(database, accountId, merchantId);
      if (selections.get(session) === pending) selections.set(session, Object.freeze({ ...pending, version }));
      return version !== null;
    },
    registerVendorReview({ person, merchantId, action, parent, source }) {
      checkFixture(person, merchantId);
      const { kind, id } = parent;
      registrations.set(registrationKey(person.accountId, merchantId, action, id),
        Object.freeze({ parent: Object.freeze({ kind, id }), source }));
    },
  };
}
// In a store of their own, so that the vendor's list shows the test products with our own pictures.
await addShopProducts(as, "test-two");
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
const directRequests = new AsyncLocalStorage();
globalThis.souqakDirectProductReview = () => directRequests.getStore() === true;
async function answer(request, response) {
  if (!uploads || !/^\/api\/(files|applications)\//.test(request.url)) {
    // Next adds its own forwarding headers. Only the original request can establish a direct connection.
    const direct = request.socket.remoteAddress === hostname && !Object.keys(request.headers)
      .some(name => name === "forwarded" || name.startsWith("x-forwarded-"));
    return directRequests.run(direct, () => handle(request, response));
  }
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
  if (admitFactoryRejection) delete globalThis.souqakFactoryRejectionFixture;
  if (vendorReviewControls) delete globalThis.souqakVendorReview;
  server.closeAllConnections();
  await new Promise(done => server.close(done));
  await app.close();
  await uploads?.close();
  await close();
}
if (check) {
  try {
    await (await import(pathToFileURL(resolve(check)).href)).default({
      origin, people, as, addPerson, database, uploads, admitFactoryRejection, ...vendorReviewControls,
    });
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
  await stop();
  process.exit();
}
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void stop().then(() => process.exit()));
