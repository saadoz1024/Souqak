import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { inspect } from "node:util";
import type { Query } from "../lib/server/db.ts";
import { isSigned, stepOf, takeNotice, testDeliveryCompany, trackingNotice, type DeliveryTestSettings,
  type TrackingState } from "../lib/server/delivery.ts";
import { integrations, readIntegrations, type Adapters, type Block } from "../lib/server/integrations.ts";
import { simulatedShippingCompany, type ShippingCompany } from "../lib/server/shipping.ts";
import { POST } from "../app/api/delivery/[provider]/notice/route.ts";

const secret = "an-invented-secret-for-tests-only-1234";
const company = testDeliveryCompany({ noticeSecret: secret }, "http://127.0.0.1:3000");
const notice = { reference: "SIM-000000000000", state: "collected", at: "2026-12-25T09:00:00.000Z", eventId: "e-1" };
const text = JSON.stringify(notice);
// Written out here, so that a mistake in the module cannot sign its own mistake.
const sign = (body: string, key = secret) => createHmac("sha256", key).update(body).digest("hex");
const read = (body: string, signature?: string) =>
  company.readNotice(new Headers(signature === undefined ? {} : { "x-souqak-signature": signature }), Buffer.from(body));

test("the signature: right, wrong, changed body, missing", async () => {
  assert.deepEqual(await read(text, sign(text)), notice);
  assert.deepEqual(await read(text, sign(text).toUpperCase()), notice);
  assert.equal(await read(text, sign(text, "another-secret")), null, "signed with another secret");
  assert.equal(await read(text + " ", sign(text)), null, "one more space is another body");
  assert.equal(await read(text.replace("collected", "delivered"), sign(text)), null);
  assert.equal(await read(text), null, "no header");
  for (const signature of ["", "0", sign(text).slice(2), sign(text) + "00", "z".repeat(64), `${sign(text)}, ${sign(text)}`]) {
    assert.equal(await read(text, signature), null, signature);
  }
  // The body counts as bytes, not as text.
  const bytes = new Uint8Array([0xff, 0x00, 0x0a]);
  assert.equal(isSigned(secret, bytes, createHmac("sha256", secret).update(bytes).digest("hex")), true);
});

test("a signed body that is no notice is refused aloud, an unsigned one is never read", async () => {
  for (const body of ["", "no json", "null", "[]", "1", "{}", JSON.stringify({ ...notice, state: "flying" })]) {
    await assert.rejects(read(body, sign(body)), body);
    assert.equal(await read(body, "0".repeat(64)), null);
  }
});

test("a notice: every value is checked, and the error repeats none", () => {
  assert.deepEqual(trackingNotice({ ...notice, at: "2026-12-25T12:00:00+03:00" }), notice, "in UTC");
  const wrong = { reference: ["", " ", "a b", "x".repeat(65), 1, null, undefined], state: ["", "toString", "__proto__", null],
    at: ["", "2026-12-25", "2026-12-25T09:00:00", "2026-13-45T09:00:00Z", "infinity", 0, null], eventId: ["", "a\nb", "x".repeat(201), 7] };
  for (const [name, values] of Object.entries(wrong)) for (const value of values) {
    assert.throws(() => trackingNotice({ ...notice, [name]: value }), { message: "The notice cannot be read" }, `${name}: ${value}`);
  }
});

test("every state of a company stands for a step that parcels already have", () => {
  const expected: Record<TrackingState, string | null> = { registered: "label_created", collected: "handed_over",
    in_transit: "handed_over", out_for_delivery: "handed_over", delivered: "delivered", other: null };
  for (const [state, step] of Object.entries(expected)) assert.equal(stepOf(state as TrackingState), step, state);
});

test("the test company is the simulated one with notices, and wants a long secret", async () => {
  assert.equal(company.name, "test");
  const parcel = await company.create({ key: "an-invented-key", order: "#ORD-1", store: "shop-a", pieces: 1,
    to: { name: "Invented Shopper", address: "Invented Street 1", city: null, shortAddress: null, phone: null } });
  assert.match(parcel.number, /^SIM-/);
  for (const call of ["create", "label", "cancel", "look"] as const) assert.equal(company[call], simulatedShippingCompany[call]);
  assert.doesNotMatch(inspect(company), /invented-secret/);
  assert.throws(() => testDeliveryCompany({ noticeSecret: "short-secret" }, "http://127.0.0.1:3000"), (error: Error & { code: string }) => {
    assert.equal(error.code, "SOUQAK_DELIVERY_NOTICE_SECRET");
    assert.doesNotMatch(inspect(error), /short-secret/);
    return true;
  });
});

test("it fits the contract of integrations.ts, as a block with one setting", () => {
  const none = { needs: {} };
  const parts = { storage: none, scanner: none, mail: none, sms: {}, payment: {}, delivery: {
    test: { needs: { noticeSecret: "SOUQAK_DELIVERY_NOTICE_SECRET" }, make: testDeliveryCompany,
    } satisfies Block<ShippingCompany, DeliveryTestSettings> } } as unknown as Adapters;
  const { delivery, states } = readIntegrations({ SOUQAK_ORIGIN: "http://127.0.0.1:3000", SOUQAK_DELIVERY: "test",
    SOUQAK_DELIVERY_NOTICE_SECRET: secret }, parts);
  assert.ok(delivery);
  assert.deepEqual([delivery.name, "readNotice" in delivery, states.delivery], ["test", true, "test"]);
  assert.throws(() => readIntegrations({ SOUQAK_DELIVERY: "test" }, parts), { code: "SOUQAK_DELIVERY_NOTICE_SECRET" });
  assert.equal(readIntegrations({}, parts).delivery, null);
});

