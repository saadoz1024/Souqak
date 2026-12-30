import assert from "node:assert/strict";
import { test } from "node:test";
import { changeManufacturing, createManufacturing, listManufacturing, readManufacturing, type Side } from "../lib/server/manufacturing.ts";
import type { Member } from "../lib/server/request.ts";
import * as supplierList from "../app/api/supplier/manufacturing/[store]/route.ts";
import * as supplierPage from "../app/api/supplier/manufacturing/[store]/[request]/route.ts";
import * as factoryList from "../app/api/factory/manufacturing/[store]/route.ts";
import * as factoryPage from "../app/api/factory/manufacturing/[store]/[request]/route.ts";

const origin = "http://127.0.0.1:3000";
const id = "11111111-1111-4111-8111-111111111111";
const key = "22222222-2222-4222-8222-222222222222";
const batch = "33333333-3333-4333-8333-333333333333";
const label = { ar: "كحلي", en: "Navy" };
const step = { name: label, startsOn: "2027-01-10", endsOn: "2027-01-12" };
const everyone = [
  "supplier.manufacturing.read", "supplier.manufacturing.write", "supplier.manufacturing.send",
  "supplier.manufacturing.accept", "supplier.manufacturing.receive", "factory.request.read", "factory.request.quote",
  "factory.request.reject", "factory.production.plan", "factory.production.progress", "factory.production.handover",
];

function actor(answer: unknown = { outcome: "ok", request: { id } }, permissions = everyone) {
  const calls: { sql: string; values: unknown[] }[] = [];
  const value: Member = {
    accountId: "user-a", merchantId: "shop-a",
    memberships: [{ userId: "user-a", merchantId: "shop-a", active: true, permissions }],
    query: async (sql, values = []) => { calls.push({ sql, values }); return { rows: [{ answer }], rowCount: 1 }; },
    transaction: async () => assert.fail("one statement is enough"),
  };
  return { value, calls };
}

/** The errors of one refused input. The database must not have been asked. */
async function errors(side: Side, target: string | null, input: object) {
  const { value, calls } = actor();
  const result = await changeManufacturing(side, value, target, input);
  assert.equal(calls.length, 0, "wrong input reached the database");
  assert.ok(!result.ok && result.code === "invalid", JSON.stringify(result));
  return result.errors;
}
const act = (action: string, fields: object = {}) => ({ action, key, revision: "1", ...fields });

const needsAtLimit = {
  productType: { ar: "ق".repeat(120), en: "B".repeat(120) },
  requirements: `${"ق".repeat(999)}\n${"B".repeat(1000)}`,
};

test("a previously accepted factory plan reaches the same-key replay lookup", async () => {
  const { value, calls } = actor({ outcome: "ok", request: { id } });
  const legacy = { ...step, name: { ar: "\u200f", en: "\u200e" } };
  assert.ok((await changeManufacturing("factory", value, id, act("plan", { quantity: 5, steps: [legacy] }))).ok);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.values[1], key);
  assert.deepEqual(JSON.parse(calls[0]!.values[5] as string).steps, [legacy]);
});

for (const action of ["create", "edit"] as const) {
  const target = action === "create" ? null : id;
  const input = action === "create" ? { key } : act("edit");

  test(`SUP-017 ${action} accepts exact limits after trimming and normalizing manufacturing needs`, async () => {
    const { value, calls } = actor();
    const result = await changeManufacturing("supplier", value, target, {
      ...input,
      productType: { ar: `\u00a0${needsAtLimit.productType.ar}\u2003`, en: `  ${needsAtLimit.productType.en}  ` },
      requirements: `  ${needsAtLimit.requirements.replace("\n", "\r\n")}  `,
      notes: "\u00a0\u2003",
    });
    assert.ok(result.ok);
    assert.equal(calls.length, 1);
    assert.deepEqual(JSON.parse(calls[0]!.values[5] as string), needsAtLimit);
  });

  test(`SUP-017 ${action} rejects each over-limit or blank translation and over-limit requirements`, async () => {
    const { ar, en } = needsAtLimit.productType;
    assert.deepEqual(await errors("supplier", target, {
      ...input, productType: { ar: `${ar}ق`, en: `${en}B` }, requirements: `${needsAtLimit.requirements}B`,
    }), { "productType.ar": "too_long", "productType.en": "too_long", requirements: "too_long" });
    assert.deepEqual(await errors("supplier", target, {
      ...input, productType: { ar: "\u00a0", en: "\u2003" },
    }), { "productType.ar": "required", "productType.en": "required" });
  });
}

