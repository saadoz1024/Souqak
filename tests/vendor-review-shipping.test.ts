import assert from "node:assert/strict";
import test from "node:test";
import { readShipping, type ShippingSource } from "../lib/server/vendor-review-shipping.ts";

type ShippingService = NonNullable<Awaited<ReturnType<ShippingSource["load"]>>>;
type ShippingFixture = {
  createShippingSource: (records?: readonly ShippingService[]) => ShippingSource;
  shippingServices: readonly ShippingService[];
};

const fixtureUrl = new URL("./fixtures/vendor-review-shipping.mjs", import.meta.url);
const { createShippingSource, shippingServices }: ShippingFixture = await import(fixtureUrl.href);
const eligibilityScope = {
  merchantId: "fixture-merchant-a",
  parentId: "shipping-sample",
  action: "vendor.shipping.eligibility.read",
};
const estimateScope = { ...eligibilityScope, action: "vendor.shipping.estimate.read" };
const source = createShippingSource();
const estimate = (minor: number) => ({ kind: "ok", data: { estimate: { minor, currency: "SAR" } } });
const noEstimate = { kind: "ok", data: { estimate: null } };
const eligible = { kind: "ok", data: { eligibility: "eligible" } };

test("Vendor shipping eligibility uses 1–5000 whole grams and distinguishes missing or unsupported inputs", async () => {
  for (const grams of [1, 1000, 1001, 5000]) {
    assert.deepEqual(await readShipping(eligibilityScope, { zone: "B", grams }, source), eligible);
  }
  for (const grams of [null, undefined, 0, 5001, 1.5, NaN, Infinity]) {
    assert.deepEqual(await readShipping(eligibilityScope, { zone: "B", grams }, source), {
      kind: "ok", data: { eligibility: "ineligible" },
    });
  }
  for (const zone of [undefined, null, "C"]) {
    assert.deepEqual(await readShipping(eligibilityScope, { zone, grams: 1000 }, source), {
      kind: "ok", data: { eligibility: "unsupported" },
    });
  }
});

test("Vendor shipping estimate uses the complete Batch D schedule and leaves Zone B at 1001 g eligible without a quote", async () => {
  for (const [zone, grams, minor] of [
    ["A", 1, 1200], ["A", 1000, 1200], ["A", 1001, 2000], ["A", 5000, 2000],
    ["B", 1, 1800], ["B", 1000, 1800],
  ] as const) {
    assert.deepEqual(await readShipping(estimateScope, { zone, grams }, source), estimate(minor));
  }
  assert.deepEqual(await readShipping(eligibilityScope, { zone: "B", grams: 1001 }, source), eligible);
  for (const [zone, grams] of [
    ["B", 1001], ["B", 5000], ["A", 0], ["A", 5001], ["A", 3.5], ["A", null], ["C", 1], [null, 1],
  ] as const) {
    assert.deepEqual(await readShipping(estimateScope, { zone, grams }, source), noEstimate);
  }
});

test("Vendor shipping keeps explicit zero separate from missing rates and requires an explicitly supported zone", async () => {
  const service: ShippingService = {
    ...shippingServices[0],
    zones: ["A"],
    rates: [{ zone: "A", minGrams: 1, maxGrams: 1000, minor: 0 }],
  };
  const customSource = createShippingSource([service]);
  assert.deepEqual(await readShipping(estimateScope, { zone: "A", grams: 1000 }, customSource), estimate(0));
  assert.deepEqual(await readShipping(estimateScope, { zone: "A", grams: 1001 }, customSource), noEstimate);
  assert.deepEqual(await readShipping(estimateScope, { zone: "B", grams: 1000 }, customSource), noEstimate);
  assert.deepEqual(await readShipping(eligibilityScope, { zone: "B", grams: 1000 }, customSource), {
    kind: "ok", data: { eligibility: "unsupported" },
  });
});

test("Vendor shipping binds reads to the exact merchant and parent when merchants share a service ID", async () => {
  const input = { zone: "B", grams: 1000, merchantId: eligibilityScope.merchantId, parentId: "other" };
  const secondMerchant = { merchantId: "fixture-merchant-b" };
  assert.deepEqual(await readShipping(eligibilityScope, input, source), eligible);
  assert.deepEqual(await readShipping({ ...eligibilityScope, ...secondMerchant }, input, source), {
    kind: "ok", data: { eligibility: "disabled" },
  });
  assert.deepEqual(await readShipping({ ...estimateScope, ...secondMerchant }, input, source), noEstimate);
  for (const scope of [eligibilityScope, estimateScope]) {
    assert.deepEqual(await readShipping({ ...scope, parentId: "other" }, input, source), { kind: "denied" });
    assert.deepEqual(await readShipping(scope, input, { async load() { return shippingServices[1]; } }), {
      kind: "denied",
    });
  }
});

test("Vendor shipping refuses other actions, empty trusted scope and malformed input before loading", async () => {
  const load = test.mock.fn(source.load);
  const guardedSource = { load };
  for (const override of [{ action: "vendor.shipping.tracking.read" }, { merchantId: "" }, { parentId: " " }]) {
    assert.deepEqual(await readShipping({ ...estimateScope, ...override }, {}, guardedSource), { kind: "denied" });
  }
  for (const input of [{ zone: "A", grams: "1000" }, { zone: ["A"], grams: 1000 }]) {
    assert.deepEqual(await readShipping(eligibilityScope, input, guardedSource), { kind: "invalid" });
  }
  assert.equal(load.mock.callCount(), 0);
});

test("Vendor shipping uses the frozen instant and withholds future, missing and failed reads", async () => {
  const load = test.mock.fn(source.load);
  const input = { zone: "A", grams: 1000 };
  assert.deepEqual(await readShipping(estimateScope, input, { load }), estimate(1200));
  assert.deepEqual(load.mock.calls[0].arguments, [{ ...estimateScope, asOf: "2026-12-15T00:00:00Z" }]);
  for (const scope of [eligibilityScope, estimateScope]) {
    assert.deepEqual(await readShipping(scope, input, createShippingSource([])), { kind: "denied" });
    assert.deepEqual(await readShipping(scope, input, createShippingSource([
      { ...shippingServices[0], recordedAt: "2026-12-15T00:00:00.001Z" },
    ])), { kind: "unavailable" });
    assert.deepEqual(await readShipping(scope, input, { async load() { throw new Error("fixture failure"); } }), {
      kind: "unavailable",
    });
  }
});

test("Vendor shipping withholds ambiguous records and keeps rate validation on the estimate action", async () => {
  const [service] = shippingServices;
  const input = { zone: "A", grams: 1000 };
  for (const scope of [eligibilityScope, estimateScope]) {
    assert.deepEqual(await readShipping(scope, input, createShippingSource([service, service])), {
      kind: "unavailable",
    });
    assert.deepEqual(await readShipping(scope, input, createShippingSource([{ ...service, zones: ["A", "A"] }])), {
      kind: "unavailable",
    });
  }
  const ambiguousRates = createShippingSource([{
    ...service, rates: [...service.rates, { zone: "A", minGrams: 999, maxGrams: 1001, minor: 0 }],
  }]);
  assert.deepEqual(await readShipping(estimateScope, input, ambiguousRates), { kind: "unavailable" });
  assert.deepEqual(await readShipping(eligibilityScope, input, ambiguousRates), eligible);
});
