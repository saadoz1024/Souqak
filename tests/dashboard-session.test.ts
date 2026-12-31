import { test } from "node:test";
import assert from "node:assert/strict";
import { bootstrap, checkSession, command, catalog } from "../lib/dashboard-server.ts";
import type { DashboardFixture } from "../lib/dashboard-policy.ts";
import type { DemoHome } from "../lib/demo-contract.ts";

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
  const readPublication = async (cookie: string) => {
    const status = await command(req(cookie, { action: "vendor.catalog.read", id: "p1" }));
    assert.equal(status.status, 200);
    const record = await status.json();
    const home = await command(req(cookie, { action: "vendor.home.read" }));
    assert.equal(home.status, 200);
    const dashboard: DemoHome = await home.json();
    const products = dashboard.tabs.find(tab => tab.id === "products");
    assert.ok(products);
    const published = dashboard.kpis.find(kpi => kpi.id === "products-published");
    assert.ok(published);
    return { record, products: products.items.map(({ id, status }) => ({ id, status })), count: published.value };
  };
  assert.notEqual(a, b);
  const draft = await readPublication(a);
  assert.deepEqual(draft.record, { id: "p1", slug: "cup", published: false });
  assert.deepEqual(draft.products.filter(row => row.id === "p1"), [{ id: "p1", status: "draft" }]);
  assert.equal((await search(a).json()).count, 0);
  assert.deepEqual(await (await command(req(a, publish))).json(), {
    id: "p1",
    published: true,
  });
  assert.equal((await bootstrap(req(a))).headers.has("set-cookie"), false);
  const published = {
    record: { ...draft.record, published: true },
    products: draft.products.map(row => row.id === "p1" ? { ...row, status: "published" } : row),
    count: draft.count + 1,
  };
  assert.deepEqual(await readPublication(a), published);
  assert.deepEqual(await readPublication(b), draft);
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
  assert.deepEqual(await readPublication(a), published);
  assert.equal((await search(a).json()).count, 1);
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

test("the dashboard order count is independent of the comparison period and totals", async () => {
  const cookie = await start();
  const metrics = { action: "investor.metrics.read" };
  for (const [period, orders] of [["7d", 3], ["all", 9]] as const) {
    const reply = await command(req(cookie, { action: "investor.compare.read", period }));
    assert.equal(reply.status, 200);
    const comparison = await reply.json();
    assert.equal(comparison.source, "synthetic-order-samples");
    assert.equal(comparison.period, period);
    assert.equal(comparison.items.find((item: { id: string }) => item.id === "store-paper")?.orderCount, orders);

    const count = await command(req(cookie, metrics));
    assert.equal(count.status, 200);
    assert.deepEqual(await count.json(), { orderCount: 2 });
  }

  const denied = await command(req("", metrics));
  assert.equal(denied.status, 403);
  assert.deepEqual(await denied.json(), { error: "unavailable" });
});

test("publication rechecks the selected membership after reading the command body", async (t) => {
  const cookie = await start();
  const sessionId = cookie.slice(cookie.indexOf("=") + 1);
  const sessions: Map<string, { fixture: DashboardFixture }> =
    Reflect.get(globalThis, "souqakLocalDashboards");
  const record = sessions.get(sessionId);
  assert.ok(record);
  t.after(() => {
    sessions.delete(sessionId);
    observed.delete(cookie);
  });

  let selection = record.fixture.selection();
  const membership = selection.membership;
  assert.ok(membership);
  record.fixture = { ...record.fixture, selection: () => selection };
  const staleInstance = observed.get(cookie);
  assert.ok(staleInstance);

  const pending = req(cookie, publish);
  const body = Promise.withResolvers<typeof publish>();
  const parsing = t.mock.method(pending, "json", () => body.promise);
  const response = command(pending);
  assert.equal(parsing.mock.callCount(), 1);
  // Reselect the same sample with the same grants and browser credential.
  selection = { ...selection, membership: { ...membership } };
  body.resolve(publish);

  const denied = await response;
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.has("set-cookie"), false);
  assert.deepEqual(await denied.json(), { error: "unavailable" });
  const session = checkSession(new Request(origin + "/api/dashboard/session", {
    headers: { cookie, host: new URL(origin).host },
  }));
  assert.equal(session.status, 204);
  const currentInstance = session.headers.get("X-Session-Instance");
  assert.ok(currentInstance && currentInstance !== staleInstance);
  observed.set(cookie, currentInstance);

  const wrongSample = await command(req(cookie, { ...publish, id: "cup" }));
  assert.equal(wrongSample.status, 404);
  assert.deepEqual(await wrongSample.json(), { error: "unavailable" });
  assert.deepEqual(await (await command(req(cookie, { action: "vendor.catalog.read", id: publish.id }))).json(),
    { id: publish.id, slug: "cup", published: false });
  assert.equal((await search(cookie).json()).count, 0);
  const allowed = await command(req(cookie, publish));
  assert.equal(allowed.status, 200);
  assert.deepEqual(await allowed.json(), { id: publish.id, published: true });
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
