import assert from "node:assert/strict";

// db/pilot/migrations.json: a pilot database records positions, so they never move and new
// migrations are only added at the end. The one fixture stays where it is.
export function checkPilotPins(pins) {
  assert.deepEqual(pins.slice(14, 21).map(([file, , kind]) => [file, kind]), [
    ["2026-12-20-fictional-stores.sql", "fixture"],
    ["2026-12-21-appearance-drafts.sql", undefined],
    ["2026-12-21-appearance-publish.sql", undefined],
    ["2026-12-21-supplier-order-activity.sql", undefined],
    ["2026-12-21-synthetic-checkout.sql", undefined],
    ["2026-12-21-synthetic-order-aftercare.sql", undefined],
    ["2026-12-21-synthetic-order-returns.sql", undefined],
  ]);
  assert.deepEqual(pins.slice(21).filter(([, , kind]) => kind !== undefined), [],
    "Only real migrations may be added after position 21");
}
