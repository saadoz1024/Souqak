import { test } from "node:test";
import assert from "node:assert/strict";
import { bootstrap, command, catalog } from "../lib/dashboard-server.ts";

const origin = "http://127.0.0.1:3140";
process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
const publish = { action: "vendor.catalog.publish", id: "p1" };
const observed = new Map<string, string>();
const req = (cookie = "", data?: unknown, from = origin) =>
  new Request(origin + "/api/dashboard", {
    method: "POST",
    headers: {
      cookie,
      ...(data && typeof data === "object" && "action" in data && data.action === publish.action && observed.has(cookie)
        ? { "X-Session-Instance": observed.get(cookie)! } : {}),
      origin: from,
      host: "127.0.0.1:3140",
      "content-type": "application/json",
    },
    body: JSON.stringify(data),
  });

async function start() {
  const res = await bootstrap(req());
  assert.equal(res.status, 204);
  const header = res.headers.get("set-cookie")!;
  assert.match(header, /HttpOnly/i);
  assert.match(header, /SameSite=Strict/i);
  // Server-rendered product and search routes also need the opaque cookie.
  assert.match(header, /Path=\/;/i);
  const cookie = header.split(";")[0];
  observed.set(cookie, res.headers.get("x-session-instance")!);
  return cookie;
}
function search(cookie: string, q = "cup") {
  return catalog(
    new Request(origin + "/api/catalog?q=" + encodeURIComponent(q), {
      headers: { cookie, host: "127.0.0.1:3140" },
    }),
  );
}

test("each browser sees only its own eligible publication in both languages", async () => {
  const a = await start(),
    b = await start();
  assert.notEqual(a, b);
  assert.equal((await search(a).json()).count, 0);
  assert.deepEqual(await (await command(req(a, publish))).json(), {
    id: "p1",
    published: true,
  });
  assert.equal((await bootstrap(req(a))).headers.has("set-cookie"), false);
  for (const q of ["cup", "كوب"]) {
    const res = search(a, q);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const { items, count } = await res.json();
    assert.equal(count, 1);
    assert.equal(items[0].slug, "cup");
    assert.doesNotMatch(
      JSON.stringify(items),
      /merchantId|activeStore|published|permissions|userId/,
    );
    assert.equal((await search(b, q).json()).count, 0);
  }
  assert.equal((await command(req(a, publish))).status, 404);
});

test("no session, cross-origin commands, wrong targets and caller grants fail closed", async () => {
  const a = await start();
  assert.equal((await bootstrap(req("", { merchantId: "other" }))).status, 400);
  assert.equal(
    (await bootstrap(req("", undefined, "https://example.invalid"))).status,
    403,
  );
  for (const cookie of ["", a + "x", a + "; " + a])
    assert.equal((await command(req(cookie, publish))).status, 403);
  assert.equal(
    (await command(req(a, publish, "https://example.invalid"))).status,
    403,
  );
  for (const target of [
    { ...publish, id: "p2" },
    { ...publish, permissions: [] },
    { ...publish, userId: "b" },
    { action: "supplier.order.read", id: "o2" },
    { action: "supplier.document.read", id: "d1", parentId: "o2" },
    { action: "investor.metrics.read", merchantId: "other" },
    { action: "factory.attachment.read", id: "f1", parentId: "r2" },
    { action: "factory.request.read", id: "r2" },
    { action: "factory.request.write", id: "r1" },
  ])
    assert.equal((await command(req(a, target))).status, 404);
  assert.equal((await search(a).json()).count, 0);
  assert.equal(
    (await command(req(a, { action: "investor.metrics.read" }))).status,
    200,
  );
});

test("two preview ports cannot replace each other's browser fixture", async () => {
  const first = await start();
  const second = "http://127.0.0.1:3141";
  process.env.SOUQAK_DASHBOARD_ORIGIN = second;
  try {
    const reply = await bootstrap(
      new Request(second + "/api/dashboard/session", {
        method: "POST",
        headers: { host: "127.0.0.1:3141", origin: second, cookie: first },
      }),
    );
    assert.equal(reply.status, 204);
    const newKey = reply.headers.get("set-cookie")?.split("=")[0];
    assert.ok(newKey);
    assert.notEqual(newKey, first.split("=")[0]);
  } finally {
    process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
  }
});

test("preview routes are off without an explicit loopback origin", async () => {
  for (const bad of ["", "https://example.invalid"]) {
    process.env.SOUQAK_DASHBOARD_ORIGIN = bad;
    assert.equal((await bootstrap(req())).status, 403);
    assert.equal(search("").status, 403);
  }
  process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
});

test("with the accounts' database no command answers, with the local catalogue alone only publishing is closed", async (t) => {
  t.after(() => {
    delete process.env.SOUQAK_DATABASE_URL;
    delete process.env.SOUQAK_LOCAL_CATALOG;
  });
  const sessions = (globalThis as { souqakLocalDashboards?: Map<string, unknown> }).souqakLocalDashboards!;
  const a = await start(), before = sessions.size;
  const read = { action: "investor.home.read" };
  assert.equal((await command(req(a, read))).status, 200);
  process.env.SOUQAK_DATABASE_URL = "synthetic";
  for (const cookie of [a, "", a + "x"]) for (const input of [read, publish, undefined]) {
    const answer = await command(req(cookie, input));
    assert.equal(answer.status, 404);
    assert.equal(answer.headers.has("set-cookie"), false);
    assert.deepEqual(await answer.json(), { error: "unavailable" });
  }
  assert.equal((await command(req(a, read, "https://example.invalid"))).status, 403);
  assert.equal(sessions.size, before);
  delete process.env.SOUQAK_DATABASE_URL;
  process.env.SOUQAK_LOCAL_CATALOG = "local";
  assert.equal((await command(req(a, read))).status, 200);
  assert.equal((await command(req(a, publish))).status, 403);
  delete process.env.SOUQAK_LOCAL_CATALOG;
  // Nothing was published while it was closed.
  assert.deepEqual(await (await command(req(a, publish))).json(), { id: "p1", published: true });
});
