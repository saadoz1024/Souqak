// Investors: consent, figures, comparison, market, enquiries and chat, on embedded PostgreSQL.
// Run with: node --test tests/investors.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { test } from "node:test";
import { compareStores, createInvestorEnquiries, exportReport, investorStore, investorStores, listEnquiries, readConsent, sendEnquiry,
  setConsent, stepEnquiry, takesInvestors } from "../lib/server/investor.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

void PGlite;
// The switches of lib/server/access-switches.ts, off by default: tests/access-switches.test.ts.
process.env.SOUQAK_PUBLIC_STORES = "1";
process.env.SOUQAK_INVESTOR_FIGURES = "1";
process.env.SOUQAK_MESSAGES = "1";
const storeRights = ["vendor.investment.read", "vendor.investment.answer", "vendor.investment.consent",
  "business.message.read", "business.message.send"];
const investorRights = ["investor.store.read", "investor.compare", "investor.enquiry.write",
  "investor.report.export", "investor.watchlist.own", "business.message.read", "business.message.send"];

const alphabet = "0123456789abcdefghjkmnpqrstvwxyz";
let serial = 0;
function orderId() {
  let n = ++serial;
  let tail = "";
  for (let i = 0; i < 8; i++, n = Math.floor(n / 32)) tail = alphabet[n % 32] + tail;
  return "ord-260101-" + tail;
}
const riyadhToday = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
const dayOf = ms => new Date(ms).toISOString().slice(0, 10);
// The last Saturday that is over in Riyadh, counted without the database.
const yesterday = Date.parse(riyadhToday()) - 86_400_000;
const saturday = yesterday - ((new Date(yesterday).getUTCDay() + 1) % 7) * 86_400_000;
/** The day n days before that Saturday, and noon of it. Negative n lies in the week that still runs. */
const day = n => dayOf(saturday - n * 86_400_000);
const noon = n => day(n) + "T09:00:00Z";

