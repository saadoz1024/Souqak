import assert from "node:assert/strict";
import { test } from "node:test";
import { orderEvents } from "../lib/supplier-order-timeline.ts";

const placedAt = "2026-03-01T09:00:00.000Z", made = "2026-03-02T09:00:00.000Z", sent = "2026-03-03T09:00:00.000Z", received = "2026-03-04T09:00:00.000Z";
const base = { placedAt, receivedAt: null, parcels: [] };
const seen = (order: Parameters<typeof orderEvents>[0]) => orderEvents(order).map(({ kind, at, parcel }) => [kind, at, ...(parcel ? [parcel] : [])]);

test("an order shows the steps its stage proves, and a step without a stored time has none", () => {
  assert.deepEqual(seen({ ...base, stage: "new" }), [["placed", placedAt]]);
  assert.deepEqual(seen({ ...base, stage: "being_prepared" }), [["accepted", null], ["placed", placedAt]]);
  assert.deepEqual(seen({ ...base, stage: "completed", receivedAt: received, parcels: [{ number: "SIM-A", madeAt: made, shippedAt: sent }] }),
    [["received", received], ["parcel_shipped", sent, "SIM-A"], ["parcel_made", made, "SIM-A"], ["accepted", null], ["placed", placedAt]]);
});

test("a cancelled order does not say that it was accepted", () => {
  assert.deepEqual(seen({ ...base, stage: "cancelled" }), [["cancelled", null], ["placed", placedAt]]);
});

test("a parcel that waits is not shipped, and several parcels follow their stored times", () => {
  assert.deepEqual(seen({ ...base, stage: "being_prepared", parcels: [{ number: "SIM-B", madeAt: sent, shippedAt: null }, { number: "SIM-A", madeAt: made, shippedAt: received }] }),
    [["parcel_shipped", received, "SIM-A"], ["parcel_made", sent, "SIM-B"], ["parcel_made", made, "SIM-A"], ["accepted", null], ["placed", placedAt]]);
});

test("equal times have one fixed order, however the parcels arrive", () => {
  const parcels = ["SIM-A", "SIM-B"].map(number => ({ number, madeAt: made, shippedAt: made }));
  const expected = [["parcel_shipped", made, "SIM-B"], ["parcel_shipped", made, "SIM-A"], ["parcel_made", made, "SIM-B"], ["parcel_made", made, "SIM-A"], ["accepted", null], ["placed", placedAt]];
  assert.deepEqual(seen({ ...base, stage: "shipped", parcels }), expected);
  assert.deepEqual(seen({ ...base, stage: "shipped", parcels: parcels.toReversed() }), expected);
});

test("a shipped or received order without those times says that they are missing", () => {
  assert.deepEqual(seen({ ...base, stage: "completed" }), [["received", null], ["shipped", null], ["accepted", null], ["placed", placedAt]]);
});
