import assert from "node:assert/strict";
import { test } from "node:test";
import {
  changeCoupon, checkCoupon, createCoupon, createShopperCoupon, createVendorCoupons, createVendorCouponUses,
  listCoupons, listCouponUses, readCoupon, validateCoupon,
} from "../lib/server/coupons.ts";
import type { Member, Person } from "../lib/server/request.ts";
import { GET, POST } from "../app/api/vendor/coupons/[store]/route.ts";
import { GET as readOne, POST as changeOne } from "../app/api/vendor/coupons/[store]/[coupon]/route.ts";
import { GET as readUses } from "../app/api/vendor/coupons/[store]/uses/route.ts";
import { POST as check } from "../app/api/shopper/coupon/route.ts";

const origin = "http://127.0.0.1:3000";
const key = "00000000-0000-4000-8000-000000000001";
const input = {
  name: " Spring ", code: "save20", kind: "percent", value: 20, currency: "SAR",
  startsOn: "2027-03-01", endsOn: "2027-03-31",
};
const all = ["vendor.coupon.read", "vendor.coupon.write", "vendor.coupon.publish"];

function member(answer: unknown = { outcome: "ok" }, permissions = all) {
  const calls: unknown[][] = [];
  const query: Person["query"] = async (_sql, values = []) => {
    calls.push(values);
    if (answer instanceof Error) throw answer;
    return { rows: [{ answer }], rowCount: 1 };
  };
  const value: Member = {
    accountId: "user-a", merchantId: "shop-a", query, transaction: work => work(query),
    memberships: [{ userId: "user-a", merchantId: "shop-a", active: true, permissions }],
  };
  return { value, calls };
}

