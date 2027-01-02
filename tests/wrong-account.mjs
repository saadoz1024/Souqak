// A page of person A stays open while B signs in in another tab. No route may then change anything for B.
// This suite finds the routes by itself: a new one that writes is asked too, and fails here until it is safe.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { isDeepStrictEqual } from "node:util";
import { sessionCookie } from "../lib/server/session-cookie.ts";
import { vendorReviewMembership } from "../lib/server/vendor-review.ts";
import { openTestPeople } from "./fixtures/test-people.mjs";
import { createCustomersFixture } from "./fixtures/vendor-review-customers.mjs";

const origin = "http://127.0.0.1:3000";
const writes = ["POST", "PUT", "PATCH", "DELETE"];

// Routes that act for nobody signed in here. Each needs its reason.
const others = {
  "account/security/code": "the second step of signing in, nobody is signed in yet",
  "account/sign-in": "nobody is signed in yet",
  "account/sign-out": "ends whichever session the browser has",
  "customer-test/[action]": "old local demo with its own session",
  "dashboard": "old local demo with its own session",
  "dashboard/session": "old local demo with its own session",
  "local-cart/estimate": "old local demo, saves nothing",
  "local-conversations": "old local demo with its own session",
  "local-shopper/checkout-outcome/[id]": "old local demo, refuses every write",
  "local-shopper/orders": "old local demo, refuses every write",
  "local-shopper/orders/[id]": "old local demo, refuses every write",
  "supplier/quote-preview": "old local demo, saves nothing",
  "vendor/appearance/[store]": "old store editor with its own session",
  "vendor/appearance/[store]/draft": "old store editor with its own session",
  "vendor/appearance/[store]/publish": "old store editor with its own session",
  "vendor/handover/[store]": "closed: nothing connects it",
  "vendor/handover/[store]/invitations": "closed: nothing connects it",
  "vendor/inventory": "old stock page with its own session",
};

const root = new URL("../app/api/", import.meta.url);
const uuid = "00000000-0000-4000-8000-000000000001";
// Some routes check the address or the body before they ask who is there. These pass that check.
const store = "test-one";
const invitationCancellation = "vendor/handover/[store]/invitations/cancel";
const staffReview = "vendor/staff";
const storedWatchlistRoute = "local-investor/stored-watchlist/[business]";
const storedWatchlistSwitch = "SOUQAK_LOCAL_STORED_INVESTOR_WATCHLIST";
const vendorReviewRoute = "local-vendor/review";
const vendorReviewSwitch = "SOUQAK_LOCAL_VENDOR_REVIEW";
const vendorReviewRequest = { action: "vendor.customers.read", parentId: "customers-sample", input: {} };
const closedVerification = {
  "POST account/register": "registration_closed",
  "POST account/register/confirm": "registration_closed",
  "POST account/profile/email": "unavailable",
  "POST account/profile/email/confirm": "unavailable",
};
const right = {
  "files/[id]": { id: "f-" + uuid },
  "files/mine/[purpose]/[[...record]]": { purpose: "return-picture", record: [uuid] },
  "files/of/[store]/[purpose]/[[...record]]": { purpose: "store-document", record: ["one"] },
  "staff/content/[[...path]]": { path: ["items"] },
  "vendor/store/[store]/[[...path]]": { path: [] },
};
const bodies = {
  [staffReview]: { action: "remove", target: uuid, revision: "0" },
  [storedWatchlistRoute]: { store: "test-two", watched: true },
  [vendorReviewRoute]: vendorReviewRequest,
  "account/register": { email: "new-account@example.invalid", password: uuid },
  "account/register/confirm": { code: "0".repeat(64), password: uuid },
  "account/profile/email": { email: "new-contact@example.invalid", password: uuid },
  "account/profile/email/confirm": { code: "0".repeat(64) },
  "local-investor/comparison-report": {
    period: "7d", storeIds: ["store-paper", "store-travel"], revision: "0".repeat(64),
  },
  "vendor/products/[store]": { key: uuid, product: { nameAr: "كوب", nameEn: "Cup", descriptionAr: "كوب قهوة",
    descriptionEn: "Coffee cup", priceMinor: 4500, currency: "SAR" } },
  [invitationCancellation]: { accountId: uuid, revision: "1" },
};

