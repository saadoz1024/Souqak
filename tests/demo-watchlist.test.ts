import assert from "node:assert/strict";
import { test } from "node:test";
import { bootstrap, command } from "../lib/dashboard-server.ts";
import type { DemoHome } from "../lib/demo-contract.ts";
import { demoData, demoMemberships } from "../lib/demo-data.ts";
import type { StoreComparison } from "../lib/demo-discovery-contract.ts";
import { investorWatchlist } from "../lib/demo-investor.ts";
import { readDemo } from "../lib/demo-policy.ts";

const owner = { userId: "demo-user", merchantId: "merchant-a" };
const home = { action: "investor.home.read", period: "all" };
const compare = { action: "investor.compare.read", period: "all" };
const storeIds = (result: DemoHome) => result.tabs.find(tab => tab.id === "stores")!.items.map(item => item.id);

test("each guarded read uses current visibility and consent before projecting stores and counts", () => {
  const watchlist = structuredClone(investorWatchlist);
  const paper = watchlist.listings.find(listing => listing.id === "store-paper")!;
  const planters = watchlist.listings.find(listing => listing.id === "store-planters")!;
  const read = (input: unknown) => readDemo(owner, demoMemberships, demoData, input, false, watchlist);
  const before = read(home);
  assert.ok(before && "tabs" in before);
  assert.ok(storeIds(before).includes(paper.id));
  assert.ok(storeIds(before).includes(planters.id));
  const comparisonBefore = read(compare);
  assert.ok(comparisonBefore && "items" in comparisonBefore);
  assert.ok(comparisonBefore.items.some(item => item.id === paper.id));
  assert.ok(comparisonBefore.items.some(item => item.id === planters.id));

  paper.consented = false;
  planters.visible = false;
  const after = read(home);
  assert.ok(after && "tabs" in after);
  assert.deepEqual(storeIds(after), storeIds(before).filter(id => id !== paper.id && id !== planters.id));
  for (const id of ["stores-saved", "stores-watching"]) {
    assert.equal(after.kpis.find(kpi => kpi.id === id)?.value, before.kpis.find(kpi => kpi.id === id)!.value - 1);
  }
  assert.equal(after.series.reduce((total, point) => total + point.value, 0), storeIds(after).length);
  const comparison = read(compare);
  assert.ok(comparison && "items" in comparison);
  assert.deepEqual(comparison.items.map(item => item.id), storeIds(after));
  assert.doesNotMatch(JSON.stringify([after, comparison]),
    /(?:store|notice|compare)-(?:paper|planters)|Colour Paper Shop|Balcony Planters|listingId/);
});

test("missing or ambiguous listings are withheld and scope or grants cannot be borrowed", () => {
  const paper = investorWatchlist.listings.find(listing => listing.id === "store-paper")!;
  const watchlist = { ...investorWatchlist, listings: [paper, paper] };
  const result = readDemo(owner, demoMemberships, demoData, home, false, watchlist);
  assert.ok(result && "tabs" in result);
  assert.deepEqual(storeIds(result), []);
  for (const input of [home, compare]) {
    for (const memberships of [
      [],
      [{ ...demoMemberships[0], active: false }],
      demoMemberships.map(membership => ({
        ...membership, permissions: membership.permissions.filter(grant => grant !== "demo.investor.stores.list"),
      })),
    ]) assert.equal(readDemo(owner, memberships, demoData, input, false, investorWatchlist), null);
    assert.equal(readDemo(null, demoMemberships, demoData, input, false, investorWatchlist), null);
    assert.equal(readDemo({ ...owner, merchantId: "merchant-b" }, demoMemberships, demoData,
      input, false, investorWatchlist), null);
  }
  const other = { ...owner, userId: "another-investor" };
  const otherHome = readDemo(other, [{ ...demoMemberships[0], ...other }], demoData, home, false, investorWatchlist);
  assert.ok(otherHome && "tabs" in otherHome);
  assert.deepEqual(storeIds(otherHome), []);
});

test("dashboard route keeps the synthetic projection opt-in and accepts no client authority", async t => {
  const origin = "http://127.0.0.1:3228";
  const keys = [
    "SOUQAK_DASHBOARD_ORIGIN", "SOUQAK_LOCAL_INVESTOR_WATCHLIST",
    "SOUQAK_PREVIEW_MODE", "SOUQAK_LOCAL_CATALOG", "RENDER", "VERCEL",
  ];
  const previous = keys.map(key => [key, process.env[key]] as const);
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  for (const key of keys) delete process.env[key];
  process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
  const headers = { host: new URL(origin).host, origin };
  const session = await bootstrap(new Request(origin + "/api/dashboard/session", { method: "POST", headers }));
  assert.equal(session.status, 204);
  const cookie = session.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);

  async function post(input: unknown, sessionCookie = cookie!) {
    return command(new Request(origin + "/api/dashboard", {
      method: "POST",
      headers: { ...headers, cookie: sessionCookie, "content-type": "application/json" },
      body: JSON.stringify(input),
    }));
  }

  const baseline = await post(home);
  assert.equal(baseline.status, 200);
  assert.ok(storeIds(await baseline.json()).includes("store-baskets"));

  process.env.SOUQAK_LOCAL_INVESTOR_WATCHLIST = "1";
  const response = await post(home);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const projected: DemoHome = await response.json();
  const comparison = await post(compare);
  assert.equal(comparison.status, 200);
  const compared: StoreComparison = await comparison.json();
  assert.deepEqual(compared.items.map(item => item.id), storeIds(projected));
  assert.ok(storeIds(projected).includes("store-paper"));
  assert.doesNotMatch(JSON.stringify([projected, compared]), /store-baskets|store-shelving|visible|consented/);
  assert.equal((await post(home, "")).status, 403);
  assert.equal((await post({ ...home, userId: owner.userId })).status, 404);
  assert.equal((await post({ ...compare, storeIds: ["store-baskets"] })).status, 404);
  assert.equal((await post({ action: "investor.watchlist.write" })).status, 404);

  for (const marker of ["SOUQAK_PREVIEW_MODE", "SOUQAK_LOCAL_CATALOG", "RENDER", "VERCEL"]) {
    process.env[marker] = "";
    assert.ok(storeIds(await (await post(home)).json()).includes("store-baskets"), marker);
    delete process.env[marker];
  }
  delete process.env.SOUQAK_LOCAL_INVESTOR_WATCHLIST;
  assert.ok(storeIds(await (await post(home)).json()).includes("store-baskets"));
});
