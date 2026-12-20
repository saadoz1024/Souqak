import assert from "node:assert/strict";
import { test } from "node:test";
import { bootstrap, checkSession, localSupplierPreviewSession } from "../lib/dashboard-server.ts";
import { demoMemberships } from "../lib/demo-data.ts";
import { readSupplierPreviewQuote } from "../lib/server/supplier-quote-preview-fixture.ts";

const origin = "http://127.0.0.1:3218";
const tag = "X-Session-Instance";
const quoteId = "quote-boxes";
process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
process.env.SOUQAK_LOCAL_SUPPLIER_QUOTE_PREVIEW = "1";

async function route() {
  return import("../app/api/supplier/quote-preview/route.ts");
}

async function open() {
  const response = await bootstrap(new Request(origin + "/api/dashboard/session", {
    method: "POST", headers: { host: new URL(origin).host, origin },
  }));
  return { cookie: response.headers.get("set-cookie")!.split(";")[0], instance: response.headers.get(tag)! };
}

function request(body: object, session?: Awaited<ReturnType<typeof open>>, options?: RequestInit & { path?: string }) {
  const headers = new Headers({
    host: new URL(origin).host, origin, "content-type": "application/json",
    cookie: session?.cookie ?? "",
  });
  for (const [key, value] of new Headers(options?.headers)) headers.set(key, value);
  return new Request(origin + (options?.path ?? "/api/supplier/quote-preview"), {
    method: "POST", body: JSON.stringify(body), ...options, headers,
  });
}

test("the supplier route returns only its assigned synthetic quote with a separate grant", async () => {
  const { POST } = await route();
  const session = await open();
  const initial = await POST(request({ quoteId }, session));
  assert.equal(initial.status, 200);
  assert.equal(initial.headers.get("cache-control"), "no-store");
  assert.equal(initial.headers.has("set-cookie"), false);
  assert.equal(initial.headers.get(tag), session.instance);
  const preview = await initial.json();
  assert.deepEqual(Object.keys(preview).sort(), ["lines", "quoteId", "result", "revision"]);
  assert.equal(preview.quoteId, quoteId);
  assert.deepEqual(preview.result, { status: "missing-price" });
  assert.equal(preview.lines[1].unitPriceHalalas, null);
  assert.equal(preview.lines[1].unitPriceEditable, true);
  assert.equal((await POST(request({ quoteId: "quote-paper" }, session))).status, 403);
});

test("the preview gate defaults to denied and excludes database and hosted sessions", async t => {
  const { POST } = await route();
  const session = await open();
  delete process.env.SOUQAK_LOCAL_SUPPLIER_QUOTE_PREVIEW;
  t.after(() => {
    process.env.SOUQAK_LOCAL_SUPPLIER_QUOTE_PREVIEW = "1";
    delete process.env.SOUQAK_LOCAL_CATALOG;
    Reflect.deleteProperty(globalThis, "souqakGatedOrigin");
  });
  assert.equal((await POST(request({ quoteId }, session))).status, 403);
  process.env.SOUQAK_LOCAL_SUPPLIER_QUOTE_PREVIEW = "1";
  process.env.SOUQAK_LOCAL_CATALOG = "local";
  assert.equal((await POST(request({ quoteId }, session))).status, 403);
  delete process.env.SOUQAK_LOCAL_CATALOG;
  const cloud = "https://preview.example.invalid";
  Reflect.set(globalThis, "souqakGatedOrigin", cloud);
  const headers = { origin: cloud, host: new URL(cloud).host };
  const hosted = await bootstrap(new Request(cloud, { method: "POST", headers }));
  const cookie = hosted.headers.get("set-cookie")!.split(";")[0];
  assert.equal((await POST(new Request(cloud + "/api/supplier/quote-preview", {
    method: "POST", body: JSON.stringify({ quoteId }),
    headers: { ...headers, cookie, "content-type": "application/json" },
  }))).status, 403);
});

