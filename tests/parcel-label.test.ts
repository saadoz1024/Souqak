// How the delivery company's own label goes out, and what a seller is offered without a company.
import assert from "node:assert/strict";
import test from "node:test";
import { labelResponse } from "../lib/server/parcel-label.ts";
import { refusalWords as supplierWords, stepsOf as supplierSteps } from "../lib/supplier-orders.ts";
import { refusalWords as vendorWords, stepsOf as vendorSteps, type OrderDetails } from "../lib/vendor-orders.ts";

test("a file goes out as the company made it, under a name of ours, and is never kept", async () => {
  for (const [type, name] of [["application/pdf", "label.pdf"], ["image/png", "label.png"]] as const) {
    const response = labelResponse({ type, bytes: new Uint8Array([1, 2, 255]) });
    assert.deepEqual([response.status, response.headers.get("content-type"), response.headers.get("content-disposition")],
      [200, type, `inline; filename="${name}"`]);
    assert.deepEqual([response.headers.get("cache-control"), response.headers.get("x-content-type-options")], ["no-store", "nosniff"]);
    assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [1, 2, 255]);
  }
});

test("a label that the company keeps is a way there, and only over https", () => {
  const response = labelResponse({ url: "https://labels.example/one" });
  assert.deepEqual([response.status, response.headers.get("location"), response.headers.get("referrer-policy")],
    [303, "https://labels.example/one", "no-referrer"]);
  for (const url of ["http://labels.example/one", "javascript:alert(1)", "not an address"]) assert.throws(() => labelResponse({ url }), Error, url);
});

const all = { accept: true, ship: true, export: true };
const waits = { number: "EX-1", madeAt: "2026-12-25T09:00:00Z", shippedAt: null, lines: [], steps: [], simulated: false };
const left = { ...waits, number: "EX-2", shippedAt: "2026-12-25T10:00:00Z" };

test("without a company nothing is packed, and only a parcel that waits can still go", () => {
  for (const steps of [vendorSteps, supplierSteps]) {
    const off = (stage: OrderDetails["stage"], parcels: typeof waits[] = []) => steps({ stage, parcels, shipping: "off" }, all);
    assert.deepEqual(off("new"), ["accept", "decline"]);
    assert.deepEqual(off("being_prepared"), ["decline"]);
    assert.deepEqual(off("being_prepared", [waits]), ["ship", "decline"]);
    assert.deepEqual(off("ready_to_ship", [waits]), ["ship", "decline"]);
    assert.deepEqual(off("being_prepared", [left] as unknown as typeof waits[]), []);
    // "on", "trial" and a row of the list, which does not say it, offer both.
    for (const shipping of ["on", "trial", undefined] as const) assert.deepEqual(steps({ stage: "being_prepared", parcels: [], shipping }, all), ["pack", "ship", "decline"]);
  }
  for (const words of [vendorWords, supplierWords]) assert.match(words("delivery_off", "en"), /^No delivery company is connected yet\./);
});
