import assert from "node:assert/strict";
import { test } from "node:test";
import { createSupplierPreviewClient, quoteQuantity, sarToHalalas, halalasToSar } from
  "../components/dashboards/supplier-quote-preview-client.ts";

const quoteId = "quote-boxes";
const revision = "a".repeat(64);
const instance = "b".repeat(32);
const view = {
  quoteId, revision,
  lines: [{ id: "example", label: { ar: "مثال", en: "Example" }, quantity: 2,
    unitPriceHalalas: null, quantityEditable: true, unitPriceEditable: true }],
  result: { status: "missing-price" },
};

function response(options?: { instance?: string; revision?: string; remaining?: number }) {
  return Response.json({ ...view, revision: options?.revision ?? revision }, {
    headers: {
      "X-Session-Instance": options?.instance ?? instance,
      "X-Session-Remaining-Ms": String(options?.remaining ?? 10_000),
    },
  });
}

test("SAR input round-trips exact safe halalas, including Arabic digits and zero", () => {
  assert.equal(sarToHalalas("٠٫٠٠"), 0);
  assert.equal(sarToHalalas("۹۰۰۷۱۹۹۲۵۴۷۴۰۹٫۹۱"), Number.MAX_SAFE_INTEGER);
  assert.equal(halalasToSar(Number.MAX_SAFE_INTEGER), "90071992547409.91");
  for (const invalid of ["", "1e1", "+1", "-0", "1.001", "1,00", "90071992547409.92"])
    assert.equal(sarToHalalas(invalid), null);
  assert.equal(quoteQuantity("١٢"), 12);
  for (const invalid of ["0", "1.5", "9007199254740992", ""])
    assert.equal(quoteQuantity(invalid), null);
});

test("an edit never crosses quote replacement and is not retried", async () => {
  const requests: RequestInit[] = [];
  let finishEdit!: (value: Response) => void;
  const client = createSupplierPreviewClient(quoteId, async (_url, init) => {
    requests.push(init);
    return requests.length === 1 ? response() : new Promise(resolve => { finishEdit = resolve; });
  });
  assert.equal((await client.request()).status, "ready");
  const pending = client.request([{ lineId: "example", unitPriceHalalas: 0 }]);
  assert.equal(new Headers(requests[1].headers).get("X-Session-Instance"), instance);
  assert.deepEqual(JSON.parse(String(requests[1].body)), {
    quoteId, revision, edits: [{ lineId: "example", unitPriceHalalas: 0 }],
  });
  client.clear();
  assert.equal(requests[1].signal?.aborted, true);
  finishEdit(response());
  assert.equal((await pending).status, "superseded");
  assert.equal((await client.request([{ lineId: "example", quantity: 4 }])).status, "unavailable");
  assert.equal(requests.length, 2);
});

test("server denial and mismatched scope retire the authorization used for edits", async () => {
  for (const replacement of [response({ instance: "c".repeat(32) }),
    response({ revision: "d".repeat(64) }), new Response(null, { status: 403 })]) {
    let calls = 0;
    const client = createSupplierPreviewClient(quoteId, async () => ++calls === 1 ? response() : replacement);
    assert.equal((await client.request()).status, "ready");
    assert.equal((await client.request()).status, "unavailable");
    assert.equal((await client.request([{ lineId: "example", quantity: 4 }])).status, "unavailable");
    assert.equal(calls, 2);
  }
});

test("a late response cannot extend the observed session deadline", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  let calls = 0;
  const client = createSupplierPreviewClient(quoteId, async () => {
    if (++calls === 1) return response({ remaining: 2_000 });
    t.mock.timers.tick(2_000);
    return response({ remaining: 10_000 });
  });
  assert.equal((await client.request()).status, "ready");
  assert.equal((await client.request()).status, "unavailable");
  assert.equal((await client.request([{ lineId: "example", quantity: 4 }])).status, "unavailable");
  assert.equal(calls, 2);
});

test("a recoverable calculation error keeps the bound scope for an explicit correction", async () => {
  let calls = 0;
  const client = createSupplierPreviewClient(quoteId, async () => {
    if (++calls === 2) return new Response(null, { status: 422 });
    return response();
  });
  assert.equal((await client.request()).status, "ready");
  assert.equal((await client.request([{ lineId: "example", quantity: Number.MAX_SAFE_INTEGER }])).status, "overflow");
  assert.equal(calls, 2);
  assert.equal((await client.request([{ lineId: "example", quantity: 1 }])).status, "ready");
  assert.equal(calls, 3);
});
