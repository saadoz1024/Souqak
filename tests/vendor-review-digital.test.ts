import assert from "node:assert/strict";
import { test } from "node:test";
import { readDigital, type DigitalSource } from "../lib/server/vendor-review-digital.ts";
// @ts-expect-error The ESM integration fixture intentionally has no TypeScript declaration.
import { createDigitalFixture } from "./fixtures/vendor-review-digital.mjs";

const orders = { merchantId: "fixture-merchant-a", parentId: "digital-sample", action: "vendor.digital.orders.read" };
const ranking = { ...orders, action: "vendor.digital.ranking.read" };
const providers = { ...orders, parentId: "providers-sample", action: "vendor.provider.observation.read" };
const asOf = "2026-12-15T00:00:00.000Z";
type Snapshot = NonNullable<Awaited<ReturnType<DigitalSource["loadDigital"]>>>;
type Line = Snapshot["lines"][number];
type Result = Awaited<ReturnType<typeof readDigital>>;

function fixture(): DigitalSource {
  return createDigitalFixture().source;
}

function replaceLines(source: DigitalSource, replace: (lines: Snapshot["lines"]) => Snapshot["lines"]): DigitalSource {
  return {
    ...source,
    async loadDigital(merchantId, parentId) {
      const snapshot = await source.loadDigital(merchantId, parentId);
      return snapshot && { ...snapshot, lines: replace(snapshot.lines) };
    },
  };
}

function orderRows(result: Result) {
  assert.equal(result.kind, "ok");
  assert.ok("rows" in result.data);
  return result.data.rows.map((row) => {
    assert.ok("orderRef" in row);
    return row;
  });
}

function totals(result: Result) {
  assert.equal(result.kind, "ok");
  assert.ok("rows" in result.data);
  return result.data.rows.map((row) => {
    assert.ok("rank" in row);
    return [row.productId, row.units, row.rank];
  });
}

test("digital actions reject unsupported scope, forged input and foreign or mismatched collection snapshots", async () => {
  const base = fixture();
  let loads = 0;
  const source: DigitalSource = {
    loadDigital: async (...args) => { loads++; return base.loadDigital(...args); },
    loadProviders: async (...args) => { loads++; return base.loadProviders(...args); },
  };
  assert.deepEqual(await readDigital({ ...orders, action: "vendor.sales.summary.read" }, {}, source), { kind: "denied" });
  assert.deepEqual(await readDigital({ ...orders, parentId: "" }, {}, source), { kind: "denied" });
  assert.deepEqual(await readDigital(orders, { parentId: "digital-other" }, source), { kind: "invalid" });
  assert.deepEqual(await readDigital(ranking, { period: "8d" }, source), { kind: "invalid" });
  assert.deepEqual(await readDigital(providers, { period: "7d" }, source), { kind: "invalid" });
  assert.equal(loads, 0);
  assert.deepEqual(await readDigital({ ...orders, parentId: "digital-other" }, {}, source), { kind: "denied" });
  assert.deepEqual(await readDigital({ ...providers, parentId: orders.parentId }, {}, source), { kind: "denied" });
  assert.deepEqual(await readDigital(ranking, {}, {
    ...source, loadDigital: () => base.loadDigital("fixture-merchant-b", "digital-other"),
  }), { kind: "denied" });
  assert.deepEqual(await readDigital(providers, {}, {
    ...source, loadProviders: () => base.loadProviders("fixture-merchant-b", "providers-other"),
  }), { kind: "denied" });
  assert.deepEqual(await readDigital(orders, {}, {
    ...source,
    async loadDigital(...args) {
      const snapshot = await base.loadDigital(...args);
      return snapshot && { ...snapshot, parentId: "unexpected-parent" };
    },
  }), { kind: "denied" });
});

test("the integration fixture accepts caller-selected merchant and parent identifiers", async () => {
  const owners = [
    { merchantId: "shared-a", digitalParentId: "digital-shared", providerParentId: "providers-shared" },
    { merchantId: "shared-b", digitalParentId: "digital-shared", providerParentId: "providers-shared" },
  ];
  const { source, owners: configured } = createDigitalFixture(owners);
  assert.deepEqual(configured, owners);
  for (const [index, { merchantId, digitalParentId, providerParentId }] of owners.entries()) {
    const digital = await readDigital({ ...ranking, merchantId, parentId: digitalParentId }, {}, source);
    assert.deepEqual(totals(digital), index === 0 ? [["a", 5, 1], ["b", 5, 1], ["c", 2, 3]] : [["d", 99, 1]]);
    assert.equal((await readDigital({ ...providers, merchantId, parentId: providerParentId }, {}, source)).kind, "ok");
  }
});

test("history returns localized digital lines, original quantities and owned order references", async () => {
  const source = fixture();
  const rows = orderRows(await readDigital(orders, {}, source));
  assert.deepEqual(rows.map(({ orderRef }) => orderRef), ["D-104", "D-103", "D-102", "D-101", "D-100", "D-099", "D-098", "D-097"]);
  assert.deepEqual(rows.filter(({ orderRef }) => orderRef === "D-101").map(({ lineRef }) => lineRef), ["L-02"]);
  assert.deepEqual(rows.find(({ orderRef }) => orderRef === "D-100"), {
    orderRef: "D-100", lineRef: "L-01", label: { ar: "باقة تعلّم", en: "Learning bundle" },
    units: 9, date: "2026-12-01T08:00:00Z", status: "refunded",
  });
  const other = { ...orders, merchantId: "fixture-merchant-b", parentId: "digital-other" };
  assert.deepEqual(orderRows(await readDigital(other, {}, source)).map(({ orderRef, units }) => [orderRef, units]), [["D-103", 99]]);
});

