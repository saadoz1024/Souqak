// Ten kinds of new access are off on every server until its owner says yes: lib/server/access-switches.ts.
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { closed, isOpen, type Switch } from "../lib/server/access-switches.ts";
import { createPublicContent, publicHome } from "../lib/server/content.ts";
import { createCustomer, createCustomerList, listCustomers, readCustomer, setBlock } from "../lib/server/customers.ts";
import { createCustomerExport, createOrderExport, exportCustomers, exportStoreOrders,
  exportSupplierOrders } from "../lib/server/exports.ts";
import { createFiles } from "../lib/server/files.ts";
import { compareStores, createComparison, createInvestorStore, createInvestorStores, createReportExport, exportReport,
  investorStore, investorStores, sendTakesInvestors, takesInvestors } from "../lib/server/investor.ts";
import { sendFollowers, storeFollowers } from "../lib/server/lists.ts";
import type { Actor } from "../lib/server/reports.ts";
import type { App, Member, Person } from "../lib/server/request.ts";
import { changeStoreReturn, listStoreReturns, readReturn, readStoreReturn } from "../lib/server/returns.ts";
import { changeReview, createProductReviews, createShopperReview, listReviews, writeReview } from "../lib/server/reviews.ts";
import { publicSitePage } from "../lib/server/site.ts";
import { createPublicStores, publicArrivals, publicBranches, publicStore, publicStores } from "../lib/server/store-settings.ts";
import { countVisit, createSoldRoute, createVisitLimit, createVisitRoute, unitsSold } from "../lib/server/visits.ts";

const names = { stores: "SOUQAK_PUBLIC_STORES", sales: "SOUQAK_PUBLIC_SALES", customers: "SOUQAK_CUSTOMER_LISTS",
  investors: "SOUQAK_INVESTOR_FIGURES", returnPhotos: "SOUQAK_RETURN_PHOTOS", supplierPictures: "SOUQAK_SUPPLIER_PICTURES",
  registration: "SOUQAK_REGISTRATION", services: "SOUQAK_SERVICES", affiliates: "SOUQAK_AFFILIATES",
  booking: "SOUQAK_BOOKING" } as const;
const origin = "http://127.0.0.1:3000";
const offValues = [undefined, "", "0", "true", "yes", " 1"];

/** Sets one switch for the rest of the test. */
function set(t: TestContext, name: Switch, value: string | undefined) {
  const before = process.env[names[name]];
  t.after(() => put(before));
  const put = (next: string | undefined) => {
    if (next === undefined) delete process.env[names[name]];
    else process.env[names[name]] = next;
  };
  put(value);
}
/** A database that answers everything, and counts how often it was asked. */
function database(answer: Record<string, unknown> = {}) {
  const asked: string[] = [];
  const query = async (sql: string) => {
    asked.push(sql);
    return { rows: [{ answer: { outcome: "ok", ...answer } }], rowCount: 1 };
  };
  return { query, asked };
}
const request = (method = "GET", body?: unknown, search = "") => new Request(`${origin}/x${search}`, {
  method, headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json" },
  ...(body !== undefined && { body: JSON.stringify(body) }),
});
const said = async (answer: Promise<Response> | Response) => {
  const response = await answer;
  return [response.status, (await response.json() as { error?: string }).error];
};
const person = (query: Person["query"]) => ({ accountId: "user-a", query }) as Person;
const member = (query: Actor["query"]) => ({ accountId: "user-a", merchantId: "shop-a", query,
  memberships: [{ userId: "user-a", merchantId: "shop-a", active: true, permissions: ["vendor.customer.read",
    "vendor.customer.block", "vendor.customer.export", "vendor.order.export", "supplier.order.export"] }] }) as unknown as Actor;
const customer = "00000000-0000-4000-8000-000000000001";

test("only the exact value 1 opens a switch, and one never opens another", t => {
  for (const name of Object.keys(names) as Switch[]) {
    for (const value of offValues) assert.equal(isOpen(name, { [names[name]]: value }), false, `${name} ${value}`);
    for (const other of Object.keys(names) as Switch[])
      assert.equal(isOpen(other, { [names[name]]: "1" }), other === name);
    set(t, name, undefined);
    assert.deepEqual(closed(name), { ok: false, code: `${name}_closed` });
  }
});

