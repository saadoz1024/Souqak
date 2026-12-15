import test from "node:test";
import assert from "node:assert/strict";
import { GET } from "../app/api/catalog/route.ts";
import { catalog } from "../lib/dashboard-server.ts";

test("demo remains synchronous and a missing database capability fails closed", async () => {
  const origin = "http://127.0.0.1:3159";
  process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
  const request = new Request(origin + "/api/catalog?source=db&user=fixture", {
    headers: { host: new URL(origin).host, "x-catalog-source": "database" },
  });
  const demo = catalog(request);
  assert.ok(demo instanceof Response);
  assert.equal((await demo.clone().json()).count, 19);
  const result = await GET(request);
  assert.deepEqual([...result.headers], [...demo.headers]);
  assert.equal(await result.text(), await demo.text());
  for (const mode of ["invalid", "local"]) {
    process.env.SOUQAK_LOCAL_CATALOG = mode;
    assert.equal((await GET(request)).status, 503);
    assert.equal(catalog(request).status, 503);
  }
});
