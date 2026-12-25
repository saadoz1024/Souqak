// The SIMULATED money ledger on embedded PostgreSQL, through the app's one login and lib/server/db.ts.
// Run with: node --test tests/money.mjs
// The password step is replaced by a stand-in here. tests/money-routes.mjs runs the real one.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import * as ledger from "../lib/server/ledger.ts";
import { changePlan, readPlan } from "../lib/server/plans.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { nameOwners } from "./fixtures/team-people.mjs";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const home = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null,
  building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" };
const money = ["vendor.money.read", "vendor.money.withdraw", "business.plan.manage"];

test("money", async t => {
  const app = await embeddedApp(t);
  const { admin, db, a, b } = app;
  const one = async (sql, values) => (await admin(sql, values))[0];
  await admin(`CREATE OR REPLACE FUNCTION souqak.password_confirmed(step text) RETURNS boolean LANGUAGE sql STABLE
    AS $$ SELECT coalesce(current_setting('test.confirmed', true) = step, false) $$`);
  await admin("UPDATE souqak.memberships SET permissions = permissions || $1::text[]", [money]);
  await nameOwners(admin, { "shop-a": [a.id], "shop-b": [b.id] });

  /** `claims` lets a test lie to the server check, to prove that the database refuses by itself. */
  function member(person, store, permissions = money) {
    const identity = { personId: person.id, businessId: store };
    return {
      accountId: person.id, merchantId: store,
      memberships: [{ userId: person.id, merchantId: store, active: true, permissions }],
      query: (sql, values) => db.query(identity, sql, values),
      transaction: work => db.transaction(identity, work),
    };
  }
  const confirm = who => (password, work) => password !== "right"
    ? Promise.resolve({ ok: false, code: "wrong", field: "password" })
    : who.transaction(async query => {
      await query("SELECT set_config('test.confirmed', 'payout', true)");
      return { ok: true, value: await work(query) };
    });
  const shopA = member(a, "shop-a");
  const shopB = member(b, "shop-b");

  const ask = async (person, sql, values, businessId) =>
    (await db.query({ personId: person.id, businessId }, sql, values)).rows[0].answer;
  const addressId = randomUUID();
  assert.equal((await ask(a, "SELECT souqak.add_address($1,$2::jsonb,false,20) AS answer",
    [addressId, JSON.stringify(home)])).outcome, "ok");

  const basket = createShopperBasket(app.auth, () => true, db.forAccount());
  /** One paid order of person a: the given pieces of each shop's cup, sent express. */
  async function buy(quantities) {
    for (const [shop, quantity] of Object.entries(quantities)) {
      const slug = shop + "-cup";
      const selection = await basket.select(a.session, slug);
      const { revision } = await basket.read(a.session);
      await basket.write(a.session, revision, { type: "quantity", slug, quantity, selection });
    }
    await admin("UPDATE inventory.stock SET on_hand=50+held, revision=revision+1");
    const choice = JSON.stringify({ delivery: "express", method: "card", address: { id: addressId, revision: "1" } });
    const seen = await ask(a, "SELECT souqak.review_checkout($1::jsonb) AS answer", [choice]);
    const placed = await ask(a, "SELECT souqak.place_order($1,$2,$3::jsonb) AS answer",
      [randomUUID(), seen.review.review, choice]);
    assert.equal(placed.outcome, "ok", JSON.stringify(placed));
    const paid = await ask(a, "SELECT souqak.settle_simulated_payment($1,'succeeded') AS answer", [placed.order.id]);
    assert.equal(paid.outcome, "ok");
    return placed.order.id;
  }
  const events = (order, store) => admin(`SELECT e.kind, e.gross_minor::int AS gross, e.fee_basis_points AS rate,
      (SELECT jsonb_object_agg(n.account, n.amount_minor) FROM money.entries n WHERE n.event_id=e.id) AS entries
    FROM money.events e WHERE e.order_id=$1 AND e.merchant_id=$2 ORDER BY e.id`, [order, store]);
  const value = async result => {
    const done = await result;
    assert.equal(done.ok, true, JSON.stringify(done));
    return done.value;
  };
  const figures = async who => {
    const o = await value(ledger.readOverview(who));
    assert.equal(o.simulated, true);
    return [o.availableMinor, o.onTheWayMinor, o.inTransferMinor];
  };
  const move = (order, store, status) =>
    admin("UPDATE souqak.shopper_order_stores SET status=$3 WHERE order_id=$1 AND merchant_id=$2", [order, store, status]);
  const receive = async (order, store, daysAgo) => {
    for (const status of ["accepted", "shipped", "completed"]) await move(order, store, status);
    await admin(`UPDATE souqak.shopper_order_stores SET received_at = now() - make_interval(days => $3::int)
      WHERE order_id=$1 AND merchant_id=$2`, [order, store, daysAgo]);
  };

  // Every step must leave the ledger balanced and agreeing with the orders.
  const agrees = async () => {
    assert.deepEqual(await admin("SELECT * FROM money.differences()"), []);
    assert.equal(Number((await one("SELECT coalesce(sum(amount_minor),0) AS total FROM money.entries")).total), 0);
  };

  await admin("UPDATE money.fee_rates SET basis_points=250 WHERE store_kind='vendor'");
  let first;

  await t.test("a payment puts the sale and the fee into the ledger, once", async () => {
    first = await buy({ "shop-a": 2, "shop-b": 1 });
    // shop-a: 202 of goods and 599 express. 2.5 percent of 202 is 5.05. shop-b: of 101 it is 2.525.
    assert.deepEqual(await events(first, "shop-a"), [
      { kind: "sale", gross: 801, rate: 250, entries: { store: 801, buyers: -801 } },
      { kind: "fee", gross: 5, rate: 250, entries: { store: -5, fees: 5 } }]);
    assert.deepEqual((await events(first, "shop-b")).map(e => [e.kind, e.gross]), [["sale", 700], ["fee", 3]]);
    assert.deepEqual(await figures(shopA), [0, 796, 0]);
    assert.deepEqual(await figures(shopB), [0, 697, 0]);
    assert.equal((await ask(a, "SELECT souqak.settle_simulated_payment($1,'succeeded') AS answer", [first])).outcome, "ok");
    assert.equal((await events(first, "shop-a")).length, 2, "the same payment twice");
    await agrees();
  });

  await t.test("half a halala of fee is rounded up, and a later rate changes no old sale", async () => {
    // div(base * rate + 5000, 10000), as in money.record_sale.
    assert.deepEqual(await admin(`SELECT div(base::numeric*rate+5000,10000)::int AS fee
      FROM (VALUES (19,250),(20,250),(21,250),(60,250),(99,250)) v(base,rate)`), [0, 1, 1, 2, 2].map(fee => ({ fee })));
    await admin("UPDATE money.fee_rates SET basis_points=1000 WHERE store_kind='vendor'");
    assert.deepEqual((await events(first, "shop-a")).map(e => [e.rate, e.gross]), [[250, 801], [250, 5]]);
    assert.deepEqual(await figures(shopA), [0, 796, 0]);
    await admin("UPDATE money.fee_rates SET basis_points=250 WHERE store_kind='vendor'");
  });

  await t.test("nothing in the ledger can be changed or deleted, and no event is unbalanced", async () => {
    for (const table of ["money.events", "money.entries"]) {
      for (const sql of [`DELETE FROM ${table}`, `TRUNCATE ${table} CASCADE`,
        `UPDATE ${table} SET ${table.endsWith("entries") ? "amount_minor = 1" : "gross_minor = 1"}`]) {
        await assert.rejects(admin(sql), /only added to/, sql);
        await assert.rejects(admin(sql, undefined, "sq_owner"), /only added to|permission/, "owner: " + sql);
      }
    }
    await assert.rejects(app.pglite.exec(`BEGIN;
      INSERT INTO money.events (key,kind,merchant_id,source,order_id,gross_minor,occurred_at,actor)
        VALUES ('bad','sale','shop-a','shop','ord-x',5,now(),'x');
      INSERT INTO money.entries SELECT id,'store',5 FROM money.events WHERE key='bad';
      COMMIT`), /add up to zero/);
    await app.pglite.exec("ROLLBACK");
    await assert.rejects(db.query({ personId: a.id, businessId: "shop-a" }, "SELECT * FROM money.events"), /permission/);
    await assert.rejects(db.query({ personId: a.id, businessId: "shop-a" },
      "SELECT souqak.refund_part($1,'shop-a',1,'x')", [first]), /permission/);
    await agrees();
  });

  const refund = async (order, store, amount, key) =>
    (await one("SELECT souqak.refund_part($1,$2,$3,$4) AS answer", [order, store, amount, key])).answer;

  await t.test("refunds in parts never exceed what was paid and return the whole fee in the end", async () => {
    const order = await buy({ "shop-a": 2 });
    assert.deepEqual(await refund(order, "shop-a", 400, "r1"),
      { outcome: "ok", simulated: true, amountMinor: 400, leftMinor: 401 });
    assert.deepEqual((await events(order, "shop-a"))[2].entries, { store: -398, buyers: 400, fees: -2 });
    assert.equal((await refund(order, "shop-a", 400, "r1")).outcome, "ok");
    assert.equal((await events(order, "shop-a")).length, 3, "the same key refunds once");
    assert.equal((await refund(order, "shop-a", 300, "r1")).outcome, "conflict");
    assert.equal((await refund(first, "shop-a", 400, "r1")).outcome, "conflict", "a key belongs to one order");
    assert.deepEqual(await refund(order, "shop-a", 402, "r2"), { outcome: "too_much", simulated: true, leftMinor: 401 });
    for (const amount of [0, -1]) assert.equal((await refund(order, "shop-a", amount, "r2")).outcome, "invalid");
    assert.equal((await refund(order, "shop-b", null, "r2")).outcome, "missing");
    assert.equal((await refund(order, "shop-a", null, "r2")).amountMinor, 401);
    assert.equal((await refund(order, "shop-a", null, "r3")).outcome, "nothing");
    const sums = await one(`SELECT sum(n.amount_minor) FILTER (WHERE n.account='store')::int AS store,
      sum(n.amount_minor) FILTER (WHERE n.account='fees')::int AS fees
      FROM money.entries n JOIN money.events e ON e.id=n.event_id WHERE e.order_id=$1`, [order]);
    assert.deepEqual(sums, { store: 0, fees: 0 });
    await agrees();
  });

  await t.test("a cancelled part takes its money back once", async () => {
    const before = await figures(shopB);
    const order = await buy({ "shop-b": 1 });
    await move(order, "shop-b", "cancelled");
    assert.deepEqual((await events(order, "shop-b")).map(e => [e.kind, e.gross]),
      [["sale", 700], ["fee", 3], ["refund", 700]]);
    assert.deepEqual(await figures(shopB), before);
    assert.equal((await refund(order, "shop-b", null, "again")).outcome, "nothing");
    await agrees();
  });

  await t.test("money may be withdrawn 7 days after the buyer received the order, and not while held", async () => {
    await receive(first, "shop-a", 6);
    assert.deepEqual(await figures(shopA), [0, 796, 0]);
    await admin(`UPDATE souqak.shopper_order_stores SET received_at = now() - interval '7 days 1 minute'
      WHERE order_id=$1 AND merchant_id='shop-a'`, [first]);
    assert.deepEqual(await figures(shopA), [796, 0, 0]);
    await admin("SELECT souqak.hold_part_money($1,'shop-a','return:1')", [first]);
    assert.deepEqual(await figures(shopA), [0, 796, 0]);
    await admin("SELECT souqak.release_part_money('return:1')");
    assert.deepEqual(await figures(shopA), [796, 0, 0]);
  });

  const destination = { revision: "0", label: "Main account", bankName: "Example Bank", lastFour: "4821", password: "right" };
  /** Each request comes from a page that was just loaded. The pages that show an old balance are in tests/money-routes.mjs. */
  const withdraw = async (amountMinor, key = randomUUID(), who = shopA) => ledger.requestWithdrawal(who, confirm(who),
    { key, amountMinor, password: "right", seen: (await ledger.readWallet(who)).value?.withdrawals[0]?.id ?? null });

  await t.test("the bank account keeps four characters, and a full number is never written", async () => {
    const iban = "SA44 2000 0001 2345 6789 1234";
    for (const bad of [{ lastFour: iban }, { label: iban }, { bankName: "Bank " + iban.replaceAll(" ", "-") },
      { label: "SA44" }, { label: "١٢٣٤٥٦٧" }, { lastFour: "12345" }, { iban }, { [iban]: "x" }]) {
      const refused = await ledger.saveDestination(shopA, confirm(shopA), { ...destination, ...bad });
      assert.equal(refused.code, "invalid", JSON.stringify(bad));
      assert.ok(!JSON.stringify(refused).includes("2345"), "the answer repeats nothing");
    }
    assert.equal((await one("SELECT count(*)::int AS n FROM money.destinations")).n, 0);
    assert.equal((await withdraw(100)).code, "no_destination");
    assert.equal((await ledger.saveDestination(shopA, confirm(shopA), { ...destination, password: "no" })).code, "wrong");
    const direct = await ask(a, "SELECT souqak.money_destination(0,'x','y','1234') AS answer", [], "shop-a");
    assert.equal(direct.outcome, "password", "the database asks for the password itself");
    assert.deepEqual(await value(ledger.saveDestination(shopA, confirm(shopA), destination)),
      { label: "Main account", bankName: "Example Bank", lastFour: "4821", revision: "1" });
    assert.deepEqual(await ledger.saveDestination(shopA, confirm(shopA), destination),
      { ok: false, code: "stale", revision: "1" });
    assert.equal((await value(ledger.saveDestination(shopA, confirm(shopA),
      { ...destination, revision: "1", lastFour: "٧٧٧a" }))).lastFour, "777A");
    assert.equal((await one("SELECT count(*)::int AS n FROM money.destination_history")).n, 2);
  });

  await t.test("another store and a member without the right are refused by the server and the database", async () => {
    const stranger = member(a, "shop-b");
    const reader = member(a, "shop-a", ["vendor.money.read"]);
    assert.equal((await ledger.readOverview(stranger)).code, "denied");
    assert.equal((await ledger.listTransactions(stranger)).code, "denied");
    assert.equal((await ledger.readStatement(stranger, { from: "2026-01-01", to: "2026-12-31" })).code, "denied");
    assert.equal((await withdraw(1, randomUUID(), stranger)).code, "denied");
    assert.equal((await withdraw(1, randomUUID(), member(a, "shop-a", []))).code, "denied");
    assert.equal((await withdraw(1, randomUUID(), reader)).code, "denied", "reading is not withdrawing");
    await admin("UPDATE souqak.memberships SET permissions = array_remove(permissions,'vendor.money.withdraw') WHERE user_id=$1", [a.id]);
    assert.equal((await withdraw(1)).code, "denied", "the database alone");
    assert.equal((await ledger.previewWithdrawal(shopA, 1)).code, "denied");
    await admin("UPDATE souqak.memberships SET permissions = array_remove(permissions,'vendor.money.read') WHERE user_id=$1", [a.id]);
    assert.equal((await ledger.readOverview(shopA)).code, "denied");
    assert.equal((await ledger.readTransaction(shopA, "1")).code, "denied");
    await admin("UPDATE souqak.memberships SET permissions = permissions || $2::text[] WHERE user_id=$1",
      [a.id, money.slice(0, 2)]);
    const other = await one("SELECT id::text AS id FROM money.events WHERE merchant_id='shop-b' LIMIT 1");
    assert.equal((await ledger.readTransaction(shopA, other.id)).code, "missing", "another store's line");
  });

  let paid;
  await t.test("a withdrawal is made once, never above the balance, and staff close it", async () => {
    assert.deepEqual(await value(ledger.previewWithdrawal(shopA, "796")), { simulated: true, currency: "SAR",
      amountMinor: 796, feeMinor: 0, receiveMinor: 796, availableMinor: 796,
      destination: { label: "Main account", bankName: "Example Bank", lastFour: "777A", revision: "2" } });
    for (const [amount, error] of [[0, "invalid"], [-5, "invalid"], [1.5, "invalid"], [797, "too_much"], ["100", "invalid"]]) {
      assert.deepEqual((await withdraw(amount)).errors, { amountMinor: error }, String(amount));
    }
    await admin("UPDATE money.settings SET withdrawal_fee_minor=16");
    assert.deepEqual((await withdraw(16)).errors, { amountMinor: "too_small" });
    const key = randomUUID();
    const [made, again] = await Promise.all([withdraw(500, key), withdraw(500, key)]);
    assert.deepEqual(again, made);
    paid = made.value;
    assert.deepEqual([paid.state, paid.amountMinor, paid.feeMinor, paid.receiveMinor, paid.lastFour, paid.simulated],
      ["in_transfer", 500, 16, 484, "777A", true]);
    assert.equal((await withdraw(400, key)).code, "conflict");
    assert.deepEqual(await figures(shopA), [296, 0, 500]);
    assert.deepEqual((await withdraw(297)).errors, { amountMinor: "too_much" });
    assert.equal((await one("SELECT count(*)::int AS n FROM money.withdrawals")).n, 1);
    await assert.rejects(admin("UPDATE money.withdrawals SET amount_minor=1"), /only closed/);
    await assert.rejects(admin("DELETE FROM money.withdrawals"), /only closed/);
    await agrees();
  });

  await t.test("only staff with the right move a request to paid or cancelled", async () => {
    const second = await value(withdraw(296));
    await admin("INSERT INTO souqak.identities (user_id) VALUES ('clerk'),('payer')");
    await admin("INSERT INTO souqak.staff VALUES ('clerk',true,ARRAY['staff.money.read']), ('payer',true,ARRAY['staff.money.read','staff.money.manage'])");
    const staff = (id, granted) => ({ granted, query: (sql, values) => db.query({ personId: id }, sql, values) });
    const clerk = staff("clerk", ["staff.money.read"]);
    const payer = staff("payer", ["staff.money.read", "staff.money.manage"]);
    const list = await value(ledger.listRequests(payer, { state: "in_transfer" }));
    assert.deepEqual([list.total, list.withdrawals.map(w => w.merchantId)], [2, ["shop-a", "shop-a"]]);
    const close = { id: paid.id, revision: "1", state: "paid" };
    assert.equal((await ledger.closeRequest(clerk, close)).code, "denied");
    assert.equal((await ledger.closeRequest(staff("clerk", payer.granted), close)).code, "denied", "the database alone");
    assert.equal((await ledger.closeRequest(staff(a.id, payer.granted), close)).code, "denied", "a store's own member");
    assert.equal((await ledger.listRequests(staff(a.id, payer.granted))).code, "denied");
    assert.equal((await value(ledger.closeRequest(payer, close))).state, "paid");
    assert.equal((await value(ledger.closeRequest(payer, close))).state, "paid", "the same click twice");
    assert.equal((await ledger.closeRequest(payer, { ...close, state: "cancelled" })).code, "stale");
    assert.equal((await ledger.closeRequest(payer, { id: second.id, revision: "9", state: "paid" })).code, "stale");
    assert.equal((await value(ledger.closeRequest(payer, { id: second.id, revision: "1", state: "cancelled" }))).state, "cancelled");
    assert.deepEqual(await figures(shopA), [296, 0, 0], "a cancelled request gives everything back, the fee too");
    assert.equal(Number((await one("SELECT sum(amount_minor) AS n FROM money.entries WHERE account='bank'")).n), 484);
    await agrees();
    assert.equal((await value(ledger.checkLedger(clerk))).total, 0);
    assert.equal((await ledger.checkLedger(staff(a.id, clerk.granted))).code, "denied");
  });

  await t.test("the figures, the list, one line and the statement", async () => {
    const overview = await value(ledger.readOverview(shopA, { period: "week" }));
    assert.deepEqual([overview.earnedMinor, overview.previousEarnedMinor, overview.changePercent, overview.earnedTodayMinor],
      [796, 0, null, 796]);
    assert.equal(overview.last30.length, 30);
    assert.equal(overview.previous30.length, 30);
    assert.equal(overview.last30[29].amountMinor, 796);
    const list = await value(ledger.listTransactions(shopA, { size: "3" }));
    assert.equal(list.simulated, true);
    assert.equal(list.lines.length, 3);
    assert.equal(list.total, Object.values(list.kinds).reduce((sum, n) => sum + n, 0));
    assert.equal(list.kinds.withdrawal_cancelled, 1);
    assert.equal(list.states.paid, 1);
    assert.equal((await value(ledger.listTransactions(shopA, { kind: "fee" }))).total, list.kinds.fee);
    assert.equal((await value(ledger.listTransactions(shopA, { state: "paid" }))).total, 1);
    assert.equal((await value(ledger.listTransactions(shopA, { month: "2020-01" }))).total, 0);
    assert.equal((await ledger.listTransactions(shopA, { kind: "x" })).code, "invalid");
    const sale = await value(ledger.listTransactions(shopA, { kind: "sale", page: "1", size: "50" }));
    const line = await value(ledger.readTransaction(shopA, sale.lines.at(-1).id));
    assert.equal(line.number, "#" + first.toUpperCase());
    assert.deepEqual([line.order.totalMinor, line.order.lines[0].quantity, line.simulated], [801, 2, true]);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format();
    const statement = await value(ledger.readStatement(shopA, { from: today, to: today }));
    const rows = statement.csv.trim().split("\r\n");
    assert.equal(rows.length, list.total + 1);
    assert.match(statement.csv, /,8\.01,SAR,/);
    assert.match(statement.csv, /,-0\.05,SAR,/);
    assert.equal((await ledger.readStatement(shopA, {})).code, "invalid");
  });

  await t.test("the check names a difference that was made on purpose", async () => {
    await admin(`UPDATE souqak.shopper_order_stores SET shipping_minor=shipping_minor+1, total_minor=total_minor+1
      WHERE order_id=$1 AND merchant_id='shop-b'`, [first]);
    assert.deepEqual(await admin("SELECT * FROM money.differences()"),
      [{ problem: "sale_amount", order_id: first, merchant_id: "shop-b" }]);
    await admin(`UPDATE souqak.shopper_order_stores SET shipping_minor=shipping_minor-1, total_minor=total_minor-1
      WHERE order_id=$1 AND merchant_id='shop-b'`, [first]);
    await agrees();
  });

  await t.test("a supplier earns when a quote is accepted, and a cancelled supplier order gives it back", async () => {
    await admin("INSERT INTO souqak.stores (id, active, kind) VALUES ('store-m',true,'supplier')");
    await admin("INSERT INTO souqak.memberships VALUES ($1,'store-m',true,ARRAY['supplier.money.read'])", [b.id]);
    await admin("UPDATE money.fee_rates SET basis_points=100 WHERE store_kind='supplier'");
    await app.pglite.exec(`INSERT INTO souqak.orders (id, merchant_id, status) VALUES ('so-2026-00001','store-m','pending');
      INSERT INTO sourcing.quotes (id, vendor_id, supplier_id, started_by, state, version)
        VALUES ('q-2026-00001','shop-a','store-m','vendor','offered',1);
      INSERT INTO sourcing.versions (quote_id, version, notes, valid_until, delivery_days_min, delivery_days_max,
        subtotal_halalas, discount_halalas, shipping_halalas, total_halalas)
        VALUES ('q-2026-00001',1,'',current_date,1,2,10000,1000,500,9500);
      INSERT INTO sourcing.lines VALUES ('q-2026-00001',1,1,'sheet',NULL,'ع','Sheet',10,1000,10000);
      UPDATE sourcing.versions SET sent_at=now() WHERE quote_id='q-2026-00001';
      UPDATE sourcing.quotes SET state='accepted', closed_at=now(), closed_by='vendor', order_id='so-2026-00001'
        WHERE id='q-2026-00001'`);
    const supplier = member(b, "store-m", ["supplier.money.read"]);
    // 1 percent of the goods after the discount, 9000.
    assert.deepEqual(await figures(supplier), [0, 9410, 0]);
    const list = await value(ledger.listTransactions(supplier));
    assert.deepEqual(list.lines.map(l => [l.kind, l.source, l.amountMinor]), [["fee", "wholesale", -90], ["sale", "wholesale", 9500]]);
    const line = await value(ledger.readTransaction(supplier, list.lines[1].id));
    assert.deepEqual([line.quote.id, line.quote.totalMinor, line.quote.lines[0].quantity], ["q-2026-00001", 9500, 10]);
    await admin("UPDATE souqak.orders SET status='completed' WHERE id='so-2026-00001'");
    await admin("UPDATE money.wholesale_received SET at = now() - interval '8 days'");
    assert.deepEqual(await figures(supplier), [9410, 0, 0]);
    await admin("UPDATE souqak.orders SET status='cancelled' WHERE id='so-2026-00001'");
    assert.deepEqual(await figures(supplier), [0, 0, 0]);
    await agrees();
  });

  await t.test("the change is against the same number of days before", async () => {
    await admin("INSERT INTO souqak.stores (id, active) VALUES ('shop-z',true)");
    await admin("INSERT INTO souqak.memberships VALUES ($1,'shop-z',true,ARRAY['vendor.money.read'])", [a.id]);
    for (const [key, amount, daysAgo] of [["z1", 300, 0], ["z2", 200, 8], ["z3", 999, 14]]) {
      await app.pglite.exec(`BEGIN;
        INSERT INTO money.events (key,kind,merchant_id,source,order_id,gross_minor,occurred_at,actor)
          VALUES ('${key}','sale','shop-z','shop','ord-${key}',${amount},now() - interval '${daysAgo} days','x');
        INSERT INTO money.entries SELECT id,'store',gross_minor FROM money.events WHERE key='${key}';
        INSERT INTO money.entries SELECT id,'buyers',-gross_minor FROM money.events WHERE key='${key}';
        COMMIT`);
    }
    const overview = await value(ledger.readOverview(member(a, "shop-z"), { period: "week" }));
    assert.deepEqual([overview.earnedMinor, overview.previousEarnedMinor, overview.changePercent], [300, 200, 50]);
    // Events that no order stands behind are named.
    assert.equal((await admin("SELECT * FROM money.differences() WHERE problem='sale_without_order'")).length, 3);
  });

  await t.test("plans: choose, change at the end of the period, stop, and invoices without gaps", async () => {
    const numbers = async () => (await admin("SELECT number::int AS n FROM money.invoices ORDER BY number")).map(r => r.n);
    const page = await value(readPlan(shopA));
    assert.deepEqual([page.revision, page.current, page.invoices, page.simulated, page.billingMethod],
      ["0", null, [], true, "simulated"]);
    assert.deepEqual(page.plans.map(p => [p.id, p.monthlyMinor, p.yearlyMinor]),
      [["vendor-basic", 0, 0], ["vendor-plus", 0, 0]]);
    const key = randomUUID();
    const choose = { action: "choose", revision: "0", key, planId: "vendor-basic", period: "month" };
    assert.deepEqual((await changePlan(shopA, { ...choose, planId: "supplier-basic" })).errors, { planId: "invalid" });
    const made = await value(changePlan(shopA, choose));
    assert.deepEqual(await value(changePlan(shopA, choose)), made, "a double click");
    assert.equal(made.invoices.length, 1);
    assert.equal(made.invoices[0].number, "SIM-000001");
    assert.equal((await changePlan(shopA, { ...choose, key: randomUUID() })).code, "stale");
    assert.equal((await value(changePlan(shopB, { ...choose, key: randomUUID() }))).invoices[0].number, "SIM-000002");
    assert.equal((await changePlan(member(a, "shop-a", ["vendor.money.read"]), choose)).code, "denied");
    assert.equal((await readPlan(member(a, "shop-b"))).code, "denied");

    const next = await value(changePlan(shopA, { action: "choose", revision: made.revision, key: randomUUID(),
      planId: "vendor-plus", period: "year" }));
    assert.deepEqual([next.current.planId, next.current.nextPlanId, next.current.nextPeriod, next.invoices.length],
      ["vendor-basic", "vendor-plus", "year", 1]);
    // The period of shop-a ends today: the chosen plan starts and is invoiced.
    await admin(`UPDATE money.subscriptions SET anchor = anchor - 40, period_start = period_start - 40,
      period_end = (now() AT TIME ZONE 'Asia/Riyadh')::date WHERE merchant_id='shop-a'`);
    await admin("UPDATE money.invoices SET period_start = period_start").catch(error => assert.match(error.message, /only added to/));
    const renewed = await value(readPlan(shopA));
    assert.deepEqual([renewed.current.planId, renewed.current.period, renewed.current.nextPlanId], ["vendor-plus", "year", null]);
    const stopped = await value(changePlan(shopA, { action: "stop", revision: renewed.revision, key: randomUUID() }));
    assert.equal(stopped.current.renewsOn, null);
    assert.ok(stopped.current.endsOn);
    await admin(`UPDATE money.subscriptions SET period_end = (now() AT TIME ZONE 'Asia/Riyadh')::date
      WHERE merchant_id='shop-a'`);
    const ended = await value(readPlan(shopA));
    assert.equal(ended.current, null);
    const count = (await numbers()).length;
    assert.deepEqual(await numbers(), Array.from({ length: count }, (_, i) => i + 1));

    // A choice that fails on the way takes no number.
    await admin("ALTER TABLE money.subscription_history ADD CONSTRAINT broken CHECK (false) NOT VALID");
    assert.equal((await changePlan(shopA, { action: "choose", revision: ended.revision, key: randomUUID(),
      planId: "vendor-basic", period: "month" })).code, "unavailable");
    await admin("ALTER TABLE money.subscription_history DROP CONSTRAINT broken");
    assert.deepEqual([(await numbers()).length, Number((await one("SELECT last FROM money.invoice_numbers")).last),
      (await value(readPlan(shopA))).current], [count, count, null]);
    for (const sql of ["DELETE FROM money.invoices", "UPDATE money.invoices SET amount_minor=1"]) {
      await assert.rejects(admin(sql), /only added to/);
    }
  });
});
