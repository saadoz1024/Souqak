import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { bootstrap, readLocalInvestorDemoWatchlist } from "../../lib/dashboard-server.ts";
import { demoMemberships } from "../../lib/demo-data.ts";
import type { StoreComparison } from "../../lib/demo-discovery-contract.ts";

const requiredGrants = ["demo.investor.compare.read", "demo.investor.stores.list"];

export async function openComparison(t: TestContext) {
  const host = "127.0.0.1:3142";
  const origin = `http://${host}`;
  for (const [key, value] of Object.entries({
    SOUQAK_DASHBOARD_ORIGIN: origin,
    SOUQAK_LOCAL_INVESTOR_DEMO: "1",
    SOUQAK_LOCAL_INVESTOR_WATCHLIST: "1",
  })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const session = await bootstrap(new Request(origin + "/api/dashboard/session", {
    method: "POST", headers: { host, origin },
  }));
  assert.equal(session.status, 204);
  const cookie = session.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  const request = (query: string) => readLocalInvestorDemoWatchlist(new Request(
    origin + "/api/local-investor/watchlist?" + query, { headers: { host, cookie } },
  ));
  return {
    request,
    async read(period: StoreComparison["period"]): Promise<StoreComparison> {
      const response = request("period=" + period);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      return response.json();
    },
    async checkGrants(period: StoreComparison["period"]) {
      const membership = demoMemberships[0];
      const original = membership.permissions;
      try {
        for (const grant of requiredGrants) {
          assert.ok(original.includes(grant));
          membership.permissions = original.filter(permission => permission !== grant);
          const response = request("period=" + period);
          assert.equal(response.status, 404, grant);
          assert.deepEqual(await response.json(), { error: "unavailable" });
        }
      } finally {
        membership.permissions = original;
      }
    },
  };
}
