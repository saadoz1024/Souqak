import assert from "node:assert/strict";
import { test } from "node:test";
import { GET, POST } from "../app/api/vendor/inventory/route.ts";
import { createMerchantInventory } from "../lib/server/merchant-inventory.ts";

const origin = "http://127.0.0.1:3189";
const productName = { ar: "كوب", en: "Cup" };
const selection = { session: "fixture", generation: "first", instance: "instance", productId: "cup", productName };

function request(body?: object, overrides: Record<string, string> = {}) {
  return new Request(origin + "/api/vendor/inventory", {
    method: body ? "POST" : "GET",
    headers: {
      host: new URL(origin).host, origin, "Content-Type": "application/json",
      "X-Session-Instance": selection.instance, ...overrides,
    },
    body: body && JSON.stringify(body),
  });
}

test("inventory is disabled without a server runtime", async () => {
  for (const response of [await GET(request()), await POST(request({ expectedRevision: "1", onHand: 0 }))]) {
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(await response.text(), "");
  }
});

test("inventory binds the confirmed response to the trusted selection and revision", async () => {
  const handle = createMerchantInventory({
    async read(...scope) {
      assert.deepEqual(scope, [selection.session, selection.generation, selection.productId]);
      return { onHand: null, revision: "0" };
    },
    async adjust(...args) {
      assert.deepEqual(args.slice(0, 3), [selection.session, selection.generation, selection.productId]);
      if (args[3] === "1") throw new Error("Stale");
      if (args[3] === "2") throw new Error("Inventory unavailable");
      assert.deepEqual(args.slice(3), ["0", 0]);
      return "1";
    },
  }, () => selection, origin);

  assert.deepEqual(await (await handle(request())).json(), { productName, onHand: null, revision: "0" });
  const saved = await handle(request({ expectedRevision: "0", onHand: 0 }));
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { productName, onHand: 0, revision: "1" });
  for (const [expectedRevision, status] of [["1", 409], ["2", 503]] as const) {
    const failed = await handle(request({ expectedRevision, onHand: 0 }));
    assert.equal(failed.status, status);
    assert.equal(await failed.text(), "");
  }
});

test("inventory refuses untrusted input and a session or selection changed during parsing", async () => {
  let current: typeof selection | null = null;
  let reads = 0;
  const handle = createMerchantInventory({
    async read() { return assert.fail("No stock should be read"); },
    async adjust() { return assert.fail("No stock should be adjusted"); },
  }, () => {
    reads++;
    return current;
  }, origin);

  const adjustment = { expectedRevision: "1", onHand: 8 };
  assert.equal((await handle(request())).status, 403);
  current = selection;
  assert.equal((await handle(request(adjustment, { origin: "https://other.example" }))).status, 403);
  assert.equal((await handle(request(adjustment, { "X-Session-Instance": "other" }))).status, 403);
  assert.equal((await handle(request({ ...adjustment, merchantId: "other" }))).status, 400);
  assert.equal((await handle(request({ ...adjustment, expectedRevision: "9".repeat(256) }))).status, 400);

  const before = reads;
  const pending = handle(request(adjustment));
  current = { ...selection, productId: "other" };
  assert.equal((await pending).status, 403);
  assert.equal(reads - before, 2);
});