/** One request, with a database that answers `outcome`, and what the database was asked. */
async function take({ body = text, headers = { "x-souqak-signature": sign(body) } as Record<string, string>, provider = "test",
  by = company as ShippingCompany | null, outcome = "ok", limit }: { body?: string; headers?: Record<string, string>;
    provider?: string; by?: ShippingCompany | null; outcome?: string; limit?: number } = {}) {
  const asked: unknown[][] = [];
  const query: Query = async (_, values = []) => {
    asked.push(values);
    return { rows: [{ answer: { outcome, fields: { notice: "invalid" }, moved: true } }], rowCount: 1 };
  };
  const response = await takeNotice(new Request("https://souqak.invalid/x", { method: "POST", headers, body }),
    provider, by, query, limit);
  return { status: response.status, body: await response.json(), asked };
}

test("the way in: only the configured company, signed, small and readable", async () => {
  const good = await take();
  assert.deepEqual([good.status, good.body], [200, { result: { received: true } }]);
  assert.deepEqual(good.asked, [["test", "e-1", notice.reference, "collected", "handed_over", notice.at]]);

  const long = " ".repeat(100);
  const refused = [
    [404, "missing", await take({ provider: "another" })],
    [404, "missing", await take({ provider: "simulated", by: simulatedShippingCompany })],
    [404, "missing", await take({ provider: "test", by: null })],
    [413, "too_large", await take({ body: long, limit: 99 })],
    [401, "denied", await take({ headers: {} })],
    [401, "denied", await take({ headers: { "x-souqak-signature": sign("other") } })],
    [400, "invalid", await take({ body: "{}" })],
  ] as const;
  for (const [status, error, answer] of refused) {
    assert.deepEqual([answer.status, answer.body, answer.asked], [status, { error }, []], `${status}: nothing reaches the database`);
  }
  assert.equal((await take({ limit: Buffer.byteLength(text) })).status, 200, "exactly the limit");
});

test("what the database refuses is told by its status alone", async () => {
  for (const [outcome, status, error] of [["missing", 404, "missing"], ["reused", 409, "reused"], ["invalid", 400, "invalid"],
    ["denied", 403, "denied"], ["anything", 503, "unavailable"]] as const) {
    const answer = await take({ outcome });
    assert.deepEqual([answer.status, answer.body], [status, { error }], outcome);
  }
});

test("without a database the address is not there", async () => {
  const before = process.env.SOUQAK_DATABASE_URL;
  delete process.env.SOUQAK_DATABASE_URL;
  try {
    const request = new Request("https://souqak.invalid/x", { method: "POST", body: text });
    assert.equal((await POST(request, { params: Promise.resolve({ provider: "test" }) })).status, 404);
  } finally {
    if (before !== undefined) process.env.SOUQAK_DATABASE_URL = before;
  }
});

test("the notice address asks the company that the whole app uses, and builds none of its own", async t => {
  const asked: unknown[][] = [];
  const shared = globalThis as { souqakDatabase?: unknown };
  const before = [process.env.SOUQAK_DATABASE_URL, shared.souqakDatabase] as const;
  t.after(() => {
    if (before[0] === undefined) delete process.env.SOUQAK_DATABASE_URL;
    else process.env.SOUQAK_DATABASE_URL = before[0];
    shared.souqakDatabase = before[1];
  });
  process.env.SOUQAK_DATABASE_URL = "postgres://nobody.invalid/none"; // Never used: the connection is there already.
  shared.souqakDatabase = Promise.resolve({ query: async (person: unknown, _: string, values: unknown[]) => {
    asked.push([person, ...values]);
    return { rows: [{ answer: { outcome: "ok", moved: true } }], rowCount: 1 };
  } });
  t.mock.property(integrations(), "delivery", company);
  const answer = await POST(new Request("https://souqak.invalid/x", { method: "POST", body: text,
    headers: { "x-souqak-signature": sign(text) } }), { params: Promise.resolve({ provider: "test" }) });
  assert.deepEqual([answer.status, await answer.json()], [200, { result: { received: true } }]);
  assert.deepEqual(asked, [[null, "test", "e-1", notice.reference, "collected", "handed_over", notice.at]]);
});

test("a public app cannot start with the test company", () => {
  const settings = { noticeSecret: secret };
  for (const origin of ["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"]) testDeliveryCompany(settings, origin);
  for (const origin of [undefined, "", "https://souqak.example.com", "http://192.168.1.4:3000", "https://127.example.com",
    "http://[2001:db8::1]:3000", "http://office-pc:3000", "https://office-pc"]) {
    assert.throws(() => testDeliveryCompany(settings, origin), { code: "SOUQAK_DELIVERY" }, origin);
  }
});