test("cookie, origin, instance and server revision bind edits to the reviewed scope", async () => {
  const { POST } = await route();
  const session = await open();
  const replacement = await open();
  const initial = await (await POST(request({ quoteId }, session))).json();
  const body = { quoteId, revision: initial.revision, edits: [{ lineId: "wide-box", unitPriceHalalas: 0 }] };
  for (const denied of [
    request(body, undefined, { headers: { [tag]: session.instance } }),
    request(body, session),
    request(body, replacement, { headers: { [tag]: session.instance } }),
    request({ quoteId }, session, { headers: { origin: "https://other.example.invalid" } }),
    request({ quoteId }, session, { headers: { host: "other.example.invalid" } }),
    request({ quoteId }, session, { path: "/api/supplier/quote-preview?merchant=other" }),
  ]) {
    const response = await POST(denied);
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { status: "unavailable" });
  }
  const headers = { [tag]: session.instance };
  assert.equal((await POST(request({ ...body, revision: "a".repeat(64) }, session, { headers }))).status, 403);
  const result = await (await POST(request(body, session, { headers }))).json();
  assert.deepEqual(result.result, {
    status: "calculated", totalHalalas: 24000, lines: [
      { id: "standard-box", quantity: 80, unitPriceHalalas: 300, lineTotalHalalas: 24000 },
      { id: "wide-box", quantity: 10, unitPriceHalalas: 0, lineTotalHalalas: 0 },
    ],
  });
  assert.deepEqual(await (await POST(request({ quoteId }, session))).json(), initial);
});

test("forged fields, protected edits and overflowing totals do not produce results", async () => {
  const { POST } = await route();
  const session = await open();
  const { revision } = await (await POST(request({ quoteId }, session))).json();
  const headers = { [tag]: session.instance };
  for (const field of ["accountId", "merchantId", "permission", "lines", "totalHalalas", "notes", "delivery"]) {
    assert.equal((await POST(request({ quoteId, [field]: "forged" }, session, { headers }))).status, 400);
  }
  const edit = (edits: object[]) => POST(request({ quoteId, revision, edits }, session, { headers }));
  assert.equal((await edit([{ lineId: "standard-box", unitPriceHalalas: 0 }])).status, 403);
  assert.equal((await edit([{ lineId: "other-line", quantity: 1 }])).status, 403);
  for (const unitPriceHalalas of [false, 1.1, "1", Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal((await edit([{ lineId: "wide-box", unitPriceHalalas }])).status, 400);
  }
  const quantity = Math.floor(Number.MAX_SAFE_INTEGER / 300) + 1;
  const incomplete = await edit([{ lineId: "standard-box", quantity }]);
  assert.deepEqual((await incomplete.json()).result, { status: "missing-price" });
  const overflow = await edit([{ lineId: "standard-box", quantity }, { lineId: "wide-box", unitPriceHalalas: 0 }]);
  assert.equal(overflow.status, 422);
  assert.deepEqual(await overflow.json(), { status: "overflow" });
});

test("expiry during parsing is checked before any quote leaves the server", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const { POST } = await route();
  const session = await open();
  const stream = new ReadableStream({
    pull(controller) {
      t.mock.timers.tick(4 * 60 * 60 * 1000);
      controller.enqueue(new TextEncoder().encode(JSON.stringify({ quoteId })));
      controller.close();
    },
  });
  const slow = request({}, session, { body: stream, duplex: "half" } as RequestInit);
  assert.equal((await POST(slow)).status, 403);
  const check = checkSession(new Request(origin + "/api/dashboard/session", {
    headers: { host: new URL(origin).host, cookie: session.cookie },
  }));
  assert.equal(check.status, 403);
});

test("the dedicated fixture denies an unassigned account or merchant", () => {
  assert.equal(readSupplierPreviewQuote({ accountId: "different-user", merchantId: "merchant-a" }, quoteId), null);
  assert.equal(readSupplierPreviewQuote({ accountId: "demo-user", merchantId: "merchant-b" }, quoteId), null);
});

test("supplier membership revoked during parsing clears the preview without renewing the session", async t => {
  const { POST } = await route();
  const session = await open();
  const member = demoMemberships[0];
  const permissions = member.permissions;
  t.after(() => { member.permissions = permissions; });
  let started = false;
  const stream = new ReadableStream({
    pull(controller) {
      started = true;
      member.permissions = permissions.filter(permission => permission !== "demo.supplier.quotes.list");
      controller.enqueue(new TextEncoder().encode(JSON.stringify({ quoteId })));
      controller.close();
    },
  }, { highWaterMark: 0 });
  const slow = request({}, session, { body: stream, duplex: "half" } as RequestInit);
  const internal = localSupplierPreviewSession(slow);
  assert.ok(internal && Object.isFrozen(internal));
  assert.deepEqual(Object.keys(internal).sort(), ["accountId", "expires", "instance", "merchantId"]);
  assert.equal(started, false);
  const response = await POST(slow);
  assert.equal(started, true);
  assert.equal(response.status, 403);
  assert.equal(response.headers.has(tag), false);
  assert.equal(response.headers.has("set-cookie"), false);
  assert.equal((await POST(request({ quoteId }, session))).status, 403);
  assert.equal(checkSession(new Request(origin + "/api/dashboard/session",
    { headers: { host: new URL(origin).host, cookie: session.cookie } })).status, 204);
});