/** The names in an address. A store is one of the person who is signed in. */
const paramsOf = route => ({
  ...Object.fromEntries([...route.matchAll(/\[+(?:\.\.\.)?([a-z]+)\]+/g)].map(([part, name]) =>
    [name, name === "store" ? store : part.startsWith("[[") ? [] : name === "kind" ? "support" : uuid])),
  ...right[route],
});

async function checkEnabledVendorReview({ send, people, cookie, database }) {
  const accountId = people.vendor.accountId;
  const session = sessionCookie(origin).read(new Headers({ cookie }));
  const version = await vendorReviewMembership(database, accountId, store);
  assert.ok(session && version, "The fixture has an active vendor session and membership");
  const { action, parentId } = vendorReviewRequest;
  const { source } = createCustomersFixture([{ merchantId: store, storeId: parentId }]);
  const selection = { accountId, merchantId: store, version, generation: "vendor-review-account-test" };
  let loads = 0;
  const registration = {
    parent: { kind: "store", id: parentId },
    source: { async load(merchantId) { loads++; return source.load(merchantId); } },
  };

  process.env[vendorReviewSwitch] = "1";
  globalThis.souqakDirectProductReview = () => true;
  globalThis.souqakVendorReview = {
    database: globalThis.souqakDatabase,
    selected: presented => presented === session ? selection : undefined,
    registration: (account, merchant, right, parent) =>
      account === accountId && merchant === store && right === action && parent === parentId ? registration : undefined,
  };
  try {
    const refusal = { status: 403, body: { error: "denied" }, changed: false };
    assert.deepEqual(await send(people.shopper.accountId), refusal);
    assert.deepEqual(await send(), refusal);
    assert.equal(loads, 0, "Refused reads never load the fixture");
    const own = await send(accountId);
    assert.equal(own.status, 200, "The enabled fixture is reachable by the signed-in account");
    assert.equal(own.body.result.rows[0].customerRef, "vendor-customer-sample");
    assert.equal(loads, 1);
  } finally {
    delete globalThis.souqakVendorReview;
    delete globalThis.souqakDirectProductReview;
    delete process.env[vendorReviewSwitch];
  }
}