test("store pages, followers and reviews are closed, for a page that calls the function too", async t => {
  const { query, asked } = database();
  for (const value of offValues) {
    set(t, "stores", value);
    for (const answer of [publicStores(query, null), publicStore(query, "cedar"), publicBranches(query, "cedar"),
      publicArrivals(query, "cedar", null, 1), publicSitePage(query, "cedar", "home"), storeFollowers(query, "shop-a"), takesInvestors(query, "shop-a"), listReviews(query, "cup", {}),
      writeReview(person(query), "cup", { stars: 5 }), changeReview(person(query), "r-1", { action: "vote", helpful: true })])
      assert.deepEqual(await answer, { ok: false, code: "stores_closed" }, String(value));
    const stores = createPublicStores(query, origin);
    const reviews = createProductReviews(async () => person(query), query, origin);
    for (const answer of [stores(request()), stores(request(), ["cedar"]), stores(request(), ["cedar", "branches"]),
      stores(request(), ["cedar", "arrivals"]), stores(request(), ["cedar", "pages", "home"]), sendFollowers(query, "shop-a"), sendTakesInvestors(query, "shop-a"),
      reviews(request(), "cup"),
      reviews(request("POST", { stars: 5 }), "cup"),
      createShopperReview(async () => person(query), origin)(request("POST", { action: "vote" }), "r-1")])
      assert.deepEqual(await said(answer), [503, "stores_closed"], String(value));
  }
  assert.deepEqual(asked, [], "the database was never asked");
});

test("the home page keeps Souqak's own items and leaves out what shows a store", async t => {
  const item = { slot: "stores", eyebrow: null, title: null, text: null, button: null, endsAt: null, products: [] };
  const { query } = database({ items: [{ ...item, id: "n-1", store: null },
    { ...item, id: "n-2", target: { kind: "store", id: "cedar" }, store: { handle: "cedar", name: null, description: null } }] });
  const shown = async () => {
    const home = await publicHome(query);
    assert.ok(home.ok);
    return (home.value.slots as Record<string, { id: string }[]>).stores.map(one => one.id);
  };
  set(t, "stores", undefined);
  assert.deepEqual(await shown(), ["n-1"]);
  const sent = await createPublicContent(query, origin)(request(), ["home"]);
  assert.equal(sent.status, 200);
  assert.doesNotMatch(await sent.text(), /cedar/);
  set(t, "stores", "1");
  assert.deepEqual(await shown(), ["n-1", "n-2"]);
});

test("pictures of stores and reviews are not public, pictures of products are", async t => {
  const id = "f-00000000-0000-4000-8000-000000000002";
  const file = (purpose: string, permissions: string[], signedIn: "nobody" | "shopper" | "member") => {
    const { query } = database({ public: true, file: { id, purpose, name: "a.png", mediaType: "image/png", bytes: 1 }, permissions,
      storageKey: "k", sha256: "s" });
    const own = { ...person(query), merchantId: "shop-a", memberships: [{ userId: "user-a", merchantId: "shop-a",
      active: true, permissions: ["vendor.store.read"] }] };
    const services = { store: { get: async () => ({ bytes: 1, stream: new Blob(["x"]).stream() }) } };
    const parts = { guest: query, origin, who: { person: async () => signedIn === "nobody" ? null : person(query),
      member: async () => own, staff: async () => null } };
    return createFiles(parts as unknown as App, services as unknown as Parameters<typeof createFiles>[1])
      .file(request("GET", undefined, signedIn === "member" ? "?as=shop-a" : ""), id);
  };
  const store = ["store-picture", ["vendor.store.read"]] as const;
  const review = ["review-picture", ["shopper.review.write"]] as const;
  const status = async (of: readonly [string, readonly string[]], who: Parameters<typeof file>[2]) =>
    (await file(of[0], [...of[1]], who)).status;

  set(t, "stores", undefined);
  assert.equal(await status(["product-picture", ["vendor.catalog.read"]], "nobody"), 200);
  assert.equal(await status(["content-picture", []], "nobody"), 200, "Souqak's own");
  assert.deepEqual([await status(store, "nobody"), await status(review, "nobody")], [401, 401]);
  assert.deepEqual([await status(store, "shopper"), await status(review, "shopper")], [404, 404]);
  const own = await file(store[0], [...store[1]], "member");
  assert.deepEqual([own.status, own.headers.get("cache-control")], [200, "private, no-store"], "the store sees its own");
  set(t, "stores", "1");
  assert.deepEqual([await status(store, "nobody"), await status(review, "nobody")], [200, 200]);
});

