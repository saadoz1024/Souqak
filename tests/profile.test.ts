import assert from "node:assert/strict";
import { test } from "node:test";
import { POST as phonePost } from "../app/api/account/profile/phone/route.ts";
import { GET, POST } from "../app/api/account/profile/route.ts";
import type { Shopper } from "../lib/server/own-records.ts";
import {
  confirmPhone, countries, createPhoneCodes, createProfile, editProfile, rememberEmail, requestPhoneCode, validateProfile,
  type SendSms,
} from "../lib/server/profile.ts";

const origin = "http://127.0.0.1:3000";
const key = "11111111-1111-4111-8111-111111111111";
const phone = "+966500000000";

/** A person whose database gives these answers, one after the other, and then the last one again. */
function shopper(...answers: unknown[]) {
  const calls: { sql: string; values: unknown[] }[] = [];
  const value: Shopper = {
    accountId: "person-a",
    query: async (sql, values = []) => {
      calls.push({ sql, values });
      const answer = answers.length > 1 ? answers.shift() : answers[0];
      if (answer instanceof Error) throw answer;
      return { rows: [{ answer }], rowCount: 1 };
    },
  };
  return { value, calls };
}

function request(body?: unknown, method = "POST", path = "") {
  return new Request(`${origin}/api/account/profile${path}`, {
    method, headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json" },
    ...(method === "POST" && { body: JSON.stringify(body) }),
  });
}

test("each field of the form has its own check, and only given fields are saved", () => {
  assert.deepEqual(validateProfile({}), { fields: {} });
  assert.deepEqual(validateProfile({ fullName: "  Sample \n Shopper ", country: "SA", language: "ar", birthDate: "2000-02-29",
    phone: "٠٥٠ ٠٠٠ ٠٠٠٠" }),
  { fields: { fullName: "Sample Shopper", country: "SA", language: "ar", birthDate: "2000-02-29", phone } });
  for (const empty of [null, ""])
    assert.deepEqual(validateProfile({ birthDate: empty, phone: empty }), { fields: { birthDate: null, phone: null } });
  assert.deepEqual(validateProfile({ fullName: " ", country: null, language: "" }),
    { errors: { fullName: "required", country: "required", language: "required" } });
  assert.deepEqual(validateProfile({ fullName: "x".repeat(201), country: "sa", language: "fr", birthDate: "31-12-2000",
    phone: "+62 812 0000 0000", email: "person@example.invalid", photo: "x", revision: "1" }),
  { errors: { fullName: "too_long", country: "invalid", language: "invalid", birthDate: "invalid", phone: "invalid",
    email: "not_supported", photo: "not_supported", revision: "not_supported" } });
  for (const wrong of ["ZZ", "EU", "SU", "AE AF", " SA", 5, ["SA"]])
    assert.deepEqual(validateProfile({ country: wrong }), { errors: { country: "invalid" } }, String(wrong));
  for (const wrong of [null, undefined, [], "profile"])
    assert.deepEqual(validateProfile(wrong), { errors: { profile: "invalid" } });
  assert.ok(Object.hasOwn((validateProfile(JSON.parse(`{"__proto__":1}`)) as { errors: object }).errors, "__proto__"));
});

test("a birth date is a real day until today in Riyadh", t => {
  // Half past nine in the evening in UTC is already the next day in Riyadh.
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 23, 21, 30) });
  for (const day of ["1900-01-01", "2000-02-29", "2026-12-24"])
    assert.deepEqual(validateProfile({ birthDate: day }), { fields: { birthDate: day } }, day);
  for (const day of ["1899-12-31", "2026-12-25", "2001-02-29", "2000-02-30", "2000-13-01", "2000-00-10", "2000-1-1",
    "2000-01-01T00:00:00Z", "٢٠٠٠-٠١-٠١", 20000101])
    assert.deepEqual(validateProfile({ birthDate: day }), { errors: { birthDate: "invalid" } }, String(day));
});

test("every country has a name in Arabic and in English", () => {
  assert.equal(new Set(countries).size, 249);
  for (const language of ["ar", "en"]) {
    const names = new Intl.DisplayNames(language, { type: "region", fallback: "none" });
    for (const country of countries) assert.ok(names.of(country), `${country} in ${language}`);
  }
});