test("no enquiry is sent while messages are off, by the function or the address", async t => {
  t.after(() => { process.env.SOUQAK_MESSAGES = "1"; });
  let asked = 0;
  const actor = { accountId: "investor-c", merchantId: "fund-one",
    memberships: [{ userId: "investor-c", merchantId: "fund-one", active: true, permissions: investorRights }],
    query: async () => { asked++; return { rows: [{ answer: { outcome: "missing" } }] }; } };
  const input = { store: "shop-a", key: randomUUID(), interest: "growth", amount: "a", goal: "b", message: "c" };
  const origin = "http://127.0.0.1:3000";
  const post = () => createInvestorEnquiries(() => actor, origin)(new Request(`${origin}/x`, { method: "POST",
    headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json" }, body: JSON.stringify(input) }));
  for (const value of [undefined, "", "0", "true", "on", " 1", "11"]) {
    if (value === undefined) delete process.env.SOUQAK_MESSAGES;
    else process.env.SOUQAK_MESSAGES = value;
    assert.deepEqual(await sendEnquiry(actor, input), { ok: false, code: "messages_closed" }, `${value}`);
    const answer = await post();
    assert.deepEqual([answer.status, (await answer.json()).error], [503, "messages_closed"], `${value}`);
  }
  assert.equal(asked, 0, "the database is never asked");
  process.env.SOUQAK_MESSAGES = "1";
  assert.equal((await sendEnquiry(actor, input)).code, "missing");
  assert.equal((await post()).status, 404);
  assert.equal(asked, 2, "open, both reach the database");
});

test("investors", async t => {
  const app = await embeddedApp(t);
  const { admin, db, a, b } = app;
  const people = { c: "investor-c", d: "investor-d" };
  for (const id of Object.values(people)) await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [id]);
  const stores = ["shop-c", "shop-d", "shop-e", "shop-f", "shop-g"];
  for (const id of stores)
    await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1, true, 'vendor', $1)", [id]);
  for (const id of stores) await admin(`INSERT INTO souqak.products VALUES ($1 || '-cup', $1, $1 || '-cup', true,
    'كوب', 'Cup', 'c', 'd', 'cat', 'brand', 100, 100, 4, 'store', 1)`, [id]);
  await admin("UPDATE souqak.stores SET label = 'Badr Trading' WHERE id = 'shop-b'");
  for (const id of ["fund-one", "fund-two"])
    await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1, true, 'investor', $1)", [id]);
  await admin("UPDATE souqak.memberships SET permissions=$1", [storeRights]);
  for (const [person, store] of [[people.c, "fund-one"], [people.d, "fund-two"]])
    await admin(`INSERT INTO souqak.memberships (user_id, merchant_id, active, permissions)
      VALUES ($1,$2,true,$3)`, [person, store, investorRights]);

  const member = (accountId, store, permissions) => ({
    accountId, merchantId: store,
    memberships: permissions.length ? [{ userId: accountId, merchantId: store, active: true, permissions }] : [],
    query: (sql, values) => db.query({ personId: accountId, businessId: store }, sql, values),
  });
  const shopA = member(a.id, "shop-a", storeRights);
  const shopB = member(b.id, "shop-b", storeRights);
  const fund = member(people.c, "fund-one", investorRights);
  const other = member(people.d, "fund-two", investorRights);
  const ok = result => {
    assert.equal(result.ok, true, JSON.stringify(result));
    return result.value;
  };

  async function sale(store, at, price, status = "completed") {
    const id = orderId();
    await admin(`INSERT INTO souqak.shopper_orders (id, account_id, request_key, request_digest,
        basket_revision, status, held_until, delivery, ship_to, bill_to, items_minor, savings_minor,
        discount_minor, shipping_minor, tax_minor, total_minor, placed_at, paid_at)
      VALUES ($1,$2,$3,'d',1,'paid',$4,'standard','{"name":"x","city":"Riyadh"}','{}',$5,0,0,0,0,$5,$4,$4)`,
    [id, a.id, randomUUID(), at, price]);
    await admin(`INSERT INTO souqak.shopper_order_stores (order_id, merchant_id, store_name_ar, store_name_en,
        status, items_minor, savings_minor, discount_minor, shipping_minor, tax_minor, total_minor,
        expected_on, received_at, placed_at)
      VALUES ($1,$2,'s','s',$3,$4,0,0,0,0,$4,'2026-12-30',$5,$6)`,
    [id, store, status, price, status === "completed" ? at : null, at]);
    await admin(`INSERT INTO souqak.shopper_order_lines (order_id, merchant_id, line, product_id, slug,
        name_ar, name_en, quantity, unit_price_minor, original_price_minor, discount_minor)
      VALUES ($1,$2,1,$3,$3,'كوب','Cup',1,$4,$4,0)`, [id, store, store + "-cup", price]);
    await admin(`INSERT INTO souqak.shopper_order_payments (order_id, method, amount_minor, status, ended_at)
      VALUES ($1,'card',$2,'succeeded',$3)`, [id, price, at]);
  }

  // One order is enough here, so that a few sales show every figure. The rule itself has its own test
  // below, with the number that is set at the start.
  assert.deepEqual(await admin("SELECT least_orders FROM souqak.investor_settings"), [{ least_orders: 10 }]);
  await admin("ALTER TABLE souqak.investor_settings DROP CONSTRAINT investor_settings_least_orders_check");
  await admin("UPDATE souqak.investor_settings SET least_orders = 1");
  await sale("shop-a", noon(1), 1000);
  await sale("shop-a", noon(2), 3000);
  await sale("shop-a", noon(3), 999, "cancelled");
  await sale("shop-a", noon(30), 2000);
  await sale("shop-b", noon(1), 5000);
  for (const [i, store] of stores.entries()) await sale(store, noon(2), 1111 * (i + 1));

  const all = { sales: true, growth: true, orders: true, products: true };
  const none = { sales: false, growth: false, orders: false, products: false };
  const give = async (actor, choice) => {
    const now = ok(await readConsent(actor));
    return ok(await setConsent(actor, { ...choice, revision: now.revision }));
  };
  const listed = async () => ok(await investorStores(fund, { size: "50" })).stores.map(s => s.store);
  const gone = { ok: false, code: "missing" };

  await t.test("a store starts outside the list, the same as a store that does not exist", async () => {
    assert.deepEqual(ok(await readConsent(shopA)), { ...none, revision: "0", agreedAt: null });
    assert.deepEqual(await listed(), []);
    assert.deepEqual(await investorStore(fund, "shop-a", {}), gone);
    assert.deepEqual(await investorStore(fund, "no-such-shop", {}), gone);
    const found = ok(await compareStores(fund, { stores: "shop-a,no-such-shop" }));
    assert.deepEqual(found.stores, [{ store: "shop-a", available: false },
      { store: "no-such-shop", available: false }]);
    assert.equal((await takesInvestors((s, v) => db.query(null, s, v), "shop-a")).value.takesInvestors, false);
  });

  await t.test("only a member with the right gives consent, one change at a time", async () => {
    for (const actor of [member(a.id, "shop-a", ["vendor.investment.read"]), member(b.id, "shop-a", [])])
      assert.deepEqual(await setConsent(actor, { ...all, revision: "0" }), { ok: false, code: "denied" });
    // The database alone, without the server's check.
    await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [a.id, ["vendor.investment.read"]]);
    assert.deepEqual(await setConsent(shopA, { ...all, revision: "0" }), { ok: false, code: "denied" });
    await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [a.id, storeRights]);
    assert.deepEqual(await setConsent(shopA, { sales: true, revision: "0" }),
      { ok: false, code: "invalid", errors: { growth: "required", orders: "required", products: "required" } });

    const given = await give(shopA, all);
    assert.equal(given.revision, "1");
    assert.equal(ok(await setConsent(shopA, { ...all, revision: "0" })).revision, "1", "the same choice twice");
    const stale = await setConsent(shopA, { ...none, revision: "0" });
    assert.deepEqual([stale.code, stale.revision], ["stale", "1"]);
    const history = await admin("SELECT actor, sales FROM souqak.investor_consent_history");
    assert.deepEqual(history, [{ actor: a.id, sales: true }]);
  });

  await t.test("figures are those of the order record", async () => {
    const seen = ok(await investorStore(fund, "shop-a", { days: "30" }));
    assert.deepEqual(seen.salesGrowthPercent, { value: 100, weeksLeftOut: 3 });
    assert.deepEqual(seen.returnPercent, { value: 0, weeksLeftOut: 3 }, "nothing came back");
    assert.deepEqual(seen.newCustomers, { value: 0, weeksLeftOut: 3 }, "zero is zero");
    assert.deepEqual([seen.from, seen.to], [day(27), day(0)], "whole weeks that are over");
    assert.deepEqual(seen.weeks.map(w => [w.from, w.to, w.salesMinor.value]),
      [[day(27), day(21), null], [day(20), day(14), null], [day(13), day(7), null], [day(6), day(0), 4000]]);
    assert.equal("days" in seen, false);
    assert.equal(seen.months.length, 6);
    assert.deepEqual(seen.products.value.map(p => [p.productId, p.sold, p.totalMinor]),
      [["shop-a-cup", { value: 2, weeksLeftOut: 3 }, { value: 4000, weeksLeftOut: 3 }]]);
    // Three weeks without an order look like weeks with too few, and every sum says so.
    assert.deepEqual([seen.salesMinor, seen.orders, seen.averageOrderMinor],
      [{ value: 4000, weeksLeftOut: 3 }, { value: 2, weeksLeftOut: 3 }, { value: 2000, weeksLeftOut: 3 }]);
    const week = ok(await investorStore(fund, "shop-a", { days: "7" }));
    assert.deepEqual(week.salesGrowthPercent, { value: null, reason: "no_period_before" });

    // A store that had not opened yet has no figure, which is not zero.
    await admin("UPDATE souqak.stores SET opened_at = now() WHERE id='shop-a'");
    const before = ok(await investorStore(fund, "shop-a", { days: "90" }));
    assert.deepEqual([before.salesMinor, before.orders], [{ value: null, reason: "no_data" },
      { value: null, reason: "no_data" }]);
    await admin("UPDATE souqak.stores SET opened_at = NULL WHERE id='shop-a'");
  });

  await t.test("a closed group hides what would give it away, and takes no part in sorting", async () => {
    await give(shopB, { ...all, sales: false });
    const seen = ok(await investorStore(fund, "shop-b", { days: "30" }));
    assert.equal(seen.access.sales, "closed");
    for (const name of ["salesMinor", "averageOrderMinor"])
      assert.deepEqual(seen[name], { value: null, reason: "closed" }, name);
    assert.ok(seen.weeks.every(w => w.salesMinor.value === null));
    assert.ok(seen.months.every(m => m.salesMinor.value === null));
    assert.ok(seen.products.value.every(p => p.totalMinor.value === null));
    assert.ok(!JSON.stringify(seen).includes("5000"), "the sales of shop-b appear nowhere");

    const list = ok(await investorStores(fund, { sort: "sales" }));
    assert.deepEqual(list.stores.map(s => s.store), ["shop-a", "shop-b"], "the closed one comes last");
    assert.equal(list.totalSalesMinor, 4000);
    await admin("DELETE FROM souqak.investor_plan_opens WHERE figure_group='orders'");
    const locked = ok(await investorStore(fund, "shop-a", {}));
    assert.deepEqual([locked.orders, locked.averageOrderMinor], [{ value: null, reason: "locked" },
      { value: null, reason: "locked" }]);
    await admin("INSERT INTO souqak.investor_plan_opens VALUES ('start','orders')");
  });

  await t.test("the list is searched, filtered and paged", async () => {
    await admin(`INSERT INTO souqak.products VALUES ('shop-a-pot','shop-a','shop-a-pot',true,'قدر','Pot',
      'c','d','kitchen','brand',900,900,4,'store',1)`);
    const list = ok(await investorStores(fund, { category: "kitchen" }));
    assert.deepEqual([list.total, list.stores[0].store], [1, "shop-a"]);
    assert.ok(list.categories.includes("kitchen"));
    assert.equal(ok(await investorStores(fund, { search: "BADR" })).total, 1);
    assert.equal(ok(await investorStores(fund, { size: "1", page: "2" })).stores.length, 1);
    assert.equal((await investorStores(fund, { sort: "profit" })).errors.sort, "invalid");
    for (const actor of [member(people.c, "fund-one", []), shopA])
      assert.deepEqual(await investorStores(actor, {}), { ok: false, code: "denied" });
  });

  await t.test("the market needs five stores, is rounded and there are only fixed periods", async () => {
    const two = ok(await compareStores(fund, { stores: "shop-a,shop-b" }));
    assert.deepEqual(two.market.salesMinor, { value: null, reason: "too_few_stores" });
    for (const [i, store] of stores.entries()) await admin(`INSERT INTO souqak.investor_consent
      VALUES ($1,true,true,true,true,1,now())`, [store]);
    const found = ok(await compareStores(fund, { stores: "shop-a,shop-c" }));
    // 4000 of shop-a and 1111 to 5555 of five more: 3444.17, said as 3400. shop-b keeps sales closed.
    assert.deepEqual(found.market.salesMinor, { value: 3400 });
    assert.deepEqual(found.market.orders, { value: 1.1 }, "shop-b counts for orders");
    const free = { from: "2026-01-01", to: "2026-01-09" };
    for (const answer of [await investorStore(fund, "shop-a", free),
      await compareStores(fund, { stores: "shop-a,shop-c", ...free }),
      await exportReport(fund, { stores: ["shop-a", "shop-c"], days: "7", ...free })])
      assert.deepEqual(answer, { ok: false, code: "invalid",
        errors: { from: "not_supported", to: "not_supported" } });
    // The database alone, without the server's check.
    for (const wanted of [free, { ...free, days: 7 }, { days: 14 }, {}])
      assert.equal((await db.query({ personId: people.c, businessId: "fund-one" },
        "SELECT souqak.investor_store('shop-a', $1::jsonb) AS answer", [JSON.stringify(wanted)]))
        .rows[0].answer.outcome, "invalid", JSON.stringify(wanted));
    for (const bad of ["shop-a", "shop-a,shop-a", "shop-a,shop-b,shop-c,shop-d,shop-e"])
      assert.equal((await compareStores(fund, { stores: bad })).errors.stores, "invalid", bad);
  });

  await t.test("consent withdrawn between opening and exporting: no figure comes out", async () => {
    await admin("INSERT INTO souqak.business_hearts (account_id, merchant_id, kind, target_id) VALUES ($1,'fund-one','investment','shop-a')",
      [people.c]);
    assert.equal(ok(await investorStores(fund, { watched: "1" })).total, 1);
    const open = ok(await compareStores(fund, { stores: "shop-a,shop-c" }));
    assert.equal(open.stores[0].available, true);
    await give(shopA, none);
    const report = ok(await exportReport(fund, { stores: ["shop-a", "shop-c"], language: "en" }));
    assert.ok(report.csv.includes("Not available"));
    assert.ok(!report.csv.includes("40.00"), "the sales of shop-a are not in the file");
    assert.equal(ok(await investorStores(fund, { watched: "1" })).total, 0);
    assert.deepEqual(await investorStore(fund, "shop-a", {}), gone);
    assert.deepEqual(ok(await compareStores(fund, { stores: "shop-a,shop-c" })).stores[0],
      { store: "shop-a", available: false });
    const log = await admin("SELECT investor_id, actor, stores FROM souqak.investor_export_log");
    assert.deepEqual(log, [{ investor_id: "fund-one", actor: people.c, stores: 2 }]);
    assert.deepEqual(await exportReport(member(people.c, "fund-one", ["investor.compare"]),
      { stores: "shop-a,shop-c" }), { ok: false, code: "denied" });
    await give(shopA, all);
  });

  const words = { store: "shop-a", interest: "growth", amount: "about 200 thousand riyals",
    goal: "Open a second branch", message: "We would like to talk." };
  let enquiry;

  await t.test("an enquiry is sent once, and only to a store in the list", async () => {
    const key = randomUUID();
    enquiry = ok(await sendEnquiry(fund, { ...words, key }));
    assert.equal(ok(await sendEnquiry(fund, { ...words, key })).id, enquiry.id, "a double click");
    assert.deepEqual(await sendEnquiry(fund, { ...words, key, goal: "Other" }), { ok: false, code: "used" });
    assert.equal((await admin("SELECT count(*)::int AS n FROM souqak.investor_enquiries"))[0].n, 1);
    for (const store of ["no-such-shop", "fund-two"])
      assert.deepEqual(await sendEnquiry(fund, { ...words, store, key: randomUUID() }),
        { ok: false, code: "missing", field: "store" });
    assert.deepEqual(Object.keys((await sendEnquiry(fund, { store: "shop-a" })).errors).sort(),
      ["amount", "goal", "interest", "key", "message"]);
    assert.deepEqual(await sendEnquiry(member(people.c, "fund-one", ["investor.store.read"]),
      { ...words, key: randomUUID() }), { ok: false, code: "denied" });
    const told = await admin("SELECT person_id, subject_id FROM souqak.notifications WHERE kind='vendor.investor.enquiry'");
    assert.deepEqual(told, [{ person_id: a.id, subject_id: enquiry.id }]);
  });

  await t.test("the store lists, opens and declines, also while messages are off; nobody else does", async t => {
    delete process.env.SOUQAK_MESSAGES;
    t.after(() => { process.env.SOUQAK_MESSAGES = "1"; });
    const got = ok(await listEnquiries(shopA, true, { state: "new" }));
    assert.deepEqual([got.total, got.investors, got.items[0].investor.id], [1, 1, "fund-one"]);
    assert.equal(ok(await listEnquiries(shopB, true, {})).total, 0);
    assert.equal(ok(await listEnquiries(other, false, {})).total, 0);
    assert.deepEqual(await stepEnquiry(shopB, enquiry.id, { action: "open" }, ["open"]),
      { ok: false, code: "missing" });
    const read = ok(await stepEnquiry(shopA, enquiry.id, { action: "open" }, ["open", "decline"]));
    assert.deepEqual([read.state, read.revision, read.history.at(-1).actor], ["read", "2", a.id]);
    assert.equal(ok(await listEnquiries(fund, false, {})).items[0].history.at(-1).actor, null,
      "the investor sees no person of the store");
    const stale = await stepEnquiry(shopA, enquiry.id, { action: "decline", revision: "1" }, ["decline"]);
    assert.deepEqual([stale.code, stale.revision], ["stale", "2"]);
    assert.equal((await stepEnquiry(shopA, enquiry.id, { action: "withdraw", revision: "2" },
      ["open", "decline"])).code, "invalid");
    assert.equal(ok(await stepEnquiry(shopA, enquiry.id, { action: "decline", revision: "2" }, ["decline"])).state,
      "declined");
    assert.equal((await stepEnquiry(fund, enquiry.id, { action: "withdraw", revision: "3" }, ["withdraw"])).code,
      "stale", "a declined one stays declined");
  });

  await t.test("chat: either side as the rules say, and no new message after withdrawal", async () => {
    const investor = people.c;
    const say = (person, store, sql, values) => db.query({ personId: person, businessId: store }, sql, values)
      .then(r => r.rows[0].answer);
    const start = (person, store, ref) => say(person, store,
      "SELECT messaging.start_conversation('investment',$1,$2,'hello','{}') AS answer", [ref, randomUUID()]);

    const seen = ok(await investorStore(fund, "shop-c", {}));
    assert.equal((await start(a.id, "shop-a", seen.chat)).outcome, "missing", "another store");
    assert.equal((await start(people.d, "fund-two", seen.chat)).outcome, "missing", "another investor");
    const shopC = (await admin("SELECT ref FROM souqak.investor_chats WHERE merchant_id='shop-a'"))[0].ref;

    const second = ok(await sendEnquiry(fund, { ...words, key: randomUUID() }));
    assert.equal((await start(a.id, "shop-a", second.chat)).outcome, "ok", "the store starts after an enquiry");
    assert.equal(second.chat, shopC);
    assert.equal(ok(await listEnquiries(fund, false, { state: "answered" })).total, 1);
    assert.equal((await start(investor, "fund-one", seen.chat)).outcome, "ok", "the investor starts");

    await give(shopA, none);
    for (const [person, store] of [[a.id, "shop-a"], [investor, "fund-one"]]) {
      const answer = await start(person, store, second.chat);
      assert.notEqual(answer.outcome, "ok", store);
    }
    const kept = await admin(`SELECT count(*)::int AS n FROM messaging.messages m JOIN messaging.conversations c
      ON c.id = m.conversation_id WHERE c.subject_id = $1`, [second.chat]);
    assert.equal(kept[0].n, 1, "the old message stays, no new one");
    assert.deepEqual(await sendEnquiry(fund, { ...words, key: randomUUID() }),
      { ok: false, code: "missing", field: "store" });
    await give(shopA, all);
  });

  await t.test("a store that never agreed answers exactly like one that does not exist", async () => {
    await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ('shop-n', true, 'vendor', 'Quiet Shop')");
    await sale("shop-a", noon(1), 100);
    const ask = async id => ({
      page: await investorStore(fund, id, {}),
      comparison: ok(await compareStores(fund, { stores: "shop-a," + id })).stores[1].available,
      enquiry: await sendEnquiry(fund, { ...words, store: id, key: randomUUID() }),
      chat: (await db.query({ personId: people.c, businessId: "fund-one" },
        "SELECT messaging.start_conversation('investment',$1,$2,'hi','{}') AS answer", [id, randomUUID()]))
        .rows[0].answer,
      button: (await takesInvestors((s, v) => db.query(null, s, v), id)).value.takesInvestors,
    });
    const quiet = await ask("shop-n");
    assert.deepEqual(quiet, await ask("no-such-shop"));
    assert.deepEqual([quiet.page.code, quiet.comparison, quiet.chat.outcome, quiet.button],
      ["missing", false, "missing", false]);
    assert.equal(ok(await investorStores(fund, { search: "Quiet" })).total, 0);
    assert.ok(!(await listed()).includes("shop-n"));
  });

  await t.test("two investors never see each other's enquiries", async () => {
    const mine = ok(await listEnquiries(fund, false, {})).items.map(e => e.id);
    assert.ok(mine.length > 0);
    assert.equal(ok(await listEnquiries(other, false, {})).all, 0);
    assert.deepEqual(await stepEnquiry(other, mine[0], { action: "withdraw", revision: "1" }, ["withdraw"]),
      { ok: false, code: "missing" });
    const theirs = ok(await sendEnquiry(other, { ...words, key: randomUUID() }));
    assert.deepEqual(ok(await listEnquiries(other, false, {})).items.map(e => e.id), [theirs.id]);
    assert.deepEqual(ok(await listEnquiries(fund, false, {})).items.map(e => e.id), mine);
  });

  await t.test("the plan of the subscription decides, and every plan opens all to start with", async () => {
    const sales = async () => ok(await investorStore(fund, "shop-a", {})).access.sales;
    await admin(`INSERT INTO money.subscriptions (merchant_id, plan_id, period, anchor, period_start, period_end)
      VALUES ('fund-one', 'investor-basic', 'month', current_date, current_date, current_date + 30)`);
    assert.equal(await sales(), "open");
    await admin("DELETE FROM souqak.investor_plan_opens WHERE plan='investor-basic' AND figure_group='sales'");
    assert.equal(await sales(), "locked");
    await admin("UPDATE money.subscriptions SET stops = true, period_end = current_date - 1");
    assert.equal(await sales(), "open", "an ended plan counts as none");
  });

  await t.test("no single day, nothing of the running week, and no figure of too few orders", async () => {
    await admin("UPDATE souqak.investor_settings SET least_orders = 10");
    await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ('shop-w', true, 'vendor', 'Weeks')");
    await admin(`INSERT INTO souqak.products VALUES ('shop-w-cup', 'shop-w', 'shop-w-cup', true,
      'كوب', 'Cup', 'c', 'd', 'cat', 'brand', 100, 100, 4, 'store', 1)`);
    await admin("INSERT INTO souqak.investor_consent VALUES ('shop-w',true,true,true,true,1,now())");
    const sell = async (count, days, price) => { for (let i = 0; i < count; i++) await sale("shop-w", noon(days), price); };
    const see = async asked => ok(await investorStore(fund, "shop-w", asked));
    const few = { value: null, reason: "too_few_orders" };
    const weeks = seen => seen.weeks.map(w => w.orders.value);

    const left = n => ({ weeksLeftOut: n });

    // The oldest of the four weeks has 12 orders, then 10, 4 and 11.
    await sell(12, 22, 100);
    await sell(10, 15, 100);
    await sell(4, 8, 7777);
    await sell(9, 1, 100);
    assert.deepEqual((await see({ days: "7" })).salesMinor, few, "nine are too few");
    await sell(2, 1, 100);
    assert.deepEqual((await see({ days: "7" })).orders, { value: 11 });

    // The sum holds the three weeks that are shown, so nothing taken from it gives the fourth.
    const month = await see({ days: "30" });
    assert.deepEqual([month.from, month.to, month.orders, month.salesMinor],
      [day(27), day(0), { value: 33, ...left(1) }, { value: 3300, ...left(1) }]);
    assert.deepEqual(weeks(month), [12, 10, null, 11]);
    assert.deepEqual([month.weeks[2].salesMinor, month.weeks[2].orders, month.weeks[2].salesGrowthPercent],
      [few, few, few]);
    assert.ok(!JSON.stringify([month, await see({ days: "90" })]).includes("7777"));
    const list = ok(await investorStores(fund, { search: "Weeks" }));
    assert.deepEqual([list.totalSalesMinor, list.weeksLeftOut, list.stores[0].salesMinor],
      [3300, 1, { value: 3300, ...left(1) }]);

    // Growth compares only weeks that are shown on both sides: day 1 is compared with day 29.
    await sell(20, 29, 100);
    await sell(3, 36, 100);
    const grown = await see({ days: "30" });
    assert.deepEqual(grown.salesGrowthPercent, { value: -45, ...left(3) });
    assert.deepEqual(grown.weeks.map(w => w.salesGrowthPercent.reason),
      ["no_period_before", "no_period_before", "too_few_orders", undefined]);

    // An order of the running week changes nothing, wherever one looks.
    const everywhere = async () => JSON.stringify([await see({ days: "7" }), await see({ days: "30" }),
      await see({ days: "90" }), ok(await investorStores(fund, {})),
      ok(await compareStores(fund, { stores: "shop-a,shop-w" }))]);
    let before = await everywhere();
    await sell(12, -1, 55555);
    assert.equal(await everywhere(), before);
    // Nor does one more order of a hidden week, not even in a percent.
    await sell(1, 8, 4321);
    assert.equal(await everywhere(), before);
    const [{ id: bought }] = await admin(`SELECT order_id AS id FROM souqak.shopper_order_stores
      WHERE merchant_id = 'shop-w' AND total_minor = 4321`);
    await admin("INSERT INTO souqak.identities (user_id) VALUES ('buyer-new')");
    await admin("UPDATE souqak.shopper_orders SET account_id = 'buyer-new' WHERE id = $1", [bought]);
    await admin("INSERT INTO souqak.store_customers (merchant_id, account_id) VALUES ('shop-w','buyer-new') ON CONFLICT DO NOTHING");
    assert.deepEqual((await see({ days: "30" })).newCustomers, grown.newCustomers, "a new customer of the hidden week");

    // A product is counted by its orders in each week, and one without enough is not named.
    await admin(`INSERT INTO souqak.products VALUES ('shop-w-pot', 'shop-w', 'shop-w-pot', true,
      'قدر', 'Pot', 'c', 'd', 'cat', 'brand', 100, 100, 4, 'store', 1)`);
    await admin(`UPDATE souqak.shopper_order_lines SET product_id = 'shop-w-pot', slug = 'shop-w-pot', quantity = 50
      WHERE merchant_id = 'shop-w' AND unit_price_minor = 7777`);
    // One of the ten orders of a shown week moves too: the cup has nine left there.
    await admin(`UPDATE souqak.shopper_order_lines SET product_id = 'shop-w-pot', slug = 'shop-w-pot'
      WHERE (order_id, merchant_id) IN (SELECT order_id, merchant_id FROM souqak.shopper_order_stores
        WHERE merchant_id = 'shop-w' AND placed_at = $1 LIMIT 1)`, [noon(15)]);
    const found = await see({ days: "30" });
    assert.deepEqual(found.products.value.map(p => [p.productId, p.sold, p.totalMinor]),
      [["shop-w-cup", { value: 23, ...left(2) }, { value: 2300, ...left(2) }]]);
    assert.ok(!JSON.stringify(found).includes("shop-w-pot"));

    const report = ok(await exportReport(fund, { stores: ["shop-a", "shop-w"], days: "30", language: "en" }));
    assert.match(report.csv, /Weeks left out of sales \(too few orders\)"?,(?:"")?,"?1"?,/, report.csv);
    assert.ok(ok(await exportReport(fund, { stores: ["shop-a", "shop-w"], days: "7", language: "en" })).csv
      .includes("Too few orders"), "shop-a has two orders");
  });

  await t.test("no hidden week comes out of a month or any other sum less the shown weeks", async () => {
    await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ('shop-m', true, 'vendor', 'Months')");
    await admin(`INSERT INTO souqak.products VALUES ('shop-m-cup', 'shop-m', 'shop-m-cup', true,
      'كوب', 'Cup', 'c', 'd', 'cat', 'brand', 100, 100, 4, 'store', 1)`);
    await admin("INSERT INTO souqak.investor_consent VALUES ('shop-m',true,true,true,true,1,now())");
    const see = async days => ok(await investorStore(fund, "shop-m", { days }));
    const { months: empty } = await see("7");
    const lastOf = month => Math.round((saturday - Date.parse(month.to)) / 86_400_000);
    const sizeOf = month => (Date.parse(month.to) - Date.parse(month.from) + 86_400_000) / (7 * 86_400_000);
    // Each week has its own price, so a sum tells which weeks are in it.
    const truth = [];
    const fillMonth = async (index, counts) => {
      const month = empty[index];
      for (let i = 0; i < sizeOf(month); i++) {
        const orders = counts[i % counts.length];
        const price = 10 ** 4 + truth.length * 137 + 1;
        const back = lastOf(month) + 7 * i;
        for (let n = 0; n < orders; n++) await sale("shop-m", noon(back + 2), price);
        truth.push({ month: month.month, from: day(back + 6), orders, sales: orders * price, shown: orders >= 10 });
      }
    };
    await fillMonth(5, [11, 4, 10, 12]); // one small week, or two in a month of five
    await fillMonth(4, [3, 4]); // only small ones, enough together
    await fillMonth(3, [1, 0]); // too few even together
    await fillMonth(2, [10]); // all shown
    await fillMonth(1, [9, 9, 15]); // several small ones, enough together, beside shown ones

    const { months } = await see("7");
    const sum = list => list.reduce((total, week) => total + week.sales, 0);
    for (const index of [5, 4, 3, 2, 1]) {
      const { month, salesMinor } = months[index];
      const weeks = truth.filter(week => week.month === month);
      const shown = weeks.filter(week => week.shown);
      const hidden = weeks.length - shown.length;
      const enough = weeks.reduce((n, week) => n + week.orders, 0) >= 10;
      assert.deepEqual(salesMinor, shown.length
        ? { value: sum(shown), ...(hidden && { weeksLeftOut: hidden }) }
        : enough ? { value: sum(weeks) } : { value: null, reason: "too_few_orders" }, `month ${index}`);
      // What the Head asked: the month less its shown weeks is nothing, or no week of it is shown.
      if (shown.length) assert.equal(salesMinor.value - sum(shown), 0);
    }
    assert.equal(months[4].salesMinor.weeksLeftOut, undefined);

    // The same for the last 1, 4 and 13 weeks: the total is the sum of the weeks in the same answer.
    for (const days of ["7", "30", "90"]) {
      const seen = await see(days);
      for (const week of seen.weeks) {
        const real = truth.find(one => one.from === week.from);
        assert.equal(week.salesMinor.value, real?.shown ? real.sales : null, week.from);
      }
      const shown = seen.weeks.filter(week => week.salesMinor.value !== null);
      const total = shown.reduce((n, week) => n + week.salesMinor.value, 0);
      const missing = seen.weeks.length - shown.length;
      assert.deepEqual(seen.salesMinor, shown.length
        ? { value: total, ...(missing && { weeksLeftOut: missing }) }
        : { value: null, reason: "too_few_orders" }, days);
      for (const product of seen.products.value) assert.equal(product.totalMinor.value, total, days);
    }
    await admin("UPDATE souqak.investor_settings SET least_orders = 1");
  });

  await t.test("a month is the weeks that end in it, and only when it is over", async () => {
    const { months } = ok(await investorStore(fund, "shop-w", {}));
    assert.equal(new Set(months.map(m => m.month)).size, 6);
    for (const [i, { month, from, to }] of months.entries()) {
      assert.deepEqual([new Date(from).getUTCDay(), new Date(to).getUTCDay(), to.slice(0, 7)], [0, 6, month]);
      const next = dayOf(Date.parse(to) + 86_400_000);
      assert.equal(months[i + 1]?.from ?? next, next, "no gap and no overlap");
      assert.notEqual(dayOf(Date.parse(to) + 7 * 86_400_000).slice(0, 7), month, "all its weeks");
      assert.ok(to <= day(0));
    }
  });

  await t.test("a failed step leaves nothing behind", async () => {
    await admin(`CREATE FUNCTION public.fail() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'broken'; END $$`);
    await admin(`CREATE TRIGGER fail BEFORE INSERT ON souqak.investor_enquiry_history
      FOR EACH ROW EXECUTE FUNCTION public.fail()`);
    const before = await admin("SELECT count(*)::int AS n FROM souqak.investor_enquiries");
    assert.deepEqual(await sendEnquiry(fund, { ...words, key: randomUUID() }), { ok: false, code: "unavailable" });
    assert.deepEqual(await admin("SELECT count(*)::int AS n FROM souqak.investor_enquiries"), before);
  });
});
