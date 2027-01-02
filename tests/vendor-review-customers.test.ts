import assert from "node:assert/strict";
import { test } from "node:test";
import { readCustomers, type CustomersSource } from "../lib/server/vendor-review-customers.ts";
// @ts-expect-error The isolated app fixture is ESM without a TypeScript declaration.
import { createCustomersFixture } from "./fixtures/vendor-review-customers.mjs";

const list = { merchantId: "fixture-merchant-a", parentId: "customers-sample", action: "vendor.customers.read" };
const history = { ...list, parentId: "vendor-customer-sample", action: "vendor.customer.history.read" };
const { source }: { source: CustomersSource } = createCustomersFixture();

test("owned customer lists derive activity from dated placed orders, never fulfillment", async () => {
  assert.deepEqual(await readCustomers(list, {}, source), { kind: "ok", data: { rows: [
    { customerRef: "vendor-customer-sample", city: { en: "Valley City", ar: "مدينة الوادي" }, activity: "recent" },
    { customerRef: "vendor-customer-inactive", city: null, activity: "inactive" },
    { customerRef: "vendor-customer-empty", city: null, activity: "unknown" },
    { customerRef: "vendor-customer-uncovered", city: null, activity: "unknown" },
  ] } });
  assert.deepEqual(await readCustomers({ ...list, merchantId: "fixture-merchant-b" }, {}, source),
    { kind: "ok", data: { rows: [{ customerRef: "vendor-customer-sample", city: null, activity: "inactive" }] } });
});

test("history applies inclusive Riyadh dates and isolates colliding merchant-local references", async () => {
  assert.deepEqual(await readCustomers(history, {}, source), { kind: "ok", data: { events: [
    { kind: "returned", date: "2026-12-15" }, { kind: "fulfilled", date: "2026-12-14" },
    { kind: "placed", date: "2026-11-16" }, { kind: "placed", date: "2026-09-17" },
  ] } });
  assert.deepEqual(await readCustomers({ ...history, merchantId: "fixture-merchant-b" }, {}, source),
    { kind: "ok", data: { events: [{ kind: "placed", date: "2026-10-15" }] } });
});

test("covered empty, uncovered and missing history stay distinct", async () => {
  assert.deepEqual(await readCustomers({ ...history, parentId: "vendor-customer-empty" }, {}, source),
    { kind: "ok", data: { events: [] } });
  assert.deepEqual(await readCustomers({ ...history, parentId: "vendor-customer-uncovered" }, {}, source),
    { kind: "ok", data: null });
  assert.deepEqual(await readCustomers({ ...history, parentId: "missing" }, {}, source), { kind: "denied" });
});

test("wrong action, typed parent mismatch, foreign source, bad input and read failure fail closed", async () => {
  const wrong = { kind: "denied" };
  assert.deepEqual(await readCustomers({ ...list, action: "vendor.order.read" }, {}, source), wrong);
  assert.deepEqual(await readCustomers({ ...list, parentId: history.parentId }, {}, source), wrong);
  assert.deepEqual(await readCustomers({ ...history, parentId: list.parentId }, {}, source), wrong);
  assert.deepEqual(await readCustomers(history, {}, { load: () => source.load("fixture-merchant-b") }), wrong);
  assert.deepEqual(await readCustomers(history, { parentId: "another" }, source), { kind: "invalid" });
  assert.deepEqual(await readCustomers(history, {}, { async load() { throw Error("synthetic"); } }),
    { kind: "unavailable" });
});