test("version, key and code are checked before the database", async () => {
  const { value, calls } = shopper({ outcome: "ok" });
  const send = async () => assert.fail("nothing may be sent");
  const errors = async (answer: Promise<unknown>) => (await answer as { errors: unknown }).errors;
  assert.deepEqual(await errors(editProfile(value, undefined, {})), { revision: "required" });
  assert.deepEqual(await errors(editProfile(value, 1, {})), { revision: "invalid" });
  assert.deepEqual(await errors(editProfile(value, "1", { fullName: "" })), { fullName: "required" });
  assert.deepEqual(await errors(requestPhoneCode(value, send, "1", phone)), { key: "invalid" });
  assert.deepEqual(await errors(requestPhoneCode(value, send, key, "")), { phone: "required" });
  assert.deepEqual(await errors(requestPhoneCode(value, send, key, "0110000000")), { phone: "invalid" });
  assert.deepEqual(await errors(confirmPhone(value, undefined, "000000")), { key: "required" });
  assert.deepEqual(await errors(confirmPhone(value, key, "")), { code: "required" });
  for (const wrong of ["00000", "0000000", "00000x", 123456])
    assert.deepEqual(await errors(confirmPhone(value, key, wrong)), { code: "invalid" }, String(wrong));
  const nobody = { ...value, accountId: "" };
  for (const answer of [editProfile(nobody, "1", {}), requestPhoneCode(nobody, send, key, phone), confirmPhone(nobody, key, "000000")])
    assert.deepEqual(await answer, { ok: false, code: "denied" });
  await rememberEmail(nobody, "person@example.invalid");
  assert.equal(calls.length, 0);
  // A code typed with Arabic digits is the same code.
  await confirmPhone(value, key, " ١٢٣ ٤٥٦ ");
  await confirmPhone(value, key, "123456");
  assert.deepEqual(calls[0], calls[1]);
});

test("a code goes only to the phone, and never into an answer or a log", async t => {
  const log = t.mock.method(console, "error", () => {});
  const sent: string[][] = [];
  const send: SendSms = async (...message) => { sent.push(message); };
  const good = shopper({ outcome: "ok", send: true });
  assert.deepEqual(await requestPhoneCode(good.value, send, key, "0500000000"), { ok: true, value: { phone } });
  assert.equal(sent.length, 1);
  assert.deepEqual(good.calls[1], { sql: "SELECT souqak.mark_phone_code_sent($1::uuid)", values: [key] });
  const [to, code] = sent[0]!;
  assert.equal(to, phone);
  assert.match(code!, /^\d{6}$/);
  // The database gets a digest that belongs to this person and this request.
  assert.ok(!JSON.stringify(good.calls).includes(code!));
  const confirming = shopper({ outcome: "ok", profile: {} });
  await confirmPhone(confirming.value, key, code);
  assert.equal(confirming.calls[0]!.values[1], good.calls[0]!.values[2]);
  for (const [who, other] of [["person-b", key], ["person-a", key.replace("1", "2")]] as const) {
    const else_ = shopper({ outcome: "ok", profile: {} });
    await confirmPhone({ ...else_.value, accountId: who }, other, code);
    assert.notEqual(else_.calls[0]!.values[1], good.calls[0]!.values[2]);
  }

  // The second click sends nothing.
  assert.deepEqual(await requestPhoneCode(shopper({ outcome: "ok", send: false }).value, send, key, phone), { ok: true, value: { phone } });
  assert.equal(sent.length, 1);

  // The company fails: the request is taken back, and the log quotes nobody.
  const failing = shopper({ outcome: "ok", send: true }, null);
  const down: SendSms = async (number, secret) => { throw Object.assign(Error(`${number} ${secret}`), { code: "ETIMEDOUT" }); };
  assert.deepEqual(await requestPhoneCode(failing.value, down, key, phone), { ok: false, code: "unavailable" });
  assert.deepEqual(failing.calls[1], { sql: "SELECT souqak.forget_phone_code($1::uuid)", values: [key] });
  assert.deepEqual(log.mock.calls.map(call => call.arguments), [["Profile: a code message was not sent", "ETIMEDOUT"]]);

  // Saved or not, nobody knows: no message left, so the request is taken back too.
  const lost = shopper(Object.assign(Error("lost"), { code: "COMMIT_UNKNOWN" }), null);
  assert.deepEqual(await requestPhoneCode(lost.value, send, key, phone), { ok: false, code: "unavailable" });
  assert.equal(lost.calls.length, 2);
  // When taking it back fails too, the answer stays the same.
  const dark = shopper({ outcome: "ok", send: true }, Error("the database is gone"));
  assert.deepEqual(await requestPhoneCode(dark.value, down, key, phone), { ok: false, code: "unavailable" });

  // No company is connected: nothing is asked and nothing is counted.
  const closed = shopper({ outcome: "ok", send: true });
  assert.deepEqual(await requestPhoneCode(closed.value, null, key, phone), { ok: false, code: "unavailable" });
  assert.equal(closed.calls.length, 0);
  assert.equal(sent.length, 1);
});

