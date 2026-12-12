import test from "node:test";
import assert from "node:assert/strict";
import {
  run,
  watchSession,
  sessionState,
  restartSession,
} from "../components/dashboards/session.ts";

test("a replacement cookie invalidates the previous fixture even with a successful passive check", async (t) => {
  const events = new EventTarget();
  Object.assign(globalThis, {
    window: Object.assign(events, { setInterval, clearInterval }),
    document: new EventTarget(),
  });
  const read = { action: "investor.metrics.read" };
  const calls: string[] = [];
  let instance = "a".repeat(32);
  t.mock.method(
    globalThis,
    "fetch",
    async (path: string, init: RequestInit) => {
      if (path === "/api/dashboard/session") {
        calls.push(init.method || "GET");
        return new Response(null, {
          status: 204,
          headers: {
            "X-Session-Remaining-Ms": "60000",
            "X-Session-Instance": instance,
          },
        });
      }
      calls.push(JSON.parse(String(init.body)).action);
      return Response.json({ orderCount: 2 });
    },
  );
  const stop = watchSession(() => {});
  try {
    assert.deepEqual(await run(read), { orderCount: 2 });
    instance = "b".repeat(32);
    events.dispatchEvent(
      Object.assign(new Event("pageshow"), { persisted: true }),
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(sessionState(), "blocked");
    assert.equal(
      await run({ action: "vendor.catalog.publish", id: "p1" }),
      null,
    );
    restartSession();
    assert.deepEqual(await run(read), { orderCount: 2 });
    assert.deepEqual(calls, ["POST", read.action, "GET", "POST", read.action]);
  } finally {
    stop();
  }
});
