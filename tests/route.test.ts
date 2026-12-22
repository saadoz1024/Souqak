import assert from "node:assert/strict";
import test from "node:test";
import { answer, failed, readJson, refuse, send, stop } from "../lib/server/route.ts";

const origin = "https://shop.example";
const ask = (method: string, headers: Record<string, string> = {}) =>
  new Request(origin + "/api/example", { method, headers: { host: "shop.example", ...headers } });
const read = async (response: Response) => ({ status: response.status, body: await response.json() });

test("a write passes from our own pages only, a read also without an origin", async () => {
  assert.equal(stop(ask("POST", { origin }), origin, ["GET", "POST"]), null);
  assert.equal(stop(ask("GET"), origin, ["GET", "POST"]), null);
  assert.equal(stop(ask("GET", { origin }), origin, ["GET"]), null);
  const denied = { status: 403, body: { error: "denied" } };
  for (const [method, headers] of [
    ["POST", {}], ["DELETE", {}], ["POST", { origin: "null" }], ["POST", { origin: "https://other.example" }],
    ["POST", { origin: "http://shop.example" }], ["POST", { origin: origin + ".other.example" }],
    ["POST", { origin: origin + ":8443" }], ["GET", { origin: "https://other.example" }],
    ["GET", { host: "other.example" }], ["POST", { origin, host: "other.example" }],
  ] as [string, Record<string, string>][]) {
    const stopped = stop(ask(method, headers), origin, ["GET", "POST", "DELETE"]);
    assert.deepEqual(stopped && await read(stopped), denied, method + JSON.stringify(headers));
  }
  // The port is part of a local address.
  const local = new Request("http://localhost:3000/", { method: "POST",
    headers: { host: "localhost:3000", origin: "http://localhost:3000" } });
  assert.equal(stop(local, "http://localhost:3000", ["POST"]), null);
  assert.equal(stop(local, "http://localhost:3001", ["POST"])?.status, 403);
});

test("a method that the route does not have is refused and the others are named", async () => {
  const stopped = stop(ask("PUT", { origin }), origin, ["GET", "POST"])!;
  assert.equal(stopped.headers.get("allow"), "GET, POST");
  assert.deepEqual(await read(stopped), { status: 405, body: { error: "method" } });
});

function sent(body: BodyInit | null, type = "application/json") {
  return new Request(origin, { method: "POST", body, headers: { "content-type": type }, duplex: "half" } as RequestInit);
}

test("a body is one JSON object of limited size", async () => {
  const given = { name: "قهوة", list: [1, 2] };
  assert.deepEqual(await readJson(sent(JSON.stringify(given))), given);
  assert.deepEqual(await readJson(sent("{}", "Application/JSON; charset=utf-8")), {});
  assert.deepEqual(await readJson(sent('{"a":1}'), 7), { a: 1 }, "exactly at the limit");

  const refusal = async (request: Request, limit?: number) => {
    const response = await readJson(request, limit);
    assert.ok(response instanceof Response);
    return read(response);
  };
  for (const type of ["text/plain", "application/x-www-form-urlencoded", "application/jsonp"])
    assert.deepEqual(await refusal(sent("{}", type)), { status: 415, body: { error: "not_json" } }, type);
  for (const body of ["", "null", "[]", "7", '"text"', "{", new Uint8Array([0x7b, 0x22, 0xff, 0x22, 0x7d]), null])
    assert.deepEqual(await refusal(sent(body)), { status: 400, body: { error: "not_json" } }, String(body));
  assert.deepEqual(await refusal(sent('{"a":11}'), 7), { status: 413, body: { error: "too_large" } });
  assert.equal((await refusal(sent(JSON.stringify({ a: "x".repeat(65_536) })))).status, 413);
  const broken = new ReadableStream({ start(controller) { controller.error(new Error("connection lost")); } });
  assert.equal((await refusal(sent(broken))).status, 400);
});

test("a body that never ends is given up at the limit", async () => {
  let chunks = 0;
  let cancelled = false;
  const endless = new ReadableStream({
    pull(controller) { chunks++; controller.enqueue(new Uint8Array(1000)); },
    cancel() { cancelled = true; },
  });
  assert.equal((await readJson(sent(endless), 5000) as Response).status, 413);
  assert.ok(cancelled && chunks < 12, String(chunks));
});

test("each answer has one form and is never cached", async () => {
  const revision = "7";
  for (const [response, status, body] of [
    [answer([1]), 200, { result: [1] }],
    [answer(null, 201), 201, { result: null }],
    [send({ ok: true, value: { id: "a" } }), 200, { result: { id: "a" } }],
    [send({ ok: true, value: "made" }, 201), 201, { result: "made" }],
    [send({ ok: false, code: "invalid", errors: { price: "required" } }), 400, { error: "invalid", fields: { price: "required" } }],
    [send({ ok: false, code: "invalid" }), 400, { error: "invalid" }],
    [send({ ok: false, code: "denied" }), 403, { error: "denied" }],
    [send({ ok: false, code: "own" }), 403, { error: "own" }],
    [send({ ok: false, code: "beyond", field: "limit" }), 403, { error: "beyond", field: "limit" }],
    [send({ ok: false, code: "missing" }), 404, { error: "missing" }],
    [send({ ok: false, code: "stale", revision }), 409, { error: "stale", revision }],
    [send({ ok: false, code: "archived" }), 409, { error: "archived" }],
    [send({ ok: false, code: "constructor" }), 409, { error: "constructor" }],
    [send({ ok: false, code: "unavailable" }), 503, { error: "unavailable" }],
    [send({ ok: false, code: "unconfirmed" }), 503, { error: "unconfirmed" }],
    [refuse(429, "too_many", { retryAfterMs: 5 }, { "Retry-After": "1" }), 429, { error: "too_many", retryAfterMs: 5 }],
  ] as [Response, number, unknown][]) {
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await read(response), { status, body });
  }
});

test("a failure says whether it may be saved, and the log never quotes what was typed", async t => {
  const log = t.mock.method(console, "error", () => {});
  assert.deepEqual(await read(failed(Object.assign(new Error("?"), { code: "COMMIT_UNKNOWN" }))),
    { status: 503, body: { error: "unconfirmed" } });
  const typed = "someone@example.invalid";
  for (const error of [Object.assign(new Error("invalid input: " + typed), { code: "22P02" }), new TypeError(typed), typed, null])
    assert.deepEqual(await read(failed(error)), { status: 503, body: { error: "unavailable" } });
  assert.deepEqual(log.mock.calls.slice(0, 2).map(call => call.arguments[1]), ["22P02", "TypeError"]);
  assert.ok(!JSON.stringify(log.mock.calls.map(call => call.arguments)).includes(typed));
});
