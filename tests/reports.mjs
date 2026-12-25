// Customers and sales figures from the order record, on embedded PostgreSQL.
// Run with: node --test tests/reports.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createCustomer, createCustomerList, listCustomers, readCustomer, setBlock } from "../lib/server/customers.ts";
import { createCustomerExport, exportCustomers, exportStoreOrders, exportSupplierOrders } from "../lib/server/exports.ts";
import { bestSellers, factoryFigures, productFigures, shopperTotals, storeFigures,
  supplierFigures } from "../lib/server/reports.ts";
import { countVisit, createSoldRoute, createVisitLimit, createVisitRoute, unitsSold } from "../lib/server/visits.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

// The switches of lib/server/access-switches.ts, off by default: tests/access-switches.test.ts.
process.env.SOUQAK_PUBLIC_SALES = "1";
process.env.SOUQAK_CUSTOMER_LISTS = "1";

const vendorRights = ["vendor.catalog.read", "vendor.report.read", "vendor.customer.read",
  "vendor.customer.block", "vendor.customer.export", "vendor.order.export", "vendor.order.read"];

const alphabet = "0123456789abcdefghjkmnpqrstvwxyz";
let serial = 0;
function orderId() {
  let n = ++serial;
  let tail = "";
  for (let i = 0; i < 8; i++, n = Math.floor(n / 32)) tail = alphabet[n % 32] + tail;
  return "ord-260101-" + tail;
}

/** Today in Riyadh as a day number, and a moment on a day before it. */
const riyadhToday = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
const dayBefore = n => new Date(Date.parse(riyadhToday()) - n * 86_400_000).toISOString().slice(0, 10);
const noon = n => `${dayBefore(n)}T09:00:00Z`;