function request(body?: unknown, extra: Record<string, string> = {}, { method = "POST", path = "/api/vendor/coupons/shop-a" } = {}) {
  return new Request(origin + path, {
    method,
    headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json", ...extra },
    ...(method === "POST" && { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}

test("a coupon is cleaned, and an empty limit means no limit", () => {
  assert.deepEqual(validateCoupon(input), { values: { ...input, name: "Spring" } });
  assert.deepEqual(validateCoupon({ ...input, minimumMinor: null, useLimit: "", personLimit: undefined, products: null }),
    { values: { ...input, name: "Spring" } });
  const full = { ...input, name: "Spring", kind: "amount", value: 5000, minimumMinor: 1, useLimit: 5, personLimit: 1 };
  assert.deepEqual(validateCoupon({ ...full, products: ["p-2", "p-1", "p-2"] }),
    { values: { ...full, products: ["p-1", "p-2"] } });
});

test("each wrong field has its own answer", () => {
  const none = { name: "required", code: "required", kind: "required", value: "required", currency: "required",
    startsOn: "required", endsOn: "required" };
  for (const empty of [undefined, null, {}, [], "x", 5]) assert.deepEqual(validateCoupon(empty), { fields: none });
  assert.deepEqual(validateCoupon({
    name: "x".repeat(101), code: "a\nb", kind: "gift", value: 1.5, currency: "USD", startsOn: "2027-02-30",
    endsOn: "31.03.2027", minimumMinor: 0, useLimit: 2 ** 31, personLimit: "3", products: [], state: "active",
  }), { fields: {
    state: "not_supported", name: "too_long", code: "invalid", kind: "invalid", value: "invalid", currency: "invalid",
    startsOn: "invalid", endsOn: "invalid", minimumMinor: "invalid", useLimit: "invalid", personLimit: "invalid",
    products: "required",
  } });
  for (const value of [0, -1, 101, 2 ** 53, Number.NaN, "20", true])
    assert.deepEqual(validateCoupon({ ...input, value }), { fields: { value: "invalid" } }, String(value));
  assert.deepEqual(validateCoupon({ ...input, endsOn: "2027-02-28" }), { fields: { endsOn: "before_start" } });
  assert.deepEqual(validateCoupon({ ...input, products: ["P 1"] }), { fields: { products: "invalid" } });
  const sneaky = validateCoupon(JSON.parse(`{"__proto__":1}`)) as { fields: object };
  assert.ok(Object.hasOwn(sneaky.fields, "__proto__"));
});

test("wrong input and a missing permission never reach the database", async () => {
  const { value, calls } = member();
  const refused = async (answer: Promise<{ ok: boolean; code?: string }>, code: string) =>
    assert.equal((await answer).code, code);
  await refused(createCoupon(value, { coupon: input }), "invalid");
  await refused(createCoupon(value, { key: "1", coupon: input }), "invalid");
  await refused(createCoupon(value, { key }), "invalid");
  await refused(changeCoupon(value, "c-1", { action: "destroy", revision: "1" }), "invalid");
  await refused(changeCoupon(value, "c-1", { action: "constructor", revision: "1" }), "invalid");
  await refused(changeCoupon(value, "c-1", { action: "stop" }), "invalid");
  await refused(changeCoupon(value, "c-1", { action: "stop", revision: "0" }), "invalid");
  await refused(changeCoupon(value, "c-1", { action: "stop", revision: "1", coupon: input }), "invalid");
  await refused(changeCoupon(value, "c-1", { action: "edit", revision: "1" }), "invalid");
  await refused(changeCoupon(value, "C 1", { action: "stop", revision: "1" }), "missing");
  await refused(readCoupon(value, "C 1"), "missing");
  for (const wrong of [{ page: "0" }, { page: "1.5" }, { size: "101" }, { status: "gone" }, { sort: "name" }])
    await refused(listCoupons(value, wrong), "invalid");
  await refused(listCouponUses(value, { coupon: "x" }), "invalid");
  await refused(checkCoupon(value, { code: " " }), "invalid");
  for (const lines of ["cup", [], [{}], [{ slug: "cup", optionId: "x" }], [{ slug: "cup", price: 1 }]])
    await refused(checkCoupon(value, { code: "SAVE20", lines }), "invalid");
  await refused(checkCoupon({ ...value, accountId: "" }, { code: "SAVE20" }), "denied");

  const without = (name: string) => ({ ...value, memberships: member(null, all.filter(p => p !== name)).value.memberships });
  await refused(createCoupon(without("vendor.coupon.write"), { key, coupon: input }), "denied");
  await refused(changeCoupon(without("vendor.coupon.write"), "c-1", { action: "edit", revision: "1", coupon: input }), "denied");
  for (const action of ["start", "stop"])
    await refused(changeCoupon(without("vendor.coupon.publish"), "c-1", { action, revision: "1" }), "denied");
  for (const read of [listCoupons, listCouponUses]) await refused(read(without("vendor.coupon.read"), {}), "denied");
  await refused(readCoupon(without("vendor.coupon.read"), "c-1"), "denied");
  await refused(listCoupons({ ...value, memberships: [] }, {}), "denied");
  assert.equal(calls.length, 0);
});

test("the handler refuses the wrong address, person, store and body", async () => {
  const { value } = member({ outcome: "ok", coupon: { id: "c-1" } });
  const asked: string[] = [];
  const handle = createVendorCoupons(async (_headers, store) => { asked.push(store); return value; }, origin);
  assert.equal((await handle(request({}, { origin: "http://evil.invalid" }), "shop-a")).status, 403);
  assert.equal((await handle(request({}, { host: "evil.invalid" }), "shop-a")).status, 403);
  assert.equal((await handle(request(undefined, {}, { method: "DELETE" }), "shop-a")).headers.get("allow"), "GET, POST");
  assert.equal((await handle(request({}), "Shop A")).status, 404);
  assert.deepEqual(asked, []);
  assert.equal((await createVendorCoupons(async () => null, origin)(request({}), "shop-a")).status, 401);
  assert.equal((await handle(request({}, { "content-type": "text/plain" }), "shop-a")).status, 415);
  for (const body of ["{", "[]", "null"])
    assert.equal((await handle(request(body), "shop-a")).status, 400, body.slice(0, 5));
  assert.equal((await handle(request(JSON.stringify({ coupon: "x".repeat(70000) })), "shop-a")).status, 413);
  assert.equal((await handle(request({}, {}, { path: "/api/vendor/coupons/shop-a?store=shop-b" }), "shop-a")).status, 400);
  const extra = await handle(request({ key, coupon: input, merchantId: "shop-b" }), "shop-a");
  assert.equal(extra.status, 400);
  assert.deepEqual(await extra.json(), { error: "invalid", fields: { merchantId: "not_supported" } });

  const created = await handle(request({ key, coupon: input }), "shop-a");
  assert.deepEqual([created.status, created.headers.get("cache-control"), await created.json()],
    [201, "no-store", { result: { coupon: { id: "c-1" } } }]);
  assert.equal((await handle(request({ action: "stop", revision: "1" }), "shop-a", "c-1")).status, 200);
  assert.deepEqual(new Set(asked), new Set(["shop-a"]));
  assert.equal((await createVendorCouponUses(async () => value, origin)(request({}), "shop-a")).status, 405);
});

test("a session that ends while the body arrives saves nothing", async () => {
  const { value, calls } = member();
  let times = 0;
  const handle = createVendorCoupons(async () => times++ ? null : value, origin);
  assert.equal((await handle(request({ key, coupon: input }), "shop-a")).status, 401);
  assert.deepEqual([times, calls.length], [2, 0]);
});

test("each refusal has a clear status, and no database detail leaves", async t => {
  const logged = t.mock.method(console, "error", () => {});
  const answers: [unknown, number, object][] = [
    [{ outcome: "stale", revision: "3" }, 409, { error: "stale", revision: "3" }],
    [{ outcome: "missing" }, 404, { error: "missing" }],
    [{ outcome: "invalid", fields: { code: "taken" } }, 400, { error: "invalid", fields: { code: "taken" } }],
    [{ outcome: "something new" }, 503, { error: "unavailable" }],
    [null, 503, { error: "unavailable" }],
    [Object.assign(Error("secret table name"), { code: "42P01" }), 503, { error: "unavailable" }],
    [Object.assign(Error("lost"), { code: "COMMIT_UNKNOWN" }), 503, { error: "unconfirmed" }],
  ];
  for (const [answer, status, body] of answers) {
    const handle = createVendorCoupons(async () => member(answer).value, origin);
    const response = await handle(request({ action: "edit", revision: "1", coupon: input }), "shop-a", "c-1");
    assert.deepEqual([response.status, await response.json()], [status, body]);
  }
  assert.ok(!JSON.stringify(logged.mock.calls.map(call => call.arguments)).includes("secret"));
  const broken = createVendorCoupons(async () => { throw Error("no session store"); }, origin);
  assert.equal((await broken(request({}), "shop-a")).status, 503);
});

test("a shopper's code is checked with POST, so it stays out of addresses and logs", async () => {
  const { value, calls } = member({ outcome: "below_minimum", minimumMinor: 5000, basketMinor: 4200 });
  const handle = createShopperCoupon(async () => value, origin);
  const path = "/api/shopper/coupon";
  const refused = await handle(request({ code: " save20 ", lines: [{ slug: "mug" }, { slug: "cup", optionId: null }] }, {}, { path }));
  assert.deepEqual([refused.status, await refused.json()], [409, { error: "below_minimum", minimumMinor: 5000, basketMinor: 4200 }]);
  assert.deepEqual(calls, [["save20",
    JSON.stringify({ lines: [{ slug: "mug", optionId: null }, { slug: "cup", optionId: null }] })]]);
  assert.equal((await handle(request(undefined, {}, { method: "GET", path: path + "?code=SAVE20" }))).status, 405);
  const priced = await handle(request({ code: "SAVE20", priceMinor: 1 }, {}, { path }));
  assert.deepEqual(await priced.json(), { error: "invalid", fields: { priceMinor: "not_supported" } });
});

test("the routes stay closed until the app has a database", async () => {
  const params = Promise.resolve({ store: "shop-a", coupon: "c-1" });
  const get = request(undefined, {}, { method: "GET" });
  for (const answer of [GET(get, { params }), POST(request({ key, coupon: input }), { params }), readOne(get, { params }),
    changeOne(request({ action: "stop", revision: "1" }), { params }), readUses(get, { params }), check(request({ code: "SAVE20" }))])
    assert.equal((await answer).status, 404);
});