test("coverage and boundaries use the frozen Riyadh periods and distinct placement and fulfillment dates", async () => {
  const source = fixture();
  assert.deepEqual(await readDigital(orders, { period: "7d" }, source),
    { kind: "ok", data: { state: "empty", asOf, period: "7d", rows: [] } });
  assert.deepEqual(totals(await readDigital(ranking, { period: "7d" }, source)), [["b", 2, 1]]);
  for (const scope of [orders, ranking]) {
    assert.deepEqual(await readDigital(scope, { period: "90d" }, source),
      { kind: "ok", data: { state: "uncovered", asOf, period: "90d" } });
  }
  const covered = replaceLines(source, () => []);
  assert.deepEqual(await readDigital(ranking, {}, covered),
    { kind: "ok", data: { state: "empty", asOf, period: "30d", rows: [] } });
});

test("ranking aggregates confirmed eligible units across mixed full, partial, zero and physical refunds", async () => {
  const source = fixture();
  assert.deepEqual(totals(await readDigital(ranking, {}, source)), [["a", 5, 1], ["b", 5, 1], ["c", 2, 3]]);
  const mixed = replaceLines(source, (lines) => lines.map((line) => line.orderRef === "D-103"
    ? { ...line, refund: { kind: "partial", units: 1 } }
    : line.channel === "physical" ? { ...line, refund: { kind: "unknown", units: null } } : line));
  assert.deepEqual(totals(await readDigital(ranking, {}, mixed)), [["b", 5, 1], ["a", 4, 2], ["c", 2, 3]]);
  assert.deepEqual(orderRows(await readDigital(orders, {}, mixed)).filter(({ orderRef }) => orderRef === "D-103")
    .map(({ units, status }) => [units, status]), [[3, "fulfilled"]]);

  const fullyRefunded = replaceLines(source, (lines) => lines.filter(({ orderRef }) => orderRef === "D-100"));
  assert.deepEqual(await readDigital(ranking, {}, fullyRefunded),
    { kind: "ok", data: { state: "empty", asOf, period: "30d", rows: [] } });
});

test("unknown or inconsistent quantities withhold ranking while preserving history", async () => {
  const cases: Line["refund"][] = [
    { kind: "unknown", units: null }, { kind: "partial", units: 0 },
    { kind: "partial", units: -1 }, { kind: "partial", units: 0.5 },
    { kind: "partial", units: 3 }, { kind: "partial", units: 4 }, { kind: "terminal", units: 3 },
  ];
  const source = fixture();
  const expectedHistory = await readDigital(orders, {}, source);
  for (const refund of cases) {
    const incomplete = replaceLines(source, (lines) => lines.map((line) => line.orderRef === "D-103" ? { ...line, refund } : line));
    assert.deepEqual(await readDigital(ranking, {}, incomplete), { kind: "unavailable" }, JSON.stringify(refund));
    assert.deepEqual(await readDigital(orders, {}, incomplete), expectedHistory);
    assert.deepEqual(totals(await readDigital(ranking, { period: "7d" }, incomplete)), [["b", 2, 1]]);
  }
  const wrongFull = replaceLines(source, (lines) => lines.map((line) => line.status === "refunded" ? { ...line, refund: null } : line));
  assert.deepEqual(await readDigital(ranking, {}, wrongFull), { kind: "unavailable" });
  assert.deepEqual(await readDigital(orders, {}, wrongFull), expectedHistory);
});

test("provider observations respect freshness and ownership and omit Unknown timestamps", async () => {
  const source = fixture();
  const result = await readDigital(providers, {}, source);
  assert.equal(result.kind, "ok");
  assert.ok("rows" in result.data);
  assert.deepEqual(result.data.rows.map((row) => {
    assert.ok("observedAt" in row);
    return [row.status, row.observedAt];
  }), [
    ["healthy", "2026-12-14T23:45:00Z"], ["degraded", "2026-12-14T23:55:00Z"],
    ["unavailable", "2026-12-14T23:58:00Z"], ["unknown", null], ["unknown", null], ["unknown", null],
  ]);
  const other = { ...providers, merchantId: "fixture-merchant-b", parentId: "providers-other" };
  assert.deepEqual(await readDigital(other, {}, source), {
    kind: "ok", data: { state: "ready", asOf, rows: [{
      label: { ar: "مزوّد آخر", en: "Other store provider" }, status: "unavailable", observedAt: "2026-12-15T00:00:00Z",
    }] },
  });
});

test("provider coverage, an empty roster and source failures have distinct outcomes", async () => {
  const source = fixture();
  for (const covered of [true, false]) {
    assert.deepEqual(await readDigital(providers, {}, {
      ...source,
      async loadProviders(...args) {
        const snapshot = await source.loadProviders(...args);
        return snapshot && { ...snapshot, roster: [], covered };
      },
    }), { kind: "ok", data: covered ? { state: "empty", rows: [], asOf } : { state: "uncovered", asOf } });
  }
  const failed: DigitalSource = {
    loadDigital: async () => { throw new Error("Synthetic source failure"); },
    loadProviders: async () => { throw new Error("Synthetic source failure"); },
  };
  for (const scope of [orders, ranking, providers]) {
    assert.deepEqual(await readDigital(scope, {}, failed), { kind: "unavailable" });
  }
});
