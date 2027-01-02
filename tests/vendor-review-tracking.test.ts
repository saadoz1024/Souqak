import assert from "node:assert/strict";
import test from "node:test";
import { readTracking, trackingCollectionId, type TrackingRecord, type TrackingSource } from "../lib/server/vendor-review-tracking.ts";

type FixtureModule = {
  createTrackingSource(options?: {
    shipments?: readonly TrackingRecord[];
    collections?: ReadonlyArray<{ merchantId: string; id: string }>;
  }): TrackingSource;
  trackingShipments: readonly TrackingRecord[];
};

const { createTrackingSource, trackingShipments }: FixtureModule =
  await import(new URL("./fixtures/vendor-review-tracking.mjs", import.meta.url).href);

const detail = { merchantId: "vendor-tracking-a", parentId: "shp-review-a7", action: "vendor.shipping.tracking.read" };
const list = { merchantId: detail.merchantId, parentId: trackingCollectionId, action: "vendor.shipping.tracking.list" };
const denied = { kind: "denied" };
const unavailable = { kind: "unavailable" };

test("VEN-037 exact action and parent keep list and detail capabilities separate", async () => {
  const source: TrackingSource = {
    async loadShipment() { assert.fail("denied reads must not load a shipment"); },
    async loadCollection() { assert.fail("denied reads must not load a collection"); },
  };
  for (const [scope, input] of [
    [{ ...detail, parentId: list.parentId }, {}],
    [{ ...list, parentId: detail.parentId }, {}],
    [list, { shipment: detail.parentId }],
    [detail, { shipment: "shp-other" }],
    [{ ...detail, action: "vendor.order.read" }, {}],
    [{ ...list, action: "vendor.shipping.tracking.list " }, {}],
  ] as const) {
    assert.deepEqual(await readTracking(scope, input, source), denied);
  }
});

test("VEN-037 exact detail resolves one merchant and keeps the saved ETA when tracking is absent", async () => {
  const fixture = createTrackingSource();
  const requests: unknown[] = [];
  const source: TrackingSource = {
    async loadShipment(owner) { requests.push(owner); return fixture.loadShipment(owner); },
    async loadCollection() { assert.fail("detail must not load a collection"); },
  };
  assert.deepEqual(await readTracking(detail, { shipment: detail.parentId }, source), { kind: "ok", data: {
    shipment: "shp-review-a7", status: "in_transit", carrier: "Orbit Express",
    trackingLabel: "SIM-ABCD1234WXYZ", eta: "2026-12-17",
  } });
  assert.deepEqual(await readTracking({ ...detail, merchantId: "vendor-tracking-b" }, {}, source), { kind: "ok", data: {
    shipment: "shp-review-a7", status: "exception", carrier: "Breeze Cargo",
    trackingLabel: "SIM-BETA1234GAMM", eta: "2026-12-22",
  } });
  assert.deepEqual(await readTracking({ ...detail, parentId: "shp-review-a8" }, {}, source), { kind: "ok", data: {
    shipment: "shp-review-a8", status: "awaiting_dispatch", trackingLabel: null, eta: "2026-12-19",
  } });
  assert.deepEqual(requests, [
    { merchantId: "vendor-tracking-a", parentId: "shp-review-a7" },
    { merchantId: "vendor-tracking-b", parentId: "shp-review-a7" },
    { merchantId: "vendor-tracking-a", parentId: "shp-review-a8" },
  ]);
});

test("VEN-037 collection filters Riyadh dates and stages before count and paging and exposes only list fields", async () => {
  function row(shipment: string, status: TrackingRecord["status"], occurredAt: string): TrackingRecord {
    return { ...trackingShipments[0], shipment, status, occurredAt };
  }
  const rows = [
    ...trackingShipments,
    row("shp-at-clock", "delivered", "2026-12-15T00:00:00.000Z"),
    row("shp-future", "in_transit", "2026-12-15T00:00:00.001Z"),
    row("shp-seven", "in_transit", "2026-12-08T21:00:00.000Z"),
    row("shp-thirty", "exception", "2026-11-15T21:00:00.000Z"),
    row("shp-ninety", "delivered", "2026-09-16T21:00:00.000Z"),
    row("shp-older", "in_transit", "2026-09-16T20:59:59.999Z"),
  ];
  const source: TrackingSource = {
    async loadShipment() { assert.fail("list must not load a shipment"); },
    // Exercise the reader's own scope and projection checks with an unfiltered source.
    async loadCollection() { return { merchantId: list.merchantId, id: list.parentId, rows }; },
  };
  assert.deepEqual(await readTracking(list, { period: 7, status: "in_transit", page: 2, size: 1 }, source), {
    kind: "ok", data: { total: 2, shipments: [{ shipment: "shp-seven", status: "in_transit" }] },
  });
  assert.deepEqual(await readTracking(list, { period: 7, status: "in_transit", page: 3, size: 1 }, source), {
    kind: "ok", data: { total: 2, shipments: [] },
  });
  assert.deepEqual(await readTracking(list, {}, source), { kind: "ok", data: { total: 5, shipments: [
    { shipment: "shp-at-clock", status: "delivered" }, { shipment: "shp-review-a7", status: "in_transit" },
    { shipment: "shp-review-a8", status: "awaiting_dispatch" }, { shipment: "shp-seven", status: "in_transit" },
    { shipment: "shp-thirty", status: "exception" },
  ] } });
  assert.deepEqual(await readTracking(list, { period: 90, status: "delivered" }, source), { kind: "ok", data: {
    total: 2, shipments: [{ shipment: "shp-at-clock", status: "delivered" }, { shipment: "shp-ninety", status: "delivered" }],
  } });
});

test("VEN-037 distinguishes covered empty, missing detail, unavailable sources, and mismatched returns", async () => {
  assert.deepEqual(await readTracking(list, {}, createTrackingSource({ shipments: [] })),
    { kind: "ok", data: { total: 0, shipments: [] } });
  assert.deepEqual(await readTracking(list, {}, createTrackingSource({ collections: [] })), unavailable);
  assert.deepEqual(await readTracking(detail, {}, createTrackingSource({ shipments: [] })), denied);

  const mismatched: TrackingSource = {
    async loadShipment() { return trackingShipments[2]; },
    async loadCollection() { return { merchantId: "vendor-tracking-b", id: trackingCollectionId, rows: [] }; },
  };
  assert.deepEqual(await readTracking(detail, {}, mismatched), denied);
  assert.deepEqual(await readTracking(list, {}, mismatched), denied);

  const broken: TrackingSource = {
    async loadShipment() { throw new Error("fixture read failed"); },
    async loadCollection() { throw new Error("fixture read failed"); },
  };
  assert.deepEqual(await readTracking(detail, {}, broken), unavailable);
  assert.deepEqual(await readTracking(list, {}, broken), unavailable);
});

test("VEN-037 rejects invalid list input before reading the collection", async () => {
  let loads = 0;
  const source: TrackingSource = {
    ...createTrackingSource(),
    async loadCollection() { loads += 1; return null; },
  };
  for (const input of [{ period: "7" }, { period: 31 }, { status: "future" }, { page: 0 }, { size: 51 }, { merchantId: "other" }]) {
    assert.deepEqual(await readTracking(list, input, source), { kind: "invalid" });
  }
  assert.equal(loads, 0);
});
