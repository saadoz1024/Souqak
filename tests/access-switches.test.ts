// Six kinds of new access are off on every server until its owner says yes: lib/server/access-switches.ts.
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { closed, isOpen, type Switch } from "../lib/server/access-switches.ts";
import { createFiles } from "../lib/server/files.ts";
import { sendFollowers, storeFollowers } from "../lib/server/lists.ts";
import type { App, Person } from "../lib/server/request.ts";
import { changeReview, createProductReviews, createShopperReview, listReviews, writeReview } from "../lib/server/reviews.ts";

const names = { stores: "SOUQAK_PUBLIC_STORES", sales: "SOUQAK_PUBLIC_SALES", customers: "SOUQAK_CUSTOMER_LISTS",
  investors: "SOUQAK_INVESTOR_FIGURES", returnPhotos: "SOUQAK_RETURN_PHOTOS", supplierPictures: "SOUQAK_SUPPLIER_PICTURES" } as const;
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

test("only the exact value 1 opens a switch, and one never opens another", t => {
  for (const name of Object.keys(names) as Switch[]) {
    for (const value of offValues) assert.equal(isOpen(name, { [names[name]]: value }), false, `${name} ${value}`);
    for (const other of Object.keys(names) as Switch[])
      assert.equal(isOpen(other, { [names[name]]: "1" }), other === name);
    set(t, name, undefined);
    assert.deepEqual(closed(name), { ok: false, code: `${name}_closed` });
  }
});

test("followers and reviews are closed, for a page that calls the function too", async t => {
  const { query, asked } = database();
  for (const value of offValues) {
    set(t, "stores", value);
    for (const answer of [storeFollowers(query, "shop-a"), listReviews(query, "cup", {}),
      writeReview(person(query), "cup", { stars: 5 }), changeReview(person(query), "r-1", { action: "vote", helpful: true })])
      assert.deepEqual(await answer, { ok: false, code: "stores_closed" }, String(value));
    const reviews = createProductReviews(async () => person(query), query, origin);
    for (const answer of [sendFollowers(query, "shop-a"),
      reviews(request(), "cup"),
      reviews(request("POST", { stars: 5 }), "cup"),
      createShopperReview(async () => person(query), origin)(request("POST", { action: "vote" }), "r-1")])
      assert.deepEqual(await said(answer), [503, "stores_closed"], String(value));
  }
  assert.deepEqual(asked, [], "the database was never asked");
});

test("pictures of reviews are not public, pictures of products are", async t => {
  const id = "f-00000000-0000-4000-8000-000000000002";
  const file = (purpose: string, permissions: string[], signedIn: "nobody" | "shopper") => {
    const { query } = database({ public: true, file: { id, purpose, name: "a.png", mediaType: "image/png" }, permissions,
      storageKey: "k", sha256: "s" });
    const services = { store: { get: async () => ({ bytes: 1, stream: new Blob(["x"]).stream() }) } };
    const parts = { guest: query, origin, who: { person: async () => signedIn === "nobody" ? null : person(query),
      member: async () => null, staff: async () => null } };
    return createFiles(parts as unknown as App, services as unknown as Parameters<typeof createFiles>[1])
      .file(request(), id);
  };
  const review = ["review-picture", ["shopper.review.write"]] as const;
  const status = async (of: readonly [string, readonly string[]], who: Parameters<typeof file>[2]) =>
    (await file(of[0], [...of[1]], who)).status;

  set(t, "stores", undefined);
  assert.equal(await status(["product-picture", ["vendor.catalog.read"]], "nobody"), 200);
  assert.equal(await status(["content-picture", []], "nobody"), 200, "Souqak's own");
  assert.equal(await status(review, "nobody"), 401);
  assert.equal(await status(review, "shopper"), 404);
  set(t, "stores", "1");
  assert.equal(await status(review, "nobody"), 200);
});

test("pictures of another supplier open for a store only with their switch", async t => {
  const id = "f-00000000-0000-4000-8000-000000000005";
  const names = ["vendor.quote.request", "vendor.catalog.read"];
  const files = (purpose: string, owner: string | null, open = false) => {
    const { query } = database({ public: open, store: owner, storageKey: "k", sha256: "s", permissions: names,
      file: { id, purpose, name: "a.png", mediaType: "image/png" }, files: [{ id }], history: [],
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
  const theirs = files("product-picture", "maker");
  const mine = files("product-picture", "shop-a");
  for (const value of offValues) {
    set(t, "supplierPictures", value);
    assert.deepEqual([await theirs.one(), await theirs.all()], [404, 404], String(value));
    assert.deepEqual([await mine.one(), await mine.all()], [200, 200], "the own products");
    assert.equal(await files("product-picture", "maker", true).one(), 200, "what everybody sees in the shop");
  }
  set(t, "returnPhotos", "1");
  assert.equal(await theirs.one(), 404, "one never opens the other");
  set(t, "supplierPictures", "1");
  assert.deepEqual([await theirs.one(), await theirs.all()], [200, 200]);
});
