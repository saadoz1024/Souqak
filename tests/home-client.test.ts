import test from "node:test";
import assert from "node:assert/strict";
import { readHome } from "../components/dashboards/session.ts";
import { demoData, demoMemberships } from "../lib/demo-data.ts";
import { readDemo } from "../lib/demo-policy.ts";
import type { DemoHome } from "../lib/demo-contract.ts";

test("dashboard client validates actual daily periods, including every series and row date", async (t) => {
  let body: DemoHome;
  t.mock.method(globalThis, "fetch", async (path: string) =>
    path.endsWith("/session")
      ? new Response(null, {
          status: 204,
          headers: {
            "X-Session-Remaining-Ms": "60000",
            "X-Session-Instance": "a".repeat(32),
          },
        })
      : Response.json(body),
  );
  const actor = { userId: "demo-user", merchantId: "merchant-a" };
  for (const area of ["vendor", "supplier", "factory", "investor"] as const) {
    for (const period of ["7d", "30d", "90d", "all"] as const) {
      const valid = readDemo(
        actor,
        demoMemberships,
        demoData,
        { action: area + ".home.read", period },
        false,
      );
      assert.ok(valid && "series" in valid);
      body = valid;
      assert.deepEqual(await readHome(area, period), valid);
      for (const invalid of [
        undefined,
        "2026-02-30",
        "2026-2-01",
        "invalid",
        "2030-10-12",
      ]) {
        body = structuredClone(valid);
        Object.assign(body, { asOf: invalid });
        await assert.rejects(
          readHome(area, period),
          /Dashboard response unavailable/,
        );
        body = structuredClone(valid);
        Object.assign(body.series[0], { date: invalid });
        await assert.rejects(
          readHome(area, period),
          /Dashboard response unavailable/,
        );
        body = structuredClone(valid);
        Object.assign(body.tabs[0].items[0], { date: invalid });
        await assert.rejects(
          readHome(area, period),
          /Dashboard response unavailable/,
        );
      }
    }
  }
});