test("the number sold and the counting of visits are closed", async t => {
  const { query, asked } = database({ sold: { cup: 3 } });
  for (const value of offValues) {
    set(t, "sales", value);
    for (const answer of [unitsSold(query, ["cup"]), unitsSold(query, []), countVisit(query, "product", "cup")])
      assert.deepEqual(await answer, { ok: false, code: "sales_closed" }, String(value));
    let looked = 0;
    const visit = createVisitRoute(async () => { looked++; return { query, address: "203.0.113.9" }; }, origin,
      createVisitLimit());
    assert.deepEqual(await said(createSoldRoute(query, origin)(request("GET", undefined, "?slugs=cup"))), [503, "sales_closed"]);
    for (let again = 0; again < 2; again++)
      assert.deepEqual(await said(visit(request("POST", { kind: "product", name: "cup" }))), [503, "sales_closed"]);
    assert.equal(looked, 0, "nobody was looked up");
  }
  assert.deepEqual(asked, []);
  set(t, "sales", "1");
  assert.deepEqual(await unitsSold(query, ["cup"]), { ok: true, value: { cup: 3 } });
});

test("a store neither sees nor exports its customers, and a supplier still exports its own orders", async t => {
  const { query, asked } = database({ export: { rows: [], limited: false } });
  const store = member(query);
  for (const value of offValues) {
    set(t, "customers", value);
    for (const answer of [listCustomers(store, {}), readCustomer(store, customer, {}),
      setBlock(store, customer, { action: "unblock", revision: "1" }), exportCustomers(store, {}), exportStoreOrders(store, {})])
      assert.deepEqual(await answer, { ok: false, code: "customers_closed" }, String(value));
    for (const answer of [createCustomerList(() => store, origin)(request()),
      createCustomer(() => store, origin)(request(), customer),
      createCustomerExport(() => store, origin)(request("POST", {})),
      createOrderExport(() => store, origin)(request("POST", {}))])
      assert.deepEqual(await said(answer), [503, "customers_closed"], String(value));
  }
  assert.deepEqual(asked, []);
  assert.equal((await exportSupplierOrders(store, {})).ok, true, "traders are businesses");
  set(t, "customers", "1");
  assert.equal((await exportCustomers(store, {})).ok, true);
});

test("an investor sees no figure of any store, also not in the file", async t => {
  const { query, asked } = database({ list: { stores: [] } });
  const investor = { ...member(query), memberships: [{ userId: "user-a", merchantId: "shop-a", active: true,
    permissions: ["investor.store.read", "investor.compare", "investor.report.export"] }] } as unknown as Actor;
  const two = { stores: "cedar,maple", days: "30" };
  for (const value of offValues) {
    set(t, "investors", value);
    for (const answer of [investorStores(investor, {}), investorStore(investor, "cedar", {}), compareStores(investor, two),
      exportReport(investor, two)])
      assert.deepEqual(await answer, { ok: false, code: "investors_closed" }, String(value));
    for (const answer of [createInvestorStores(() => investor, origin)(request()),
      createInvestorStore(() => investor, origin)(request(), "cedar"),
      createComparison(() => investor, origin)(request("GET", undefined, "?stores=cedar,maple&days=30")),
      createReportExport(() => investor, origin)(request("POST", two))])
      assert.deepEqual(await said(answer), [503, "investors_closed"], String(value));
  }
  assert.deepEqual(asked, []);
  set(t, "investors", "1");
  assert.equal((await investorStores(investor, {})).ok, true);
});

