// Cancel, return, decide, refund and restock on embedded PostgreSQL. Run with: node --test tests/returns.mjs
// Two people at the very same moment are in tests/returns-native.mjs.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { confirmReceived } from "../lib/server/fulfilment.ts";
import { changeSellerOrder } from "./fixtures/sellers.mjs";
import { subjectChecks } from "../lib/server/notifications.ts";
import { cancelOrder, changeStoreReturn, createReturnsDoor, listStoreReturns, readOrderReturns, readReturn, readStoreReturn,
  requestReturn, withdrawReturn } from "../lib/server/returns.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const home = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null,
  building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" };
const seller = ["vendor.order.read", "vendor.order.accept", "vendor.order.ship", "vendor.return.read",
  "vendor.return.decide", "vendor.return.receive"];

test("returns", async t => {
  const app = await embeddedApp(t);
  const { admin, db, auth, a, b } = app;
  const one = async (sql, values) => (await admin(sql, values))[0];
  const ask = async (person, sql, values) => (await db.query({ personId: person.id ?? person }, sql, values)).rows[0].answer;

  await admin("UPDATE souqak.memberships SET permissions = permissions || $1::text[]", [seller]);
  for (const [name, permissions] of [["clerk", ["vendor.return.read"]], ["keeper", seller]]) {
    await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
    await admin("INSERT INTO souqak.memberships VALUES ($1,'shop-a',true,$2)", [name, permissions]);
  }

  /** A member as lib/server/request.ts would make it. The check in the server can be lied to. */
  function member(id, store, permissions) {
    const identity = { personId: id, businessId: store };
    return { accountId: id, merchantId: store,
      memberships: [{ userId: id, merchantId: store, active: true, permissions }],
      query: (sql, values) => db.query(identity, sql, values),
      transaction: work => db.transaction(identity, work) };
  }
  const shopA = member("keeper", "shop-a", seller);
  const shopB = member(b.id, "shop-b", seller);
  const clerk = member("clerk", "shop-a", ["vendor.return.read"]);
  const liar = member("clerk", "shop-a", seller);
  const person = id => ({ accountId: id, query: (sql, values) => db.query({ personId: id }, sql, values) });
  const buyer = person(a.id);
  const stranger = person(b.id);

  const address = { id: randomUUID(), revision: "1" };
  assert.equal((await ask(a, "SELECT souqak.add_address($1,$2::jsonb,false,20) AS answer",
    [address.id, JSON.stringify(home)])).outcome, "ok");
  const basket = createShopperBasket(auth, () => true, db.forAccount());
  async function put(slug, quantity) {
    const { revision } = await basket.read(a.session);
    const selection = await basket.select(a.session, slug);
    await basket.write(a.session, revision, { type: "quantity", slug, quantity, selection });
  }
  const choice = { delivery: "standard", method: "card", address };
  /** An order that is paid. discount: halalas off the shop-a line, as a coupon would give. */
  async function bought(cups = 3, discount = 0) {
    await admin("UPDATE inventory.stock SET on_hand = 50 + held, revision = revision + 1");
    await put("shop-a-cup", cups);
    await put("shop-b-cup", 1);
    const seen = await ask(a, "SELECT souqak.review_checkout($1::jsonb) AS answer", [JSON.stringify(choice)]);
    const placed = await ask(a, "SELECT souqak.place_order($1,$2,$3::jsonb) AS answer",
      [randomUUID(), seen.review.review, JSON.stringify(choice)]);
    assert.equal(placed.outcome, "ok", JSON.stringify(placed));
    const { id } = placed.order;
    if (discount) {
      await admin("UPDATE souqak.shopper_order_lines SET discount_minor=$2 WHERE order_id=$1 AND merchant_id='shop-a'",
        [id, discount]);
      for (const [table, where] of [["shopper_order_stores", "order_id=$1 AND merchant_id='shop-a'"],
        ["shopper_orders", "id=$1"]]) {
        await admin(`UPDATE souqak.${table} SET discount_minor=$2, total_minor=total_minor-$2 WHERE ${where}`, [id, discount]);
      }
    }
    await ask(a, "SELECT souqak.settle_simulated_payment($1,'succeeded') AS answer", [id]);
    return id;
  }
  const good = async result => { const answer = await result; assert.ok(answer.ok, JSON.stringify(answer)); return answer.value; };
  const code = async result => { const answer = await result; return answer.ok ? "ok" : answer.code; };
  const part = async (id, store = "shop-a") => one(`SELECT status, revision::text, total_minor::int AS total,
    shipping_minor::int AS shipping, tax_minor::int AS tax FROM souqak.shopper_order_stores
    WHERE order_id=$1 AND merchant_id=$2`, [id, store]);
  const step = async (id, action) => good(changeSellerOrder(shopA, "vendor", id,
    { action, key: randomUUID(), revision: (await part(id)).revision }));
  async function received(cups = 3, discount = 0) {
    const id = await bought(cups, discount);
    await step(id, "accept");
    await step(id, "ship");
    await good(confirmReceived(buyer, id, { merchantId: "shop-a", revision: (await part(id)).revision }));
    return id;
  }
  const shelf = async () => (await one("SELECT on_hand::int AS n FROM inventory.stock WHERE product_id='shop-a-cup'")).n;
  const refunds = async id => (await one(`SELECT count(*)::int AS n, coalesce(sum(gross_minor),0)::int AS total
    FROM money.events WHERE order_id=$1 AND merchant_id='shop-a' AND kind='refund'`, [id]));
  const open = async id => (await one(
    "SELECT count(*)::int AS n FROM money.holds WHERE order_id=$1 AND released_at IS NULL", [id])).n;
  const returns = async id => (await one("SELECT count(*)::int AS n FROM souqak.returns WHERE order_id=$1", [id])).n;
  const noDifference = async () => assert.deepEqual(await admin("SELECT * FROM money.differences()"), []);
  const told = async (who, subject) => (await admin(
    "SELECT kind FROM souqak.notifications WHERE person_id=$1 AND subject_id=$2 ORDER BY seq", [who, subject]))
    .map(row => row.kind);
  const wanted = (quantity, extra = {}) =>
    ({ key: randomUUID(), merchantId: "shop-a", lines: [{ line: 1, quantity }], reason: "damaged", ...extra });
  const decide = async (id, action, extra = {}, who = shopA) => changeStoreReturn(who, id,
    { action, revision: (await good(readStoreReturn(shopA, id))).revision, ...extra });
  const receive = (id, goodPieces, damaged) =>
    decide(id, "receive", { lines: [{ line: 1, good: goodPieces, damaged }] });

  await t.test("cancel: only the own order, only while new, stock and money once", async () => {
    const id = await bought();
    const left = await shelf();
    const { revision } = await part(id);
    const input = { merchantId: "shop-a", revision };
    assert.equal(await code(cancelOrder(stranger, id, input)), "missing");
    assert.equal(await code(cancelOrder(stranger, id, {})), "missing");
    assert.equal(await code(cancelOrder(buyer, id, { merchantId: "shop-a", revision: "99" })), "stale");
    assert.equal(await code(cancelOrder(buyer, id, { merchantId: "shop-a" })), "invalid");
    const [first, second] = await Promise.all([1, 2].map(() => cancelOrder(buyer, id, input)));
    assert.ok(first.ok && second.ok, JSON.stringify([first, second]));
    assert.deepEqual(first.value.cancelled, ["shop-a"]);
    assert.equal((await part(id)).status, "cancelled");
    assert.equal((await part(id, "shop-b")).status, "new", "the other part stays");
    assert.equal(await shelf(), left + 3, "back in stock once");
    assert.deepEqual(await refunds(id), { n: 1, total: (await part(id)).total }, "refunded once");
    assert.ok((await told(a.id, id)).includes("shop.order.cancelled"));
    await noDifference();
  });

  await t.test("cancel after accept is too late; the whole order says which part can go", async () => {
    const id = await bought();
    await step(id, "accept");
    const left = await shelf();
    assert.equal(await code(cancelOrder(buyer, id, { merchantId: "shop-a", revision: (await part(id)).revision })),
      "too_late");
    const answer = await good(cancelOrder(buyer, id, {}));
    assert.deepEqual([answer.cancelled, answer.kept], [["shop-b"], [{ merchantId: "shop-a", status: "accepted" }]]);
    assert.equal(await shelf(), left, "nothing of shop-a moved");
    assert.deepEqual(await refunds(id), { n: 0, total: 0 });
    await noDifference();
  });

  await t.test("cancel and accept at once: one wins", async () => {
    const id = await bought();
    const { revision } = await part(id);
    const answers = await Promise.all([
      cancelOrder(buyer, id, { merchantId: "shop-a", revision }),
      changeSellerOrder(shopA, "vendor", id, { action: "accept", key: randomUUID(), revision }),
    ]);
    assert.equal(answers.filter(x => x.ok).length, 1, JSON.stringify(answers));
  });

  await t.test("ask: only a completed part, the own order, pieces that are left, once", async () => {
    const early = await bought();
    assert.equal(await code(requestReturn(buyer, early, wanted(1))), "state");
    const id = await received();
    const view = await good(readOrderReturns(buyer, id));
    assert.deepEqual([view.stores[0].canReturn, view.stores[0].canCancel, view.stores[0].lines],
      [true, false, [{ line: 1, bought: 3, left: 3 }]]);
    assert.equal(await code(requestReturn(stranger, id, wanted(1))), "missing");
    assert.equal(await code(readOrderReturns(stranger, id)), "missing");
    for (const bad of [wanted(4), wanted(0), wanted(1, { reason: "no" }), wanted(1, { words: "x".repeat(1001) }),
      wanted(1, { lines: [{ line: 9, quantity: 1 }] }), wanted(1, { lines: [] }),
      wanted(1, { lines: [{ line: 1, quantity: 1 }, { line: 1, quantity: 1 }] }), wanted(1, { extra: 1 })]) {
      assert.equal(await code(requestReturn(buyer, id, bad)), "invalid", JSON.stringify(bad));
    }
    const missing = await requestReturn(buyer, id, wanted(1, { pictures: [`f-${randomUUID()}`] }));
    assert.deepEqual([missing.code, missing.errors], ["invalid", { pictures: "missing" }]);
    assert.equal(await returns(id), 0, "a refused picture leaves no return");
    assert.equal(await open(id), 0, "and no hold");

    const picture = `f-${randomUUID()}`;
    await admin(`INSERT INTO souqak.files (id, person_id, purpose, name, media_type, bytes, width, height, sha256,
      storage_key, uploaded_by, upload_key) VALUES ($1,$2,'return-picture','broken.jpg','image/jpeg',10,700,700,
      repeat('a',64),$3,$2,$3)`, [picture, a.id, randomUUID()]);
    const input = wanted(2, { pictures: [picture], words: " Cracked " });
    const [first, second] = await Promise.all([1, 2].map(() => requestReturn(buyer, id, input)));
    assert.ok(first.ok, JSON.stringify(first));
    assert.deepEqual(second, first);
    assert.equal(await returns(id), 1, "a double click makes one");
    assert.equal(await open(id), 1, "the money is held");
    assert.equal(await code(requestReturn(buyer, id, { ...input, reason: "other" })), "conflict");
    assert.equal(await code(requestReturn(buyer, id, wanted(2))), "invalid", "only one piece is left");
    const made = first.value;
    assert.deepEqual([made.status, made.words, made.pictures[0].name, made.pictures[0].scan, made.dispute],
      ["asked", "Cracked", "broken.jpg", "waiting", null]);
    assert.ok((await told("keeper", made.id)).includes("vendor.return.new"));

    const seen = await good(readStoreReturn(shopA, made.id));
    assert.ok(!JSON.stringify(seen).includes(home.phone) && !JSON.stringify(seen).includes(a.id)
      && !JSON.stringify(seen).includes(home.fullAddress), "no phone, account or address");
    assert.equal(await code(readStoreReturn(shopB, made.id)), "missing");
    assert.equal(await code(readReturn(stranger, made.id)), "missing");
    assert.equal((await good(readReturn(buyer, made.id))).id, made.id);
    assert.equal((await good(listStoreReturns(shopA, {}))).total, 1);
    assert.equal((await good(listStoreReturns(shopB, {}))).total, 0);
    assert.equal(await code(listStoreReturns(member("clerk", "shop-a", []), {})), "denied");
  });

  await t.test("days: after the setting it is too late", async () => {
    const id = await received();
    await admin("UPDATE souqak.shopper_order_stores SET received_at = now() - interval '8 days' WHERE order_id=$1 AND merchant_id='shop-a'", [id]);
    assert.equal(await code(requestReturn(buyer, id, wanted(1))), "too_late");
  });

  await t.test("take back, refuse: the money is free again", async () => {
    const id = await received();
    const made = await good(requestReturn(buyer, id, wanted(3)));
    assert.equal(await code(withdrawReturn(stranger, made.id, { revision: made.revision })), "missing");
    assert.equal(await code(withdrawReturn(buyer, made.id, { revision: "9" })), "stale");
    assert.equal((await good(withdrawReturn(buyer, made.id, { revision: made.revision }))).status, "withdrawn");
    assert.equal((await good(withdrawReturn(buyer, made.id, { revision: made.revision }))).status, "withdrawn");
    assert.equal(await open(id), 0);

    const again = await good(requestReturn(buyer, id, wanted(3)));
    assert.equal(await code(decide(again.id, "approve", {}, clerk)), "denied");
    assert.equal(await code(decide(again.id, "approve", {}, liar)), "denied", "the database checks too");
    assert.equal(await code(decide(again.id, "approve", {}, shopB)), "missing");
    assert.equal(await code(decide(again.id, "refuse")), "invalid");
    assert.equal(await code(changeStoreReturn(shopA, again.id, { action: "approve", revision: "9" })), "stale");
    assert.equal(await code(receive(again.id, 3, 0)), "state", "not approved yet");
    const refused = await good(decide(again.id, "refuse", { reason: " Used " }));
    assert.deepEqual([refused.status, refused.refusalReason, refused.dispute],
      ["refused", "Used", { orderId: id, merchantId: "shop-a", returnId: again.id }]);
    assert.equal(await open(id), 0);
    assert.equal(await code(decide(again.id, "approve")), "state");
    assert.equal(await code(withdrawReturn(buyer, again.id, { revision: refused.revision })), "state");
    assert.equal(await code(requestReturn(buyer, id, wanted(1))), "invalid", "refused pieces are not asked twice");
    assert.ok((await told(a.id, again.id)).includes("shop.return.declined"));
    const opens = who => subjectChecks.return(who, again.id);
    assert.deepEqual([await opens(buyer), await opens(clerk), await opens(stranger), await opens(shopB)],
      [true, true, false, false], "who may open the notice");
  });

  await t.test("three returns of a discounted line give back exactly what was paid", async () => {
    const id = await received(3, 100);
    const paid = await part(id);
    const delivery = paid.shipping + paid.tax - Math.round(paid.tax * 203 / (203 + paid.shipping));
    const goods = paid.total - delivery;
    const back = [];
    for (let n = 0; n < 3; n++) {
      const left = await shelf();
      const made = await good(requestReturn(buyer, id, wanted(1)));
      await good(decide(made.id, "approve"));
      await good(decide(made.id, "approve"));
      assert.equal(await open(id), 1);
      const done = await good(receive(made.id, n === 1 ? 0 : 1, n === 1 ? 1 : 0));
      assert.equal(done.status, "closed");
      assert.deepEqual((await good(receive(made.id, n === 1 ? 0 : 1, n === 1 ? 1 : 0))).refundMinor, done.refundMinor);
      assert.equal(await shelf(), left + (n === 1 ? 0 : 1), "only good pieces, once");
      assert.equal(await open(id), 0);
      assert.deepEqual(done.steps.map(s => s.status), ["asked", "approved", "received", "closed"]);
      back.push(done.refundMinor);
      await noDifference();
    }
    assert.equal(back.reduce((x, y) => x + y), goods, `${back} of ${goods}`);
    assert.deepEqual(await refunds(id), { n: 3, total: goods });
    assert.ok((await told(a.id, id)).filter(kind => kind === "shop.refund.sent").length === 3);
    assert.equal(await code(requestReturn(buyer, id, wanted(1))), "invalid");
    const { n } = await one("SELECT souqak.returned_units('shop-a-cup','shop-a','-infinity','infinity') AS n");
    assert.ok(n >= 3, "reports see the pieces");
    const share = async () => Number((await one(
      "SELECT souqak.investor_return_percent('shop-a', ARRAY[current_date - 2]) AS p")).p);
    const { sold } = await one(`SELECT sum(l.quantity)::int AS sold FROM souqak.shopper_order_lines l
      JOIN souqak.shopper_order_stores s USING (order_id, merchant_id)
      WHERE s.merchant_id='shop-a' AND s.status NOT IN ('unpaid','cancelled')`);
    assert.equal(await share(), Math.round(1000 * n / sold) / 10, "investors see the share");
  });

  await t.test("fewer pieces than asked, delivery on, and a failure saves nothing", async () => {
    const id = await received();
    const made = await good(requestReturn(buyer, id, wanted(3)));
    await good(decide(made.id, "approve"));
    for (const [goodPieces, damaged] of [[3, 1], [-1, 0]]) {
      assert.equal(await code(receive(made.id, goodPieces, damaged)), "invalid");
    }
    assert.equal(await code(decide(made.id, "receive", { lines: [{ line: 2, good: 1, damaged: 0 }] })), "invalid");

    const left = await shelf();
    await admin(`CREATE FUNCTION public.no_refund() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN IF NEW.kind = 'refund' THEN RAISE EXCEPTION 'no'; END IF; RETURN NEW; END $$`);
    await admin("CREATE TRIGGER no_refund BEFORE INSERT ON money.events FOR EACH ROW EXECUTE FUNCTION public.no_refund()");
    assert.equal(await code(receive(made.id, 3, 0)), "unavailable");
    await admin("DROP TRIGGER no_refund ON money.events");
    assert.deepEqual([await shelf(), (await good(readStoreReturn(shopA, made.id))).status, await open(id)],
      [left, "approved", 1], "nothing is saved half");

    await admin("UPDATE souqak.return_settings SET refund_delivery = true");
    const some = await good(receive(made.id, 1, 1));
    assert.equal(await shelf(), left + 1);
    const paid = await part(id);
    assert.ok(some.refundMinor < paid.total - paid.shipping, "the piece that never came is not paid back");
    const last = await good(requestReturn(buyer, id, wanted(1)));
    await good(decide(last.id, "approve"));
    const done = await good(receive(last.id, 1, 0));
    assert.equal(some.refundMinor + done.refundMinor, paid.total, "with the last piece, delivery too");
    await admin("UPDATE souqak.return_settings SET refund_delivery = false");
    await noDifference();
  });

  await t.test("the routes: our own site, signed in, a late cancel is a conflict", async () => {
    const id = await bought();
    await step(id, "accept");
    const door = createReturnsDoor(async headers => headers.get("x-who") ? buyer : null, "http://localhost");
    const send = (headers, body) => door(new Request("http://localhost/x", { method: "POST",
      headers: { host: "localhost", "content-type": "application/json", origin: "http://localhost", ...headers }, body }),
    ["POST"], (who, input) => cancelOrder(who, id, input));
    assert.equal((await send({}, "{}")).status, 401);
    assert.equal((await send({ "x-who": "a", origin: "http://elsewhere.invalid" }, "{}")).status, 403);
    const late = await send({ "x-who": "a" }, JSON.stringify({ merchantId: "shop-a", revision: (await part(id)).revision }));
    assert.deepEqual([late.status, (await late.json()).error], [409, "too_late"]);
  });

  await t.test("no app role reaches the tables or the inner functions", async () => {
    await assert.rejects(ask(a, "SELECT count(*) AS answer FROM souqak.returns", []));
    await assert.rejects(ask(a, "SELECT souqak.return_view('x') AS answer", []));
    await assert.rejects(ask(a, "SELECT souqak.return_refund('x') AS answer", []));
  });
});
