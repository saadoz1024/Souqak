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