test("a store learns how many photos a return has, and gets none of them", async t => {
  const id = "ret-00000000-0000-4000-8000-000000000003";
  const photo = { id: "f-00000000-0000-4000-8000-000000000004", name: "home.jpg" };
  const one = { id, words: "Cracked", pictures: [photo] };
  const single = database({ result: one }).query;
  const store = (query: Actor["query"]) => ({ ...member(query), memberships: [{ userId: "user-a", merchantId: "shop-a", active: true,
    permissions: ["vendor.return.read", "vendor.return.decide", "vendor.return.receive"] }] }) as unknown as Member;
  const all = store(database({ result: { returns: [one], total: 1 } }).query);
  const seen = () => Promise.all([readStoreReturn(store(single), id),
    changeStoreReturn(store(single), id, { action: "approve", revision: "1" }),
    changeStoreReturn(store(single), id, { action: "receive", revision: "2", lines: [{ line: 1, good: 1, damaged: 0 }] })]);
  for (const value of offValues) {
    set(t, "returnPhotos", value);
    const without = { id, words: "Cracked", pictures: [], hiddenPictures: 1 };
    for (const answer of await seen()) assert.deepEqual(answer, { ok: true, value: without }, String(value));
    assert.deepEqual(await listStoreReturns(all, {}), { ok: true, value: { returns: [without], total: 1 } });
    assert.deepEqual(await readReturn(person(single), id), { ok: true, value: one }, "the buyer always sees the own photos");
  }
  set(t, "returnPhotos", "1");
  for (const answer of await seen()) assert.deepEqual(answer, { ok: true, value: one });
  assert.deepEqual(await listStoreReturns(all, {}), { ok: true, value: { returns: [one], total: 1 } });
});

test("photos of returned goods and pictures of another supplier open for a store only with their switch", async t => {
  const id = "f-00000000-0000-4000-8000-000000000005";
  const names = ["vendor.return.read", "vendor.quote.request", "vendor.catalog.read"];
  const files = (purpose: string, owner: string | null, open = false) => {
    const { query } = database({ public: open, store: owner, storageKey: "k", sha256: "s", permissions: [...names, "shopper.return.request"],
      file: { id, purpose, name: "a.png", mediaType: "image/png", bytes: 1 }, files: [{ id }], history: [],
      ownerKind: owner ? "store" : "person", readPermissions: names, writePermissions: names });
    const own = { ...person(query), merchantId: "shop-a",
      memberships: [{ userId: "user-a", merchantId: "shop-a", active: true, permissions: names }] };
    const services = { store: { get: async () => ({ bytes: 1, stream: new Blob(["x"]).stream() }) } };
    const parts = { guest: query, origin, who: { person: async () => person(query), member: async () => own, staff: async () => null } };
    const { file, box } = createFiles(parts as unknown as App, services as unknown as Parameters<typeof createFiles>[1]);
    return {
      one: async (search = "?as=shop-a") => (await file(request("GET", undefined, search), id)).status,
      all: async (search = "?as=shop-a") => (await box(request("GET", undefined, search), owner, purpose, "record-1")).status };
  };
  const photos = files("return-picture", null);
  const theirs = files("product-picture", "maker");
  const mine = files("product-picture", "shop-a");
  for (const value of offValues) {
    set(t, "returnPhotos", value);
    set(t, "supplierPictures", value);
    for (const closedOne of [photos, theirs])
      assert.deepEqual([await closedOne.one(), await closedOne.all()], [404, 404], String(value));
    assert.deepEqual([await mine.one(), await mine.all()], [200, 200], "the own products");
    assert.equal(await photos.one(""), 200, "the buyer, who asks without a store");
    assert.equal(await files("product-picture", "maker", true).one(), 200, "what everybody sees in the shop");
  }
  set(t, "returnPhotos", "1");
  assert.deepEqual([await photos.one(), await photos.all(), await theirs.one()], [200, 200, 404], "one never opens the other");
  set(t, "supplierPictures", "1");
  assert.deepEqual([await theirs.one(), await theirs.all()], [200, 200]);
});
