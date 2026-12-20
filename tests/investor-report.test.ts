import assert from "node:assert/strict";
import test from "node:test";
import type { ComparedStore, StoreComparison } from "../lib/demo-discovery-contract.ts";
import * as report from "../components/dashboards/investor-report-data.ts";
import { readComparison } from "../components/dashboards/session.ts";
import { bootstrap, command } from "../lib/dashboard-server.ts";

const { comparisonCell, reportCoverage } = report;

const covered: ComparedStore = {
  id: "example-covered",
  name: { en: "Example Store", ar: "متجر تجريبي" },
  available: true,
  orderCount: 0,
  totalHalalas: 0,
  averageOrderHalalas: null,
  activeDays: 0,
};

test("the report distinguishes zero, an undefined average, and unavailable metrics", () => {
  const unavailable = { ...covered, available: false };
  const uncovered = { ...covered, orderCount: null };

  assert.equal(comparisonCell(covered, "orderCount", "en"), "0");
  assert.equal(comparisonCell(covered, "activeDays", "ar"), "٠");
  assert.equal(comparisonCell(covered, "averageOrderHalalas", "en"), "Not applicable");
  assert.equal(comparisonCell(covered, "averageOrderHalalas", "ar"), "لا ينطبق");
  assert.equal(comparisonCell(unavailable, "orderCount", "en"), "Unavailable");
  assert.equal(comparisonCell(uncovered, "orderCount", "ar"), "لا توجد بيانات");
});

test("coverage comes from the authorized values even when a covered store has zero orders", () => {
  assert.equal(reportCoverage(covered, "en"), "Covered");
  assert.equal(reportCoverage({ ...covered, available: false }, "en"), "Unavailable");
  assert.equal(reportCoverage({ ...covered, orderCount: null }, "ar"), "لا توجد بيانات");
  assert.equal(reportCoverage({ ...covered, activeDays: null }, "en"), "Partial coverage");
});

test("halalas are displayed with localized precision", () => {
  const store = { ...covered, orderCount: 2, totalHalalas: 24691, averageOrderHalalas: 12346 };

  assert.match(comparisonCell(store, "totalHalalas", "en"), /246\.91/);
  assert.match(comparisonCell(store, "averageOrderHalalas", "ar"), /١٢٣٫٤٦/);
  assert.match(comparisonCell(covered, "totalHalalas", "en"), /0\.00/);
});

test("the last halala survives formatting even at the maximum safe integer", () => {
  const store = { ...covered, orderCount: 1, totalHalalas: 9_007_199_254_740_991 };

  assert.match(comparisonCell(store, "totalHalalas", "en"), /90,071,992,547,409\.91/);
  assert.match(comparisonCell(store, "totalHalalas", "ar"), /٩٠٬٠٧١٬٩٩٢٬٥٤٧٬٤٠٩٫٩١/);
});

const other = { ...covered, id: "example-other" };
const replacement = { ...covered, id: "example-replacement" };
const projection: StoreComparison = {
  illustrative: true,
  source: "synthetic-order-samples",
  period: "30d",
  from: "2026-11-16",
  asOf: "2026-12-15",
  items: [other, replacement, covered],
};
const pair: report.ComparisonPair = [covered.id, other.id];

test("the fresh projection resolves only the chosen pair in its original order", async () => {
  const result = await report.readInvestorReport(async () => projection, "30d", pair, new AbortController().signal);

  assert.deepEqual(result, { stores: [covered, other], projection });
});

test("the report withholds values when authorization, either store, or the period is missing", async () => {
  const signal = new AbortController().signal;

  assert.equal(await report.readInvestorReport(async () => null, "30d", pair, signal), "denied");
  assert.equal(await report.readInvestorReport(async () => ({ ...projection, items: [other, replacement] }),
    "30d", pair, signal), "missing");
  assert.equal(await report.readInvestorReport(async () => projection, "7d", pair, signal), "failed");
});

test("a late authorized response cannot complete an abandoned report", async () => {
  const controller = new AbortController();
  const response = Promise.withResolvers<StoreComparison>();
  let started = false;
  const pending = report.readInvestorReport(() => {
    started = true;
    return response.promise;
  }, "30d", pair, controller.signal);

  assert.equal(started, true);
  controller.abort();
  response.resolve(projection);
  assert.equal(await pending, undefined);
});

test("retrying an invalidated comparison keeps both selected IDs required", async () => {
  const missing = { ...projection, items: [other, replacement] };

  assert.equal(await report.readComparison(async () => missing, "30d", pair), "missing");
  assert.equal(await report.readComparison(async () => projection, "30d", pair), projection);
});

test("report reads use the existing authorization and discard replies from an invalidated session", { timeout: 5000 }, async t => {
  const origin = "http://127.0.0.1:3227";
  process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
  const pendingReply = Promise.withResolvers<Response>();
  const replyReady = Promise.withResolvers<Response>();
  let sessionCookie = "";
  const commands: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    headers.set("origin", origin);
    headers.set("host", new URL(origin).host);
    if (commands.length < 3) headers.set("cookie", sessionCookie);
    const request = new Request(origin + path, { ...init, headers });
    if (path.endsWith("/session")) {
      const response = await bootstrap(request);
      sessionCookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
      return response;
    }
    commands.push(await request.clone().json());
    const response = await command(request);
    if (commands.length === 3) {
      replyReady.resolve(response);
      return pendingReply.promise;
    }
    if (commands.length !== 2 || !response.ok) return response;
    const fresh: StoreComparison = await response.json();
    const selected = fresh.items.find(item => item.available && (item.orderCount ?? 0) > 0);
    assert.ok(selected);
    selected.totalHalalas = 9_007_199_254_740_991;
    fresh.items.reverse();
    return Response.json(fresh);
  });

  const load = () => readComparison("7d", "2026-12-13");
  const summary = await load();
  assert.ok(summary);
  const first = summary.items.find(item => item.available && (item.orderCount ?? 0) > 0);
  const second = summary.items.find(item => item.id !== first?.id);
  assert.ok(first && second);
  const opened = await report.readInvestorReport(load, "7d", [first.id, second.id], new AbortController().signal);
  assert.deepEqual(commands, Array.from({ length: 2 }, () => ({ action: "investor.compare.read", period: "7d" })));
  assert.ok(opened && typeof opened === "object");
  assert.deepEqual(opened.stores.map(store => store.id), [first.id, second.id]);
  assert.equal(opened.stores[0].totalHalalas, 9_007_199_254_740_991);

  const selected: report.ComparisonPair = [first.id, second.id];
  const lateRead = report.readInvestorReport(load, "7d", selected, new AbortController().signal);
  const previouslyAuthorized = await replyReady.promise;
  assert.equal(previouslyAuthorized.status, 200);
  const refused = await report.readInvestorReport(load, "7d", selected, new AbortController().signal);
  assert.equal(refused, "denied");
  pendingReply.resolve(previouslyAuthorized);
  assert.equal(await lateRead, "denied");
});
