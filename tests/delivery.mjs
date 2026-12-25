// The notices of a delivery company on embedded PostgreSQL. Run with: node --test tests/delivery.mjs
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { test } from "node:test";
import { applyNotice, takeNotice, testDeliveryCompany, trackingNotice } from "../lib/server/delivery.ts";
import { confirmReceived, readTracking } from "../lib/server/fulfilment.ts";
import { changeSellerOrder, readSellerOrder } from "./fixtures/sellers.mjs";
import { changeQuote, readQuote } from "../lib/server/quotes.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const home = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null,
  building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" };
const seller = ["vendor.order.read", "vendor.order.accept", "vendor.order.ship", "vendor.quote.read",
  "vendor.quote.request", "vendor.quote.accept"];
const maker = ["supplier.order.read", "supplier.order.accept", "supplier.order.ship", "supplier.quote.read",
  "supplier.quote.write", "supplier.quote.send"];
const day = shift => new Date(Date.now() + shift * 86_400_000 + 3 * 3_600_000).toISOString().slice(0, 10);
const secret = "an-invented-secret-for-tests-only-1234";

test("delivery notices", async t => {
  const { admin, db, auth, a } = await embeddedApp(t);
  const guest = (sql, values) => db.query(null, sql, values);
  const ask = async (sql, values) => (await db.query({ personId: a.id }, sql, values)).rows[0].answer;
  const good = async result => { const answer = await result; assert.ok(answer.ok, JSON.stringify(answer)); return answer.value; };
  const code = async result => { const answer = await result; return answer.ok ? "ok" : answer.code; };

  await admin("INSERT INTO souqak.stores (id, active, kind) VALUES ('store-m',true,'supplier')");
  for (const [name, store, permissions] of [["keeper", "shop-a", seller], ["mina", "store-m", maker]]) {
    await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
    await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [name, store, permissions]);
  }
  const member = (id, store, permissions) => ({ accountId: id, merchantId: store,
    memberships: [{ userId: id, merchantId: store, active: true, permissions }],
    query: (sql, values) => db.query({ personId: id, businessId: store }, sql, values),
    transaction: work => db.transaction({ personId: id, businessId: store }, work) });
  const shop = member("keeper", "shop-a", seller);
  const mina = member("mina", "store-m", maker);
  const buyer = { accountId: a.id, query: (sql, values) => db.query({ personId: a.id }, sql, values) };

  const address = { id: randomUUID(), revision: "1" };
  assert.equal((await ask("SELECT souqak.add_address($1,$2::jsonb,false,20) AS answer",
    [address.id, JSON.stringify(home)])).outcome, "ok");
  const basket = createShopperBasket(auth, () => true, db.forAccount());

  const read = (id, who = shop, side = "vendor") => good(readSellerOrder(who, side, id));
  const act = async (id, action, extra = {}, who = shop, side = "vendor") => good(changeSellerOrder(who, side, id,
    { action, key: randomUUID(), revision: (await read(id, who, side)).revision, ...extra }));
  /** A paid and accepted order of three cups. */
  async function bought() {
    await admin("UPDATE inventory.stock SET on_hand = 7 + held, revision = revision + 1");
    const { revision } = await basket.read(a.session);
    const selection = await basket.select(a.session, "shop-a-cup");
    await basket.write(a.session, revision, { type: "quantity", slug: "shop-a-cup", quantity: 3, selection });
    const choice = JSON.stringify({ delivery: "standard", method: "card", address });
    const { review } = await ask("SELECT souqak.review_checkout($1::jsonb) AS answer", [choice]);
    const placed = await ask("SELECT souqak.place_order($1,$2,$3::jsonb) AS answer", [randomUUID(), review.review, choice]);
    assert.equal(placed.outcome, "ok", JSON.stringify(placed));
    await ask("SELECT souqak.settle_simulated_payment($1,'succeeded') AS answer", [placed.order.id]);
    await act(placed.order.id, "accept");
    return placed.order.id;
  }
  const now = () => new Date().toISOString();
  const make = (reference, state, more = {}) => trackingNotice({ reference, state, at: now(), eventId: randomUUID(), ...more });
  const tell = (...given) => applyNotice(guest, "test", make(...given));
  const events = async () => (await admin("SELECT count(*)::int AS n FROM souqak.delivery_events"))[0].n;
  const told = async id => (await admin("SELECT kind FROM souqak.notifications WHERE person_id=$1 AND subject_id=$2", [a.id, id]))
    .map(row => row.kind);

  await t.test("a parcel that the company collects is shipped, once every piece has left", async () => {
    const id = await bought();
    await act(id, "pack", { lines: [{ line: 1, quantity: 1 }] });
    const [first] = (await read(id)).parcels;
    assert.deepEqual(await good(tell(first.number, "registered")), { moved: false });
    assert.equal((await read(id)).parcels[0].shippedAt, null);
    assert.deepEqual(await good(tell(first.number, "collected")), { moved: true });
    const half = await read(id);
    assert.ok(half.parcels[0].shippedAt);
    assert.deepEqual([half.status, half.stage], ["accepted", "being_prepared"], "two pieces are still in the store");

    await act(id, "pack", { lines: [{ line: 1, quantity: 1 }] });
    await act(id, "pack");
    const waiting = (await read(id)).parcels.filter(parcel => !parcel.shippedAt);
    assert.equal(waiting.length, 2);
    await good(tell(waiting[0].number, "in_transit"));
    assert.equal((await read(id)).status, "accepted", "one packed parcel still waits");
    const before = await read(id);
    await good(tell(waiting[1].number, "out_for_delivery"));
    const all = await read(id);
    assert.equal(all.status, "shipped");
    assert.notEqual(all.revision, before.revision, "whoever has the order open sees a change");
    assert.equal((await told(id)).filter(kind => kind === "shop.order.shipped").length, 1);
    assert.deepEqual(await admin(`SELECT DISTINCT actor FROM souqak.shopper_order_history
      WHERE order_id=$1 AND action='shipped'`, [id]), [{ actor: "souqak_app" }], "the server, and no person");
  });

  await t.test("delivered first: the earlier steps come with it, and later news never moves it back", async () => {
    const id = await bought();
    const [{ number }] = (await act(id, "pack")).parcels;
    assert.deepEqual(await good(tell(number, "delivered")), { moved: true });
    const seen = await read(id);
    const [parcel] = seen.parcels;
    assert.ok(parcel.shippedAt && parcel.deliveredAt);
    assert.equal(seen.status, "shipped");
    for (const state of ["registered", "collected", "in_transit", "out_for_delivery", "delivered", "other"]) {
      assert.deepEqual(await good(tell(number, state)), { moved: false }, state);
    }
    assert.deepEqual(await read(id), seen, "nothing changed, not even the revision");
  });

  await t.test("delivered is not 'order received': only the buyer completes the order", async () => {
    const id = await bought();
    const [{ number }] = (await act(id, "ship")).parcels;
    await good(tell(number, "delivered"));
    const [part] = (await good(readTracking(buyer, id))).stores;
    assert.deepEqual([part.status, part.receivedAt], ["shipped", null]);
    assert.ok(!(await told(id)).includes("shop.order.delivered"));
    await good(confirmReceived(buyer, id, { merchantId: "shop-a", revision: part.revision }));
    assert.equal((await read(id)).status, "completed");
    assert.deepEqual(await good(tell(number, "in_transit")), { moved: false });
    assert.equal((await read(id)).status, "completed");
  });

  await t.test("the same notice twice: one event, one change, the same answer", async () => {
    const id = await bought();
    const [{ number }] = (await act(id, "pack")).parcels;
    const notice = make(number, "collected");
    const count = await events();
    const answers = await Promise.all([1, 2].map(() => applyNotice(guest, "test", notice)));
    const { revision } = await read(id);
    answers.push(await applyNotice(guest, "test", notice));
    for (const answer of answers) assert.deepEqual(answer, { ok: true, value: { moved: true } });
    assert.equal(await events(), count + 1);
    assert.equal((await read(id)).revision, revision);
    for (const other of [{ state: "delivered" }, { reference: "SIM-000000000000" }, { at: "2026-12-01T00:00:00.000Z" }]) {
      assert.equal(await code(applyNotice(guest, "test", { ...notice, ...other })), "reused", JSON.stringify(other));
    }
    assert.equal((await read(id)).parcels[0].deliveredAt, null);
  });

  await t.test("an unknown parcel is refused and leaves nothing, so the notice can come again", async () => {
    const id = await bought();
    const [{ number }] = (await act(id, "pack")).parcels;
    const count = await events();
    assert.equal(await code(tell("SIM-000000000000", "collected")), "missing");
    assert.equal(await code(applyNotice(guest, "another", make(number, "collected"))), "missing", "a parcel of another company");
    assert.equal(await events(), count);

    const known = make(number, "registered");
    assert.deepEqual(await good(applyNotice(guest, "test", known)), { moved: false });
    await act(id, "decline", { reason: "No stock" });
    assert.equal(await code(tell(number, "collected")), "missing", "a declined order has no parcels");
    assert.deepEqual(await good(applyNotice(guest, "test", known)), { moved: false }, "but the old notice keeps its answer");
  });

  await t.test("a wrong clock: never before the parcel was made, never in the future, steps in order", async () => {
    for (const [first, second] of [["2020-01-01T00:00:00Z", "2020-01-01T00:00:00Z"], ["2099-01-01T00:00:00Z", "2020-01-01T00:00:00Z"]]) {
      const id = await bought();
      const [{ number }] = (await act(id, "pack")).parcels;
      await good(tell(number, "collected", { at: first }));
      await good(tell(number, "delivered", { at: second }));
      const [{ madeAt, shippedAt, deliveredAt }] = (await read(id)).parcels;
      const times = [madeAt, shippedAt, deliveredAt, now()];
      assert.deepEqual(times, times.toSorted());
    }
  });

  await t.test("a wholesale order moves the same way", async () => {
    await admin(`INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ('store-m','supplier',$1,true)`,
      [JSON.stringify({ id: "north-mill", name: { ar: "مصنع", en: "North Mill" }, city: { ar: "جدة", en: "Jeddah" },
        category: { ar: "نسيج", en: "Textile" }, products: [], rating: 4, minimumHalalas: 0 })]);
    await admin("UPDATE directory.profiles SET listed = true, approved_revision = revision WHERE merchant_id='store-m'");
    await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar,
      description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      VALUES ('sheet','store-m','sheet',true,'a','Sheet','c','d','home','brand',101,101,4,'store',7)`);
    const quoted = async result => (await good(result)).quote;
    let quote = await quoted(changeQuote(shop, "vendor", null, { action: "send", key: randomUUID(), supplierId: "north-mill",
      request: { lines: [{ productId: "sheet", quantity: 5 }], wantedBy: day(20), deliveryAddress: "Warehouse 4", notes: "" } }));
    const seen = await quoted(readQuote(mina, "supplier", quote.id));
    await quoted(changeQuote(mina, "supplier", quote.id, { action: "send", key: randomUUID(), revision: seen.revision,
      offer: { lines: [{ productId: "sheet", quantity: 5, unitPriceMinor: 90 }], currency: "SAR", discountMinor: 0,
        shippingMinor: 1000, validUntil: day(7), deliveryDaysMin: 2, deliveryDaysMax: 4, notes: "" } }));
    quote = await quoted(readQuote(shop, "vendor", quote.id));
    const { orderId: id } = await quoted(changeQuote(shop, "vendor", quote.id,
      { action: "accept", key: randomUUID(), revision: quote.revision }));
    await act(id, "accept", {}, mina, "supplier");
    const [{ number }] = (await act(id, "pack", {}, mina, "supplier")).parcels;
    assert.deepEqual(await good(tell(number, "collected")), { moved: true });
    assert.equal((await read(id, mina, "supplier")).status, "shipped");
    assert.deepEqual(await good(tell(number, "delivered")), { moved: true });
    const arrived = await read(id, mina, "supplier");
    assert.deepEqual([arrived.status, Boolean(arrived.parcels[0].deliveredAt)], ["shipped", true]);
  });

  await t.test("the whole way in, with a signed request and no session", async () => {
    const id = await bought();
    const [{ number }] = (await act(id, "pack")).parcels;
    const company = testDeliveryCompany({ noticeSecret: secret }, "http://127.0.0.1:3000");
    const body = JSON.stringify(make(number, "collected"));
    const signature = createHmac("sha256", secret).update(body).digest("hex");
    const post = async (sent, headers) => {
      const answer = await takeNotice(new Request("https://souqak.invalid/x", { method: "POST", body: sent, headers }), "test", company, guest);
      return [answer.status, await answer.json()];
    };
    assert.deepEqual(await post(body.replace("collected", "delivered"), { "x-souqak-signature": signature }), [401, { error: "denied" }]);
    assert.equal((await read(id)).parcels[0].shippedAt, null);
    const received = [200, { result: { received: true } }];
    assert.deepEqual(await post(body, { "x-souqak-signature": signature }), received);
    assert.deepEqual(await post(body, { "x-souqak-signature": signature }), received);
    assert.equal((await read(id)).status, "shipped");
  });

  await t.test("nobody but the server's login, and never in a person's name", async () => {
    const id = await bought();
    const [{ number }] = (await act(id, "pack")).parcels;
    assert.equal(await code(applyNotice(buyer.query, "test", make(number, "delivered"))), "denied");
    assert.equal(await code(applyNotice(shop.query, "test", make(number, "delivered"))), "denied");
    await assert.rejects(guest("SELECT count(*) FROM souqak.delivery_events"), { code: "42501" });
    await assert.rejects(admin("SELECT souqak.apply_delivery_notice('test','e','n','other',NULL,now())", [], "legacy_login"),
      { code: "42501" });
    for (const values of [["", "e", number, "other", null, now()], ["test", null, number, "other", null, now()],
      ["test", "e", number, "other", "flying", now()], ["test", "e", number, "other", null, "infinity"]]) {
      const { rows: [{ answer }] } = await guest("SELECT souqak.apply_delivery_notice($1,$2,$3,$4,$5,$6::timestamptz) AS answer", values);
      assert.equal(answer.outcome, "invalid", JSON.stringify(values));
    }
  });
});