test("a page opened for one account never writes for another", async t => {
  // Closed switches answer before anybody is identified. Open, the routes have to ask.
  const switches = ["SOUQAK_PUBLIC_STORES", "SOUQAK_PUBLIC_SALES", "SOUQAK_CUSTOMER_LISTS", "SOUQAK_MESSAGES",
    "SOUQAK_SIMULATED_PAYMENT", "SOUQAK_INVESTOR_FIGURES", "SOUQAK_RETURN_PHOTOS", "SOUQAK_SUPPLIER_PICTURES",
    "SOUQAK_LOCAL_INVESTOR_DEMO", "SOUQAK_LOCAL_INVESTOR_WATCHLIST", "SOUQAK_LOCAL_INVESTOR_COMPARISON_EXPORT",
    storedWatchlistSwitch];
  for (const name of switches) process.env[name] = "1";
  t.after(() => { for (const name of switches) delete process.env[name]; });
  const dashboardOrigin = process.env.SOUQAK_DASHBOARD_ORIGIN;
  process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
  t.after(() => {
    if (dashboardOrigin === undefined) delete process.env.SOUQAK_DASHBOARD_ORIGIN;
    else process.env.SOUQAK_DASHBOARD_ORIGIN = dashboardOrigin;
  });
  const vendorReviewSetting = process.env[vendorReviewSwitch];
  delete process.env[vendorReviewSwitch];
  t.after(() => {
    if (vendorReviewSetting !== undefined) process.env[vendorReviewSwitch] = vendorReviewSetting;
  });
  const { people, as, close, database } = await openTestPeople({ origin });
  t.after(close);
  const { POST: signIn } = await import(new URL("account/sign-in/route.ts", root));
  const headers = { host: "127.0.0.1:3000", origin, "content-type": "application/json" };
  const entered = await signIn(new Request(origin, { method: "POST", headers,
    body: JSON.stringify({ email: people.vendor.email, password: people.vendor.password }) }));
  const cookie = entered.headers.get("set-cookie").split(";")[0];
  // Every statement that changes something takes a number, also one that is rolled back.
  const changes = async () => (await as(null, "SELECT pg_snapshot_xmax(pg_current_snapshot())::text AS n"))[0].n;

  const routes = readdirSync(root, { recursive: true }).map(file => file.replaceAll("\\", "/"))
    .filter(file => file.endsWith("/route.ts")).map(file => file.slice(0, -"/route.ts".length)).sort();
  const found = {};
  let storedWatchlistOff;
  let noticed = false;
  for (const route of routes) {
    const file = new URL(route.replaceAll("[", "%5B").replaceAll("]", "%5D") + "/route.ts", root);
    const text = readFileSync(file, "utf8");
    const mayWrite = /\b(POST|PUT|PATCH|DELETE)\b|export \*/.test(text);
    // The old demo is only read, because it cannot be loaded without Next.
    if (Object.hasOwn(others, route)) {
      assert.ok(mayWrite, `${route} no longer writes: take it out of the list`);
      assert.ok(route.startsWith("account/") || !text.includes("server/request.ts"),
        `${route} asks request.ts who is there, so it belongs in this test`);
      continue;
    }
    if (!mayWrite) continue;
    const module = await import(file);
    const methods = (route === staffReview ? ["GET", ...writes] : writes).filter(method => module[method]);
    for (const method of methods) {
      const params = paramsOf(route);
      const address = route.replace(/\[+(?:\.\.\.)?([a-z]+)\]+/g, (_, name) => [params[name]].flat().join("/"))
        + (route === staffReview ? `?store=${store}` : "");
      const send = async account => {
        const before = await changes();
        const response = await module[method](new Request(`${origin}/api/${address}`, { method,
          ...(method !== "GET" && { body: JSON.stringify(bodies[route] ?? {}) }),
          headers: { ...headers, cookie, ...(account && { "x-souqak-account": account }) } }),
          { params: Promise.resolve(params) });
        const body = route === invitationCancellation || route === staffReview
          ? await response.text()
          : await response.json().catch(() => null);
        return { status: response.status, body, changed: await changes() !== before };
      };
      const name = `${method} ${route}`;
      if (route === storedWatchlistRoute && method === "POST") {
        delete process.env[storedWatchlistSwitch];
        try {
          storedWatchlistOff = [await send(people.shopper.accountId), await send(), await send(people.vendor.accountId)];
        } finally {
          process.env[storedWatchlistSwitch] = "1";
        }
      }
      const own = await send(people.vendor.accountId);
      const other = await send(people.shopper.accountId);
      const unnamed = await send();
      noticed ||= own.changed;
      found[name] = [other, unnamed, own];
      if (route === vendorReviewRoute && method === "POST")
        await checkEnabledVendorReview({ send, people, cookie, database });
    }
  }
  assert.ok(noticed, "this test must be able to notice a change");
  // Opened for another account, without an account, and for the person who is signed in.
  assert.deepEqual(Object.keys(others).filter(route => !routes.includes(route)), [], "routes that are gone");
  const safe = [{ status: 409, body: { error: "other_account" }, changed: false },
    { status: 400, body: { error: "invalid", fields: { account: "required" } }, changed: false }];
  assert.ok(found["POST local-investor/comparison-report"], "comparison report must be exercised");
  const cancel = `POST ${invitationCancellation}`;
  assert.ok(found[cancel], "invitation cancellation must be exercised");
  for (const name of Object.keys(closedVerification)) {
    assert.ok(found[name], `${name} must be exercised`);
  }
  for (const method of ["GET", "POST"])
    assert.ok(found[`${method} ${staffReview}`], "Staff route must be exercised when the preview is closed");
  assert.ok(found["POST " + storedWatchlistRoute], "stored watchlist must be exercised");
  const watchlistClosed = { status: 404, body: { error: "missing" }, changed: false };
  assert.deepEqual(storedWatchlistOff, [watchlistClosed, watchlistClosed, watchlistClosed]);
  const reviewClosed = { status: 404, body: { error: "closed" }, changed: false };
  assert.ok(found["POST " + vendorReviewRoute], "local Vendor review must be exercised when closed");
  const unsafe = Object.keys(found).filter(name => {
    const [other, unnamed, own] = found[name];
    if (name === cancel || name === `GET ${staffReview}` || name === `POST ${staffReview}`) {
      const refusal = { status: 404, body: "", changed: false };
      return !isDeepStrictEqual([other, unnamed, own], [refusal, refusal, refusal]);
    }
    if (Object.hasOwn(closedVerification, name)) {
      const refusal = { status: 503, body: { error: closedVerification[name] }, changed: false };
      return !isDeepStrictEqual([other, unnamed, own], [refusal, refusal, refusal]);
    }
    if (name === "POST local-investor/comparison-report") {
      // The report requires a synthetic investor session. A stored account is refused in all three cases.
      const refusal = { status: 404, body: { error: "unavailable" }, changed: false };
      return !isDeepStrictEqual([other, unnamed, own], [refusal, refusal, refusal]);
    }
    if (name === "POST " + vendorReviewRoute)
      return !isDeepStrictEqual([other, unnamed, own], [reviewClosed, reviewClosed, reviewClosed]);
    return !isDeepStrictEqual([other, unnamed], safe) ||
      own.body?.error === "other_account" || own.body?.fields?.account !== undefined;
  });
  assert.deepEqual(unsafe.map(name => [name, ...found[name].map(one => JSON.stringify(one))]), []);
  console.log(`${Object.keys(found).length} route methods asked, ${Object.keys(others).length} routes left out with a reason`);
});

