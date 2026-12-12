import test from "node:test";
import assert from "node:assert/strict";
import { readComparison } from "../components/dashboards/session.ts";

test("comparison rejects malformed dates and wrong inclusive spans before rendering", async (t) => {
  const valid = {
    illustrative: true,
    source: "synthetic-order-samples",
    period: "7d",
    from: "2026-12-07",
    asOf: "2026-12-13",
    items: [],
  };
  let body: unknown = valid;
  t.mock.method(globalThis, "fetch", async (path: string) =>
    path.endsWith("/session")
      ? new Response(null, {
          status: 204,
          headers: {
            "X-Session-Remaining-Ms": "60000",
            "X-Session-Instance": "e".repeat(32),
          },
        })
      : Response.json(body),
  );
  assert.deepEqual(await readComparison("7d", valid.asOf), valid);
  for (const patch of [
    { from: undefined },
    { asOf: undefined },
    { from: "2026-12-7" },
    { asOf: "not a date" },
    { from: "2026-02-30", asOf: "2026-03-08" },
    { from: "2026-12-14" },
    { from: "2026-12-06" },
    { from: "2026-12-06", asOf: "2026-12-12" },
  ]) {
    body = { ...valid, ...patch };
    await assert.rejects(
      readComparison("7d", valid.asOf),
      /Comparison unavailable/,
    );
  }
  body = { ...valid, period: "all" };
  await assert.rejects(
    readComparison("all", valid.asOf),
    /Comparison unavailable/,
  );
  body = { ...valid, period: "all", from: "2026-08-15" };
  assert.deepEqual(await readComparison("all", valid.asOf), body);
});
