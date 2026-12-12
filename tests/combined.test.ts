import { test } from "node:test";
import assert from "node:assert/strict";
import { bootstrap, command, catalog } from "../lib/dashboard-server.ts";
import { entries } from "../lib/data.ts";
import { selectedBrand, visibleLabels } from "../lib/labels.ts";

const origin = "http://127.0.0.1:3142";
process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
const observed = new Map<string, string>();
function request(path: string, cookie = "", body?: { action: string; id: string }) {
  return new Request(origin + path, {
    method: path.startsWith("/api/dashboard") ? "POST" : "GET",
    headers: {
      host: "127.0.0.1:3142",
      origin,
      cookie,
      ...(body?.action === "vendor.catalog.publish" && observed.has(cookie)
        ? { "X-Session-Instance": observed.get(cookie)! } : {}),
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}
async function start() {
  const res = await bootstrap(request("/api/dashboard/session"));
  assert.equal(res.status, 204);
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  observed.set(cookie, res.headers.get("x-session-instance")!);
  return cookie;
}
async function count(cookie: string, q = "") {
  const res = catalog(request("/api/catalog" + q, cookie));
  assert.equal(res.headers.get("cache-control"), "no-store");
  const result = await res.json();
  assert.equal(result.items.length, result.count);
  assert.doesNotMatch(
    JSON.stringify(result),
    /published|merchantId|activeStore|permissions|internalCost|restricted-fixture-marker/,
  );
  return result.count;
}

test("publication cannot finish after its synthetic session expires while parsing", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const cookie = await start();
  t.mock.timers.tick(4 * 60 * 60 * 1000 - 1);
  const req = request("/api/dashboard", cookie, {
    action: "vendor.catalog.publish",
    id: "p1",
  });
  const read = req.json.bind(req);
  req.json = async () => {
    const body = await read();
    t.mock.timers.tick(1);
    return body;
  };
  assert.equal((await command(req)).status, 403);
  assert.equal(await count(cookie, "?q=cup"), 0);
});

test("one browser adds one visible cup without changing shared catalog, grants or expiry", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const original = structuredClone(entries);
  const a = await start(),
    b = await start();
  assert.equal(await count(a), 19);
  assert.equal(await count(a, "?product=cup"), 0);
  const publish = () =>
    command(
      request("/api/dashboard", a, {
        action: "vendor.catalog.publish",
        id: "p1",
      }),
    );
  assert.equal((await publish()).status, 200);
  assert.equal((await publish()).status, 404);
  assert.equal(await count(a), 20);
  for (const query of [
    "?q=cup",
    "?q=كوب",
    "?product=cup",
    "?brand=Clay+House",
    "?store=clay-house",
    "?category=kitchen&min=45&max=45",
    "?q=cup&sort=rating",
  ])
    assert.equal(await count(a, query), 1, query);
  for (const query of [
    "?rating=4.5&q=cup",
    "?q=cup&min=46",
    "?product=draft-demo",
    "?product=inactive-demo",
  ])
    assert.equal(await count(a, query), 0, query);
  for (const cookie of ["", b, a + "x", a + "; " + a]) {
    assert.equal(await count(cookie), 19);
    assert.equal(await count(cookie, "?q=cup"), 0);
    assert.equal(
      catalog(request("/api/catalog?product=cup", cookie)).status,
      404,
    );
  }
  t.mock.timers.tick(4 * 60 * 60 * 1000);
  assert.equal(await count(a), 19);
  assert.equal(await count(a, "?product=cup"), 0);
  assert.equal((await publish()).status, 403);
  assert.deepEqual(entries, original);
});

test("the label picker recognizes the same public brands and records as search", async () => {
  const a = await start();
  const read = async () =>
    (await catalog(request("/api/catalog", a)).json()).items;
  const before = await read();
  assert.equal(selectedBrand(before, "apple"), "Apple");
  assert.equal(selectedBrand(before, "clay house"), undefined);
  assert.ok(!visibleLabels(before).stores.some((s) => s.slug === "clay-house"));
  assert.ok(
    !visibleLabels(before).categories.some((c) => c.slug === "kitchen"),
  );
  await command(
    request("/api/dashboard", a, {
      action: "vendor.catalog.publish",
      id: "p1",
    }),
  );
  const after = await read();
  assert.equal(selectedBrand(after, "clay house"), "Clay House");
  assert.ok(visibleLabels(after).stores.some((s) => s.slug === "clay-house"));
  assert.ok(visibleLabels(after).categories.some((c) => c.slug === "kitchen"));
  assert.equal(await count(a, "?brand=clay+house"), 1);
});

test("public revision changes on publication and returns to the guest value at expiry", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const a = await start(),
    b = await start();
  const revision = (cookie: string, path = "/api/catalog") =>
    catalog(request(path, cookie)).headers.get("x-catalog-revision");
  const guest = revision("");
  assert.ok(guest);
  assert.equal(revision(a), guest);
  await command(
    request("/api/dashboard", a, {
      action: "vendor.catalog.publish",
      id: "p1",
    }),
  );
  assert.notEqual(revision(a), guest);
  assert.equal(revision(a), revision(a, "/api/catalog?q=cup"));
  assert.equal(revision(a), revision(a, "/api/catalog?product=cup"));
  assert.equal(revision(b), guest);
  t.mock.timers.tick(4 * 60 * 60 * 1000);
  assert.equal(revision(a), guest);
});
