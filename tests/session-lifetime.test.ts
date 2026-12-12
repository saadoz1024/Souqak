import assert from "node:assert/strict";
import { test } from "node:test";
import { bootstrap, checkSession, command } from "../lib/dashboard-server.ts";

const origin = "http://127.0.0.1:3218";
process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
const lifetime = 4 * 60 * 60 * 1000;
const remaining = "X-Session-Remaining-Ms";

function request(method: string, cookie = "", from = origin) {
  return new Request(origin + "/api/dashboard/session", {
    method, headers: { cookie, host: new URL(origin).host, origin: from },
  });
}

function check(response: Response, milliseconds: number | null) {
  assert.equal(response.status, milliseconds === null ? 403 : 204);
  assert.equal(response.headers.get(remaining), milliseconds === null ? null : String(milliseconds));
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.has("set-cookie"), false);
  if (milliseconds === null) assert.equal(response.headers.has("X-Session-Instance"), false);
  if (milliseconds !== null) assert.equal(response.body, null);
}

test("bootstrap and passive reads report the same fixed deadline without renewing it", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const start = await bootstrap(request("POST"));
  assert.equal(start.status, 204);
  assert.equal(start.headers.get(remaining), String(lifetime));
  assert.equal(start.headers.get("cache-control"), "no-store");
  assert.equal(start.body, null);
  const cookie = start.headers.get("set-cookie")!.split(";")[0];
  t.mock.timers.tick(12000);
  check(await bootstrap(request("POST", cookie)), lifetime - 12000);
  check(checkSession(request("GET", cookie)), lifetime - 12000);
  t.mock.timers.tick(lifetime - 12001);
  check(checkSession(request("GET", cookie)), 1);
  t.mock.timers.tick(1);
  check(checkSession(request("GET", cookie)), null);
  assert.equal((await command(request("POST", cookie))).status, 403);
  const next = await bootstrap(request("POST", cookie));
  assert.equal(next.headers.get(remaining), String(lifetime));
  assert.ok(next.headers.has("set-cookie"));
  check(checkSession(request("GET", cookie)), null);
});

test("an opaque tag distinguishes replacement sessions without granting access", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const tag = "X-Session-Instance";
  const a = await bootstrap(request("POST"));
  const cookie = a.headers.get("set-cookie")!.split(";")[0];
  const instance = a.headers.get(tag);
  assert.ok(instance && /^[a-f0-9]{32}$/.test(instance));
  assert.ok(!cookie.includes(instance));
  t.mock.timers.tick(9000);
  assert.ok(checkSession(request("GET", cookie)).headers.get(tag) === instance);
  assert.ok((await bootstrap(request("POST", cookie))).headers.get(tag) === instance);
  const noCookie = request("GET");
  noCookie.headers.set(tag, instance);
  check(checkSession(noCookie), null);
  check(checkSession(request("GET", cookie.split("=")[0] + "=" + instance)), null);
  const b = await bootstrap(request("POST"));
  const second = b.headers.get("set-cookie")!.split(";")[0];
  const probe = checkSession(request("GET", second));
  assert.ok(probe.headers.get(tag) && probe.headers.get(tag) !== instance);
  assert.ok(probe.headers.get(tag) === b.headers.get(tag));
  t.mock.timers.tick(lifetime);
  check(checkSession(request("GET", cookie)), null);
  const fresh = await bootstrap(request("POST", cookie));
  assert.ok(fresh.headers.get(tag) && fresh.headers.get(tag) !== instance);
});

test("passive checks never create a session or accept ambiguous or foreign requests", async () => {
  const start = await bootstrap(request("POST"));
  const cookie = start.headers.get("set-cookie")!.split(";")[0];
  for (const value of ["", "unknown", cookie + "x", cookie + "; " + cookie]) {
    check(checkSession(request("GET", value)), null);
  }
  check(checkSession(request("POST", cookie)), null);
  check(checkSession(request("GET", cookie, "https://other.invalid")), null);
  const wrongHost = request("GET", cookie);
  wrongHost.headers.set("host", "other.invalid");
  check(checkSession(wrongHost), null);
  const sameSite = request("GET", cookie);
  sameSite.headers.delete("origin");
  assert.equal(checkSession(sameSite).status, 204);
});

test("hosted access requires the launcher and a separate secure host-only cookie", async t => {
  const hosted = "https://sample-preview.onrender.com";
  const runtime = globalThis as typeof globalThis & { souqakGatedOrigin?: string };
  const hostedRequest = (method: string, cookie = "", from = hosted) =>
    new Request(hosted + "/api/dashboard/session", {
      method, headers: { host: new URL(hosted).host, origin: from, cookie },
    });
  t.after(() => { delete runtime.souqakGatedOrigin; process.env.SOUQAK_DASHBOARD_ORIGIN = origin; });
  const local = await bootstrap(request("POST"));
  const localCookie = local.headers.get("set-cookie")!.split(";")[0];
  process.env.SOUQAK_DASHBOARD_ORIGIN = hosted;
  check(await bootstrap(hostedRequest("POST")), null);
  delete process.env.SOUQAK_DASHBOARD_ORIGIN;
  runtime.souqakGatedOrigin = hosted;
  check(await bootstrap(request("POST")), null);
  check(checkSession(hostedRequest("GET", localCookie)), null);
  check(await bootstrap(hostedRequest("POST", "", origin)), null);
  const reply = await bootstrap(hostedRequest("POST"));
  assert.equal(reply.status, 204);
  const header = reply.headers.get("set-cookie")!;
  assert.ok(header.startsWith("__Host-souqak-preview="));
  for (const attribute of ["Secure", "Path=/", "HttpOnly", "SameSite=Strict", "Max-Age=14400"]) {
    assert.ok(header.split("; ").includes(attribute), attribute);
  }
  assert.ok(!/Domain=/i.test(header));
  const cookie = header.split(";")[0];
  assert.equal(checkSession(hostedRequest("GET", cookie)).status, 204);
  check(checkSession(hostedRequest("GET", cookie, origin)), null);
});
