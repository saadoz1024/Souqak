// One order record on embedded PostgreSQL. Run with: node --test tests/orders.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createShopperOrders } from "../lib/server/checkout-submission.ts";
import { isCommitUnknown } from "../lib/server/db.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const home = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null,
  building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" };
/** The same address as an order copies it. This person gave no short address. */
const copied = { ...home, shortAddress: null, name: "Test Person" };

test("orders", async t => {
  const app = await embeddedApp(t);
  const { admin, db, auth, a, b } = app;
  const newAddress = async (person, fields) => {
    const id = randomUUID();
    const { rows } = await db.query({ personId: person.id },
      "SELECT souqak.add_address($1,$2::jsonb,false,20) AS answer", [id, JSON.stringify(fields)]);
    assert.equal(rows[0].answer.outcome, "ok");
    return { id, revision: "1" };
  };
  const address = await newAddress(a, home);
  const choice = { delivery: "express", method: "card", address };
  const one = async (sql, values) => (await admin(sql, values))[0];
  const ask = async (person, sql, values, businessId) =>
    (await db.query({ personId: person.id, businessId }, sql, values)).rows[0].answer;
  const review = (person, wanted = choice) =>
    ask(person, "SELECT souqak.review_checkout($1::jsonb) AS answer", [JSON.stringify(wanted)]);
  const place = (person, key, seen, wanted = choice) =>
    ask(person, "SELECT souqak.place_order($1,$2,$3::jsonb) AS answer", [key, seen, JSON.stringify(wanted)]);
  const pay = (person, id, result) =>
    ask(person, "SELECT souqak.settle_simulated_payment($1,$2) AS answer", [id, result]);
  async function order(person = a, wanted = choice) {
    const placed = await place(person, randomUUID(), (await review(person, wanted)).review.review, wanted);
    assert.equal(placed.outcome, "ok", JSON.stringify(placed));
    return placed.order;
  }

  const basket = createShopperBasket(auth, () => true, db.forAccount());
  async function put(person, slug, quantity) {
    const { revision } = await basket.read(person.session);
    const selection = quantity === null ? undefined : await basket.select(person.session, slug);
    const item = (await basket.read(person.session, { includeSelection: true })).items.find(i => i.slug === slug);
    return basket.write(person.session, revision,
      { type: "quantity", slug, quantity, selection: selection ?? item.selection });
  }
  const inBasket = async person => Object.fromEntries((await basket.read(person.session)).items.map(i => [i.slug, i.quantity]));
  const stock = async () => Object.fromEntries((await admin(
    "SELECT merchant_id, on_hand::int, held::int, hold_count::int FROM inventory.stock ORDER BY 1"))
    .map(row => [row.merchant_id, [row.on_hand, row.held, row.hold_count]]));
  const counts = () => one(`SELECT (SELECT count(*)::int FROM souqak.shopper_orders) AS orders,
    (SELECT count(*)::int FROM souqak.shopper_order_stores) AS parts,
    (SELECT count(*)::int FROM souqak.shopper_order_lines) AS lines,
    (SELECT count(*)::int FROM souqak.shopper_order_payments) AS payments,
    (SELECT count(*)::int FROM souqak.shopper_order_history) AS history,
    (SELECT count(*)::int FROM inventory.basket_stock_holds) AS holds`);
  const fill = async (person = a) => { await put(person, "shop-a-cup", 2); await put(person, "shop-b-cup", 1); };
  const restock = () => admin("UPDATE inventory.stock SET on_hand=7+held, revision=revision+1");

  await t.test("a basket from two stores becomes one paid order with one part per store", async () => {
    await fill();
    const before = await counts();
    const seen = await review(a);
    assert.equal(seen.outcome, "ok");
    const { review: quote } = seen;
    assert.match(quote.review, /^[0-9a-f]{64}$/);
    // 2 x 101 and 1 x 101 halalas, and one express parcel from each store.
    assert.deepEqual([quote.itemsMinor, quote.savingsMinor, quote.discountMinor, quote.shippingMinor,
      quote.taxMinor, quote.totalMinor], [303, 27, 0, 1198, 0, 1501]);
    assert.deepEqual(quote.deliveries.map(d => [d.service, d.shippingMinor]),
      [["standard", 0], ["express", 1198], ["same-day", quote.deliveries[2].shippingMinor]]);
    assert.deepEqual(await counts(), before, "a review saves nothing");

    const placed = await place(a, randomUUID(), quote.review);
    assert.equal(placed.outcome, "ok");
    const { order: made } = placed;
    assert.match(made.number, /^#ORD-\d{6}-[0-9A-HJKMNP-TV-Z]{8}$/);
    assert.equal(made.status, "awaiting_payment");
    assert.deepEqual([made.shipTo, made.billTo], [copied, copied]);
    assert.deepEqual(made.payment, { provider: "simulated", method: "card", status: "processing" });
    assert.deepEqual(made.stores.map(s => [s.merchantId, s.status, s.itemsMinor, s.shippingMinor, s.totalMinor,
      s.lines.map(l => [l.line, l.slug, l.quantity, l.unitPriceMinor])]), [
      ["shop-a", "unpaid", 202, 599, 801, [[1, "shop-a-cup", 2, 101]]],
      ["shop-b", "unpaid", 101, 599, 700, [[1, "shop-b-cup", 1, 101]]],
    ]);
    assert.deepEqual(await stock(), { "shop-a": [7, 2, 1], "shop-b": [7, 1, 1] });
    assert.deepEqual(await inBasket(a), { "shop-a-cup": 2, "shop-b-cup": 1 }, "the basket waits for the payment");

    const paid = await pay(a, made.id, "succeeded");
    assert.equal(paid.outcome, "ok");
    assert.equal(paid.order.status, "new");
    assert.ok(paid.order.paidAt);
    assert.equal(paid.order.payment.status, "succeeded");
    assert.deepEqual(paid.order.stores.map(s => [s.status, s.steps.map(step => step.status)]), [["new", ["new"]], ["new", ["new"]]]);
    assert.deepEqual(await stock(), { "shop-a": [5, 0, 0], "shop-b": [6, 0, 0] });
    assert.deepEqual(await inBasket(a), {});
    assert.deepEqual((await admin(`SELECT actor, action, merchant_id FROM souqak.shopper_order_history
      WHERE order_id=$1 ORDER BY id`, [made.id])).map(h => [h.actor === a.id, h.action, h.merchant_id]), [
      [true, "placed", null], [true, "paid", null], [true, "new", "shop-a"], [true, "new", "shop-b"],
    ]);
  });

  await t.test("a double click makes one order, and the key refuses another basket", async () => {
    await restock();
    await fill();
    const before = await counts();
    const key = randomUUID();
    const { review: { review: seen } } = await review(a);
    const [first, second] = await Promise.all([place(a, key, seen), place(a, key, seen)]);
    assert.equal(first.outcome, "ok");
    assert.deepEqual(second, first);
    const after = await counts();
    assert.deepEqual([after.orders - before.orders, after.payments - before.payments, after.holds - before.holds], [1, 1, 2]);
    assert.equal((await place(a, key, seen, { ...choice, method: "paypal" })).outcome, "conflict");
    assert.equal((await place(a, key, "0".repeat(64))).outcome, "conflict");
    const other = await place(a, randomUUID(), seen);
    assert.deepEqual([other.outcome, other.order.id], ["open", first.order.id], "one unpaid order at a time");
    assert.equal((await review(a)).outcome, "open");
    assert.deepEqual(await counts(), after);
    assert.equal((await pay(a, first.order.id, "abandoned")).outcome, "ok");
  });

  // What waits to go back for one order.
  const late = id => admin(`SELECT l.order_status, l.state, l.revision::int, l.amount_minor = o.total_minor AS whole
    FROM souqak.late_payments l JOIN souqak.shopper_orders o ON o.id = l.order_id WHERE l.order_id=$1`, [id]);

  await t.test("a payment that fails or is given up returns the stock once and keeps the basket", async () => {
    await fill();
    const free = await stock();
    for (const [result, status] of [["failed", "payment_failed"], ["abandoned", "abandoned"]]) {
      const { id } = await order();
      assert.notDeepEqual(await stock(), free);
      const ended = await pay(a, id, result);
      assert.deepEqual([ended.outcome, ended.order.status], ["ok", status]);
      assert.deepEqual(ended.order.stores.map(s => s.status), ["unpaid", "unpaid"]);
      assert.deepEqual(await stock(), free);
      const again = await counts();
      assert.deepEqual(await pay(a, id, result), ended, "the same answer twice");
      assert.deepEqual(await late(id), [], "nothing was paid");
      for (let time = 0; time < 2; time++) {
        const answer = await pay(a, id, "succeeded");
        assert.deepEqual([answer.outcome, answer.order.status], ["conflict", status]);
      }
      assert.deepEqual([await stock(), await counts()], [free, again]);
      assert.deepEqual(await late(id), [{ order_status: status, state: "to_return", revision: 1, whole: true }],
        "the late money is written down once");
      assert.deepEqual(await inBasket(a), { "shop-a-cup": 2, "shop-b-cup": 1 });
    }
  });

  await t.test("after the time runs out a late yes is no sale", async () => {
    const free = await stock();
    const { id } = await order();
    await admin("UPDATE souqak.shopper_orders SET held_until=now()-interval '1 second' WHERE id=$1", [id]);
    assert.equal((await pay(b, id, "succeeded")).outcome, "missing", "another person's order");
    assert.deepEqual(await late(id), []);
    const answer = await pay(a, id, "succeeded");
    assert.deepEqual([answer.outcome, answer.order.status, answer.order.payment.status], ["conflict", "expired", "expired"]);
    assert.deepEqual(await late(id), [{ order_status: "expired", state: "to_return", revision: 1, whole: true }]);
    assert.deepEqual(await admin("SELECT key FROM money.events WHERE order_id=$1", [id]), [], "no sale in the ledger");
    assert.deepEqual(await stock(), free);
    assert.equal((await one(`SELECT actor FROM souqak.shopper_order_history WHERE order_id=$1 AND action='expired'`, [id])).actor, "system");

    const forgotten = await order();
    await admin("UPDATE souqak.shopper_orders SET held_until=now()-interval '1 second' WHERE id=$1", [forgotten.id]);
    assert.equal(await ask(b, "SELECT souqak.expire_unpaid_orders(20) AS answer"), 1, "anybody's request may clean up");
    assert.deepEqual(await stock(), free);
    assert.equal(await ask(b, "SELECT souqak.expire_unpaid_orders(20) AS answer"), 0);
  });

  await t.test("another person can neither pay for an order nor learn that it exists", async () => {
    const { id } = await order();
    const before = [await stock(), await counts()];
    assert.deepEqual(await pay(b, id, "succeeded"), { outcome: "missing" });
    assert.deepEqual(await pay(b, "ord-261224-00000000", "succeeded"), { outcome: "missing" });
    for (const sql of ["SELECT souqak.review_checkout('{}') AS answer",
      "SELECT souqak.place_order(gen_random_uuid(),'x','{}') AS answer",
      `SELECT souqak.settle_simulated_payment('${id}','succeeded') AS answer`])
      assert.deepEqual((await db.query(null, sql)).rows[0].answer, { outcome: "denied" }, "nobody signed in");
    assert.deepEqual([await stock(), await counts()], before);
    for (const table of ["shopper_orders", "shopper_order_stores", "shopper_order_lines", "shopper_order_payments",
      "shopper_order_history", "order_settings", "delivery_services"])
      await assert.rejects(db.query({ personId: a.id, businessId: "shop-a" }, "SELECT * FROM souqak." + table), { code: "42501" }, table);
    for (const call of [`souqak.finish_order('${id}','paid')`, `souqak.order_view('${id}')`,
      `inventory.spend_stock('${a.id}','shop-a',gen_random_uuid())`,
      `inventory.hold_stock('${a.id}','shop-a','shop-a-cup','shop-a-cup',0,1,gen_random_uuid())`,
      `inventory.release_stock('${a.id}','shop-a',gen_random_uuid())`])
      await assert.rejects(db.query({ personId: a.id, businessId: "shop-a" }, `SELECT ${call}`), { code: "42501" }, call);
    await pay(a, id, "abandoned");
  });

  await t.test("a changed price or a missing piece stops the order and leaves nothing behind", async () => {
    const { review: { review: seen } } = await review(a);
    const before = [await stock(), await counts()];
    await admin("UPDATE souqak.products SET price_halalas=105 WHERE id='shop-b-cup'");
    const dearer = await place(a, randomUUID(), seen);
    assert.equal(dearer.outcome, "changed");
    assert.equal(dearer.review.itemsMinor, 307);
    assert.deepEqual([await stock(), await counts()], before);

    // The second line is gone after the first one could have been held.
    await admin("UPDATE inventory.stock SET on_hand=0 WHERE product_id='shop-b-cup'");
    const gone = await place(a, randomUUID(), dearer.review.review);
    assert.equal(gone.outcome, "changed");
    assert.equal(gone.review.review, null);
    assert.deepEqual(gone.review.lines.map(l => l.availability), ["sufficient", "out-of-stock"]);
    assert.deepEqual(await counts(), before[1]);
    await admin("UPDATE inventory.stock SET on_hand=7 WHERE product_id='shop-b-cup'");
    await admin("UPDATE souqak.products SET price_halalas=101 WHERE id='shop-b-cup'");
  });

  await t.test("a store that does not take this person's orders stops the order and leaves nothing behind", async () => {
    const { review: { review: seen } } = await review(a);
    const before = [await stock(), await counts()];
    const { was } = await one("SELECT pg_get_functiondef('souqak.may_order_from(text,text)'::regprocedure) AS was");
    await admin(`CREATE OR REPLACE FUNCTION souqak.may_order_from(account text, store text) RETURNS boolean
      LANGUAGE sql STABLE AS $$ SELECT NOT (account = '${a.id}' AND store = 'shop-b') $$`);
    assert.deepEqual(await place(a, randomUUID(), seen), { outcome: "cannot_order" });
    assert.deepEqual([await stock(), await counts()], before);
    await admin(was);
  });

  await t.test("only the ticked lines are bought", async () => {
    const only = { ...choice, lines: [{ slug: "shop-b-cup", optionId: null }] };
    const { id, stores } = await order(a, only);
    assert.deepEqual(stores.map(s => s.lines.map(l => l.slug)), [["shop-b-cup"]]);
    assert.equal((await pay(a, id, "succeeded")).outcome, "ok");
    assert.deepEqual(await inBasket(a), { "shop-a-cup": 2 });
  });

  await t.test("a part moves only forward, and cancelling it puts its pieces back", async () => {
    await put(a, "shop-b-cup", 1);
    const { id } = await order();
    const move = (store, status) => admin(
      "UPDATE souqak.shopper_order_stores SET status=$3 WHERE order_id=$1 AND merchant_id=$2", [id, store, status]);
    await assert.rejects(move("shop-a", "accepted"), { code: "23514" }, "nobody paid yet");
    await pay(a, id, "succeeded");
    const sold = await stock();
    await assert.rejects(move("shop-a", "completed"), { code: "23514" });
    await assert.rejects(admin("UPDATE souqak.shopper_orders SET status='expired', paid_at=NULL WHERE id=$1", [id]), { code: "23514" });
    await move("shop-a", "cancelled");
    assert.deepEqual(await stock(), { ...sold, "shop-a": [sold["shop-a"][0] + 2, 0, 0] });
    await assert.rejects(move("shop-a", "new"), { code: "23514" });
    for (const status of ["accepted", "shipped", "completed"]) await move("shop-b", status);
    const { order: seen } = await pay(a, id, "succeeded");
    assert.deepEqual([seen.status, seen.stores.map(s => [s.status, s.receivedAt !== null])],
      ["completed", [["cancelled", false], ["completed", true]]]);
  });

  // Every case below starts from an empty basket, no unpaid order and seven pieces of each cup.
  async function fresh() {
    for (const { id } of await admin("SELECT id FROM souqak.shopper_orders WHERE status='awaiting_payment' AND account_id=$1", [a.id]))
      await pay(a, id, "abandoned");
    await restock();
    await fill();
  }
  const list = (person, status = null, page = 1, size = 10) =>
    ask(person, "SELECT souqak.list_orders($1,$2,$3) AS answer", [status, page, size]);
  const read = (person, id) => ask(person, "SELECT souqak.read_order($1) AS answer", [id]);
  const attempt = (person, key) => ask(person, "SELECT souqak.read_attempt($1) AS answer", [key]);

  await t.test("the address is a copy, and one that changed or belongs to somebody else stops the order", async () => {
    await fresh();
    const office = await newAddress(a, { ...home, firstName: "Office", city: "Jeddah", region: "makkah" });
    const wanted = { ...choice, address: office, billing: address };
    const key = randomUUID();
    const { review: { review: seen } } = await review(a, wanted);
    const placed = await place(a, key, seen, wanted);
    assert.deepEqual([placed.order.shipTo.name, placed.order.shipTo.city, placed.order.billTo.name],
      ["Office Person", "Jeddah", "Test Person"]);
    const change = (action, revision, fields) => ask(a, "SELECT souqak.change_address($1,$2,$3,$4::jsonb,NULL) AS answer",
      [office.id, revision, action, fields && JSON.stringify(fields)]);
    assert.equal((await change("edit", 1, { ...home, city: "Abha" })).outcome, "ok");
    assert.deepEqual(await place(a, key, seen, wanted), placed, "the same key finds its order after the edit");
    assert.equal((await pay(a, placed.order.id, "abandoned")).order.shipTo.city, "Jeddah");
    const before = await counts();
    const stale = { outcome: "stale", field: "address", revision: "2" };
    assert.deepEqual([await review(a, wanted), await place(a, randomUUID(), seen, wanted)], [stale, stale]);
    assert.equal((await change("delete", 2)).outcome, "ok");
    const theirs = { ...choice, address: await newAddress(b, home) };
    for (const [other, field] of [[wanted, "address"], [theirs, "address"], [{ ...choice, billing: theirs.address }, "billing"],
      [{ delivery: "express", method: "card", shipTo: home }, "address"]])
      assert.deepEqual(await place(a, randomUUID(), seen, other), { outcome: "missing", field });
    assert.deepEqual(await counts(), before);
    assert.equal((await review(a, { delivery: "express" })).outcome, "ok", "prices can be seen before an address is chosen");
  });

  await t.test("a shopper reads only the own orders, by number, by attempt and in the list", async () => {
    await fresh();
    const key = randomUUID();
    const made = (await place(a, key, (await review(a)).review.review)).order;
    assert.deepEqual([(await read(a, made.id)).order, (await attempt(a, key)).order], [made, made]);
    const missing = { outcome: "missing" };
    assert.deepEqual([await read(b, made.id), await attempt(b, key), await read(b, "ord-261224-00000000"),
      await attempt(a, randomUUID())], [missing, missing, missing, missing]);
    const mine = (await list(a, null, 1, 50)).page;
    assert.deepEqual(mine.orders[0], made);
    assert.equal(mine.total, mine.orders.length);
    assert.deepEqual(mine.orders.map(o => o.placedAt), mine.orders.map(o => o.placedAt).sort().reverse(), "newest first");
    assert.ok(mine.orders.every(o => !["payment_failed", "abandoned", "expired"].includes(o.status)));
    assert.deepEqual((await list(b)).page, { page: 1, size: 10, total: 0, orders: [] });
    const second = (await list(a, null, 2, 1)).page;
    assert.deepEqual([second.total, second.orders], [mine.total, [mine.orders[1]]]);
    const completed = (await list(a, "completed")).page;
    assert.ok(completed.total > 0 && completed.total < mine.total);
    assert.ok(completed.orders.every(o => o.status === "completed"));

    await admin("UPDATE souqak.shopper_orders SET held_until=now()-interval '1 second' WHERE id=$1", [made.id]);
    assert.equal((await read(a, made.id)).order.status, "expired", "also before the clean-up");
    assert.equal((await list(a)).page.total, mine.total - 1);
    for (const sql of [`souqak.read_order('${made.id}')`, `souqak.read_attempt('${key}')`, "souqak.list_orders(NULL,1,10)"])
      assert.deepEqual((await db.query(null, `SELECT ${sql} AS answer`)).rows[0].answer, { outcome: "denied" }, sql);
  });

  await t.test("a store sees its own paid part and no sign of another store", async () => {
    await fresh();
    const { id } = await order();
    const partOf = (person, store) => ask(person, "SELECT souqak.read_store_order($1) AS answer", [id], store);
    const parts = (person, store, status = null, size = 50) =>
      ask(person, "SELECT souqak.list_store_orders($1,1,$2) AS answer", [status, size], store);
    for (const answer of [await partOf(a, "shop-a"), await parts(a, "shop-a")])
      assert.deepEqual(answer, { outcome: "denied" }, "a member without the permission");
    await admin("UPDATE souqak.memberships SET permissions=permissions || ARRAY['vendor.order.read']");
    assert.deepEqual(await partOf(b, "shop-b"), { outcome: "missing" }, "nobody paid yet");
    const before = (await parts(b, "shop-b")).page.total;
    await pay(a, id, "succeeded");

    const { order: part } = await partOf(b, "shop-b");
    assert.deepEqual([part.id, part.status, part.itemsMinor, part.shippingMinor, part.totalMinor, part.shipTo.name],
      [id, "new", 101, 599, 700, "Test Person"]);
    assert.deepEqual(part.lines.map(l => [l.line, l.slug]), [[1, "shop-b-cup"]]);
    const { phone: _, ...withoutPhone } = copied;
    const said = JSON.stringify([part, await parts(b, "shop-b")]);
    for (const secret of ["shop-a", "billTo", "accountId", a.id, "1501", "phone", home.phone, home.phone.slice(-9)])
      assert.ok(!said.includes(secret), secret);
    assert.deepEqual(part.shipTo, withoutPhone, "the parcel still finds its way");
    assert.equal((await read(a, id)).order.shipTo.phone, home.phone, "the shopper sees the whole address");
    const all = (await parts(b, "shop-b")).page;
    assert.deepEqual([all.total, all.orders[0]], [before + 1, { ...part, stage: "new" }]);
    assert.ok((await parts(b, "shop-b", "completed")).page.orders.every(o => o.status === "completed"));
    assert.equal((await parts(b, "shop-b", null, 1)).page.orders.length, 1);
    assert.deepEqual([await partOf(a, "shop-b"), await parts(a, "shop-b"), await partOf(b, null)],
      [{ outcome: "denied" }, { outcome: "denied" }, { outcome: "denied" }], "not a member there");
    await admin("UPDATE souqak.memberships SET permissions=array_remove(permissions,'vendor.order.read')");
  });

  await t.test("when the answer to the COMMIT is lost, the order and the payment are found again and made once", async () => {
    await fresh();
    const key = randomUUID();
    const { review: { review: seen } } = await review(a);
    const before = await counts();
    app.loseNextCommit = true;
    await assert.rejects(place(a, key, seen), isCommitUnknown);
    const { order: found } = await attempt(a, key);
    assert.equal(found.status, "awaiting_payment");
    assert.deepEqual((await place(a, key, seen)).order, found);
    const after = await counts();
    assert.deepEqual([after.orders - before.orders, after.payments - before.payments, after.holds - before.holds], [1, 1, 2]);
    const full = await stock();
    app.loseNextCommit = true;
    await assert.rejects(pay(a, found.id, "succeeded"), isCommitUnknown);
    assert.equal((await read(a, found.id)).order.payment.status, "succeeded");
    assert.equal((await pay(a, found.id, "succeeded")).outcome, "ok");
    assert.deepEqual(await stock(), { "shop-a": [full["shop-a"][0] - 2, 0, 0], "shop-b": [full["shop-b"][0] - 1, 0, 0] });
  });

  await t.test("a coupon is used once by an order, given back when nobody pays, and untouched by a review", async () => {
    await fresh();
    // 10 halalas off in shop A. The coupon piece's own functions, or while they are not joined a stand-in
    // with the agreed names and answers.
    const { real } = await one("SELECT to_regprocedure('souqak.use_coupon(text,text,jsonb)') IS NOT NULL AS real");
    if (real) {
      await admin(`INSERT INTO souqak.coupons SELECT * FROM jsonb_populate_record(NULL::souqak.coupons, '{"id":"c-ten",
        "merchant_id":"shop-a","name":"Ten","code":"TEN","kind":"amount","value":10,"currency":"SAR","every_product":true,
        "starts_on":"2026-01-01","ends_on":"2099-12-31","state":"active","revision":1,"created_at":"2026-01-01"}')`);
    } else {
      await admin(`CREATE TABLE souqak.test_uses (order_id text PRIMARY KEY, code text, lines jsonb)`);
      await admin(`CREATE FUNCTION souqak.use_coupon(order_id text, code text, lines jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
        BEGIN
          IF code <> 'TEN' THEN RETURN '{"outcome":"unknown"}'; END IF;
          INSERT INTO souqak.test_uses VALUES (order_id, code, lines);
          RETURN jsonb_build_object('outcome','ok','discountMinor',10,'currency','SAR',
            'lines',(SELECT jsonb_agg(jsonb_build_object('line',l->>'line','discountMinor',CASE WHEN l->>'line'='1' THEN 10 ELSE 0 END))
              FROM jsonb_array_elements(lines) l),
            'coupons','[{"id":"c1","merchantId":"shop-a","code":"TEN","kind":"amount","value":10,"discountMinor":10}]'::jsonb);
        END $$`);
      await admin(`CREATE FUNCTION souqak.release_coupon(order_id text) RETURNS void LANGUAGE sql SECURITY DEFINER AS
        'DELETE FROM souqak.test_uses u WHERE u.order_id = $1'`);
    }
    const uses = async () => (await admin(real ? "SELECT order_id FROM souqak.coupon_uses WHERE released_at IS NULL"
      : "SELECT order_id FROM souqak.test_uses")).map(use => use.order_id);
    const coupon = { ...choice, coupon: "TEN" };
    const { review: quote } = await review(a, coupon);
    assert.deepEqual([quote.coupon.outcome, quote.discountMinor, quote.totalMinor], ["ok", 10, 1491]);
    assert.deepEqual(await uses(), []);
    for (const result of ["failed", "abandoned"]) {
      const made = await order(a, coupon);
      assert.deepEqual(await uses(), [made.id]);
      assert.deepEqual([made.couponCode, made.discountMinor, made.stores.map(s => [s.discountMinor, s.totalMinor])],
        ["TEN", 10, [[10, 791], [0, 700]]]);
      await pay(a, made.id, result);
      assert.deepEqual(await uses(), [], result);
    }
    const late = await order(a, coupon);
    await admin("UPDATE souqak.shopper_orders SET held_until=now()-interval '1 second' WHERE id=$1", [late.id]);
    await ask(b, "SELECT souqak.expire_unpaid_orders(20) AS answer");
    assert.deepEqual(await uses(), [], "expired");
    const wrong = { ...choice, coupon: "NONE" };
    assert.deepEqual([(await review(a, wrong)).review.coupon.outcome, (await review(a, wrong)).review.review], ["unknown", null]);
    assert.equal((await place(a, randomUUID(), "0".repeat(64), wrong)).outcome, "changed");
    const kept = await order(a, coupon);
    await pay(a, kept.id, "succeeded");
    assert.deepEqual(await uses(), [kept.id]);
  });

  await t.test("tax is added, and a charge that is missing is never free", async () => {
    await fresh();
    await admin("UPDATE souqak.order_settings SET tax_basis_points=1500");
    // 15 percent of 801 and of 700, rounded for each store.
    const { taxMinor, totalMinor } = await order();
    assert.deepEqual([taxMinor, totalMinor], [225, 1726]);
    await admin("UPDATE souqak.order_settings SET tax_basis_points=0");
    await fresh();
    await admin("UPDATE souqak.delivery_services SET order_before='00:00' WHERE name='same-day'");
    const sameDay = { ...choice, delivery: "same-day" };
    const { review: late } = await review(a, sameDay);
    assert.deepEqual([late.review, late.shippingMinor, late.taxMinor, late.totalMinor, late.deliveries[2].shippingMinor],
      [null, null, null, null, null]);
    assert.equal((await place(a, randomUUID(), "0".repeat(64), sameDay)).outcome, "changed");
    await admin("UPDATE souqak.delivery_services SET order_before=NULL WHERE name='same-day'");
    const { review: early } = await review(a, sameDay);
    assert.deepEqual([early.shippingMinor, early.totalMinor], [2598, 2901]);
    assert.match(early.review, /^[0-9a-f]{64}$/);
    await admin("UPDATE souqak.delivery_services SET order_before='12:00' WHERE name='same-day'");
  });

  await t.test("what changes in the basket during the payment stays there", async () => {
    await fresh();
    const { id } = await order();
    await put(a, "shop-a-cup", 5);
    const { revision, items } = await basket.read(a.session);
    const cup = items.find(i => i.slug === "shop-b-cup");
    await basket.write(a.session, revision, { type: "save", slug: cup.slug, saved: true,
      selection: await basket.select(a.session, cup.slug) });
    await pay(a, id, "succeeded");
    assert.deepEqual((await basket.read(a.session)).items.map(i => [i.slug, i.quantity, i.saved]).sort(),
      [["shop-a-cup", 3, false], ["shop-b-cup", null, true]]);
  });

  await t.test("a whole purchase through the routes", async () => {
    await fresh();
    const origin = "http://127.0.0.1:3000";
    const routesOf = person => createShopperOrders(async () =>
      ({ accountId: person.id, query: (sql, values) => db.query({ personId: person.id }, sql, values) }), origin, async () => "simulated");
    const send = async (work, body, search = "") => {
      const response = await work(new Request(origin + "/api/shopper/orders" + search, { method: body ? "POST" : "GET",
        headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json" }, body: body && JSON.stringify(body) }));
      return [response.status, await response.json()];
    };
    const mine = routesOf(a);
    const [, { result: quote }] = await send(mine.review, choice);
    const key = randomUUID();
    const body = { ...choice, key, review: quote.review };
    const before = await counts();
    app.loseNextCommit = true; // Lost by the clean-up before the order, which may fail without harm.
    const [status, { result: made }] = await send(mine.place, body);
    assert.deepEqual([status, made.status, made.totalMinor], [200, "awaiting_payment", quote.totalMinor]);
    assert.deepEqual(await send(mine.place, body), [200, { result: made }]);
    assert.deepEqual(await send(r => mine.attempt(r, key)), [200, { result: made }]);
    assert.equal((await counts()).orders - before.orders, 1);
    const open = await send(mine.review, choice);
    assert.deepEqual([open[0], open[1].error, open[1].order.id], [409, "open", made.id]);
    app.loseNextCommit = true;
    assert.deepEqual(await send(r => mine.pay(r, made.id), { result: "succeeded" }), [503, { error: "unconfirmed" }]);
    const [, { result: paid }] = await send(r => mine.read(r, made.id));
    assert.deepEqual([paid.status, paid.payment.status], ["new", "succeeded"]);
    const [, late] = await send(r => mine.pay(r, made.id), { result: "failed" });
    assert.deepEqual([late.error, late.order.payment.status], ["conflict", "succeeded"]);
    assert.deepEqual((await send(mine.list, null, "?status=new&size=1"))[1].result.orders, [paid]);
    const theirs = routesOf(b);
    assert.deepEqual([await send(r => theirs.read(r, made.id)), await send(r => theirs.pay(r, made.id), { result: "failed" }),
      await send(r => theirs.attempt(r, key))], Array(3).fill([404, { error: "missing" }]));
    assert.deepEqual(await send(mine.review, choice), [409, { error: "empty" }]);
  });

  await t.test("an ordered product counts as ordered", async () => {
    const ordered = async id => (await one("SELECT souqak.product_is_ordered($1) AS yes", [id])).yes;
    assert.equal(await ordered("shop-a-cup"), true);
    assert.equal(await ordered("shop-a-draft"), false);
    // A product that nobody else ever ordered: it counts from the first moment and no longer once nobody paid.
    await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar,
      description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      VALUES ('shop-a-new','shop-a','shop-a-new',true,'a','b','c','d','cat','brand',101,110,4,'store',7)`);
    await admin("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ('shop-a-new','shop-a',7,1)");
    await put(a, "shop-a-new", 1);
    const only = { ...choice, lines: [{ slug: "shop-a-new", optionId: null }] };
    const { id } = await order(a, only);
    assert.equal(await ordered("shop-a-new"), true, "waiting for the payment");
    await pay(a, id, "abandoned");
    assert.equal(await ordered("shop-a-new"), false);
    await admin("UPDATE souqak.products SET published=false WHERE id='shop-a-new'");
    await admin("DELETE FROM souqak.products WHERE id='shop-a-new'");
    assert.equal((await read(a, id)).order.stores[0].lines[0].slug, "shop-a-new", "the old attempt can still be read");
  });
});
