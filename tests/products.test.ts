import assert from "node:assert/strict";
import { test } from "node:test";
import {
  changeProduct, createVendorProducts, listProducts, validateList, validateProduct, type Actor,
} from "../lib/server/products.ts";
import { GET, POST } from "../app/api/vendor/products/[store]/route.ts";

const origin = "http://127.0.0.1:3000";
const key = "00000000-0000-4000-8000-00000000000a";
const input = {
  nameAr: "كوب", nameEn: " Cup ", descriptionAr: "وصف", descriptionEn: "A cup",
  priceMinor: 100, currency: "SAR",
};

function actor(answer: unknown, permissions = ["vendor.catalog.read", "vendor.catalog.write"]) {
  const calls: unknown[][] = [];
  const value: Actor = {
    accountId: "user-a", merchantId: "shop-a",
    memberships: [{ userId: "user-a", merchantId: "shop-a", active: true, permissions }],
    query: async (_sql, values = []) => { calls.push(values); return { rows: [{ answer }], rowCount: 1 }; },
  };
  return { value, calls };
}

function request(body?: unknown, extra: Record<string, string> = {}, method = "POST") {
  return new Request(`${origin}/api/vendor/products/shop-a`, {
    method,
    headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json", ...extra },
    ...(method === "POST" && { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}

test("each wrong field has its own answer", () => {
  assert.deepEqual(validateProduct(input), {
    fields: { ...input, nameEn: "Cup", originalPriceMinor: 100 },
  });
  const wrong = validateProduct({
    nameEn: "x".repeat(201), descriptionAr: "line\r\nbreak", descriptionEn: 4, priceMinor: -1,
    currency: "USD", category: "cups", images: [],
  });
  assert.deepEqual(wrong, { errors: {
    category: "not_supported", images: "not_supported", nameEn: "too_long",
    descriptionAr: "line_break", descriptionEn: "invalid", priceMinor: "invalid", currency: "invalid",
  } });
  // One language is enough. With none, the Arabic box is named.
  assert.deepEqual(validateProduct({ ...input, nameEn: " ", descriptionAr: null }),
    { fields: { ...input, nameEn: "", descriptionAr: "", originalPriceMinor: 100 } });
  assert.deepEqual(validateProduct({ ...input, nameAr: "", nameEn: " ", descriptionAr: undefined, descriptionEn: undefined }),
    { errors: { nameAr: "required", descriptionAr: "required" } });
  assert.deepEqual(validateProduct({ ...input, nameEn: "a\tb\n" , nameAr: "a\n\0b" }),
    { errors: { nameEn: "invalid", nameAr: "invalid" } });
  assert.deepEqual([validateProduct(undefined), validateProduct([])],
    [{ errors: { product: "required" } }, { errors: { product: "invalid" } }]);
  assert.deepEqual(validateProduct({ ...input, originalPriceMinor: 99 }),
    { errors: { originalPriceMinor: "below_price" } });
  const sneaky = validateProduct(JSON.parse(`{"__proto__":1,"nameAr":"a"}`)) as { errors: object };
  assert.ok(Object.hasOwn(sneaky.errors, "__proto__"));
});

test("action, version and permission are checked before the database", async () => {
  const { value, calls } = actor({ outcome: "ok" });
  assert.equal((await changeProduct(value, "p1", "destroy", "1") as { code: string }).code, "invalid");
  assert.equal((await changeProduct(value, "p1", "constructor", "1") as { code: string }).code, "invalid");
  assert.equal((await changeProduct(value, "p1", "publish", "1") as { code: string }).code, "denied");
  assert.equal((await changeProduct(value, "p1", "edit", "0", input) as { code: string }).code, "invalid");
  assert.equal(calls.length, 0);
});

test("the list takes only what the screen can ask for", async () => {
  assert.deepEqual(validateList({ search: " Cup ", category: "home", status: "draft", stock: "out", page: "2", size: 50 }),
    { filter: { search: "Cup", category: "home", status: "draft", stock: "out", page: "2", size: "50" } });
  assert.deepEqual(validateList({ search: " ", status: "", page: undefined }), { filter: {} });
  assert.deepEqual(validateList({
    search: "x".repeat(201), category: "Home", status: "out", stock: "none", page: "0", size: "101", sort: "price",
  }), { errors: {
    search: "too_long", category: "invalid", status: "invalid", stock: "invalid", page: "invalid",
    size: "invalid", sort: "not_supported",
  } });
  assert.deepEqual(validateList({ search: "a\nb", status: ["draft", "draft"], page: 1.5, size: "1e1" }),
    { errors: { search: "invalid", status: "invalid", page: "invalid", size: "invalid" } });
  const { value, calls } = actor({ outcome: "ok" }, ["vendor.catalog.write"]);
  assert.equal((await listProducts(value) as { code: string }).code, "denied");
  assert.equal(calls.length, 0);
});

test("the list route passes the search on and refuses any other part of the address", async () => {
  const answer = { items: [], total: 0, counts: { all: 0 }, categories: [] };
  const { value, calls } = actor({ outcome: "ok", ...answer });
  const handle = createVendorProducts(() => value, origin);
  const get = (part: string, id?: string) => handle(new Request(`${origin}/api/vendor/products/shop-a${part}`,
    { headers: { host: "127.0.0.1:3000" } }), "shop-a", id);
  const listed = await get("?search=cup&status=&page=2");
  assert.equal(listed.status, 200);
  assert.deepEqual(await listed.json(), { result: { ...answer, page: 2, size: 10 } });
  assert.deepEqual(calls, [["cup", null, null, null, "2", "10"]]);
  const wrong = await get("?owner=shop-b&status=draft&status=archived");
  assert.equal(wrong.status, 400);
  assert.deepEqual(await wrong.json(), { error: "invalid", fields: { owner: "not_supported", status: "invalid" } });
  const one = await get("?search=cup", "p1");
  assert.deepEqual([one.status, await one.json()], [400, { error: "invalid", fields: { search: "not_supported" } }],
    "one product has nothing to search for");
  assert.equal(calls.length, 1);
});

test("the handler refuses the wrong origin, person, store and body", async () => {
  const { value } = actor({ outcome: "ok", product: { id: "p-1" } });
  const handle = createVendorProducts(() => value, origin);
  assert.equal((await handle(request({}, { origin: "http://evil.invalid" }), "shop-a")).status, 403);
  assert.equal((await handle(request({}, { host: "evil.invalid" }), "shop-a")).status, 403);
  assert.equal((await handle(request(undefined, {}, "PUT"), "shop-a")).status, 405);
  // Signed out comes before what is wrong with the body.
  const nobody = await createVendorProducts(() => null, origin)(request("{"), "shop-a");
  assert.deepEqual([nobody.status, await nobody.json()], [401, { error: "signed_out" }]);
  const asked: string[] = [];
  const outsider = createVendorProducts((_, store) => {
    asked.push(store);
    return { ...value, merchantId: store, memberships: [] };
  }, origin);
  const refused = await outsider(request({ product: input }), "shop-b");
  assert.deepEqual([refused.status, await refused.json()], [403, { error: "denied" }]);
  assert.equal((await outsider(request({ product: input }), "Shop B")).status, 404);
  assert.deepEqual(asked, ["shop-b"], "the store of the address is the one that is checked");
  assert.equal((await handle(request({}, { "content-type": "text/plain" }), "shop-a")).status, 415);
  assert.equal((await handle(request("{"), "shop-a")).status, 400);
  assert.equal((await handle(request(JSON.stringify({ product: "x".repeat(70000) })), "shop-a")).status, 413);
  const extra = await handle(request({ product: input, merchantId: "shop-b" }), "shop-a");
  assert.deepEqual(await extra.json(), { error: "invalid", fields: { merchantId: "not_supported" } });
  const empty = await handle(request({}), "shop-a");
  assert.deepEqual(await empty.json(), { error: "invalid", fields: { product: "required", key: "required" } });
  const noStep = await handle(request({ revision: "1" }), "shop-a", "p1");
  assert.deepEqual(await noStep.json(), { error: "invalid", fields: { action: "required" } });
  const noWords = await handle(request({ action: "edit", revision: "1" }), "shop-a", "p1");
  assert.deepEqual(await noWords.json(), { error: "invalid", fields: { product: "required" } });
  const badKey = await handle(request({ key: "p-1", product: input }), "shop-a");
  assert.deepEqual(await badKey.json(), { error: "invalid", fields: { key: "invalid" } });
  const created = await handle(request({ key, product: input }), "shop-a");
  assert.equal(created.status, 201);
  assert.equal(created.headers.get("cache-control"), "no-store");
});

test("conflicts and failures give a clear status and no database detail", async () => {
  const stale = createVendorProducts(() => actor({ outcome: "stale", revision: "3" }).value, origin);
  const conflict = await stale(request({ action: "edit", revision: "1", product: input }), "shop-a", "p1");
  assert.equal(conflict.status, 409);
  assert.deepEqual(await conflict.json(), { error: "stale", revision: "3" });
  const broken = createVendorProducts(() => ({
    ...actor({}).value, query: async () => { throw Error("secret table name"); },
  }), origin);
  const down = await broken(request({ key, product: input }), "shop-a");
  assert.equal(down.status, 503);
  assert.deepEqual(await down.json(), { error: "unavailable" });
  const lost = createVendorProducts(() => ({
    ...actor({}).value, query: async () => { throw Object.assign(Error(), { code: "COMMIT_UNKNOWN" }); },
  }), origin);
  const maybe = await lost(request({ key, product: input }), "shop-a");
  assert.deepEqual([maybe.status, await maybe.json()], [503, { error: "unconfirmed" }]);
});

test("the routes stay closed without a database", async () => {
  const response = await POST(request({ product: input }), { params: Promise.resolve({ store: "shop-a" }) });
  assert.equal(response.status, 404);
  const listed = await GET(request(undefined, {}, "GET"), { params: Promise.resolve({ store: "shop-a" }) });
  assert.equal(listed.status, 404);
});
