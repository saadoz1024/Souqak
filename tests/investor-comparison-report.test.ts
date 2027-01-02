import assert from "node:assert/strict";
import { test } from "node:test";
import { POST as exportLocalInvestorComparison } from "../app/api/local-investor/comparison-report/route.ts";
import { bootstrap, readLocalInvestorDemoWatchlist } from "../lib/dashboard-server.ts";
import { demoMemberships } from "../lib/demo-data.ts";
import { comparisonReportFilename, comparisonReportRevisionHeader } from "../lib/demo-discovery-contract.ts";
import type { StoreComparison } from "../lib/demo-discovery-contract.ts";
import { investorWatchlist } from "../lib/demo-investor.ts";

test("INV-022 exports the current comparison only with session, store consent and all metric grants", async t => {
  const host = "127.0.0.1:3142";
  const origin = "http://" + host;
  const flag = "SOUQAK_LOCAL_INVESTOR_COMPARISON_EXPORT";
  for (const [name, value] of Object.entries({
    SOUQAK_DASHBOARD_ORIGIN: origin,
    SOUQAK_LOCAL_INVESTOR_DEMO: "1",
    SOUQAK_LOCAL_INVESTOR_WATCHLIST: "1",
    [flag]: undefined,
  })) {
    const previous = process.env[name];
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  const newSession = async () => {
    const response = await bootstrap(new Request(origin + "/api/dashboard/session", {
      method: "POST", headers: { host, origin },
    }));
    assert.equal(response.status, 204);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return cookie;
  };
  const cookie = await newSession();
  const compare = (period: string) => readLocalInvestorDemoWatchlist(new Request(
    origin + "/api/local-investor/watchlist?period=" + period, { headers: { host, cookie } },
  ));
  const submit = (input: object, overrides: Record<string, string> = {}) =>
    exportLocalInvestorComparison(new Request(origin + "/api/local-investor/comparison-report", {
      method: "POST", headers: { host, origin, cookie, "Content-Type": "application/json", ...overrides },
      body: JSON.stringify(input),
    }));
  async function refused(response: Response, status = 404) {
    assert.equal(response.status, status);
    assert.equal(response.headers.get("content-disposition"), null);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { error: "unavailable" });
  }

  const storeIds = ["store-travel", "store-paper"];
  assert.equal(compare("7d").headers.get(comparisonReportRevisionHeader), null);
  await refused(await submit({ period: "7d", storeIds, revision: "0".repeat(64) }));
  process.env[flag] = "1";
  const view = compare("7d");
  assert.equal(view.status, 200);
  const revision = view.headers.get(comparisonReportRevisionHeader);
  assert.ok(revision);
  const input = { period: "7d", storeIds, revision };
  const projection: StoreComparison = await view.json();
  const response = await submit(input);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-disposition"), `attachment; filename="${comparisonReportFilename}"`);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const report: StoreComparison = await response.json();
  assert.deepEqual(report, { ...projection, items: storeIds.map(id => projection.items.find(store => store.id === id)) });
  assert.deepEqual(report.items.map(({ orderCount, totalHalalas, averageOrderHalalas, activeDays }) =>
    [orderCount, totalHalalas, averageOrderHalalas, activeDays]), [[0, 0, null, 0], [3, 5240, 1747, 2]]);

  const monthlyView = compare("30d");
  const monthlyProjection: StoreComparison = await monthlyView.json();
  const monthly = await submit({
    period: "30d", storeIds: ["store-stamps", "store-paper"],
    revision: monthlyView.headers.get(comparisonReportRevisionHeader),
  });
  assert.equal(monthly.status, 200);
  const monthlyReport: StoreComparison = await monthly.json();
  const incomplete = monthlyProjection.items.find(store => store.id === "store-stamps");
  assert.equal(incomplete?.available, false);
  assert.deepEqual(monthlyReport.items[0], incomplete);

  await refused(await submit(input, { cookie: "" }));
  await refused(await submit(input, { origin: "http://127.0.0.1:3143" }));
  await refused(await submit({ ...input, storeIds: ["store-paper", "store-shelving"] }));
  await refused(await submit({ ...input, storeIds: ["store-paper", "store-baskets"] }));
  await refused(await submit({ ...input, storeIds: ["store-paper", "store-unlisted"] }));
  await refused(await submit({ ...input, storeIds: ["store-paper", "store-paper"] }), 400);
  await refused(await submit({ ...input, totalHalalas: 1 }), 400);
  await refused(await submit({ ...input, period: "30d" }), 409);
  await refused(await submit(input, { cookie: await newSession() }), 409);

  const listing = investorWatchlist.listings.find(item => item.id === "store-paper")!;
  const metrics = listing.reportMetrics;
  assert.ok(metrics);
  try {
    for (const metric of metrics) {
      listing.reportMetrics = metrics.filter(grant => grant !== metric);
      await refused(await submit(input));
    }
    listing.reportMetrics = metrics;
    listing.consented = false;
    await refused(await submit(input));
  } finally {
    listing.reportMetrics = metrics;
    listing.consented = true;
  }

  const membership = demoMemberships[0];
  const permissions = membership.permissions;
  try {
    for (const grant of ["demo.investor.compare.export", "demo.investor.compare.read", "demo.investor.stores.list"]) {
      membership.permissions = permissions.filter(permission => permission !== grant);
      assert.equal(compare("7d").headers.get(comparisonReportRevisionHeader), null);
      await refused(await submit(input));
    }
  } finally {
    membership.permissions = permissions;
  }
});
