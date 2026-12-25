// What the store's home (V010, V053) shows of each answer of the database, and its words. The answers here are written
// by hand. The real ones are tested where they are made: tests/store-orders.mjs, money.mjs, reports.mjs, store-opening.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Member } from "../lib/server/request.ts";
import { ago, lastYear, readHome, settingUp, since, stepsLeft, type Home } from "../lib/vendor-home.ts";

const rights = ["vendor.setup.read", "vendor.order.read", "vendor.money.read", "vendor.catalog.read", "vendor.report.read", "vendor.store.read"];
const answers: Record<string, unknown> = {
  "read_opening": { outcome: "ok", opening: { open: false, openedAt: null, missing: ["product", "plan"] } },
  "search_store_orders": { outcome: "ok", page: { page: 1, size: 5, total: 1, from: null, to: null, counts: { new: 1 }, all: { new: 1, shipped: 2 }, orders: [{ id: "ord-251225-7k3m9qab", stage: "new", lines: [] }] } },
  "money_overview": { outcome: "ok", overview: { simulated: true, availableMinor: 120_000, onTheWayMinor: 4_500, inTransferMinor: 320_000, earnedMinor: 7, previousEarnedMinor: null } },
  "list_products": { outcome: "ok", store: {}, items: [], total: 0, counts: { all: 65, published: 3 }, categories: [] },
  "report_store_figures": { outcome: "ok", figures: { sales: { minor: 523_000 } } },
  "read_store_page": { outcome: "ok", revision: "3", live: null, history: [], versions: [], page: { profile: { contact: { phone: null, email: "store@example.com" } } } },
  "list_notifications": { outcome: "ok", items: [{ id: "n1", topic: "orders" }], next: null, unread: 1 },
};
const asked: { sql: string; values: unknown[] }[] = [];
const person = (permissions: string[], changed: Record<string, unknown> = {}) => ({
  accountId: "person-1", merchantId: "shop-a", memberships: [{ userId: "person-1", merchantId: "shop-a", active: true, permissions }],
  query: async (sql: string, values: unknown[]) => {
    asked.push({ sql, values });
    const name = Object.keys(answers).find(key => sql.includes(key));
    assert.ok(name, "an unknown call: " + sql);
    const answer = name in changed ? changed[name] : answers[name];
    if (answer instanceof Error) throw answer;
    return { rows: [{ answer }] };
  },
}) as unknown as Member;
const now = Date.parse("2026-12-25T22:30:00Z"); // The 26th in Riyadh.

test("every part shows the number of its own answer", async () => {
  asked.length = 0;
  const home = await readHome(person(rights), now);
  assert.deepEqual(home.opening, { value: { open: false, openedAt: null, missing: ["product", "plan"] } });
  assert.deepEqual(home.orders.value?.all, { new: 1, shipped: 2 });
  assert.equal(home.orders.value?.orders.length, 1);
  assert.deepEqual(home.money, { value: { available: 120_000, onTheWay: 4_500, inTransfer: 320_000, simulated: true } });
  assert.deepEqual([home.products, home.sales, home.email], [{ value: 65 }, { value: 523_000 }, { value: "store@example.com" }]);
  assert.equal(home.notices.value?.[0]?.id, "n1");
  // Sales are of one year, today in Riyadh included, and the notices of this store alone.
  assert.deepEqual(asked.find(({ sql }) => sql.includes("report_store_figures"))?.values, [JSON.stringify({ from: "2025-12-27", to: "2026-12-26" })]);
  assert.equal(asked.find(({ sql }) => sql.includes("list_notifications"))?.values[0], "shop-a");
});

