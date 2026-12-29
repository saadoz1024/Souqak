// Run with: node --test tests/ven-004-orders.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { findStoreOrders } from "../lib/server/orders.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";
import { good } from "./fixtures/supplier-orders.mjs";
import { addVendorOrders } from "./fixtures/vendor-orders.mjs";

const counts = (n = 0, processing = 0, completed = 0, cancelled = 0) =>
  ({ new: n, processing, completed, cancelled });

test("VEN-004 searches stored vendor orders", async t => {
  const app = await embeddedApp(t);
  const { now, orders: o, seller, otherSeller, snapshot, revoke, stillSignedIn } = await addVendorOrders(app);
  const week = [o.completed, o.multi, o.shipped, o.cancelled, o.first7];
  const month = [...week, o.before7, o.first30];
  const quarter = [...month, o.before30, o.first90];
  const allOak = [o.completed, o.multi, o.first7, o.before7, o.first30, o.before30, o.first90, o.before90];

  const list = (input, member = seller) => findStoreOrders(member, { size: "20", ...input }, now);
  const ids = result => result.orders.map(order => order.id);
  function checkCounts(actual, expected) {
    assert.deepEqual(actual, { all: Object.values(expected).reduce((sum, n) => sum + n, 0), ...expected });
  }
  async function check(input, expected, expectedCounts, member) {
    const result = await good(list(input, member));
    assert.deepEqual(ids(result), expected);
    assert.equal(result.total, expected.length);
    checkCounts(result.counts, expectedCounts);
    return result;
  }
  const before = await snapshot();

  await t.test("without a period the list is all time, like period=all", async () => {
    const everything = [...quarter, o.before90];
    await check({}, everything, counts(6, 2, 1, 1));
    await check({ period: "all" }, everything, counts(6, 2, 1, 1));
  });

  await t.test("periods start at midnight in Riyadh and count today", async () => {
    for (const [period, expected, n] of [
      ["7d", week, 1], ["30d", month, 3], ["90d", quarter, 5],
    ]) {
      const result = await good(list({ period }));
      assert.deepEqual(ids(result), expected, period);
      assert.equal(result.total, expected.length);
      checkCounts(result.counts, counts(n, 2, 1, 1));
    }
  });

  await t.test("a figure for all time equals the rows its link opens", async () => {
    const { counts: figures } = await good(list({ period: "all", size: "1" }));
    for (const status of ["new", "processing", "completed", "cancelled"]) {
      const opened = await good(list({ period: "all", status }));
      assert.deepEqual([opened.total, opened.orders.length], [figures[status], figures[status]], status);
    }
    await check({ period: "all", search: "oak" }, allOak, counts(6, 1, 1));
  });

  await t.test("invalid input is refused by field and never reaches the database", async () => {
    const closed = { ...seller, query: () => assert.fail("invalid input was sent to the database") };
    for (const [input, errors] of [
      [{ status: "accepted" }, { status: "invalid" }], [{ status: "unpaid" }, { status: "invalid" }],
      [{ period: "14d" }, { period: "invalid" }], [{ period: "toString" }, { period: "invalid" }],
      [{ search: "a".repeat(101) }, { search: "too_long" }], [{ search: "a\0" }, { search: "invalid" }],
      [{ search: ["oak"] }, { search: "invalid" }], [{ page: "0" }, { page: "invalid" }],
      [{ size: "51" }, { size: "invalid" }],
    ]) {
      const result = await list(input, closed);
      assert.deepEqual([result.ok, result.code, result.errors], [false, "invalid", errors]);
    }
  });

  await t.test("every status selects its stored parts while counts ignore status", async () => {
    const expectedCounts = counts(1, 2, 1, 1);
    for (const [status, expected] of [
      ["new", [o.first7]], ["processing", [o.multi, o.shipped]],
      ["completed", [o.completed]], ["cancelled", [o.cancelled]],
    ]) {
      await check({ period: "7d", status }, expected, expectedCounts);
    }
  });

  await t.test("searches order number, both stored names, and literal punctuation", async () => {
    const period = "7d";
    const number = "#" + o.multi.toUpperCase();
    for (const search of [number, number.slice(1)]) {
      await check({ period, search }, [o.multi], counts(0, 1));
    }
    for (const search of ["oAk", "بلوط"]) {
      await check({ period, search }, [o.completed, o.multi, o.first7], counts(1, 1, 1));
    }
    for (const search of ["50%_", "%_", "_"]) {
      await check({ period, search }, [o.shipped], counts(0, 1));
    }
    // Marks, letter forms and Arabic digits make no difference, and quotes are only text.
    await check({ period, search: "بَلُّوط" }, [o.completed, o.multi, o.first7], counts(1, 1, 1));
    await check({ period, search: "٥٠%" }, [o.shipped], counts(0, 1));
    await check({ period, search: "oak' OR '1'='1" }, [], counts());
    await check({ period, search: "#" }, week, counts(1, 2, 1, 1));
    await check({ period, search: "50AX" }, [o.cancelled], counts(0, 0, 0, 1));
    await check({ period, status: "new", search: "50%_" }, [], counts(0, 1));
    await check({ period, search: "nonexistent test product" }, [], counts());
    await check({ period: "all", search: "#" + o.unpaid }, [], counts());
  });

  await t.test("filters before paging and keeps totals and counts on empty pages", async () => {
    const input = { period: "30d", search: "oak", status: "new", size: "1" };
    const expected = [o.first7, o.before7, o.first30];
    for (const page of [1, 2, 3, 4]) {
      const result = await good(list({ ...input, page: String(page) }));
      assert.deepEqual([result.page, result.size, result.total], [page, 1, 3]);
      assert.deepEqual(ids(result), expected.slice(page - 1, page));
      checkCounts(result.counts, counts(3, 1, 1));
    }
  });

  await t.test("isolates stores even when they share an order number", async () => {
    const period = "7d";
    const search = "#" + o.multi;
    const a = await check({ period, search }, [o.multi], counts(0, 1));
    const b = await check({ period, search }, [o.multi], counts(1), otherSeller);
    assert.deepEqual(a.orders[0].lines.map(line => line.slug), ["shop-a-cup", "ven-fixture-lamp"]);
    assert.deepEqual(b.orders[0].lines.map(line => line.slug), ["shop-b-cup"]);
    await check({ period, search: "linen" }, [], counts());
    await check({ period, search: "oak" }, [], counts(), otherSeller);
    await check({ period, search: "linen" }, [o.multi, o.otherOnly], counts(2), otherSeller);
    await check({ period, search: "#" + o.otherOnly }, [], counts());
  });

  await t.test("only the app's role may run the function, and PUBLIC may not", async () => {
    // A new role has only what PUBLIC has.
    await app.admin("CREATE ROLE outsider");
    const mayRun = async role => (await app.admin(`SELECT has_function_privilege($1,
      'souqak.find_store_orders(text,text,date,integer,integer)', 'EXECUTE') AS may`, [role]))[0].may;
    assert.equal(await mayRun("sq_app"), true);
    for (const role of ["outsider", "sq_guest", "sq_shopper", "sq_member"]) assert.equal(await mayRun(role), false, role);
  });

  await t.test("requires both rights in the service and rechecks it in SQL after sign-in", async () => {
    const without = right => ({
      ...seller,
      memberships: seller.memberships.map(member => ({
        ...member, permissions: member.permissions.filter(p => p !== right),
      })),
      query: () => assert.fail("denial without a service grant should precede SQL"),
    });
    const input = { period: "all", search: "#" + o.multi };
    for (const right of ["vendor.order.read", "vendor.catalog.read"])
      assert.deepEqual(await list(input, without(right)), { ok: false, code: "denied" }, right);

    let reads = 0;
    const signedIn = {
      ...seller,
      query: (...args) => { reads++; return seller.query(...args); },
    };
    await check(input, [o.multi], counts(0, 1), signedIn);
    await app.admin("UPDATE souqak.memberships SET permissions=array_remove(permissions,'vendor.catalog.read') WHERE user_id=$1",
      [seller.accountId]);
    assert.deepEqual(await list(input, signedIn), { ok: false, code: "denied" }, "the order right only");
    await app.admin("UPDATE souqak.memberships SET permissions=permissions || '{vendor.catalog.read}' WHERE user_id=$1",
      [seller.accountId]);
    const previousReads = reads;
    await revoke();
    assert.ok(stillSignedIn(), "withdrawing one grant did not sign out the seller");
    assert.deepEqual(await list(input, signedIn), { ok: false, code: "denied" });
    assert.ok(reads > previousReads, "the database checked the withdrawn grant despite cached claims");
  });

  assert.deepEqual(await snapshot(), before, "search, paging and denied requests changed no order state");
});