test("guests, signing in and out, and a page that was open before the release", async t => {
  const { people, as, close } = await openTestPeople({ origin });
  t.after(close);
  const [signIn, signOut, me, saved] = (await Promise.all(["account/sign-in", "account/sign-out", "account",
    "account/saved"].map(route => import(new URL(route + "/route.ts", root)))));
  const ask = async (route, { method = "POST", body = {}, cookie, account } = {}) => {
    const response = await route[method](new Request(origin + "/api/x", { method, ...(method === "POST" && { body: JSON.stringify(body) }),
      headers: { host: "127.0.0.1:3000", ...(method === "POST" && { origin, "content-type": "application/json" }),
        ...(cookie && { cookie }), ...(account && { "x-souqak-account": account }) } }));
    return { status: response.status, body: await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0] };
  };
  const enter = async ({ email, password }, cookie) => {
    const entered = await ask(signIn, { body: { email, password }, cookie });
    assert.equal(entered.status, 200, "signing in needs no account, also while somebody is signed in");
    return entered.cookie;
  };
  const kept = async () => Number((await as(null, "SELECT count(*) AS n FROM souqak.shopper_items WHERE saved"))[0].n);
  const { shopper, vendor } = people;
  const save = { body: { slug: "test-one-product-1", saved: true } };
  const unnamed = { error: "invalid", fields: { account: "required" } };

  // A guest has no account to name. What needs a person stays closed.
  assert.deepEqual([(await ask(saved, save)).status, await kept()], [401, 0]);
  // Opened as a guest, and then somebody signs in in another tab.
  let cookie = await enter(shopper);
  assert.deepEqual((await ask(saved, { ...save, cookie })).body, unnamed);
  // The session ended while the page stayed open: the answer is "sign in", not "somebody else".
  assert.deepEqual((await ask(saved, { ...save, account: shopper.accountId })).body, { error: "signed_out" });

  // Open before the release: it reads as before and saves nothing. Loaded again, it knows the account and saves.
  assert.equal((await ask(saved, { method: "GET", cookie })).status, 200);
  const unsaved = await ask(saved, { ...save, cookie });
  assert.deepEqual([unsaved.status, unsaved.body, await kept()], [400, unnamed, 0]);
  const { accountId } = (await ask(me, { method: "GET", cookie })).body.result;
  assert.deepEqual([(await ask(saved, { ...save, cookie, account: accountId })).status, await kept()], [200, 1]);

  // Signing in as somebody else and signing out never ask for whom the page was opened.
  cookie = await enter(vendor, cookie);
  assert.deepEqual((await ask(saved, { ...save, cookie, account: accountId })).body, { error: "other_account" });
  assert.equal((await ask(signOut, { cookie, account: accountId })).status, 200);
  assert.equal((await ask(me, { method: "GET", cookie })).status, 401);
  assert.equal((await ask(signOut)).status, 200);
});
