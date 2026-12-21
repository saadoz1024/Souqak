import assert from "node:assert/strict";
import test from "node:test";
import type { FactoryDirectory } from "../lib/demo-discovery-contract.ts";

const directory: FactoryDirectory = {
  illustrative: true,
  items: [{
    id: "synthetic-factory",
    name: { ar: "مصنع تجريبي", en: "Synthetic factory" },
    city: { ar: "الرياض", en: "Riyadh" },
    products: [],
    capabilities: [],
    leadDays: 10,
    minimumUnits: 25,
  }],
};

test("SUP-016 N3-016-PATH selects exactly one factory from the authorized result", async () => {
  const { selectedFactory } = await import("../components/dashboards/supplier-request-draft-state.ts");
  assert.equal(selectedFactory(directory, "synthetic-factory"), directory.items[0]);
  assert.equal(selectedFactory(directory, "unlisted"), undefined);
  assert.equal(selectedFactory(null, "synthetic-factory"), undefined);
  assert.equal(selectedFactory(directory, null), undefined);
  assert.equal(selectedFactory({ ...directory, items: [...directory.items, ...directory.items] }, "synthetic-factory"), undefined);
});

test("SUP-017 N3-017-PATH keeps input and requires product type, specifications and a positive whole quantity", async () => {
  const { blankDraft, draftErrors } = await import("../components/dashboards/supplier-request-draft-state.ts");
  const input = { ...blankDraft, description: "  ", quantity: "2.5" };
  assert.deepEqual(draftErrors(input), ["productType", "description", "quantity"]);
  assert.equal(input.quantity, "2.5");
  for (const quantity of ["0", "-1", "1e2", "9007199254740992"]) {
    assert.deepEqual(draftErrors({ ...input, productType: "Boxes", description: "Corrugated", quantity }), ["quantity"]);
  }
  for (const quantity of ["25", "٢٥", "۲۵"]) {
    assert.deepEqual(draftErrors({ ...input, productType: "Boxes", description: "Corrugated", quantity }), []);
  }
});

test("SUP-019 N3-019-PATH preserves packaging and notes and validates the optional requested date", async () => {
  const { blankDraft, draftErrors } = await import("../components/dashboards/supplier-request-draft-state.ts");
  const input = { ...blankDraft, productType: "Boxes", description: "Corrugated", quantity: "25",
    delivery: "2028-02-29", packaging: "  Recycled paper\nNo plastic", notes: "  Keep dry\nStack flat" };
  assert.equal(blankDraft.notes, "");
  assert.deepEqual(draftErrors(input), []);
  assert.equal(input.packaging, "  Recycled paper\nNo plastic");
  assert.equal(input.notes, "  Keep dry\nStack flat");
  assert.deepEqual(draftErrors({ ...input, delivery: "2027-02-29" }), ["delivery"]);
  assert.deepEqual(draftErrors({ ...input, delivery: "" }), []);
});

test("SUP-020 N3-020-SCOPE ignores superseded results and hides old scope during revalidation", async () => {
  const { currentDirectoryResult } = await import("../components/dashboards/supplier-request-draft-state.ts");
  const load = async () => directory;
  const nextScope = async () => directory;
  const first = { load, revision: 0, value: directory };
  assert.equal(currentDirectoryResult(first, load, 0), directory);
  assert.equal(currentDirectoryResult(first, nextScope, 0), "loading");
  assert.equal(currentDirectoryResult(first, load, 1), "loading");
  assert.equal(currentDirectoryResult({ ...first, revision: 1, value: "denied" }, load, 1), "denied");
});
