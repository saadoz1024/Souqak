// Investors: consent, figures, comparison, market, enquiries and chat, on embedded PostgreSQL.
// Run with: node --test tests/investors.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { test } from "node:test";
import { compareStores, exportReport, investorStore, investorStores, listEnquiries, readConsent, sendEnquiry,
  setConsent, stepEnquiry, takesInvestors } from "../lib/server/investor.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

void PGlite;
// The switches of lib/server/access-switches.ts, off by default: tests/access-switches.test.ts.
process.env.SOUQAK_PUBLIC_STORES = "1";
process.env.SOUQAK_INVESTOR_FIGURES = "1";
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
const noon = n => `${new Date(Date.parse(riyadhToday()) - n * 86_400_000).toISOString().slice(0, 10)}T09:00:00Z`;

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

  await sale("shop-a", noon(1), 1000);
  await sale("shop-a", noon(2), 3000);
  await sale("shop-a", noon(3), 999, "cancelled");
  await sale("shop-a", noon(40), 2000);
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
    assert.deepEqual([seen.salesMinor, seen.orders, seen.averageOrderMinor],
      [{ value: 4000 }, { value: 2 }, { value: 2000 }]);
    assert.deepEqual(seen.salesGrowthPercent, { value: 100 });
    assert.deepEqual(seen.returnPercent, { value: 0 }, "nothing came back");
    assert.deepEqual(seen.newCustomers, { value: 0 }, "zero is zero");
    assert.equal(seen.days.length, 30);
    assert.equal(seen.days.reduce((sum, d) => sum + d.salesMinor.value, 0), 4000);
    assert.equal(seen.months.length, 6);
    assert.deepEqual(seen.products.value.map(p => [p.productId, p.sold, p.totalMinor]),
      [["shop-a-cup", { value: 2 }, { value: 4000 }]]);
    const week = ok(await investorStore(fund, "shop-a", { days: "7" }));
    assert.deepEqual(week.salesGrowthPercent, { value: null, reason: "no_period_before" });

    // A store that had not opened yet has no figure, which is not zero.
    await admin("UPDATE souqak.stores SET opened_at = now() WHERE id='shop-a'");
    const before = ok(await investorStore(fund, "shop-a", { from: "2026-01-01", to: "2026-01-31" }));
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
    assert.ok(seen.days.every(d => d.salesMinor.value === null));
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

  await t.test("the market needs five stores, is rounded and only for fixed periods", async () => {
    const two = ok(await compareStores(fund, { stores: "shop-a,shop-b" }));
    assert.deepEqual(two.market.salesMinor, { value: null, reason: "too_few_stores" });
    for (const [i, store] of stores.entries()) await admin(`INSERT INTO souqak.investor_consent
      VALUES ($1,true,true,true,true,1,now())`, [store]);
    const found = ok(await compareStores(fund, { stores: "shop-a,shop-c" }));
    // 4000 of shop-a and 1111 to 5555 of five more: 3444.17, said as 3400. shop-b keeps sales closed.
    assert.deepEqual(found.market.salesMinor, { value: 3400 });
    assert.deepEqual(found.market.orders, { value: 1.1 }, "shop-b counts for orders");
    const free = ok(await compareStores(fund, { stores: "shop-a,shop-c", from: "2026-01-01", to: "2026-01-09" }));
    assert.deepEqual(free.market.salesMinor, { value: null, reason: "fixed_periods_only" });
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

  await t.test("the store lists, opens and declines; nobody else does", async () => {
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