test("a draft may be incomplete, but each wrong field has its own answer", async () => {
  const { value, calls } = actor();
  await changeManufacturing("supplier", value, null, { key, notes: "  سطر\r\nثان  ", sku: "  ", color: null, quantity: 5 });
  assert.deepEqual(calls[0]!.values, ["shop-a", key, null, "create", null, JSON.stringify({ quantity: 5, notes: "سطر\nثان" })]);
  assert.match(calls[0]!.sql, /manufacturing\.change_request\(\$1,/);

  assert.deepEqual(await errors("supplier", null, {
    key, quantity: 1.5, category: { ar: "ملابس" }, color: "navy", print: { ...label, de: "x" }, fabric: { ar: " ", en: "x".repeat(121) },
    sizes: "a\nb", notes: "bell\u0007", speed: "now", packaging: 1, wishedOn: "2027-02-30",
    factories: ["maker-a", "maker-a", "Not An Id"], files: "one", merchantId: "shop-b",
  }), {
    merchantId: "not_supported", quantity: "invalid", "category.en": "required", color: "invalid", "print.de": "not_supported",
    "fabric.ar": "required", "fabric.en": "too_long", sizes: "invalid", notes: "invalid", speed: "invalid", packaging: "invalid",
    wishedOn: "invalid", "factories.1": "repeated", "factories.2": "invalid", files: "invalid",
  });
  assert.deepEqual(await errors("supplier", null, { quantity: 10_000_001, factories: Array.from({ length: 11 }, (_, n) => `maker-${n}`) }),
    { key: "required", quantity: "too_high", factories: "too_many" });
  assert.deepEqual(await errors("supplier", null, { key: "1", quantity: 0 }), { key: "invalid", quantity: "invalid" });
  const sneaky = await errors("supplier", null, JSON.parse(`{"key":"${key}","__proto__":1,"constructor":2}`));
  assert.ok(Object.hasOwn(sneaky, "__proto__") && Object.hasOwn(sneaky, "constructor"));
});

test("each action takes its own fields and no others", async () => {
  assert.deepEqual(await errors("supplier", id, act("accept")), { offer: "required" });
  assert.deepEqual(await errors("supplier", id, act("receive", { batch, accepted: -1, damaged: 0.5 })), { accepted: "invalid", damaged: "invalid" });
  assert.deepEqual(await errors("supplier", id, act("send", { factories: ["maker-b"] })), { factories: "not_supported" });
  assert.deepEqual(await errors("supplier", id, { action: "withdraw" }), { key: "required", revision: "required" });
  assert.deepEqual(await errors("supplier", id, act("withdraw", { revision: 1 })), { revision: "invalid" });
  assert.deepEqual(await errors("factory", id, act("quote", { quantity: 1, totalMinor: 10.5, currency: "USD" })),
    { totalMinor: "invalid", currency: "invalid", readyOn: "required" });
  assert.deepEqual(await errors("factory", id, act("quote", { quantity: 1, totalMinor: 0, currency: "SAR", readyOn: "2027-1-1" })),
    { totalMinor: "invalid", readyOn: "invalid" });
  assert.deepEqual(await errors("factory", id, act("reject", { reason: "  " })), { reason: "required" });
  assert.deepEqual(await errors("factory", id, act("plan", { quantity: 1, steps: [] })), { steps: "required" });
  assert.deepEqual(await errors("factory", id, act("plan", { quantity: 1, steps: [step, { ...step, endsOn: "2027-01-09" }, { line: "A" }] })),
    { "steps.2.name": "required", "steps.2.startsOn": "required", "steps.2.endsOn": "required" });
  assert.deepEqual(await errors("factory", id, act("plan", { quantity: 1, steps: [step, { ...step, endsOn: "2027-01-09" }] })), { "steps.1.endsOn": "order" });
  // Two steps may look the same: a second wash is not a mistake.
  const { value, calls } = actor();
  assert.ok((await changeManufacturing("factory", value, id, act("plan", { quantity: 1, steps: [step, { ...step }] }))).ok);
  assert.equal(calls[0]!.values[3], "plan");
});

test("an unknown action, and an action of the other side, is refused", async () => {
  for (const action of ["destroy", "constructor", "create", "quote", 5]) assert.deepEqual(await errors("supplier", id, { ...act("x"), action }), { action: "invalid" });
  for (const action of ["accept", "send", "__proto__"]) assert.deepEqual(await errors("factory", id, act(action)), { action: "invalid" });
  assert.deepEqual(await errors("supplier", id, { key, revision: "1" }), { action: "required" });
  assert.deepEqual(await errors("supplier", null, act("send")), { action: "invalid" });
  assert.deepEqual(await errors("factory", null, { key }), { action: "required" });
});

test("files are named by the ids of the file storage, and the database says whose they are", async () => {
  const file = (n: number) => `f-${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;
  assert.deepEqual(await errors("supplier", null, { key, picture: "file-a", files: [file(1), "f-1", file(1)] }),
    { picture: "invalid", "files.1": "invalid", "files.2": "repeated" });
  assert.deepEqual(await errors("supplier", null, { key, files: Array.from({ length: 21 }, (_, n) => file(n)) }), { files: "too_many" });
  const { value, calls } = actor();
  assert.ok((await changeManufacturing("supplier", value, null, { key, picture: file(1), files: [file(2)] })).ok);
  assert.deepEqual(JSON.parse(calls[0]!.values[5] as string), { picture: file(1), files: [file(2)] });
});

test("a list takes only its known filters", async () => {
  const { value, calls } = actor({ outcome: "ok", items: [] });
  const ask = (side: Side, query: string) => listManufacturing(side, value, new URLSearchParams(query));
  assert.deepEqual(await ask("factory", "status=progress&q=%20%231024%20&month=2026-12&page=2&sku=sw-1"), { ok: true, value: { items: [] } });
  assert.deepEqual(JSON.parse(calls[0]!.values[1] as string), { status: "progress", q: "1024", month: "2026-12", page: "2", sku: "sw-1" });
  assert.ok((await ask("supplier", "q=%23&status=")).ok);
  assert.equal(calls[1]!.values[1], "{}");
  const wrong = async (side: Side, query: string) => {
    const result = await ask(side, query);
    return result.ok || result.code !== "invalid" ? result : result.errors;
  };
  assert.deepEqual(await wrong("supplier", "status=progress&month=2026-13&page=0&sku=x&store=b&status=sent"),
    { status: "repeated", month: "invalid", page: "invalid", sku: "not_supported", store: "not_supported" });
  assert.deepEqual(await wrong("factory", `status=draft&q=${"x".repeat(101)}&page=1&page=1`), { status: "invalid", q: "too_long", page: "repeated" });
  assert.equal(calls.length, 2);
});

function request(body?: unknown, extra: Record<string, string> = {}, method = "POST", query = "") {
  return new Request(`${origin}/api/supplier/manufacturing/shop-a${query}`, {
    method, headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json", ...extra },
    ...(method === "POST" && { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}

test("the handler refuses the wrong origin, person, business, method and body", async () => {
  const { value, calls } = actor();
  for (const side of ["supplier", "factory"] as const) {
    const handle = createManufacturing(side, async () => value, origin);
    assert.equal((await handle(request({}, { origin: "http://evil.invalid" }), "shop-a", id)).status, 403);
    assert.equal((await handle(request({}, { host: "evil.invalid" }), "shop-a", id)).status, 403);
    assert.equal((await handle(request(undefined, { origin: "http://evil.invalid" }, "GET"), "shop-a")).status, 403);
    assert.equal((await handle(request(undefined, {}, "DELETE"), "shop-a", id)).status, 405);
    assert.equal((await createManufacturing(side, async () => null, origin)(request({}), "shop-a", id)).status, 401);
    assert.equal((await handle(request({}), "shop-b", id)).status, 403);
    assert.equal((await handle(request(undefined, {}, "GET"), "shop-b")).status, 403);
    assert.equal((await handle(request({}, { "content-type": "text/plain" }), "shop-a", id)).status, 415);
    assert.equal((await handle(request("{"), "shop-a", id)).status, 400);
    assert.equal((await handle(request("[]"), "shop-a", id)).status, 400);
    assert.equal((await handle(request(JSON.stringify({ notes: "x".repeat(70000) })), "shop-a", id)).status, 413);
    assert.equal((await handle(request({}, {}, "POST", "?page=1"), "shop-a", id)).status, 400);
    assert.equal((await handle(request(undefined, {}, "GET"), "shop-a", "not-an-id")).status, 404);
  }
  const factory = await createManufacturing("factory", async () => value, origin)(request({ key }), "shop-a");
  assert.deepEqual([factory.status, factory.headers.get("allow")], [405, "GET"]);
  assert.equal(calls.length, 0);
  const created = await createManufacturing("supplier", async () => value, origin)(request({ key }), "shop-a");
  assert.deepEqual([created.status, created.headers.get("cache-control"), await created.json()], [201, "no-store", { result: { id } }]);
});

test("each refusal of the database has a clear status and only its own details", async () => {
  const cases: [Record<string, unknown>, number, object][] = [
    [{ outcome: "denied" }, 403, { error: "denied" }],
    [{ outcome: "missing" }, 404, { error: "missing" }],
    [{ outcome: "stale", revision: "3" }, 409, { error: "stale", revision: "3" }],
    [{ outcome: "reused" }, 409, { error: "reused" }],
    [{ outcome: "status", status: "closed" }, 409, { error: "status", status: "closed" }],
    [{ outcome: "busy", field: "steps.0.line", line: "A", freeOn: "2027-01-13" }, 409,
      { error: "busy", field: "steps.0.line", line: "A", freeOn: "2027-01-13" }],
    [{ outcome: "invalid", errors: { quantity: "too_high" } }, 400, { error: "invalid", fields: { quantity: "too_high" } }],
    [{ outcome: "surprise", secret: "x" }, 503, { error: "unavailable" }],
    [{ outcome: "toString" }, 503, { error: "unavailable" }],
    [{}, 503, { error: "unavailable" }],
  ];
  for (const [answer, status, body] of cases) {
    const response = await createManufacturing("factory", async () => actor(answer).value, origin)(request(act("review")), "shop-a", id);
    assert.deepEqual([response.status, await response.json()], [status, body]);
  }
  const down = { ...actor().value, query: async () => { throw Error("secret table name"); } };
  const response = await createManufacturing("supplier", async () => down, origin)(request(undefined, {}, "GET"), "shop-a");
  assert.deepEqual([response.status, await response.json()], [503, { error: "unavailable" }]);
});

test("without the permission the database is not asked", async () => {
  const { value, calls } = actor(undefined, ["factory.attachment.read"]);
  for (const side of ["supplier", "factory"] as const) {
    assert.deepEqual(await readManufacturing(side, value, id), { ok: false, code: "denied" });
    assert.deepEqual(await listManufacturing(side, value, new URLSearchParams()), { ok: false, code: "denied" });
  }
  assert.deepEqual(await changeManufacturing("supplier", value, null, { key }), { ok: false, code: "denied" });
  assert.deepEqual(await changeManufacturing("factory", value, id, act("review")), { ok: false, code: "denied" });
  assert.equal(calls.length, 0);
});

test("a write with no answer to its commit may be saved, a read with none is only unavailable", async () => {
  const lost = { ...actor().value, query: async () => { throw Object.assign(Error("no answer"), { code: "COMMIT_UNKNOWN" }); } };
  const handle = createManufacturing("factory", async () => lost, origin);
  const write = await handle(request(act("review")), "shop-a", id);
  assert.deepEqual([write.status, await write.json()], [503, { error: "unconfirmed" }]);
  const read = await handle(request(undefined, {}, "GET"), "shop-a", id);
  assert.deepEqual([read.status, await read.json()], [503, { error: "unavailable" }]);
});

test("the routes stay closed without a database", async () => {
  const context = { params: Promise.resolve({ store: "shop-a", request: id }) };
  for (const handle of [supplierList.GET, supplierList.POST, supplierPage.GET, supplierPage.POST, factoryList.GET, factoryPage.GET, factoryPage.POST])
    assert.equal((await handle(request({ key }), context)).status, 404);
});