test("reports and customers", async t => {
  const app = await embeddedApp(t);
  const { admin, db, a, b } = app;
  await admin("UPDATE souqak.memberships SET permissions=$1", [vendorRights]);
  const people = { a: a.id, b: b.id };
  for (const key of ["c", "d", "e"]) {
    people[key] = "shopper-" + key;
    await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [people[key]]);
  }
  const names = { a: "Amal Ahmed", b: "Badr Saleh", c: "سارة محمد", d: "Dana Ali", e: "Eid Omar" };
  const cities = { a: "Riyadh", b: "Jeddah", c: "Riyadh", d: "Dammam", e: "Jeddah" };

  const member = (person, store, permissions = vendorRights) => ({
    accountId: person.id, merchantId: store,
    memberships: permissions.length ? [{ userId: person.id, merchantId: store, active: true, permissions }] : [],
    query: (sql, values) => db.query({ personId: person.id, businessId: store }, sql, values),
  });
  const shopA = member(a, "shop-a");
  const shopB = member(b, "shop-b");
  const ok = result => {
    assert.equal(result.ok, true, JSON.stringify(result));
    return result.value;
  };

  /** One paid order with one part in one store. */
  const sales = [];
  async function sale(who, store, at, status = "completed", quantity = 1, price = 101, extra = {}) {
    const id = orderId();
    const items = price * quantity;
    const shipping = extra.shipping ?? 0;
    const total = items + shipping;
    const product = store + "-cup";
    await admin(`INSERT INTO souqak.shopper_orders (id, account_id, request_key, request_digest,
        basket_revision, status, held_until, delivery, ship_to, bill_to, items_minor, savings_minor,
        discount_minor, shipping_minor, tax_minor, total_minor, placed_at, paid_at)
      VALUES ($1,$2,$3,'d',1,'paid',$4,'standard',$5::jsonb,$5::jsonb,$6,0,0,$7,0,$8,$4,$4)`,
    [id, people[who], randomUUID(), at, JSON.stringify({ name: names[who], city: extra.city ?? cities[who],
      phone: "+966500000000" }), items, shipping, total]);
    await admin(`INSERT INTO souqak.shopper_order_stores (order_id, merchant_id, store_name_ar, store_name_en,
        status, items_minor, savings_minor, discount_minor, shipping_minor, tax_minor, total_minor,
        expected_on, received_at, placed_at)
      VALUES ($1,$2,'s','s',$3,$4,0,0,$5,0,$6,'2026-12-30',$7,$8)`,
    [id, store, status, items, shipping, total, status === "completed" ? at : null, at]);
    await admin(`INSERT INTO souqak.shopper_order_lines (order_id, merchant_id, line, product_id, slug,
        name_ar, name_en, quantity, unit_price_minor, original_price_minor, discount_minor)
      VALUES ($1,$2,1,$3,$3,'كوب','Cup',$4,$5,$5,0)`, [id, store, extra.product ?? product, quantity, price]);
    await admin(`INSERT INTO souqak.shopper_order_payments (order_id, method, amount_minor, status, ended_at)
      VALUES ($1,'card',$2,'succeeded',$3)`, [id, total, at]);
    sales.push({ id, who, store, at, status, quantity, total });
    return id;
  }

  /** The same figure counted another way: from the list of sales made above. */
  const counted = (store, first, last) => {
    const inside = sales.filter(s => s.store === store && s.status !== "cancelled" && s.status !== "unpaid")
      .filter(s => {
        const day = new Date(Date.parse(s.at) + 3 * 3600_000).toISOString().slice(0, 10);
        return day >= first && day <= last;
      });
    return { sales: inside.reduce((sum, s) => sum + s.total, 0), orders: inside.length };
  };

  await sale("a", "shop-a", noon(1), "new", 2, 101, { shipping: 599 });
  await sale("a", "shop-a", noon(3), "completed");
  await sale("b", "shop-a", noon(2), "completed", 5);
  await sale("c", "shop-a", noon(5), "accepted", 1, 500);
  await sale("c", "shop-a", noon(10), "completed", 1, 300);
  await sale("d", "shop-a", noon(100), "completed", 3);
  await sale("e", "shop-a", noon(4), "cancelled", 9);
  await sale("a", "shop-b", noon(1), "completed", 7);

  await t.test("somebody whose only order was cancelled is no customer", async () => {
    const list = ok(await listCustomers(shopA, { size: "50" }));
    assert.deepEqual(list.items.map(c => c.name).sort(), [names.a, names.b, names.c, names.d].sort());
  });

  await t.test("every figure equals a count made another way", async () => {
    for (const days of [7, 30, 90]) {
      const seen = ok(await storeFigures(shopA, { days: String(days) }));
      const now = counted("shop-a", dayBefore(days - 1), dayBefore(0));
      const before = counted("shop-a", dayBefore(2 * days - 1), dayBefore(days));
      assert.deepEqual([seen.sales.minor, seen.orders.count], [now.sales, now.orders], "days " + days);
      assert.deepEqual([seen.sales.previousMinor, seen.orders.previousCount], [before.sales, before.orders]);
      assert.equal(seen.averageOrder.minor, Math.round(now.sales / now.orders));
      assert.equal(seen.days.length, days);
      assert.equal(seen.days.reduce((sum, d) => sum + d.salesMinor, 0), now.sales);
      assert.equal(seen.days.reduce((sum, d) => sum + d.orders, 0), now.orders);
      if (before.sales) {
        assert.equal(seen.sales.changePercent, Math.round((now.sales - before.sales) * 1000 / before.sales) / 10);
      } else assert.equal(seen.sales.changePercent, null);
    }
    const week = ok(await storeFigures(shopA, { days: "7" }));
    assert.deepEqual(week.states, { new: 1, accepted: 1, shipped: 0, completed: 2, cancelled: 1 });
    assert.deepEqual(week.allStates, { new: 1, accepted: 1, shipped: 0, completed: 4, cancelled: 1 });
    assert.equal(week.days.find(d => d.day === dayBefore(0)).salesMinor, 0, "a day without orders is 0");
    assert.equal(week.ordersToday, 0);
  });

  await t.test("a period without a period before has no change", async () => {
    const seen = ok(await storeFigures(shopA, { from: dayBefore(12), to: dayBefore(0) }));
    assert.deepEqual([seen.sales.changePercent, seen.orders.changePercent, seen.averageOrder.changePercent],
      [null, null, null]);
    assert.equal(seen.sales.previousMinor, 0);
    assert.equal(seen.averageOrder.previousMinor, null);
  });

  await t.test("23:30 UTC belongs to the next day in Riyadh", async () => {
    const day = dayBefore(40);
    const utc = new Date(Date.parse(day) - 1800_000).toISOString(); // 23:30 UTC on the day before
    await sale("c", "shop-a", utc, "completed", 1, 777);
    const own = ok(await storeFigures(shopA, { from: day, to: day }));
    assert.equal(own.sales.minor, 777);
    const before = ok(await storeFigures(shopA, { from: dayBefore(41), to: dayBefore(41) }));
    assert.equal(before.sales.minor, 0);
  });

  await t.test("another store's order changes nothing, and nobody else reads", async () => {
    const before = ok(await storeFigures(shopA, { days: "90" }));
    await sale("b", "shop-b", noon(2), "completed", 4);
    assert.deepEqual(ok(await storeFigures(shopA, { days: "90" })), before);

    for (const [actor, why] of [[member(b, "shop-a", []), "another store's member"],
      [member(a, "shop-a", ["vendor.catalog.read"]), "a member without the right"]]) {
      assert.deepEqual(await storeFigures(actor, {}), { ok: false, code: "denied" }, why);
      assert.deepEqual(await listCustomers(actor, {}), { ok: false, code: "denied" }, why);
      assert.deepEqual(await bestSellers(actor, {}), { ok: false, code: "denied" }, why);
    }
    // The database alone, without the server's check.
    await admin("UPDATE souqak.memberships SET permissions=ARRAY['vendor.catalog.read']::text[] WHERE user_id=$1", [a.id]);
    const forged = member(a, "shop-a");
    for (const ask of [() => storeFigures(forged, {}), () => listCustomers(forged, {}),
      () => bestSellers(forged, {}), () => productFigures(forged, "shop-a-cup", {})])
      assert.deepEqual(await ask(), { ok: false, code: "denied" });
    await admin("UPDATE souqak.memberships SET permissions=$1", [vendorRights]);
    assert.deepEqual(await storeFigures(member(b, "shop-a"), {}), { ok: false, code: "denied" });
    assert.deepEqual(await productFigures(shopA, "shop-b-cup", {}), { ok: false, code: "missing" });
  });

  await t.test("wrong input is answered by field", async () => {
    assert.deepEqual(await storeFigures(shopA, { days: "8" }),
      { ok: false, code: "invalid", errors: { days: "invalid" } });
    assert.deepEqual((await storeFigures(shopA, { from: "2026-02-30", to: dayBefore(0) })).errors, { from: "invalid" });
    assert.equal((await storeFigures(shopA, { from: dayBefore(0), to: dayBefore(3) })).ok, false);
    assert.equal((await storeFigures(shopA, { from: dayBefore(500), to: dayBefore(0) })).ok, false);
    assert.deepEqual((await bestSellers(shopA, { size: "51" })).errors, { size: "invalid" });
  });

  await t.test("best sellers are ranked by pieces, less what came back", async () => {
    await admin(`INSERT INTO souqak.products VALUES ('shop-a-pot','shop-a','shop-a-pot',true,'قدر','Pot',
      'c','d','cat','brand',900,900,4,'store',1)`);
    await sale("e", "shop-a", noon(6), "completed", 2, 900, { product: "shop-a-pot" });
    const seen = ok(await bestSellers(shopA, { days: "30" }));
    const lines = await admin(`SELECT l.product_id, sum(l.quantity)::int AS n,
        sum(l.unit_price_minor*l.quantity-l.discount_minor)::int AS total
      FROM souqak.shopper_order_lines l JOIN souqak.shopper_order_stores s USING (order_id, merchant_id)
      WHERE s.merchant_id='shop-a' AND s.status<>'cancelled' AND s.placed_at > now() - interval '30 days'
      GROUP BY 1 ORDER BY n DESC`);
    assert.deepEqual(seen.products.map(p => [p.productId, p.sold, p.totalMinor]),
      lines.map(l => [l.product_id, l.n, l.total]));
    assert.equal(seen.total, 2);

    await admin(`CREATE OR REPLACE FUNCTION souqak.returned_units(product text, store text, from_day date,
        to_day date) RETURNS integer LANGUAGE plpgsql STABLE AS
      $$ BEGIN RETURN CASE WHEN product = 'shop-a-cup' THEN 9 ELSE 0 END; END $$`);
    const after = ok(await bestSellers(shopA, { days: "30" }));
    assert.equal(after.products.find(p => p.productId === "shop-a-cup")?.sold, lines[0].n - 9);
    const one = ok(await productFigures(shopA, "shop-a-cup", { days: "30" }));
    assert.equal(one.sold, lines[0].n - 9);
    await admin(`CREATE OR REPLACE FUNCTION souqak.returned_units(product text, store text, from_day date,
        to_day date) RETURNS integer LANGUAGE plpgsql STABLE AS $$ BEGIN RETURN 0; END $$`);
  });

  await t.test("one product: sizes and colours, and 7, 30 and 90 days", async () => {
    await admin(`UPDATE souqak.shopper_order_lines SET option_id='red', option_ar='أحمر', option_en='Red'
      WHERE merchant_id='shop-a' AND product_id='shop-a-cup' AND quantity=5`);
    const one = ok(await productFigures(shopA, "shop-a-cup", { days: "7" }));
    assert.deepEqual(one.options, [{ optionId: "red", optionAr: "أحمر", optionEn: "Red", sold: 5, totalMinor: 505 }]);
    assert.equal(one.sold, 2 + 1 + 5 + 1);
    assert.equal(one.orders, 4);
    assert.equal(one.periods["7"].sold, one.sold);
    assert.equal(one.periods["30"].sold, one.sold + 1);
    assert.equal(one.periods["90"].sold, one.sold + 1 + 1);
  });

  let customerIds;
  await t.test("list, filters, counts and figures", async () => {
    const list = ok(await listCustomers(shopA, { size: "50" }));
    const byName = Object.fromEntries(list.items.map(c => [c.name, c]));
    customerIds = Object.fromEntries(Object.entries(names).map(([k, n]) => [k, byName[n]?.id]));
    assert.deepEqual([byName[names.a].orders, byName[names.a].spentMinor], [2, 2 * 101 + 599 + 101]);
    assert.equal(byName[names.a].lastOrderAt, noon(1).replace("Z", ".000Z"));
    assert.equal(byName[names.c].city, "Riyadh");
    const json = JSON.stringify(list);
    assert.ok(!json.includes(a.id) && !json.includes(b.id) && !json.includes("shopper-c"), "no account id");
    assert.ok(!json.includes("+966"), "no phone");

    const other = ok(await listCustomers(shopB, {}));
    const theirs = other.items.find(c => c.name === names.a);
    assert.notEqual(theirs.id, customerIds.a, "two stores cannot see that they have the same customer");
    assert.deepEqual(await readCustomer(shopB, customerIds.a, {}), { ok: false, code: "missing" });

    assert.deepEqual(ok(await listCustomers(shopA, { search: "سارة" })).items.map(c => c.name), [names.c]);
    assert.deepEqual(ok(await listCustomers(shopA, { search: "amal" })).items.map(c => c.name), [names.a]);
    assert.deepEqual(ok(await listCustomers(shopA, { city: "Jeddah" })).items.map(c => c.name).sort(),
      [names.b, names.e].sort());
    assert.deepEqual(list.cities, ["Dammam", "Jeddah", "Riyadh"]);
    const inactive = ok(await listCustomers(shopA, { state: "inactive" }));
    assert.deepEqual(inactive.items.map(c => c.name), [names.d]);
    assert.deepEqual(inactive.counts, { all: 5, active: 4, inactive: 1, blocked: 0 });
    assert.deepEqual(list.figures, { all: 5, active: 4, newThisMonth: list.figures.newThisMonth,
      ordersPerCustomer: Math.round(sales.filter(s => s.store === "shop-a" && s.status !== "cancelled").length * 100 / 5) / 100 });
    const pages = [1, 2, 3].map(async page => ok(await listCustomers(shopA, { size: "2", page: String(page) })));
    const all = (await Promise.all(pages)).flatMap(p => p.items.map(c => c.id));
    assert.equal(new Set(all).size, 5);
  });

  await t.test("one customer, with this store's orders only", async () => {
    const one = ok(await readCustomer(shopA, customerIds.a, {}));
    assert.equal(one.orderTotal, 2);
    assert.deepEqual(one.orderList.map(o => o.totalMinor), [2 * 101 + 599, 101]);
    assert.deepEqual([one.phone, one.email, one.picture], ["hidden", "hidden", "hidden"]);
    assert.ok(!JSON.stringify(one).includes("+966"));
    assert.deepEqual(await readCustomer(shopA, randomUUID(), {}), { ok: false, code: "missing" });
  });

  await t.test("block and unblock, with history, the version and may_order_from", async () => {
    const may = async (account, store) => (await admin("SELECT souqak.may_order_from($1,$2) AS v", [account, store]))[0].v;
    assert.equal(await may(a.id, "shop-a"), true);
    const reason = { action: "block", reason: "Test reason", revision: "1" };
    assert.deepEqual(await setBlock(member(a, "shop-a", ["vendor.customer.read"]), customerIds.a, reason),
      { ok: false, code: "denied" });
    assert.deepEqual(await setBlock(shopB, customerIds.a, reason), { ok: false, code: "missing" });
    assert.deepEqual((await setBlock(shopA, customerIds.a, { action: "block", revision: "1" })).errors,
      { reason: "required" });
    assert.equal(await may(a.id, "shop-a"), true);

    assert.deepEqual(ok(await setBlock(shopA, customerIds.a, reason)), { id: customerIds.a, blocked: true, revision: "2" });
    assert.equal(await may(a.id, "shop-a"), false);
    assert.equal(await may(a.id, "shop-b"), true, "only in this store");
    assert.equal(await may(b.id, "shop-a"), true);
    assert.equal(ok(await setBlock(shopA, customerIds.a, reason)).revision, "2", "the double click");
    assert.deepEqual(await setBlock(shopA, customerIds.a, { ...reason, reason: "Another" }),
      { ok: false, code: "stale", revision: "2" });
    assert.equal(ok(await readCustomer(shopA, customerIds.a, {})).blockReason, "Test reason");
    assert.equal(ok(await listCustomers(shopA, { state: "blocked" })).total, 1);

    assert.deepEqual(ok(await setBlock(shopA, customerIds.a, { action: "unblock", revision: "2" })),
      { id: customerIds.a, blocked: false, revision: "3" });
    assert.equal(await may(a.id, "shop-a"), true);
    const history = await admin("SELECT actor, action, reason FROM souqak.store_customer_history ORDER BY id");
    assert.deepEqual(history.map(h => [h.actor, h.action, h.reason]),
      [[a.id, "block", "Test reason"], [a.id, "unblock", null]]);
  });
  await t.test("number sold, for everybody, of open shops only", async () => {
    const guest = (sql, values) => db.query(null, sql, values);
    const sold = ok(await unitsSold(guest, ["shop-a-cup", "shop-a-pot", "shop-a-draft", "none-such"]));
    const count = slug => admin(`SELECT coalesce(sum(l.quantity),0)::int AS n FROM souqak.shopper_order_lines l
      JOIN souqak.shopper_order_stores s USING (order_id, merchant_id)
      WHERE l.product_id=$1 AND s.status<>'cancelled'`, [slug]).then(r => r[0].n);
    assert.deepEqual(sold, { "shop-a-cup": await count("shop-a-cup"), "shop-a-pot": await count("shop-a-pot") });
    await admin("UPDATE souqak.stores SET active=false WHERE id='shop-a'");
    assert.deepEqual(ok(await unitsSold(guest, ["shop-a-cup"])), {});
    await admin("UPDATE souqak.stores SET active=true WHERE id='shop-a'");
    assert.equal((await unitsSold(guest, Array(101).fill("a"))).ok, false);
    assert.equal((await unitsSold(guest, "shop-a-cup")).ok, false);
  });

  await t.test("visits count openings, without members of the store, and one caller is limited", async () => {
    const guest = (sql, values) => db.query(null, sql, values);
    const person = (p, store) => (sql, values) => db.query({ personId: p.id, businessId: store }, sql, values);
    ok(await countVisit(guest, "product", "shop-a-cup"));
    ok(await countVisit(person(b), "product", "shop-a-cup"));
    ok(await countVisit(person(a), "product", "shop-a-cup"));
    assert.equal(ok(await productFigures(shopA, "shop-a-cup", {})).visits, 2, "a member is not counted");
    assert.deepEqual(await countVisit(guest, "product", "shop-a-draft"), { ok: false, code: "missing" });
    assert.deepEqual(await countVisit(guest, "store", "no-such-page"), { ok: false, code: "missing" });
    // Stand-ins: publishing a real store page is tested in tests/store-settings.mjs.
    await admin(`CREATE OR REPLACE FUNCTION souqak.store_of_handle(wanted text) RETURNS text LANGUAGE sql AS
      $$ SELECT CASE WHEN wanted = 'page-a' THEN 'shop-a' END $$`);
    await admin(`CREATE OR REPLACE FUNCTION souqak.live_page(owner_id text) RETURNS jsonb LANGUAGE sql AS
      $$ SELECT '{}'::jsonb $$`);
    ok(await countVisit(guest, "store", "page-a"));
    assert.equal(ok(await storeFigures(shopA, {})).storeVisits, 1);
    const stored = JSON.stringify([await admin("SELECT * FROM souqak.product_visits"),
      await admin("SELECT * FROM souqak.store_visits")]);
    assert.ok(!stored.includes(a.id) && !stored.includes(b.id), "no person is stored");

    let now = 0;
    const counts = createVisitLimit(() => now, { samePageMs: 10, windowMs: 100, perWindow: 3, callers: 5 });
    assert.deepEqual([counts("x", "p"), counts("x", "p"), counts("y", "p")], [true, false, true]);
    now = 10;
    assert.deepEqual([counts("x", "p"), counts("x", "q"), counts("x", "r")], [true, true, false]);
    now = 110;
    assert.equal(counts("x", "r"), true);
  });

  await t.test("the person's own totals", async () => {
    const person = p => ({ accountId: p.id, query: (sql, values) => db.query({ personId: p.id }, sql, values) });
    const mine = sales.filter(s => s.who === "a" && s.status !== "cancelled");
    assert.deepEqual(ok(await shopperTotals(person(a))), { currency: "SAR",
      paidMinor: mine.reduce((sum, s) => sum + s.total, 0),
      productsBought: mine.reduce((sum, s) => sum + s.quantity, 0) });
  });

  await t.test("exports: what the person sees, harmless in a spreadsheet, and written down", async () => {
    await admin(`UPDATE souqak.shopper_orders SET ship_to = ship_to || '{"name":"=HYPERLINK(1)","city":"+x"}'
      WHERE account_id='shopper-d'`);
    const out = ok(await exportCustomers(shopA, { language: "en" }));
    assert.equal(out.csv[0], "\uFEFF");
    assert.equal(out.csv.split("\r\n")[0], "\uFEFFCustomer,City,Number of orders,Total spent (SAR),Last order,Status");
    assert.ok(out.csv.includes("\r\n'=HYPERLINK(1),'+x,"));
    assert.ok(out.csv.includes(names.c) && !out.csv.includes("+966"));
    assert.deepEqual([out.rows, out.limited], [5, false]);
    assert.equal(ok(await exportCustomers(shopA, { city: "Jeddah" })).rows, 2);

    const orders = ok(await exportStoreOrders(shopA, { language: "en", status: "processing" }));
    assert.equal(orders.rows, sales.filter(s => s.store === "shop-a" && s.status === "accepted").length);
    assert.equal(ok(await exportStoreOrders(shopA, { search: "amal" })).rows, 2);
    assert.equal((await exportStoreOrders(shopA, { status: "unpaid" })).ok, false);

    await admin("UPDATE souqak.report_settings SET export_rows=2");
    const cut = ok(await exportCustomers(shopA, {}));
    assert.deepEqual([cut.rows, cut.limited, cut.csv.split("\r\n").length], [2, true, 4]);
    await admin("UPDATE souqak.report_settings SET export_rows=10000");

    for (const actor of [member(a, "shop-a", ["vendor.customer.read", "vendor.order.read", "vendor.report.read"]),
      member(b, "shop-a", [])]) {
      assert.deepEqual(await exportCustomers(actor, {}), { ok: false, code: "denied" });
      assert.deepEqual(await exportStoreOrders(actor, {}), { ok: false, code: "denied" });
    }
    // The database alone.
    await admin(`UPDATE souqak.memberships SET permissions=ARRAY['vendor.customer.read']::text[] WHERE user_id=$1`, [a.id]);
    assert.deepEqual(await exportCustomers(shopA, {}), { ok: false, code: "denied" });
    await admin("UPDATE souqak.memberships SET permissions=$1", [vendorRights]);

    const log = await admin("SELECT what, row_count, actor FROM souqak.export_log ORDER BY id");
    assert.deepEqual(log.map(l => [l.what, l.row_count]),
      [["customers", 5], ["customers", 2], ["orders", 1], ["orders", 2], ["customers", 2]]);
    assert.ok(log.every(l => l.actor === a.id));
  });

  const supplierRights = ["supplier.report.read", "supplier.order.export"];
  await t.test("figures and list of a supplier, from accepted quotes", async () => {
    await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ('sup-1',true,'supplier','Supplier One')");
    await admin("INSERT INTO souqak.memberships VALUES ($1,'sup-1',true,$2)", [a.id, supplierRights]);
    const supplier = member(a, "sup-1", supplierRights);
    let n = 0;
    async function quote(daysAgo, state, product, quantity, price, nameAr = "ق", nameEn = product) {
      const id = `q-2026-${String(++n).padStart(5, "0")}`;
      const total = quantity * price;
      const order = "so-" + id.slice(2);
      const at = noon(daysAgo);
      if (state === "accepted") await admin("INSERT INTO souqak.orders VALUES ($1,'sup-1','pending')", [order]);
      await admin(`INSERT INTO sourcing.quotes (id, vendor_id, supplier_id, started_by, state, version,
          closed_at, closed_by, order_id) VALUES ($1,'shop-a','sup-1','vendor',$2,1,$3,$4,$5)`,
      [id, state, state === "accepted" ? at : null, state === "accepted" ? "vendor" : null,
        state === "accepted" ? order : null]);
      await admin(`INSERT INTO sourcing.versions (quote_id, version, notes, valid_until, delivery_days_min,
          delivery_days_max, subtotal_halalas, discount_halalas, shipping_halalas, total_halalas)
        VALUES ($1,1,'','2027-01-01',1,2,$2,0,0,$2)`, [id, total]);
      await admin(`INSERT INTO sourcing.lines (quote_id, version, position, product_id, name_ar, name_en,
          quantity, unit_price_halalas, total_halalas) VALUES ($1,1,1,$2,$6,$7,$3,$4,$5)`,
      [id, product, quantity, price, total, nameAr, nameEn]);
      await admin("UPDATE sourcing.versions SET sent_at=$2 WHERE quote_id=$1", [id, at]);
    }
    await quote(1, "accepted", "cloth", 10, 500);
    await quote(2, "accepted", "thread", 30, 10);
    await quote(9, "accepted", "cloth", 5, 500);
    await quote(1, "offered", "cloth", 100, 500);
    const seen = ok(await supplierFigures(supplier, { days: "7" }));
    assert.deepEqual([seen.sales.minor, seen.orders.count, seen.sales.previousMinor], [5300, 2, 2500]);
    assert.equal(seen.sales.changePercent, 112);
    assert.deepEqual(seen.bestSellers.map(p => [p.productId, p.sold, p.totalMinor]),
      [["thread", 30, 300], ["cloth", 10, 5000]]);
    const out = ok(await exportSupplierOrders(supplier, { language: "en" }));
    assert.deepEqual([out.rows, out.csv.includes("Supplier One"), out.csv.includes("thread x30")], [3, false, true]);
    // Named in Arabic only: the English file says that name, never an empty one.
    await quote(3, "accepted", "cup", 7, 10, "كوب", "");
    assert.ok(ok(await exportSupplierOrders(supplier, { language: "en" })).csv.includes("كوب x7"));
    assert.equal(ok(await exportSupplierOrders(supplier, { search: "so-2026-00002" })).rows, 1);
    assert.deepEqual(await supplierFigures(member(a, "sup-1", ["supplier.order.export"]), {}),
      { ok: false, code: "denied" });
    assert.deepEqual(await supplierFigures(shopA, {}), { ok: false, code: "denied" });
    assert.deepEqual(await supplierFigures(member(b, "sup-1", []), {}), { ok: false, code: "denied" });
  });

  await t.test("figures of a factory, from the requests that reached it", async () => {
    await admin("INSERT INTO souqak.stores (id, active, kind) VALUES ('fac-1',true,'factory'), ('fac-2',true,'factory')");
    await admin("INSERT INTO souqak.memberships VALUES ($1,'fac-1',true,ARRAY['factory.report.read'])", [b.id]);
    const factory = member(b, "fac-1", ["factory.report.read"]);
    async function request(type, quantity, status, store = "fac-1") {
      const id = randomUUID();
      const label = JSON.stringify({ ar: type, en: type });
      await admin(`INSERT INTO manufacturing.requests (id, merchant_id, status, factories, category,
          product_type, quantity, packaging, speed, sent_at)
        VALUES ($1,'sup-1','sent',ARRAY['f'],$2::jsonb,$2::jsonb,$3,'none','normal',now())`, [id, label, quantity]);
      await admin(`INSERT INTO manufacturing.offers (request_id, factory_id, factory, status, reason)
        VALUES ($1,$2,'{}',$3,$4)`, [id, store, status, status === "rejected" ? "no" : null]);
    }
    await request("Shirt", 100, "new");
    await request("Shirt", 200, "rejected");
    await request("Bag", 500, "review");
    await request("Hat", 9000, "new", "fac-2");
    const seen = ok(await factoryFigures(factory, {}));
    assert.equal(seen.total, 3);
    assert.deepEqual([seen.states.new, seen.states.review, seen.states.rejected, seen.states.quoted], [1, 1, 1, 0]);
    assert.deepEqual(seen.mostRequested.map(m => [m.productType.en, m.requests, m.units]),
      [["Shirt", 2, 300], ["Bag", 1, 500]]);
    assert.deepEqual(await factoryFigures(shopA, {}), { ok: false, code: "denied" });
  });
  await t.test("a block that cannot write its history changes nothing", async () => {
    await admin(`CREATE FUNCTION public.fail() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'no'; END $$;`);
    await admin(`CREATE TRIGGER fail BEFORE INSERT ON souqak.store_customer_history
      FOR EACH ROW EXECUTE FUNCTION public.fail()`);
    const before = ok(await readCustomer(shopA, customerIds.b, {}));
    const result = await setBlock(shopA, customerIds.b, { action: "block", reason: "r", revision: before.revision });
    assert.deepEqual(result, { ok: false, code: "unavailable" });
    assert.deepEqual(ok(await readCustomer(shopA, customerIds.b, {})), before);
    await admin("DROP TRIGGER fail ON souqak.store_customer_history");
  });

  await t.test("the routes: signed out, another origin, the answer form", async () => {
    const origin = "http://localhost:3000";
    const request = (path, init = {}) => new Request(origin + path,
      { ...init, headers: { host: "localhost:3000", origin, "content-type": "application/json", ...init.headers } });
    const list = createCustomerList(() => shopA, origin);
    const read = await list(request("/x?size=2&state=active"));
    assert.equal(read.status, 200);
    assert.equal((await read.json()).result.items.length, 2);
    assert.equal((await list(request("/x?nonsense=1"))).status, 400);
    assert.equal((await createCustomerList(() => null, origin)(request("/x"))).status, 401);
    assert.equal((await createCustomerList(() => member(b, "shop-a", []), origin)(request("/x"))).status, 403);
    const post = { method: "POST", body: JSON.stringify({ action: "block", reason: "r", revision: "1" }) };
    const one = createCustomer(() => shopA, origin);
    assert.equal((await one(request("/x", { ...post, headers: { origin: "https://other.example" } }), customerIds.b)).status, 403);
    assert.equal((await one(request("/x", post), "nonsense")).status, 404);
    const out = createCustomerExport(() => shopA, origin);
    assert.equal((await out(request("/x"))).status, 405);
    const taken = await out(request("/x", { method: "POST", body: "{}" }));
    assert.match((await taken.json()).result.filename, /^customers-\d{4}-\d{2}-\d{2}\.csv$/);

    const guest = (sql, values) => db.query(null, sql, values);
    const sold = await createSoldRoute(guest, origin)(request("/x?slugs=shop-a-cup,shop-a-pot"));
    assert.deepEqual(Object.keys((await sold.json()).result).sort(), ["shop-a-cup", "shop-a-pot"]);
    const visit = createVisitRoute(async () => ({ query: guest, address: "203.0.113.9" }), origin, createVisitLimit());
    const before = (await admin("SELECT coalesce(sum(visits),0)::int AS n FROM souqak.product_visits"))[0].n;
    for (let i = 0; i < 3; i++) {
      const answered = await visit(request("/x", { method: "POST",
        body: JSON.stringify({ kind: "product", name: "shop-a-cup" }) }));
      assert.equal(answered.status, 200);
    }
    const after = (await admin("SELECT sum(visits)::int AS n FROM souqak.product_visits"))[0].n;
    assert.equal(after - before, 1, "the same caller counts once");
  });
});