test("a part without its right is refused, asks nothing, and leaves the others alone", async () => {
  const parts: [keyof Home, string, string][] = [["opening", "vendor.setup.read", "read_opening"], ["orders", "vendor.order.read", "search_store_orders"], ["money", "vendor.money.read", "money_overview"],
    ["products", "vendor.catalog.read", "list_products"], ["sales", "vendor.report.read", "report_store_figures"], ["email", "vendor.store.read", "read_store_page"]];
  for (const [part, right, call] of parts) {
    asked.length = 0;
    const home = await readHome(person(rights.filter(name => name !== right)), now);
    assert.deepEqual(home[part], { why: "denied" }, part);
    assert.ok(!asked.some(({ sql }) => sql.includes(call)), part + " was asked for");
    assert.deepEqual(Object.values(home).filter(({ why }) => why).length, 1, part + " took another part with it");
  }
});

test("a part that breaks is named as failed, never as 0, and leaves the others alone", async t => {
  t.mock.method(console, "error", () => undefined);
  const names: Record<keyof Home, string> = { opening: "read_opening", orders: "search_store_orders", money: "money_overview", products: "list_products", sales: "report_store_figures",
    email: "read_store_page", notices: "list_notifications" };
  for (const [part, name] of Object.entries(names) as [keyof Home, string][])
    for (const broken of [new Error("gone"), { outcome: "unavailable" }, null]) {
      const home = await readHome(person(rights, { [name]: broken }), now);
      assert.deepEqual(home[part], { why: "failed" }, part);
      assert.equal(Object.entries(home).filter(([key, { why }]) => key !== part && why).length, 0, part + " took another part with it");
    }
  // An answer without its content breaks outside the reads.
  assert.deepEqual((await readHome(person(rights, { list_products: { outcome: "ok" } }), now)).products, { why: "failed" });
  const home = await readHome(person(rights, { money_overview: { outcome: "denied" }, read_store_page: { ...answers.read_store_page as object, page: null } }), now);
  assert.deepEqual([home.money, home.email], [{ why: "denied" }, { value: null }]);
});

test("the set-up look ends with the first opening", () => {
  const opening = (open: boolean, openedAt: string | null) => ({ opening: { value: { open, openedAt, missing: [] } } });
  assert.equal(settingUp(opening(false, null), true), true);
  assert.equal(settingUp(opening(true, "2026-12-01T08:00:00Z"), true), false);
  // A store from before openings were kept, one that Souqak has stopped, and one that could not be read.
  assert.equal(settingUp(opening(true, null), true), false);
  assert.equal(settingUp(opening(false, null), false), false);
  assert.equal(settingUp(opening(false, "2026-12-01T08:00:00Z"), true), false);
  assert.equal(settingUp({ opening: { why: "failed" } }, true), false);
});

test("times and counts read as a person says them", () => {
  const before = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  assert.deepEqual([0, 1, 2, 5, 60, 180, 1440, 2 * 1440, 6 * 1440].map(minutes => ago(before(minutes), now, "ar")),
    ["الآن", "منذ دقيقة واحدة", "منذ دقيقتين", "منذ 5 دقائق", "منذ ساعة واحدة", "منذ 3 ساعات", "منذ يوم واحد", "منذ يومين", "منذ 6 أيام"]);
  assert.deepEqual([0, 1, 5, 120, 1440].map(minutes => ago(before(minutes), now, "en")), ["Just now", "1 minute ago", "5 minutes ago", "2 hours ago", "1 day ago"]);
  assert.equal(ago(before(7 * 1440), now, "en"), "19 December 2026");
  // The clock of the database may be a little ahead of this one.
  assert.equal(ago(before(-1), now, "en"), "Just now");
  assert.deepEqual([since("2026-09-30T22:00:00Z", "ar"), since("2026-09-30T22:00:00Z", "en")], ["منذ أكتوبر 2026", "Since October 2026"]);
  assert.deepEqual([1, 2, 5].map(count => stepsLeft(count, "ar").split(" لتفتح")[0]), ["بقيت خطوة واحدة", "بقيت خطوتان", "بقيت 5 خطوات"]);
  assert.match(stepsLeft(1, "en"), /^1 step is left/);
  assert.deepEqual(lastYear(Date.parse("2028-03-01T00:00:00Z")), { from: "2027-03-03", to: "2028-03-01" });
});
