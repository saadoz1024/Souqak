import assert from "node:assert/strict";
import test from "node:test";
import {
  bootstrap,
  command,
  publicPermalinkCatalog,
  publicSnapshot,
} from "../lib/dashboard-server.ts";

test("product permalinks use the trusted origin and the guest catalog", async () => {
  const origin = "http://127.0.0.1:3187";
  process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
  const headers = new Headers({ host: "127.0.0.1:3187", origin });
  const session = await bootstrap(new Request(origin, { method: "POST", headers }));
  assert.equal(session.status, 204);
  headers.set("cookie", session.headers.get("set-cookie")!.split(";")[0]);
  headers.set("X-Session-Instance", session.headers.get("X-Session-Instance")!);
  headers.set("content-type", "application/json");
  assert.equal((await command(new Request(origin, {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "vendor.catalog.publish", id: "p1" }),
  }))).status, 200);

  const sessionCatalog = await publicSnapshot(headers);
  const slugQuery = (slug: string) => new URLSearchParams({ product: slug });
  assert.equal(sessionCatalog.query(slugQuery("cup")).count, 1);

  headers.set("x-forwarded-host", "example.invalid");
  const permalink = await publicPermalinkCatalog(headers, sessionCatalog);
  assert.ok(permalink);
  assert.equal(permalink.origin, origin);
  assert.equal(permalink.snapshot.query(slugQuery("iphone")).count, 1);
  for (const slug of ["cup", "draft-demo", "inactive-demo", "missing-demo"]) {
    assert.equal(permalink.snapshot.query(slugQuery(slug)).count, 0, slug);
  }
  const direct = await publicPermalinkCatalog(headers);
  assert.equal(direct?.snapshot.query(slugQuery("cup")).count, 0);
  assert.equal(direct?.snapshot.query(slugQuery("iphone")).count, 1);
  headers.set("host", "example.invalid");
  assert.equal(await publicPermalinkCatalog(headers), null);
});
