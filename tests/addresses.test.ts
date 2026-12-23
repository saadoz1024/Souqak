import assert from "node:assert/strict";
import { test } from "node:test";
import { GET, POST } from "../app/api/account/addresses/route.ts";
import { addAddress, changeAddress, copyDelivery, createAddressBook, validateAddress } from "../lib/server/addresses.ts";
import { saudiMobile, saudiPostalCode, type Shopper } from "../lib/server/own-records.ts";

const origin = "http://127.0.0.1:3000";
const key = "11111111-1111-4111-8111-111111111111";
const input = {
  country: "SA", firstName: " Shopper ", lastName: "Souqak", region: "riyadh", city: "Riyadh",
  buildingType: "villa", postalCode: "00000", phone: "0500000000", fullAddress: "Sample street\r\nSecond line",
};
const fields = {
  ...input, firstName: "Shopper", district: null, building: null, phone: "+966500000000",
  fullAddress: "Sample street\nSecond line",
};

function shopper(answer: unknown) {
  const calls: unknown[][] = [];
  const value: Shopper = {
    accountId: "person-a",
    query: async (_sql, values = []) => { calls.push(values); return { rows: [{ answer }], rowCount: 1 }; },
  };
  return { value, calls };
}

function request(body?: unknown, extra: Record<string, string> = {}, method = "POST", path = "") {
  return new Request(`${origin}/api/account/addresses${path}`, {
    method,
    headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json", ...extra },
    ...(method === "POST" && { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}

test("each wrong field of the form has its own answer", () => {
  assert.deepEqual(validateAddress(input), { fields, isDefault: undefined });
  assert.deepEqual(validateAddress({ ...input, firstName: "Two\nlines", isDefault: true }),
    { fields: { ...fields, firstName: "Two lines" }, isDefault: true });
  assert.deepEqual(validateAddress({}), { errors: {
    country: "required", firstName: "required", lastName: "required", region: "required", city: "required",
    buildingType: "required", postalCode: "required", phone: "required", fullAddress: "required",
  } });
  assert.deepEqual(validateAddress({
    country: "ID", firstName: " ", lastName: 4, region: "east-java", city: "x".repeat(101), district: "a\u0000b",
    building: "9".repeat(41), buildingType: "castle", postalCode: "1234", phone: "+62 812 0000 0000",
    fullAddress: "x".repeat(501), isDefault: "yes", state: "x", id: key,
  }), { errors: {
    state: "not_supported", id: "not_supported", country: "invalid", firstName: "required", lastName: "invalid",
    region: "invalid", city: "too_long", district: "invalid", building: "too_long", buildingType: "invalid",
    postalCode: "invalid", phone: "invalid", fullAddress: "too_long", isDefault: "invalid",
  } });
  for (const wrong of [null, undefined, [], "address", 1])
    assert.deepEqual(validateAddress(wrong), { errors: { address: "invalid" } });
  const sneaky = validateAddress(JSON.parse(`{"__proto__":1}`)) as { errors: object };
  assert.ok(Object.hasOwn(sneaky.errors, "__proto__"));
});

test("words that nobody can see are no name, and direction overrides are removed", () => {
  for (const unseen of ["\u200f", "\u200b\u200b", " \u200e \u2066 ", "\u202e"])
    assert.deepEqual(validateAddress({ ...input, firstName: unseen, city: unseen }),
      { errors: { firstName: "required", city: "required" } }, JSON.stringify(unseen));
  assert.deepEqual(validateAddress({ ...input, firstName: "\u202eShop\u2067per\u2069", city: "\u0645\u06cc\u200c\u062e" }),
    { fields: { ...fields, firstName: "Shopper", city: "\u0645\u06cc\u200c\u062e" }, isDefault: undefined });
});

test("phone numbers and postal codes are read as people write them", () => {
  for (const written of ["0500000000", "500000000", "+966500000000", "966 50 000 0000", "00966-50-000-0000",
    "+966 (0) 500000000", "٠٥٠٠٠٠٠٠٠٠", "۰۵۰۰۰۰۰۰۰۰", "\u202a+966 50 000 0000\u202c"])
    assert.equal(saudiMobile(written), "+966500000000", written);
  for (const wrong of ["", "050000000", "05000000000", "0110000000", "+62500000000", "05x0000000", "5", 500000000, null,
    "0500000000" + " ".repeat(40)])
    assert.equal(saudiMobile(wrong), null, String(wrong));
  assert.equal(saudiPostalCode("١٢٣٤٥"), "12345");
  for (const wrong of ["1234", "123456", "12a45", 12345, undefined]) assert.equal(saudiPostalCode(wrong), null);
});

test("key, action, version and choice are checked before the database", async () => {
  const { value, calls } = shopper({ outcome: "ok" });
  const errors = async (answer: Promise<unknown>) => (await answer as { errors: unknown }).errors;
  assert.deepEqual(await errors(addAddress(value, undefined, input)), { key: "required" });
  assert.deepEqual(await errors(addAddress(value, "1", input)), { key: "invalid" });
  assert.deepEqual(await errors(changeAddress(value, key, undefined, "1")), { action: "required" });
  assert.deepEqual(await errors(changeAddress(value, key, "constructor", "1")), { action: "invalid" });
  assert.deepEqual(await errors(changeAddress(value, key, "delete", "0")), { revision: "invalid" });
  assert.deepEqual(await errors(changeAddress(value, key, "delete", undefined)), { revision: "required" });
  assert.deepEqual(await errors(changeAddress(value, key, "delete", "1", input)), { address: "not_supported" });
  assert.deepEqual(await changeAddress(value, "x", "delete", "1"), { ok: false, code: "missing" });

  const chosen = { id: key, revision: "1" };
  assert.deepEqual(await errors(copyDelivery(value, null)), { delivery: "invalid" });
  assert.deepEqual(await errors(copyDelivery(value, {})), { method: "required" });
  assert.deepEqual(await errors(copyDelivery(value, { method: "shipping" })),
    { speed: "required", address: "required", billing: "required" });
  assert.deepEqual(await errors(copyDelivery(value, { method: "shipping", speed: "rocket", address: { id: key }, billing: chosen })),
    { speed: "invalid", address: "invalid" });
  assert.deepEqual(await errors(copyDelivery(value, { method: "pickup", billing: chosen, address: chosen })),
    { address: "not_supported" });
  assert.equal(calls.length, 0);
  await copyDelivery(value, { method: "pickup", billing: chosen });
  assert.deepEqual(calls, [["pickup", null, null, key, "1"]]);
});

test("the handler refuses the wrong origin, person and body", async () => {
  const { value, calls } = shopper({ outcome: "ok", addresses: [] });
  const handle = createAddressBook(() => value, origin);
  const status = async (answer: Promise<Response>) => (await answer).status;
  assert.equal(await status(handle(request({}, { origin: "http://evil.invalid" }))), 403);
  assert.equal(await status(handle(request({}, { host: "evil.invalid" }))), 403);
  assert.equal(await status(handle(request(undefined, { origin: "http://evil.invalid" }, "GET"))), 403);
  assert.equal(await status(handle(request(undefined, {}, "DELETE"))), 405);
  const nobody = await createAddressBook(() => null, origin)(request({}));
  assert.deepEqual([nobody.status, await nobody.json()], [401, { error: "signed_out" }]);
  assert.equal(await status(handle(request({}, { "content-type": "text/plain" }))), 415);
  assert.deepEqual(await (await handle(request("{"))).json(), { error: "not_json" });
  assert.equal(await status(handle(request("[]"))), 400);
  assert.equal(await status(handle(request(JSON.stringify({ address: "x".repeat(70000) })))), 413);
  const extra = await handle(request({ key, address: input, accountId: "person-b" }));
  assert.deepEqual([extra.status, await extra.json()], [400, { error: "invalid", fields: { accountId: "not_supported" } }]);

  // Signed out, or somebody else, while the body was still arriving.
  for (const later of [null, { ...value, accountId: "person-b" }]) {
    const answers = [value, later];
    assert.equal(await status(createAddressBook(() => answers.shift()!, origin)(request({ key, address: input }))), 401);
  }
  assert.equal(calls.length, 0);

  const added = await handle(request({ key, address: input }));
  assert.deepEqual([added.status, added.headers.get("cache-control"), await added.json()], [200, "no-store", { result: { addresses: [] } }]);
  assert.deepEqual(calls, [[key, JSON.stringify({ firstName: "Shopper", lastName: "Souqak", city: "Riyadh", district: null,
    building: null, fullAddress: fields.fullAddress, country: "SA", region: "riyadh", buildingType: "villa",
    postalCode: "00000", phone: "+966500000000" }), false]]);
  assert.equal(await status(handle(request({ action: "delete", revision: "1" }), key)), 200);
  assert.equal(await status(handle(request(undefined, {}, "GET"))), 200);
  assert.equal(await status(handle(request(undefined, {}, "GET", "?person=b"))), 400);
});

test("conflicts and failures give a clear status and no database detail", async t => {
  const answer = async (outcome: object) => {
    const handle = createAddressBook(() => shopper(outcome).value, origin);
    const response = await handle(request({ action: "delete", revision: "1" }), key);
    return [response.status, await response.json()];
  };
  assert.deepEqual(await answer({ outcome: "stale", revision: "3" }), [409, { error: "stale", revision: "3" }]);
  assert.deepEqual(await answer({ outcome: "missing" }), [404, { error: "missing" }]);
  assert.deepEqual(await answer({ outcome: "denied" }), [403, { error: "denied" }]);
  assert.deepEqual(await answer({ outcome: "full" }), [409, { error: "full" }]);
  assert.deepEqual(await answer({ outcome: "constructor" }), [503, { error: "unavailable" }]);
  assert.deepEqual(await answer({ outcome: "invalid", field: "isDefault", error: "choose_another" }),
    [400, { error: "invalid", fields: { isDefault: "choose_another" } }]);

  const log = t.mock.method(console, "error", () => {});
  const failing = async (error: Error) => {
    const handle = createAddressBook(() => ({ accountId: "person-a", query: async () => { throw error; } }), origin);
    const response = await handle(request({ key, address: input }));
    return [response.status, await response.json()];
  };
  assert.deepEqual(await failing(Object.assign(Error("Shopper Souqak, Sample street"), { code: "23514" })),
    [503, { error: "unavailable" }]);
  assert.deepEqual(log.mock.calls.map(call => call.arguments), [["Own records: database error", "23514"]]);
  assert.deepEqual(await failing(Object.assign(Error("lost"), { code: "COMMIT_UNKNOWN" })), [503, { error: "unconfirmed" }]);
});

test("the routes stay closed without a database", async () => {
  assert.equal((await GET(request(undefined, {}, "GET"))).status, 404);
  assert.equal((await POST(request({ key, address: input }))).status, 404);
});
