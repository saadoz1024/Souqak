// Accept, decline, ship and track on embedded PostgreSQL. Run with: node --test tests/fulfilment.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { changeSellerOrder, confirmReceived, createFulfilmentDoor, listSupplyOrders, readPurchase, readSellerOrder,
  readTracking, receivePurchase } from "../lib/server/fulfilment.ts";
import { changeQuote, readQuote } from "../lib/server/quotes.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";
import { form, value } from "./fixtures/product-options.mjs";

const home = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null,
  building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" };
const seller = ["vendor.order.read", "vendor.order.accept", "vendor.order.ship", "vendor.order.receive",
  "vendor.quote.read", "vendor.quote.request", "vendor.quote.accept"];
const maker = ["supplier.order.read", "supplier.order.accept", "supplier.order.ship", "supplier.quote.read",
  "supplier.quote.write", "supplier.quote.send"];
const day = shift => new Date(Date.now() + shift * 86_400_000 + 3 * 3_600_000).toISOString().slice(0, 10);

test("fulfilment", async t => {
  const app = await embeddedApp(t);
  const { admin, db, auth, a, b } = app;
  const one = async (sql, values) => (await admin(sql, values))[0];
  const ask = async (person, sql, values, businessId) =>
    (await db.query({ personId: person.id ?? person, businessId }, sql, values)).rows[0].answer;

  await admin("UPDATE souqak.memberships SET permissions = permissions || $1::text[]", [seller]);
  await admin("INSERT INTO souqak.stores (id, active, kind) VALUES ('store-m',true,'supplier'),('store-r',true,'supplier')");
  for (const [name, store, permissions] of [["mina", "store-m", maker], ["rami", "store-r", maker],
    ["clerk", "shop-a", ["vendor.order.read"]],
    // The store's own person, who is not the buyer.
    ["keeper", "shop-a", seller]]) {
    await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
    await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [name, store, permissions]);
  }

  /** A member as lib/server/request.ts would make it. `claims` lies to the server check. */
  function member(id, store, permissions) {
    const identity = { personId: id, businessId: store };
    return { accountId: id, merchantId: store,
      memberships: [{ userId: id, merchantId: store, active: true, permissions }],
      query: (sql, values) => db.query(identity, sql, values),
      transaction: work => db.transaction(identity, work) };
  }
  const shopA = member("keeper", "shop-a", seller);
  const shopB = member(b.id, "shop-b", seller);
  const clerk = member("clerk", "shop-a", ["vendor.order.read"]);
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
  const review = async (wanted = choice) =>
    ask(a, "SELECT souqak.review_checkout($1::jsonb) AS answer", [JSON.stringify(wanted)]);
  async function place(wanted = choice) {
    const seen = await review(wanted);
    const placed = await ask(a, "SELECT souqak.place_order($1,$2,$3::jsonb) AS answer",
      [randomUUID(), seen.review.review, JSON.stringify(wanted)]);
    assert.equal(placed.outcome, "ok", JSON.stringify(placed));
    return placed.order;
  }
  const pay = (id, result = "succeeded") =>
    ask(a, "SELECT souqak.settle_simulated_payment($1,$2) AS answer", [id, result]);
  async function bought(cups = 3) {
    await admin("UPDATE inventory.stock SET on_hand = 7 + held, revision = revision + 1");
    await put("shop-a-cup", cups);
    await put("shop-b-cup", 1);
    const order = await place();
    await pay(order.id);
    return order.id;
  }
  const good = async result => { const answer = await result; assert.ok(answer.ok, JSON.stringify(answer)); return answer.value; };
  const code = async result => { const answer = await result; return answer.ok ? "ok" : answer.code; };
  const read = (who, id, side = "vendor") => good(readSellerOrder(who, side, id));
  const act = async (who, id, action, extra = {}, side = "vendor") => changeSellerOrder(who, side, id,
    { action, key: randomUUID(), revision: (await read(who, id, side)).revision, ...extra });
  const shelf = async () => (await one("SELECT on_hand::int AS n FROM inventory.stock WHERE merchant_id='shop-a'")).n;
  const told = async (who, subject) => (await admin(
    "SELECT kind FROM souqak.notifications WHERE person_id=$1 AND subject_id=$2 ORDER BY seq", [who, subject]))
    .map(row => row.kind);

  await t.test("an unpaid part does not exist for the store", async () => {
    await put("shop-a-cup", 1);
    const order = await place();
    const step = { action: "accept", key: randomUUID(), revision: order.stores[0].revision };
    assert.equal(await code(changeSellerOrder(shopA, "vendor", order.id, step)), "missing");
    assert.equal(await code(readSellerOrder(shopA, "vendor", order.id)), "missing");
    await pay(order.id, "abandoned");
  });

  await t.test("accept: own store, own permission, the revision that was seen, once", async () => {
    const id = await bought();
    const before = await read(shopA, id);
    assert.deepEqual([before.status, before.stage, before.parcels], ["new", "new", []]);
    assert.ok(!JSON.stringify(before).includes(home.phone), "no phone for a store");
    assert.equal(before.shipTo.fullAddress, home.fullAddress);
    const step = { action: "accept", key: randomUUID(), revision: before.revision };
    assert.equal(await code(changeSellerOrder(clerk, "vendor", id, step)), "denied");
    assert.equal(await code(changeSellerOrder(liar, "vendor", id, step)), "denied", "the database checks too");
    assert.equal(await code(changeSellerOrder(member(b.id, "shop-a", seller), "vendor", id, step)), "denied");
    assert.equal(await code(changeSellerOrder(shopA, "supplier", id, step)), "denied");
    assert.equal(await code(changeSellerOrder(shopA, "vendor", id, { ...step, revision: "99" })), "stale");
    assert.equal(await code(changeSellerOrder(shopA, "vendor", id, { ...step, extra: 1 })), "invalid");
    assert.equal(await code(act(shopA, id, "ship")), "state", "a part cannot skip a state");

    const [first, second] = await Promise.all([1, 2].map(() => changeSellerOrder(shopA, "vendor", id, step)));
    assert.equal(first.ok, true, JSON.stringify(first));
    assert.deepEqual(second, first);
    assert.deepEqual([first.value.status, first.value.stage], ["accepted", "being_prepared"]);
    for (const action of ["pack", "ship"]) {
      assert.equal(await code(changeSellerOrder(clerk, "vendor", id,
        { action, key: randomUUID(), revision: first.value.revision })), "denied");
      assert.equal(await code(changeSellerOrder(liar, "vendor", id,
        { action, key: randomUUID(), revision: first.value.revision })), "denied");
    }
    assert.equal(await code(changeSellerOrder(shopA, "vendor", id, { ...step, action: "decline", reason: "x" })), "conflict");
    assert.equal(await code(act(shopA, id, "accept")), "state");
    assert.equal((await read(shopB, id)).status, "new", "the other store is untouched");
    assert.ok((await told(a.id, id)).includes("shop.order.confirmed"));
  });

  await t.test("accept and decline on the same revision: one wins", async () => {
    const id = await bought();
    const { revision } = await read(shopA, id);
    const answers = await Promise.all([
      changeSellerOrder(shopA, "vendor", id, { action: "accept", key: randomUUID(), revision }),
      changeSellerOrder(shopA, "vendor", id, { action: "decline", key: randomUUID(), revision, reason: "No stock" }),
    ]);
    assert.deepEqual(answers.map(x => x.ok ? "ok" : x.code).sort(), ["ok", "stale"]);
  });

  await t.test("decline needs a reason, restocks, tells the buyer and leaves the money readable", async () => {
    const id = await bought();
    const left = await shelf();
    assert.equal(await code(act(shopA, id, "decline")), "invalid");
    assert.equal(await code(act(shopA, id, "decline", { reason: "x".repeat(501) })), "invalid");
    assert.equal(await shelf(), left);
    const gone = await good(act(shopA, id, "decline", { reason: " Broken in the store " }));
    assert.deepEqual([gone.status, gone.declineReason], ["cancelled", "Broken in the store"]);
    assert.equal(await shelf(), left + 3);
    assert.ok((await told(a.id, id)).includes("shop.order.declined"));
    const { n } = await one("SELECT souqak.cancelled_amount($1,'shop-a')::int AS n", [id]);
    assert.equal(n, gone.totalMinor);
    assert.equal(await code(act(shopA, id, "accept")), "state", "no way back");
    const seen = (await good(readTracking(buyer, id))).stores[0];
    assert.deepEqual([seen.status, seen.declineReason], ["cancelled", "Broken in the store"]);
  });

  await t.test("two parcels, never more pieces than ordered, then the buyer confirms once", async () => {
    const id = await bought();
    await good(act(shopA, id, "accept"));
    const count = async () => (await one("SELECT count(*)::int AS n FROM souqak.parcels WHERE order_id=$1", [id])).n;
    for (const lines of [[{ line: 1, quantity: 4 }], [{ line: 2, quantity: 1 }],
      [{ line: 1, quantity: 1 }, { line: 1, quantity: 1 }], [{ line: 1, quantity: 0 }], []]) {
      assert.equal(await code(act(shopA, id, "pack", { lines })), "invalid", JSON.stringify(lines));
    }
    assert.equal(await count(), 0, "a refused parcel leaves nothing");

    const key = randomUUID();
    const { revision } = await read(shopA, id);
    const pack = { action: "pack", key, revision, lines: [{ line: 1, quantity: 1 }] };
    const packed = await good(changeSellerOrder(shopA, "vendor", id, pack));
    assert.deepEqual((await good(changeSellerOrder(shopA, "vendor", id, pack))).parcels, packed.parcels);
    assert.equal(await count(), 1, "a double click makes one parcel");
    assert.deepEqual([packed.status, packed.stage, packed.parcels[0].steps.map(s => s.step)],
      ["accepted", "being_prepared", ["label_created"]]);
    assert.equal(packed.simulated, true);
    assert.match(packed.parcels[0].number, /^SIM-[0-9A-Z]{12}$/);
    assert.ok(!JSON.stringify(packed.parcels[0].label).includes("phone"));

    const sent = await good(act(shopA, id, "ship"));
    assert.deepEqual([sent.status, sent.stage, sent.parcels.length], ["accepted", "being_prepared", 1],
      "two pieces are still in the store");
    assert.equal((await told(a.id, id)).filter(kind => kind === "shop.order.shipped").length, 0);
    assert.equal(await code(act(shopA, id, "decline", { reason: "late" })), "state", "a parcel already left");
    assert.equal(await code(confirmReceived(buyer, id, { merchantId: "shop-a", revision: sent.revision })), "state");
    const ready = await good(act(shopA, id, "pack"));
    assert.equal(ready.stage, "ready_to_ship");
    const all = await good(act(shopA, id, "ship"));
    assert.deepEqual([all.status, all.parcels.map(p => p.lines)], ["shipped",
      [[{ line: 1, quantity: 1 }], [{ line: 1, quantity: 2 }]]]);
    assert.ok((await told(a.id, id)).includes("shop.order.shipped"));

    const tracked = await good(readTracking(buyer, id));
    const part = tracked.stores[0];
    assert.deepEqual([part.status, part.parcels.length, part.parcels[0].steps.map(s => s.step), tracked.driverContact],
      ["shipped", 2, ["label_created", "handed_over"], "not_available"]);
    assert.ok(part.expectedOn);
    assert.equal(tracked.stores[1].status, "new", "the other store has sent nothing");
    assert.equal(await code(readTracking(stranger, id)), "missing");
    assert.equal(await code(confirmReceived(stranger, id, { merchantId: "shop-a", revision: part.revision })), "missing");
    assert.equal((await ask(b, "SELECT souqak.confirm_received($1,'shop-a',$2) AS answer", [id, part.revision])).outcome,
      "missing", "a store may not confirm in the buyer's name");
    assert.equal(await code(confirmReceived(buyer, id, { merchantId: "shop-a", revision: "1" })), "stale");
    const input = { merchantId: "shop-a", revision: part.revision };
    const [done, replay] = await Promise.all([1, 2].map(() => good(confirmReceived(buyer, id, input))));
    assert.equal(done.stores[0].status, "completed");
    assert.ok(done.stores[0].receivedAt);
    assert.deepEqual(done.stores[0].parcels[0].steps.map(s => s.step), ["label_created", "handed_over", "delivered"]);
    assert.deepEqual(replay, done, "one receipt timestamp and revision across retries");
    assert.deepEqual(done.stores[1], tracked.stores[1], "receipt does not change the other store");
    assert.equal((await told(a.id, id)).filter(kind => kind === "shop.order.delivered").length, 1);
    await good(act(shopB, id, "accept"));
    const shipped = await good(act(shopB, id, "ship"));
    const otherReceipt = { merchantId: "shop-b", revision: shipped.revision };
    await good(confirmReceived(buyer, id, otherReceipt));
    await good(confirmReceived(buyer, id, otherReceipt));
    const deliveries = await admin(`SELECT n.step, count(DISTINCT n.id)::int AS notices,
      count(o.channel)::int AS queued, count(DISTINCT o.channel)::int AS channels
      FROM souqak.notifications n LEFT JOIN souqak.simulated_outbox o ON o.notification_id=n.id
      WHERE n.person_id=$1 AND n.subject_id=$2 AND n.kind='shop.order.delivered'
      GROUP BY n.step ORDER BY n.step`, [a.id, id]);
    assert.deepEqual(deliveries.map(({ step, notices }) => [step, notices]), [["shop-a", 1], ["shop-b", 1]]);
    for (const { queued, channels } of deliveries) {
      assert.ok(channels > 0, "a delivery notice queues a simulated channel");
      assert.equal(queued, channels, "a retry does not queue a second delivery on a channel");
    }
    assert.equal(await code(act(shopA, id, "ship")), "state", "no way back");
  });

  await t.test("delivery price: zones, free from an amount and the weight limit", async () => {
    await admin("UPDATE inventory.stock SET on_hand = 7 + held, revision = revision + 1");
    await put("shop-a-cup", 2);
    const plain = (await review()).review;
    const shop = async () => (await review()).review.stores.find(s => s.merchantId === "shop-a");
    await admin(`INSERT INTO souqak.store_shipping (id, merchant_id, revision, created_at, updated_at, free_from_minor, max_grams)
      VALUES ('shop-a','shop-a',1,now(),now(),100000,1000)`);
    assert.equal((await shop()).shippingMinor, 0);
    await admin(`INSERT INTO souqak.store_zones (id, merchant_id, revision, created_at, updated_at, country, price_minor)
      VALUES ('z1','shop-a',1,now(),now(),'SA',2500)`);
    assert.equal((await shop()).shippingMinor, 2500, "below the free amount");
    await admin("UPDATE souqak.store_shipping SET free_from_minor = 202");
    const free = (await review()).review;
    assert.equal(free.stores.find(s => s.merchantId === "shop-a").shippingMinor, 0, "from the amount on");
    assert.equal(free.deliveries[0].shippingMinor, free.stores.reduce((sum, s) => sum + s.shippingMinor, 0));
    const order = await place();
    assert.equal(order.shippingMinor, free.shippingMinor, "the order shows the price of the review");
    await pay(order.id, "abandoned");

    await admin(`INSERT INTO souqak.product_details (product_id, merchant_id, revision, weight_grams)
      VALUES ('shop-a-cup','shop-a',1,600)`);
    const heavy = (await review()).review;
    assert.equal(heavy.stores.find(s => s.merchantId === "shop-a").shippingMinor, null, "too heavy: not sent");
    assert.equal(heavy.review, null);
    await admin("DELETE FROM souqak.product_details");
    await admin("DELETE FROM souqak.store_zones");
    await admin("DELETE FROM souqak.store_shipping");
    assert.deepEqual((await review()).review.stores, plain.stores, "without settings as before");
    assert.equal((await one("SELECT souqak.delivery_days('shop-a') AS n")).n, 7);
  });

  await t.test("a wholesale order: the same steps for the supplier, and the vendor receives it", async () => {
    await admin(`INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ('store-m','supplier',$1,true)`,
      [JSON.stringify({ id: "north-mill", name: { ar: "مصنع", en: "North Mill" }, city: { ar: "جدة", en: "Jeddah" },
        category: { ar: "نسيج", en: "Textile" }, products: [], rating: 4, minimumHalalas: 0 })]);
    await admin("UPDATE directory.profiles SET listed = true, approved_revision = revision WHERE merchant_id='store-m'");
    await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar,
      description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      VALUES ('sheet','store-m','sheet',true,'a','Sheet','c','d','home','brand',101,101,4,'store',7)`);
    const mina = member("mina", "store-m", maker);
    const rami = member("rami", "store-r", maker);
    const quoted = async result => (await good(result)).quote;
    let quote = await quoted(changeQuote(shopA, "vendor", null, { action: "send", key: randomUUID(),
      supplierId: "north-mill", request: { lines: [{ productId: "sheet", quantity: 5 }], wantedBy: day(20),
        deliveryAddress: "Warehouse 4", notes: "" } }));
    const seen = await quoted(readQuote(mina, "supplier", quote.id));
    await quoted(changeQuote(mina, "supplier", quote.id, { action: "send", key: randomUUID(), revision: seen.revision,
      offer: { lines: [{ productId: "sheet", quantity: 5, unitPriceMinor: 90 }], currency: "SAR", discountMinor: 0,
        shippingMinor: 1000, validUntil: day(7), deliveryDaysMin: 2, deliveryDaysMax: 4, notes: "" } }));
    quote = await quoted(readQuote(shopA, "vendor", quote.id));
    quote = await quoted(changeQuote(shopA, "vendor", quote.id,
      { action: "accept", key: randomUUID(), revision: quote.revision }));
    const id = quote.orderId;
    assert.ok((await told("mina", id)).includes("supplier.order.new"));

    const list = input => good(listSupplyOrders(mina, input));
    const page = await list({});
    assert.deepEqual([page.total, page.counts, page.orders[0].id, page.orders[0].totalMinor], [1, { new: 1 }, id, 1450]);
    assert.equal((await list({ search: "person-nobody" })).total, 0);
    assert.equal((await list({ search: id.slice(-5) })).total, 1);
    assert.equal((await list({ stage: "shipped" })).total, 0);
    assert.deepEqual((await list({ stage: "shipped" })).counts, { new: 1 });
    assert.equal(await code(listSupplyOrders(mina, { stage: "unpaid" })), "invalid");
    assert.equal((await good(listSupplyOrders(rami, {}))).total, 0, "another supplier");
    assert.equal(await code(readSellerOrder(rami, "supplier", id)), "missing");
    assert.equal(await code(changeSellerOrder(rami, "supplier", id, { action: "accept", key: randomUUID(), revision: "1" })),
      "missing");
    assert.equal(await code(receivePurchase(shopB, id, { revision: "1" })), "missing", "another vendor");

    const accept = () => act(mina, id, "accept", {}, "supplier");
    assert.equal(await code(act(mina, id, "ship", {}, "supplier")), "state");
    await good(accept());
    const sent = await good(act(mina, id, "ship", { lines: [{ line: 1, quantity: 2 }] }, "supplier"));
    assert.equal(sent.status, "accepted");
    const all = await good(act(mina, id, "ship", {}, "supplier"));
    assert.deepEqual([all.status, all.parcels.length, all.deliveryAddress], ["shipped", 2, "Warehouse 4"]);
    const origin = "http://localhost";
    const purchase = createFulfilmentDoor(async () => shopA, origin);
    async function requestPurchase(method, body) {
      const response = await purchase(new Request(`${origin}/api/vendor/purchases/shop-a/${id}`, {
        method, headers: { origin, host: "localhost", "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }), ["GET", "POST"], (who, input, verb) =>
        verb === "GET" ? readPurchase(who, id) : receivePurchase(who, id, input));
      assert.equal(response.status, 200);
      return (await response.json()).result;
    }
    const mine = await requestPurchase("GET");
    assert.equal(mine.partner.name.en, "North Mill");
    const receipt = { revision: mine.revision };
    assert.equal(await code(receivePurchase(clerk, id, receipt)), "denied");
    assert.equal(await code(receivePurchase(liar, id, receipt)), "denied");
    await admin("UPDATE souqak.memberships SET active=false WHERE user_id='keeper'");
    assert.equal(await code(receivePurchase(shopA, id, receipt)), "denied");
    await admin("UPDATE souqak.memberships SET active=true WHERE user_id='keeper'");
    const done = await requestPurchase("POST", receipt);
    assert.equal(done.status, "completed");
    assert.equal(done.simulated, true);
    assert.ok(done.receivedAt);
    assert.deepEqual(done.parcels.map(parcel => parcel.steps.map(step => step.step)),
      [["label_created", "handed_over", "delivered"], ["label_created", "handed_over", "delivered"]]);
    assert.deepEqual(done, await requestPurchase("GET"));
    assert.deepEqual(await requestPurchase("POST", receipt), done);
    assert.equal((await read(mina, id, "supplier")).stage, "completed");
    assert.deepEqual(await one(`SELECT o.status FROM souqak.orders o WHERE o.id=$1`, [id]),
    { status: "completed" }, "reports see the receipt");
    // The supplier's money: on its way until the release days after the receipt.

    // A size or colour that the accepted quote holds: sold when it has left, free again when declined.
    await admin("UPDATE souqak.memberships SET permissions = permissions || $1::text[] WHERE user_id = 'mina'",
      // The vendor.taxonomy ones stand in for a right that suppliers do not have yet, as tests/quotes.mjs does.
      [["vendor.taxonomy.write", "vendor.taxonomy.publish", "supplier.stock.write", "supplier.catalog.read",
        "supplier.catalog.write", "supplier.catalog.publish"]]);
    const call = (sql, values) => ask("mina", `SELECT ${sql} AS answer`, values, "store-m");
    const width = await call("souqak.change_term($1,$2::bigint,'create',$3::jsonb)",
      [`t-${randomUUID()}`, null, JSON.stringify(form("attribute", "Width", { values: [value("Wide")] }))]);
    assert.equal(width.outcome, "ok", JSON.stringify(width));
    const made = await call("souqak.save_product_options($1,$2::bigint,$3::jsonb)", ["sheet", 0, JSON.stringify({
      options: [width.term.id], combinations: [{ valueIds: [width.term.values[0].id], sku: null, priceMinor: 101,
        originalPriceMinor: 101, onHand: 20 }] })]);
    assert.equal(made.outcome, "ok", JSON.stringify(made));
    const { id: wide } = await one("SELECT id FROM souqak.product_combinations WHERE product_id = 'sheet'");
    const stock = async () => Object.values(await one(
      "SELECT on_hand::int, held::int FROM souqak.product_combinations WHERE id=$1", [wide]));
    /** Another order of five wide sheets, through the quote. Accepting it holds them. */
    async function again() {
      let next = await quoted(changeQuote(shopA, "vendor", null, { action: "send", key: randomUUID(),
        supplierId: "north-mill", request: { lines: [{ productId: "sheet", optionId: wide, quantity: 5 }],
          wantedBy: day(20), deliveryAddress: "Warehouse 4", notes: "" } }));
      const asked = await quoted(readQuote(mina, "supplier", next.id));
      await quoted(changeQuote(mina, "supplier", next.id, { action: "send", key: randomUUID(), revision: asked.revision,
        offer: { lines: [{ productId: "sheet", optionId: wide, quantity: 5, unitPriceMinor: 90 }], currency: "SAR",
          discountMinor: 0, shippingMinor: 1000, validUntil: day(7), deliveryDaysMin: 2, deliveryDaysMax: 4,
          notes: "" } }));
      next = await quoted(readQuote(shopA, "vendor", next.id));
      next = await quoted(changeQuote(shopA, "vendor", next.id,
        { action: "accept", key: randomUUID(), revision: next.revision }));
      return next.orderId;
    }
    const sending = await again();
    assert.deepEqual(await stock(), [20, 5]);
    await good(act(mina, sending, "accept", {}, "supplier"));
    await good(act(mina, sending, "ship", { lines: [{ line: 1, quantity: 2 }] }, "supplier"));
    assert.deepEqual(await stock(), [20, 5], "still held while pieces wait");
    await good(act(mina, sending, "ship", {}, "supplier"));
    assert.deepEqual(await stock(), [15, 0]);
    const refusing = await again();
    assert.deepEqual(await stock(), [15, 5]);
    await good(act(mina, refusing, "decline", { reason: "No width" }, "supplier"));
    assert.deepEqual(await stock(), [15, 0], "given back");
    const counted = async order => (await one("SELECT status FROM souqak.orders WHERE id=$1", [order])).status;
    assert.deepEqual([await counted(refusing), await counted(sending)], ["cancelled", "pending"],
      "reports do not count a declined order");
    assert.equal(await code(act(mina, refusing, "decline", { reason: "Again" }, "supplier")), "state");
    assert.equal((await read(mina, refusing, "supplier")).lines[0].optionEn, "Wide");
  });

  await t.test("the routes: our own site, signed in, readable input", async () => {
    const id = await bought();
    const door = createFulfilmentDoor(async headers => headers.get("x-who") ? shopA : null, "http://localhost");
    const send = (method, headers, body) => door(new Request(`http://localhost/x`,
      { method, headers: { host: "localhost", ...headers }, ...(body && { body }) }), ["GET", "POST"],
      (who, input, how) => how === "GET" ? readSellerOrder(who, "vendor", id) : changeSellerOrder(who, "vendor", id, input));
    assert.equal((await send("GET", {})).status, 401);
    assert.equal((await send("GET", { "x-who": "a" })).status, 200);
    const json = { "x-who": "a", "content-type": "application/json", origin: "http://localhost" };
    assert.equal((await send("POST", { ...json, origin: "http://elsewhere.invalid" }, "{}")).status, 403);
    const answer = await send("POST", json, JSON.stringify({ action: "accept", key: randomUUID(), revision: "999" }));
    assert.deepEqual([answer.status, (await answer.json()).error], [409, "stale"]);
    assert.equal((await send("POST", json, JSON.stringify({ action: "fly" }))).status, 400);
  });

  await t.test("unrelated database errors keep their unavailable response", async t => {
    const databaseError = { code: "23505", schema: "souqak", table: "fulfilment_actions", constraint: "fulfilment_actions_pkey" };
    const log = t.mock.method(console, "error", () => {});
    const ship = { action: "ship", key: randomUUID(), revision: "1" };
    for (const fields of [{ constraint: "parcels_number_key" }, { schema: "other" }, { table: "parcels" }, { code: "40001" }]) {
      const broken = { ...shopA, query: async () => { throw Object.assign(Error("Synthetic database error"), databaseError, fields); } };
      assert.deepEqual(await changeSellerOrder(broken, "vendor", "ord-000000-00000001", ship), { ok: false, code: "unavailable" });
    }
    assert.deepEqual(log.mock.calls.map(call => call.arguments),
      ["23505", "23505", "23505", "40001"].map(code => ["Fulfilment request failed", code]));
  });

  await t.test("a declined combination goes back to its own count", async () => {
    const size = "t-00000000-0000-4000-8000-000000000001";
    const value = "a-00000000-0000-4000-8000-000000000001";
    const small = "v-00000000-0000-4000-8000-000000000001";
    await admin("UPDATE inventory.stock SET on_hand = 7 + held, revision = revision + 1");
    const id = await bought(1);
    // The line is turned into a sold combination, as tests/product-options-orders.mjs buys one.
    await admin(`INSERT INTO souqak.catalog_terms (id, merchant_id, kind, slug, name_ar, name_en, description_ar,
      description_en, display, for_options, published, revision)
      VALUES ('${size}','shop-a','attribute','size','a','Size','','','buttons',true,true,1)`);
    await admin(`INSERT INTO souqak.attribute_values (id, attribute_id, merchant_id, slug, name_ar, name_en, position)
      VALUES ($1,$2,'shop-a','s','a','S',1)`, [value, size]);
    await admin(`INSERT INTO souqak.product_combinations (id, product_id, merchant_id, value_key, price_halalas,
      original_halalas, currency, on_hand, position) VALUES ($1,'shop-a-cup','shop-a',$2,101,101,'SAR',4,1)`, [small, value]);
    await admin("UPDATE souqak.shopper_order_lines SET option_id=$2 WHERE order_id=$1 AND merchant_id='shop-a'", [id, small]);
    const left = await shelf();
    await good(act(shopA, id, "decline", { reason: "No size" }));
    assert.equal((await one("SELECT on_hand::int AS n FROM souqak.product_combinations WHERE id=$1", [small])).n, 5);
    assert.equal(await shelf(), left, "the count of the product itself is not used");
  });

  await t.test("no app role reaches the tables or the inner functions", async () => {
    for (const table of ["wholesale_orders", "parcels", "parcel_lines", "order_declines", "fulfilment_actions"]) {
      await assert.rejects(ask(a, `SELECT count(*) AS answer FROM souqak.${table}`, []), { code: "42501" });
    }
    await assert.rejects(ask(a, "SELECT souqak.make_parcel('x','shop-a','SIM-000000000000',NULL) AS answer", [], "shop-a"));
    await assert.rejects(ask(a, "SELECT souqak.cancelled_amount('x','shop-a') AS answer", []));
  });
});
