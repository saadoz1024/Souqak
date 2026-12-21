import assert from "node:assert/strict";
import { test } from "node:test";
import { bootstrap, canViewLocalInvestorDemo, readLocalInvestorDemoWatchlist } from "../lib/dashboard-server.ts";
import { investorWatchlist } from "../lib/demo-investor.ts";

test("investor demo requires the opted-in loopback fixture and rejects forwarded or hosted access", async () => {
  const host = "127.0.0.1:3140";
  const origin = `http://${host}`;
  process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
  const response = await bootstrap(new Request(`${origin}/api/dashboard/session`, {
    method: "POST",
    headers: { host, origin },
  }));
  assert.equal(response.status, 204);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  const requestHeaders = new Headers({ host, cookie });

  delete process.env.SOUQAK_LOCAL_INVESTOR_DEMO;
  assert.equal(canViewLocalInvestorDemo(requestHeaders, false), false);

  process.env.SOUQAK_LOCAL_INVESTOR_DEMO = "1";
  for (const needsComparison of [false, true]) {
    assert.equal(canViewLocalInvestorDemo(requestHeaders, needsComparison), true);
    assert.equal(canViewLocalInvestorDemo(new Headers({ host }), needsComparison), false);
    assert.equal(canViewLocalInvestorDemo(new Headers({ host, cookie: `${cookie}; ${cookie}` }), needsComparison), false);

    for (const extra of [
      { forwarded: "host=example.invalid" }, { host: "example.invalid" },
      { origin: "https://example.invalid" }, { "x-forwarded-host": "example.invalid" },
      { "x-forwarded-proto": "https" }, { "x-forwarded-for": "192.0.2.1" },
    ]) {
      const input = new Headers(requestHeaders);
      for (const [name, value] of Object.entries(extra)) input.set(name, value!);
      assert.equal(canViewLocalInvestorDemo(input, needsComparison), false);
    }

    for (const marker of ["SOUQAK_PREVIEW_MODE", "SOUQAK_LOCAL_CATALOG", "RENDER", "VERCEL"]) {
      process.env[marker] = "";
      assert.equal(canViewLocalInvestorDemo(requestHeaders, needsComparison), false);
      delete process.env[marker];
    }
  }
});

test("mounted watchlist rereads the current listing scope for each surface", async t => {
  const origin = "http://127.0.0.1:3141";
  process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
  const host = new URL(origin).host;
  const session = await bootstrap(new Request(origin + "/api/dashboard/session", {
    method: "POST", headers: { origin, host },
  }));
  assert.equal(session.status, 204);
  const cookie = session.headers.get("set-cookie")!.split(";")[0];
  const read = (query = "", input: HeadersInit = { host, cookie }) =>
    readLocalInvestorDemoWatchlist(new Request(origin + "/api/local-investor/watchlist" + query, { headers: input }));

  delete process.env.SOUQAK_LOCAL_INVESTOR_WATCHLIST;
  assert.equal(read().status, 404);
  process.env.SOUQAK_LOCAL_INVESTOR_WATCHLIST = "1";
  delete process.env.SOUQAK_LOCAL_INVESTOR_DEMO;
  assert.equal(read().status, 404);
  process.env.SOUQAK_LOCAL_INVESTOR_DEMO = "1";
  assert.equal(read("", { host }).status, 404);
  assert.equal(read("", { host, cookie, forwarded: "host=example.invalid" }).status, 404);
  assert.equal(read("?storeId=store-paper").status, 404);
  assert.equal(read("?period=30d&period=30d").status, 404);

  const paper = investorWatchlist.listings.find(listing => listing.id === "store-paper")!;
  t.after(() => { paper.consented = true; });
  for (const query of ["", "?period=30d"]) {
    const response = read(query);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.match(await response.text(), /Colour Paper Shop/);
  }
  paper.consented = false;
  for (const query of ["", "?period=30d"]) {
    const response = read(query);
    assert.equal(response.status, 200);
    assert.doesNotMatch(await response.text(), /store-(?:paper|baskets|shelving)|Colour Paper Shop|Woven Baskets|Wall Shelves/);
  }
});
