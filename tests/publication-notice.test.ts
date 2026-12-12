import assert from "node:assert/strict";
import { test } from "node:test";
import { run } from "../components/dashboards/session.ts";

test("only a confirmed publication of the requested record refreshes other tabs", async (t) => {
  const send = t.mock.method(
    BroadcastChannel.prototype,
    "postMessage",
    () => {},
  );
  const publish = { action: "vendor.catalog.publish", id: "p1" };
  let result: unknown;
  t.mock.method(globalThis, "fetch", async (path: string) =>
    path === "/api/dashboard/session"
      ? new Response(null, {
          status: 204,
          headers: {
            "X-Session-Remaining-Ms": "60000",
            "X-Session-Instance": "a".repeat(32),
          },
        })
      : Response.json(result),
  );
  for (result of [
    { id: "p2", published: true },
    { published: true },
    { id: "p1", published: false },
    { id: "p1", published: "true" },
  ]) {
    await run(publish);
    assert.equal(send.mock.callCount(), 0);
  }
  result = { id: "p1", published: true };
  await run({ action: "vendor.catalog.read", id: "p1" });
  assert.equal(send.mock.callCount(), 0);
  await run(publish);
  assert.equal(send.mock.callCount(), 1);
  assert.deepEqual(send.mock.calls[0].arguments, ["refresh"]);
});