test("the handlers answer in the one form of every route", async () => {
  const answer = async (response: Promise<Response>) => {
    const { status, headers, ...rest } = await response.then(async r => ({ status: r.status, headers: r.headers, body: await r.json() }));
    return [status, rest.body, headers.get("retry-after")].slice(0, headers.has("retry-after") ? 3 : 2);
  };
  const profile = { revision: "2", fullName: "Sample Shopper" };
  const { value, calls } = shopper({ outcome: "ok", profile });
  const handle = createProfile(() => value, origin);
  assert.deepEqual(await answer(handle(request(undefined, "GET"))), [200, { result: { profile, purchases: null } }]);
  assert.deepEqual(await answer(handle(request(undefined, "GET", "?person=b"))), [400, { error: "invalid", fields: { search: "not_supported" } }]);
  assert.deepEqual(await answer(handle(request({ revision: "1", profile: { fullName: "Sample Shopper" } }))), [200, { result: { profile } }]);
  assert.deepEqual(await answer(handle(request({ revision: "1", profile: {}, accountId: "person-b" }))),
    [400, { error: "invalid", fields: { accountId: "not_supported" } }]);
  assert.deepEqual(calls.map(call => call.values), [[], ["1", JSON.stringify({ fullName: "Sample Shopper" })]]);
  const purchases = { orders: 2, products: 5, paidMinor: 12345, currency: "SAR" } as const;
  assert.deepEqual(await answer(createProfile(() => value, origin, async person => person === value ? purchases : null)(request(undefined, "GET"))),
    [200, { result: { profile, purchases } }]);
  assert.deepEqual(await answer(createProfile(() => shopper({ outcome: "denied" }).value, origin,
    async () => assert.fail("a refused person has no orders to count"))(request(undefined, "GET"))), [403, { error: "denied" }]);

  const phones = (outcome: object) => createPhoneCodes(() => shopper(outcome).value, origin, async () => {});
  const ask = { key, phone };
  assert.deepEqual(await answer(phones({ outcome: "ok", send: true })(request(ask))), [200, { result: { phone } }]);
  assert.deepEqual(await answer(phones({ outcome: "ok", profile })(request({ key, code: "000000" }))), [200, { result: { profile } }]);
  assert.deepEqual(await answer(phones({ outcome: "too_many", retryAfterMs: 1500 })(request(ask))),
    [429, { error: "too_many", retryAfterMs: 1500 }, "2"]);
  assert.deepEqual(await answer(phones({ outcome: "used" })(request(ask))), [409, { error: "used" }]);
  assert.deepEqual(await answer(phones({ outcome: "invalid", field: "code", error: "expired" })(request({ key, code: "000000" }))),
    [400, { error: "invalid", fields: { code: "expired" } }]);
  assert.deepEqual(await answer(phones({})(request({ key, phone, code: "000000" }))), [400, { error: "invalid", fields: { phone: "not_supported" } }]);
  assert.deepEqual(await answer(phones({})(request({ key }))), [400, { error: "invalid", fields: { phone: "required" } }]);
  assert.equal((await phones({})(request(undefined, "GET"))).status, 405);
});

test("the routes stay closed without a database", async () => {
  assert.equal((await GET(request(undefined, "GET"))).status, 404);
  assert.equal((await POST(request({ revision: "1", profile: {} }))).status, 404);
  assert.equal((await phonePost(request({ key, phone }, "POST", "/phone"))).status, 404);
});
