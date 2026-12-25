// Quotes between a vendor and a supplier, on embedded PostgreSQL and through the app's one login.
// Run with: node --test tests/quotes.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite, protocol } from "@electric-sql/pglite";
import { readDashboard } from "../lib/server/dashboard-repository.ts";
import { createDatabase } from "../lib/server/db.ts";
import { changeQuote, listProducts, listQuotes, listTraders, readMinimum, readQuote, setMinimum }
  from "../lib/server/quotes.ts";
import { prepare } from "./fixtures/app-database.mjs";
import { form, value } from "./fixtures/product-options.mjs";

const vendor = ["vendor.quote.read", "vendor.quote.request", "vendor.quote.accept", "vendor.quote.decline"];
const supplier = ["supplier.quote.read", "supplier.quote.write", "supplier.quote.send", "supplier.quote.decline"];
const people = {
  buyer: ["shop-a", vendor],
  clerk: ["shop-a", ["vendor.quote.read"]],
  stranger: ["shop-b", vendor],
  maker: ["store-m", [...supplier, "supplier.order.read", "supplier.catalog.read", "supplier.catalog.write",
    "supplier.catalog.publish"]],
  keeper: ["store-m", ["supplier.catalog.read", "supplier.catalog.write"]],
  drafter: ["store-m", ["supplier.quote.read", "supplier.quote.write"]],
  rival: ["store-r", supplier],
};
const day = shift => new Date(Date.now() + shift * 86_400_000 + 3 * 3_600_000).toISOString().slice(0, 10);

test("quotes", async t => {
  const pglite = new PGlite();
  t.after(() => pglite.close());
  await prepare({ exec: sql => pglite.exec(sql), query: (sql, values) => pglite.query(sql, values) }, "ann", "ben");
  const admin = async (sql, values) => (await pglite.query(sql, values)).rows;

  await admin(`INSERT INTO souqak.stores (id, active, kind) VALUES ('store-m',true,'supplier'),('store-r',true,'supplier'),
    ('store-q',true,'supplier')`);
  for (const [name, [store, permissions]] of Object.entries(people)) {
    await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
    await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [name, store, permissions]);
  }
  for (const [store, id] of [["store-m", "north-mill"], ["store-r", "rug-mill"], ["store-q", "quiet-mill"]]) {
    await admin("INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ($1,'supplier',$2,true)",
      [store, JSON.stringify({ id, name: { ar: "مصنع " + id, en: "Mill " + id }, city: { ar: "جدة", en: "Jeddah" },
        category: { ar: "نسيج", en: "Textile" }, products: [], rating: 4, minimumHalalas: 0 })]);
    if (id !== "quiet-mill") await admin(`UPDATE directory.profiles SET listed = true, approved_revision = revision
      WHERE merchant_id = $1`, [store]);
  }
  const products = [["store-m", "sheet", true, 101], ["store-m", "towel", true, 2500], ["store-m", "robe", false, 9900],
    ["store-r", "rug", true, 700]];
  for (const [store, id, published, price] of products)
    await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar,
      description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      VALUES ($1,$2,$1,$3,$4,$5,'c','d','home','brand',$6,$6,4,'store',7)`, [id, store, published, "ع " + id, "En " + id, price]);
  await admin("INSERT INTO sourcing.minimums VALUES ('towel', 10)");
  await admin("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ('sheet','store-m',40,1)");

  // One lease of the single connection at a time, always starting from the administrator.
  let free = Promise.resolve();
  let loseCommit;
  const db = createDatabase({
    async connect() {
      const before = free;
      let done;
      free = new Promise(resolve => { done = resolve; });
      await before;
      await pglite.exec("SET SESSION AUTHORIZATION souqak_app");
      return {
        async query({ text, values }) {
          if (text === "COMMIT") {
            if (loseCommit === "before") throw Error("connection lost");
            const { messages } = await pglite.execProtocol(protocol.serialize.query(text));
            if (loseCommit === "after") throw Error("connection lost");
            return { rows: [], rowCount: null, command: messages.find(m => m.name === "commandComplete").text };
          }
          const { rows, affectedRows } = await pglite.query(text, values);
          return { rows, rowCount: affectedRows || rows.length };
        },
        release() { void pglite.exec("ROLLBACK; SET SESSION AUTHORIZATION postgres").finally(done); },
        on() {},
        removeListener() {},
      };
    },
    on() {},
    async end() {},
  });

  /** `claims` lets a test lie to the server check, to prove that the database refuses by itself. */
  function member(name, claims) {
    const [store, permissions] = people[name];
    const merchantId = claims?.store ?? store;
    const identity = { personId: name, businessId: merchantId };
    return {
      accountId: name, merchantId,
      memberships: [{ userId: name, merchantId, active: true, permissions: claims?.permissions ?? permissions }],
      query: (sql, values) => db.query(identity, sql, values),
      transaction: work => db.transaction(identity, work),
    };
  }
  const buyer = member("buyer");
  const maker = member("maker");

  const request = (extra = {}) => ({
    lines: [{ productId: "sheet", quantity: 3 }, { productId: "towel", quantity: 10 }],
    wantedBy: day(20), deliveryAddress: "Warehouse 4\nJeddah", notes: "Blue, please", ...extra,
  });
  const offer = (extra = {}) => ({
    lines: [{ productId: "sheet", quantity: 3, unitPriceMinor: 99 }, { productId: "towel", quantity: 12, unitPriceMinor: 2000 }],
    currency: "SAR", discountMinor: 297, shippingMinor: 5000, validUntil: day(7),
    deliveryDaysMin: 5, deliveryDaysMax: 7, notes: "", ...extra,
  });
  const step = (who, side, quote, action, extra = {}) => changeQuote(who, side, quote?.id ?? null,
    { action, key: randomUUID(), ...(quote && { revision: quote.revision }), ...extra });
  async function saved(result) {
    const answer = await result;
    assert.ok(answer.ok, JSON.stringify(answer));
    return answer.value.quote;
  }
  const asked = (who = buyer, extra) => saved(step(who, "vendor", null, "send",
    { supplierId: "north-mill", request: request(extra) }));
  const seen = (who, side, id) => saved(readQuote(who, side, id));
  const offered = async (quote, extra) => saved(step(maker, "supplier", await seen(maker, "supplier", quote.id), "send",
    { offer: offer(extra) }));
  const code = async result => { const answer = await result; return answer.ok ? "ok" : answer.code; };
  const count = async table => Number((await admin(`SELECT count(*) AS n FROM ${table}`))[0].n);
  const everything = () => Promise.all(["sourcing.quotes", "sourcing.versions", "sourcing.lines", "sourcing.history",
    "souqak.orders", "dashboard.activity"].map(count));
  /** Time passes: the last offer ended yesterday. Only an administrator can switch the guard off. */
  async function expire(id) {
    await pglite.exec("ALTER TABLE sourcing.versions DISABLE TRIGGER keep_sent");
    await admin("UPDATE sourcing.versions SET valid_until = $2 WHERE quote_id = $1 AND version > 0", [id, day(-1)]);
    await pglite.exec("ALTER TABLE sourcing.versions ENABLE TRIGGER keep_sent");
  }

  await t.test("asked, offered, accepted: one order with exact numbers, the same for both sides", async () => {
    const asking = await asked();
    assert.match(asking.id, new RegExp(`^q-${day(0).slice(0, 4)}-\\d{5}$`));
    assert.equal(asking.number, asking.id.toUpperCase());
    assert.equal(asking.status, "requested");
    assert.deepEqual(asking.partner, { id: "north-mill", name: { ar: "مصنع north-mill", en: "Mill north-mill" },
      city: { ar: "جدة", en: "Jeddah" } });
    // The guide total uses the prices on the supplier's page: 3 x 101 + 10 x 2500.
    assert.equal(asking.request.totalMinor, 25303);
    assert.equal(asking.request.wantedBy, day(20));
    assert.equal(asking.request.deliveryAddress, "Warehouse 4\nJeddah");

    const theirs = await seen(maker, "supplier", asking.id);
    assert.deepEqual(theirs.request, asking.request);
    assert.deepEqual(theirs.partner, { id: "shop-a", name: { ar: "store", en: "store" }, city: null });

    const sent = await offered(asking);
    const [terms] = sent.offers;
    assert.deepEqual(terms.lines.map(line => line.totalMinor), [297, 24000]);
    assert.deepEqual([terms.subtotalMinor, terms.discountMinor, terms.shippingMinor, terms.totalMinor], [24297, 297, 5000, 29000]);

    const received = await seen(buyer, "vendor", asking.id);
    assert.equal(received.status, "offered");
    assert.deepEqual(received.offers, sent.offers);
    const accepted = await saved(step(buyer, "vendor", received, "accept"));
    assert.equal(accepted.status, "accepted");
    assert.equal(accepted.orderId, "so-" + asking.id.slice(2));
    const after = await seen(maker, "supplier", asking.id);
    assert.deepEqual([after.orderId, after.offers, after.closedBy], [accepted.orderId, accepted.offers, "vendor"]);
    assert.deepEqual(after.history.map(line => [line.side, line.action, line.version, line.actor]),
      [["vendor", "accept", 1, null], ["supplier", "send", 1, "maker"], ["vendor", "send", 0, null]]);
    assert.match(after.history[0].at, /^\d{4}-\d\d-\d\dT.*Z$/);

    // The supplier's own order list, read by the code that is already on main.
    for (const tab of ["home", "quotes", "orders", "products", "notifications"])
      await admin("INSERT INTO dashboard.entitlements VALUES ('maker','store-m','supplier',$1)", [tab]);
    const home = await maker.transaction(query => readDashboard(
      { accountId: "maker", merchantId: "store-m", asOf: day(0), query }, { action: "supplier.home.read" }));
    const orders = home.tabs.find(tab => tab.id === "orders").items;
    assert.equal(orders.length, 1);
    assert.deepEqual([orders[0].id, orders[0].status, orders[0].quantity, orders[0].amountHalalas, orders[0].title.en, orders[0].detail.en],
      [accepted.orderId, "pending", 15, 29000, "En sheet + En towel", accepted.number]);
  });

  await t.test("a revised offer keeps the first one readable and must be read before it is accepted", async () => {
    const quote = await offered(await asked());
    const first = await seen(buyer, "vendor", quote.id);

    // The supplier prepares a better price. The vendor notices nothing, not even a new revision.
    const better = offer({ discountMinor: 1297, validUntil: day(9) });
    const prepared = await saved(step(maker, "supplier", quote, "draft", { offer: better }));
    assert.equal(prepared.draft.totalMinor, 28000);
    assert.equal(prepared.offers.length, 1);
    assert.deepEqual(await seen(buyer, "vendor", quote.id), first);

    const revised = await saved(step(maker, "supplier", prepared, "send", { offer: better }));
    assert.equal(revised.draft, null);
    const late = await step(buyer, "vendor", first, "accept");
    assert.deepEqual([late.code, late.revision], ["stale", "3"]);
    const now = await seen(buyer, "vendor", quote.id);
    assert.deepEqual(now.offers.map(version => [version.version, version.totalMinor]), [[2, 28000], [1, 29000]]);
    assert.deepEqual(now.offers[1], first.offers[0]);
    const accepted = await saved(step(buyer, "vendor", now, "accept"));
    const [order] = await admin("SELECT amount_halalas::text AS amount FROM dashboard.activity WHERE id = $1", [accepted.orderId]);
    assert.equal(order.amount, "28000");
  });

  await t.test("an expired offer cannot be accepted, but the supplier can renew it", async () => {
    const quote = await offered(await asked());
    await expire(quote.id);
    const expired = await seen(buyer, "vendor", quote.id);
    assert.equal(expired.status, "expired");
    const before = await everything();
    assert.equal(await code(step(buyer, "vendor", expired, "accept")), "expired");
    assert.deepEqual(await everything(), before);
    const renewed = await offered(quote);
    assert.equal(renewed.status, "offered");
    assert.equal(await code(step(buyer, "vendor", await seen(buyer, "vendor", quote.id), "accept")), "ok");
    // The last day still counts.
    const today = await offered(await asked(), { validUntil: day(0) });
    assert.equal(await code(step(buyer, "vendor", await seen(buyer, "vendor", today.id), "accept")), "ok");
  });

  await t.test("a second decision is refused, and declining makes no order", async () => {
    const orders = await count("souqak.orders");
    const won = await seen(buyer, "vendor", (await offered(await asked())).id);
    const accepted = await saved(step(buyer, "vendor", won, "accept"));
    assert.equal(await code(step(buyer, "vendor", won, "decline")), "stale");
    for (const action of ["accept", "decline"]) assert.equal(await code(step(buyer, "vendor", accepted, action)), "closed");
    const theirs = await seen(maker, "supplier", won.id);
    assert.equal(await code(step(maker, "supplier", theirs, "decline")), "closed");
    assert.equal(await code(step(maker, "supplier", theirs, "send", { offer: offer() })), "closed");
    assert.equal(await count("souqak.orders"), orders + 1);

    const lost = await saved(step(buyer, "vendor", await seen(buyer, "vendor", (await offered(await asked())).id), "decline"));
    assert.deepEqual([lost.status, lost.closedBy, lost.orderId], ["declined", "vendor", null]);
    assert.equal(await code(step(buyer, "vendor", lost, "accept")), "closed");
    const refused = await saved(step(maker, "supplier", await seen(maker, "supplier", (await asked()).id), "decline"));
    assert.deepEqual([refused.status, refused.closedBy], ["declined", "supplier"]);
    const early = await asked();
    assert.equal(await code(step(buyer, "vendor", early, "accept")), "no_offer");
    assert.equal(await count("souqak.orders"), orders + 1);
  });

  await t.test("a double click acts once", async () => {
    const before = await everything();
    const click = { supplierId: "north-mill", request: request(), key: randomUUID() };
    const [one, two] = await Promise.all([1, 2].map(() => saved(step(buyer, "vendor", null, "send", click))));
    assert.equal(one.id, two.id);
    assert.deepEqual(await everything(), before.map((n, index) => n + [1, 1, 2, 1, 0, 0][index]));
    assert.equal(await code(step(buyer, "vendor", null, "send", { ...click, request: request({ notes: "Red" }) })), "key_used");
    assert.equal(await code(step(buyer, "vendor", null, "draft", click)), "key_used");

    await offered(one);
    const open = await seen(buyer, "vendor", one.id);
    const accept = { key: randomUUID() };
    const accepted = await Promise.all([1, 2].map(() => saved(step(buyer, "vendor", open, "accept", accept))));
    assert.deepEqual(accepted[0], accepted[1]);
    const [{ n }] = await admin("SELECT count(*)::int AS n FROM dashboard.activity WHERE id = $1", [accepted[0].orderId]);
    assert.equal(n, 1);
  });

  await t.test("an answer that got lost can be asked for again with the same click", async () => {
    for (const [moment, added] of [["before", 0], ["after", 1]]) {
      const quotes = await count("sourcing.quotes");
      const click = { supplierId: "north-mill", request: request(), key: randomUUID() };
      loseCommit = moment;
      assert.equal(await code(step(buyer, "vendor", null, "send", click)), "unconfirmed");
      loseCommit = undefined;
      assert.equal(await count("sourcing.quotes"), quotes + added);
      assert.equal(await code(step(buyer, "vendor", null, "send", click)), "ok");
      assert.equal(await count("sourcing.quotes"), quotes + 1);
    }
  });

  await t.test("of two people editing, the second gets a conflict and overwrites nothing", async () => {
    const draft = await saved(step(buyer, "vendor", null, "draft", { supplierId: "north-mill", request: request() }));
    assert.deepEqual([draft.status, draft.revision, draft.request], ["draft", "1", null]);
    const first = await saved(step(buyer, "vendor", draft, "draft", { request: request({ notes: "First" }) }));
    for (const action of ["draft", "send", "delete"]) {
      const second = await step(buyer, "vendor", draft, action, action === "delete" ? {} : { request: request({ notes: "Second" }) });
      assert.deepEqual([second.code, second.revision], ["stale", first.revision]);
    }
    assert.equal((await seen(buyer, "vendor", draft.id)).draft.notes, "First");

    const quote = await seen(maker, "supplier", (await asked()).id);
    const colleague = member("drafter");
    await saved(step(colleague, "supplier", quote, "draft", { offer: offer({ notes: "Theirs" }) }));
    assert.equal(await code(step(maker, "supplier", quote, "send", { offer: offer() })), "stale");
    // A request that was sent is what the supplier is answering, so it can no longer change.
    const sent = await saved(step(buyer, "vendor", first, "send", { request: request() }));
    assert.equal(await code(step(buyer, "vendor", sent, "send", { request: request() })), "sent");
    assert.equal(await code(step(buyer, "vendor", sent, "delete")), "sent");
  });

  await t.test("another store can neither read nor change anything", async () => {
    const quote = await seen(buyer, "vendor", (await offered(await asked())).id);
    const theirs = await seen(maker, "supplier", quote.id);
    const before = await everything();
    // The second of each pair lies to the server check about its store, so only the database refuses.
    const outsiders = [
      ["vendor", member("stranger"), "missing"], ["vendor", member("stranger", { store: "shop-a" }), "denied"],
      ["supplier", member("rival"), "missing"], ["supplier", member("rival", { store: "store-m" }), "denied"],
    ];
    for (const [side, who, expected] of outsiders) {
      const target = side === "vendor" ? quote : theirs;
      const steps = side === "vendor" ? ["draft", "send", "accept", "decline", "delete"] : ["draft", "send", "decline", "delete"];
      assert.equal(await code(readQuote(who, side, quote.id)), expected);
      for (const action of steps) {
        const content = !["draft", "send"].includes(action) ? {} : side === "vendor" ? { request: request() } : { offer: offer() };
        assert.equal(await code(step(who, side, target, action, content)), expected, `${side} ${action}`);
      }
      const list = await listQuotes(who, side, new URLSearchParams());
      assert.deepEqual(list.ok ? list.value.quotes : list.code, expected === "denied" ? "denied" : []);
    }
    assert.equal(await code(readQuote(buyer, "supplier", quote.id)), "denied", "a vendor on the supplier's side");
    assert.equal(await code(readQuote(member("buyer", { permissions: supplier }), "supplier", quote.id)), "denied");
    assert.deepEqual(await everything(), before);
  });

  await t.test("a member without the permission is refused by the database as well", async () => {
    const quote = await seen(buyer, "vendor", (await offered(await asked())).id);
    const theirs = await seen(maker, "supplier", quote.id);
    const before = await everything();
    const clerk = member("clerk", { permissions: vendor });
    assert.equal(await code(step(clerk, "vendor", null, "send", { supplierId: "north-mill", request: request() })), "denied");
    for (const action of ["accept", "decline", "delete"])
      assert.equal(await code(step(clerk, "vendor", quote, action)), "denied", action);
    assert.equal(await code(listProducts(clerk, "vendor", "north-mill", new URLSearchParams())), "denied");
    const drafter = member("drafter", { permissions: supplier });
    assert.equal(await code(step(drafter, "supplier", theirs, "send", { offer: offer() })), "denied");
    assert.equal(await code(step(drafter, "supplier", theirs, "decline")), "denied");
    assert.deepEqual(await everything(), before);
    assert.equal(await code(readQuote(member("clerk"), "vendor", quote.id)), "ok");

    for (const sql of ["SELECT * FROM sourcing.quotes", "SELECT * FROM sourcing.history", "DELETE FROM sourcing.lines",
      "SELECT nextval('sourcing.quote_numbers')", "SELECT sourcing.acting_store('{}')", "SELECT sourcing.traders_of('store-m')",
      "SELECT sourcing.create_order(NULL)", "INSERT INTO dashboard.activity SELECT * FROM dashboard.activity"])
      await assert.rejects(buyer.query(sql), { code: "42501" }, sql);
  });

  await t.test("a withdrawn membership and a closed store stop every change", async () => {
    const quote = await seen(buyer, "vendor", (await offered(await asked())).id);
    await admin("UPDATE souqak.memberships SET active = false WHERE user_id = 'buyer'");
    assert.equal(await code(step(buyer, "vendor", quote, "accept")), "denied");
    assert.equal(await code(readQuote(buyer, "vendor", quote.id)), "denied");
    await admin("UPDATE souqak.memberships SET active = true WHERE user_id = 'buyer'");
    await admin("UPDATE souqak.stores SET active = false WHERE id = 'shop-a'");
    assert.equal(await code(step(buyer, "vendor", quote, "accept")), "denied");
    assert.equal(await code(step(maker, "supplier", await seen(maker, "supplier", quote.id), "send", { offer: offer() })), "partner_inactive");
    await admin("UPDATE souqak.stores SET active = (id <> 'store-m')");
    assert.equal(await code(step(buyer, "vendor", quote, "accept")), "partner_inactive");
    assert.deepEqual((await step(buyer, "vendor", null, "send", { supplierId: "north-mill", request: request() })).errors,
      { supplierId: "not_found" });
    await admin("UPDATE souqak.stores SET active = true");

    // A supplier that leaves the directory gets no new request, but keeps the quotes it has.
    const draft = await saved(step(buyer, "vendor", null, "draft", { supplierId: "north-mill", request: request() }));
    await admin("UPDATE directory.profiles SET listed = false WHERE merchant_id = 'store-m'");
    assert.equal(await code(step(buyer, "vendor", draft, "send", { request: request() })), "partner_inactive");
    assert.equal(await code(step(buyer, "vendor", quote, "accept")), "ok");
    await admin("UPDATE directory.profiles SET listed = true, approved_revision = revision WHERE merchant_id = 'store-m'");
    assert.equal(await code(step(buyer, "vendor", draft, "send", { request: request() })), "ok");
  });

  await t.test("when a step fails in the middle, nothing of it stays", async () => {
    const quote = await seen(buyer, "vendor", (await offered(await asked())).id);
    // The order can be made, but its line in the supplier's list cannot.
    const orderId = "so-" + quote.id.slice(2);
    await admin(`INSERT INTO dashboard.activity VALUES ('store-m','supplier','orders',$1,'pending','2026-01-01',
      'a','b','c','d',1,1,false)`, [orderId]);
    const before = await everything();
    const accept = { key: randomUUID() };
    assert.equal(await code(step(buyer, "vendor", quote, "accept", accept)), "unavailable");
    assert.deepEqual(await everything(), before);
    assert.deepEqual(await seen(buyer, "vendor", quote.id), quote);
    await admin("DELETE FROM dashboard.activity WHERE id = $1", [orderId]);
    assert.equal(await code(step(buyer, "vendor", quote, "accept", accept)), "ok");
  });

  await t.test("a sent version cannot change, whoever tries, and must add up", async () => {
    const quote = await offered(await asked());
    for (const sql of ["UPDATE sourcing.versions SET notes = 'x'", "DELETE FROM sourcing.versions", "DELETE FROM sourcing.quotes",
      "UPDATE sourcing.lines SET quantity = 1", "DELETE FROM sourcing.lines",
      "INSERT INTO sourcing.lines VALUES ($1,1,3,'x',NULL,'x','x',1,1,1)"])
      await assert.rejects(admin(sql.includes("$1") ? sql : `${sql} WHERE ${sql.includes(".quotes") ? "id" : "quote_id"} = $1`,
        [quote.id]), /cannot change/, sql);

    // Past the server, with totals that are wrong in one way each.
    const content = { ...offer(), subtotalMinor: 24297, totalMinor: 29000,
      lines: offer().lines.map((line, index) => ({ ...line, totalMinor: [297, 24000][index] })) };
    const send = changed => maker.query("SELECT sourcing.change_quote('supplier','send',$1,$2,$3,NULL,$4) AS answer",
      [quote.id, quote.revision, randomUUID(), JSON.stringify({ ...content, ...changed })]);
    const [line, ...rest] = content.lines;
    const before = await everything();
    for (const changed of [{ totalMinor: 28999 }, { subtotalMinor: 24298, totalMinor: 29001 }, { lines: rest }, { lines: [] },
      { lines: [{ ...line, totalMinor: 296 }, ...rest] }, { lines: [{ ...line, unitPriceMinor: null, totalMinor: null }, ...rest] },
      { validUntil: null }, { shippingMinor: null, totalMinor: null }])
      await assert.rejects(send(changed), { code: "23514" }, JSON.stringify(changed));
    assert.deepEqual(await everything(), before);
    assert.equal((await send({})).rows[0].answer.outcome, "ok");
  });

  await t.test("products, minimum order and dates are checked against the supplier", async () => {
    const before = await everything();
    const wrong = await step(buyer, "vendor", null, "send", { supplierId: "north-mill", request: request({ wantedBy: day(-1),
      lines: [{ productId: "towel", quantity: 9 }, { productId: "robe", quantity: 1 }, { productId: "rug", quantity: 1 }, { productId: "none", quantity: 1 }] }) });
    assert.deepEqual(wrong.errors, { wantedBy: "in_past", "lines.0.quantity": "below_minimum",
      "lines.1.productId": "not_found", "lines.2.productId": "not_found", "lines.3.productId": "not_found" });
    for (const supplierId of ["store-m", "quiet-mill", "nobody"])
      assert.deepEqual((await step(buyer, "vendor", null, "send", { supplierId, request: request() })).errors, { supplierId: "not_found" });
    assert.deepEqual(await everything(), before);

    // A draft may wait with the minimum and the date. The supplier may offer less, and what it does not show.
    const draft = await saved(step(buyer, "vendor", null, "draft", { supplierId: "north-mill",
      request: request({ wantedBy: day(-1), lines: [{ productId: "towel", quantity: 1 }] }) }));
    assert.equal(draft.draft.lines[0].quantity, 1);
    const quote = await offered(await asked(), { discountMinor: 0, lines: [{ productId: "robe", quantity: 1, unitPriceMinor: 0 }] });
    assert.equal(quote.offers[0].totalMinor, 5000);
    const bad = await step(maker, "supplier", quote, "send", { offer: offer({ validUntil: day(-1), lines: [{ productId: "rug", quantity: 1, unitPriceMinor: 297 }] }) });
    assert.deepEqual(bad.errors, { validUntil: "in_past", "lines.0.productId": "not_found" });
  });

  await t.test("a version keeps its product names after the product changed or went", async () => {
    await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar,
      description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      VALUES ('brief','store-m','brief',true,'قديم','Old','c','d','home','brand',5,5,4,'store',7)`);
    const quote = await asked(buyer, { lines: [{ productId: "brief", quantity: 1 }] });
    await admin("UPDATE souqak.products SET name_en = 'New', price_halalas = 9, original_halalas = 9 WHERE id = 'brief'");
    assert.deepEqual((await seen(buyer, "vendor", quote.id)).request, quote.request);
    await admin("DELETE FROM souqak.products WHERE id = 'brief'");
    assert.deepEqual((await seen(maker, "supplier", quote.id)).request.lines, quote.request.lines);
    assert.deepEqual((await step(maker, "supplier", await seen(maker, "supplier", quote.id), "send",
      { offer: offer({ discountMinor: 0, lines: [{ productId: "brief", quantity: 1, unitPriceMinor: 5 }] }) })).errors,
    { "lines.0.productId": "not_found" });
  });

  await t.test("a supplier starts a quote only for a store that asked before", async () => {
    const start = (action, traderId) => step(maker, "supplier", null, action, { traderId, offer: offer() });
    assert.deepEqual((await start("send", "shop-b")).errors, { traderId: "not_found" });
    const traders = async search => (await listTraders(maker, new URLSearchParams(search))).value;
    assert.deepEqual((await traders("")).traders.map(trader => trader.id), ["shop-a"]);
    // A request that was never sent is private, so it does not count.
    const draft = await saved(step(member("stranger"), "vendor", null, "draft", { supplierId: "north-mill", request: request() }));
    assert.equal((await traders("")).total, 1);
    assert.equal(await code(readQuote(maker, "supplier", draft.id)), "missing");
    await saved(step(member("stranger"), "vendor", draft, "send", { request: request() }));
    assert.deepEqual((await traders("search=STO&size=1&page=2")).traders.map(trader => trader.id), ["shop-b"]);
    assert.equal((await traders("search=en")).total, 0, "a name is searched, not the names of the fields");

    const mine = await saved(start("draft", "shop-a"));
    assert.deepEqual([mine.status, mine.startedBy, mine.request, mine.draft.totalMinor], ["draft", "supplier", null, 29000]);
    assert.equal(await code(readQuote(buyer, "vendor", mine.id)), "missing");
    assert.equal(await code(step(maker, "supplier", mine, "decline")), "draft");
    await saved(step(maker, "supplier", mine, "send", { offer: offer() }));
    const received = await seen(buyer, "vendor", mine.id);
    assert.deepEqual([received.status, received.revision, received.offers[0].totalMinor], ["offered", "1", 29000]);
    assert.equal(await code(step(buyer, "vendor", received, "accept")), "ok");

    const thrown = await saved(start("draft", "shop-a"));
    assert.equal(await saved(step(maker, "supplier", thrown, "delete")), null);
    assert.equal(await code(readQuote(maker, "supplier", thrown.id)), "missing");
    const lines = await admin("SELECT action, actor FROM sourcing.history WHERE quote_id = $1 ORDER BY id", [thrown.id]);
    assert.deepEqual(lines, [{ action: "draft", actor: "maker" }, { action: "delete", actor: "maker" }]);
  });

  await t.test("each side's list filters, counts and turns pages", async () => {
    const list = async (who, side, search) => {
      const answer = await listQuotes(who, side, new URLSearchParams(search));
      assert.ok(answer.ok, JSON.stringify(answer));
      return answer.value;
    };
    const quote = await offered(await asked());
    await expire(quote.id);
    const all = await list(maker, "supplier", "size=50");
    assert.equal(all.total, all.quotes.length);
    assert.equal(all.total, Object.values(all.counts).reduce((sum, n) => sum + n, 0));
    assert.deepEqual([all.quotes[0].id, all.quotes[0].status, all.quotes[0].totalMinor, all.quotes[0].validUntil],
      [quote.id, "expired", 29000, day(-1)]);
    const expired = await list(maker, "supplier", "status=expired,declined&size=1");
    assert.equal(expired.total, all.counts.expired + all.counts.declined);
    assert.equal(expired.quotes.length, 1);
    assert.deepEqual(expired.counts, all.counts, "every tab keeps its number");
    const second = await list(maker, "supplier", "size=1&page=2");
    assert.equal(second.quotes[0].id, all.quotes[1].id);
    assert.equal((await list(maker, "supplier", "month=" + day(0).slice(0, 7))).total, all.total);
    assert.equal((await list(maker, "supplier", "month=2020-01")).total, 0);
    assert.equal((await list(maker, "supplier", "search=" + quote.number)).total, 1);
    const mine = await list(buyer, "vendor", "search=MILL north&size=50");
    assert.equal(mine.total, (await list(buyer, "vendor", "size=50")).total);
    assert.equal((await list(buyer, "vendor", "search=rug")).total, 0);
    // The supplier's drafts are not counted for the vendor, and the other way round.
    await saved(step(maker, "supplier", null, "draft", { traderId: "shop-a", offer: offer() }));
    assert.equal((await list(buyer, "vendor", "size=50")).total, mine.total);
  });

  await t.test("the product pickers show a price, a minimum and only the supplier its stock", async () => {
    const list = async (who, side, id, search = "") => (await listProducts(who, side, id, new URLSearchParams(search))).value;
    const shown = await list(buyer, "vendor", "north-mill");
    assert.deepEqual(shown.products.map(product => [product.id, product.unitPriceMinor, product.minimum]),
      [["sheet", 101, 1], ["towel", 2500, 10]]);
    assert.ok(shown.products.every(product => !("available" in product)));
    assert.deepEqual([shown.supplier.id, shown.categories, shown.total], ["north-mill", ["home"], 2]);
    const own = await list(maker, "supplier", null);
    assert.deepEqual(own.products.map(product => [product.id, product.available]), [["robe", null], ["sheet", 40], ["towel", null]]);
    assert.equal((await list(maker, "supplier", null, "search=TOW&category=home")).total, 1);
    assert.equal((await list(maker, "supplier", null, "category=garden")).total, 0);
    for (const id of ["store-m", "quiet-mill"])
      assert.equal(await code(listProducts(buyer, "vendor", id, new URLSearchParams())), "missing");
  });

  // Piece 7's functions, as the one app login calls them.
  async function files(name, call, values) {
    const { rows } = await member(name).query(`SELECT souqak.${call} AS answer`, values);
    return rows[0].answer;
  }
  async function upload(name, purpose, record, { store = people[name][0], type = "application/pdf" } = {}) {
    const [key, click] = [randomUUID(), randomUUID()];
    const begun = await files(name, "begin_upload($1,$2,$3,$4,$5,$6)", [key, click, store, purpose, record, 1000]);
    if (begun.outcome !== "ok") return begun;
    return files(name, "finish_upload($1,$2,$3,$4,$5,$6,$7)", [key, click, store, purpose, record, `f-${randomUUID()}`,
      { name: "file", mediaType: type, bytes: 1000, width: type === "application/pdf" ? null : 600,
        height: type === "application/pdf" ? null : 600, sha256: "a".repeat(64) }]);
  }
  /** The scanner has no role yet, so the owner of the database stands in for it. */
  const scanned = id => admin(`SELECT souqak.set_scan_result(storage_key, 'clean') FROM souqak.files WHERE id = $1`, [id]);
  const opens = async (name, id) => (await files(name, "open_file($1)", [id])).outcome;

  await t.test("files travel with their version and never change once it is sent", async () => {
    const terms = (await upload("maker", "quote-attachment", null)).file;
    const quote = await asked();
    const before = await everything();
    const missing = await step(maker, "supplier", await seen(maker, "supplier", quote.id), "send",
      { offer: offer({ attachmentIds: ["f-" + randomUUID()] }) });
    assert.deepEqual(missing.errors, { attachmentIds: "not_found" });
    assert.deepEqual(await everything(), before, "nothing of the offer stays");

    const drafted = await saved(step(maker, "supplier", await seen(maker, "supplier", quote.id), "draft",
      { offer: offer({ attachmentIds: [terms.id] }) }));
    assert.deepEqual(drafted.draft.files.map(file => file.id), [terms.id]);
    await scanned(terms.id);
    assert.equal(await opens("buyer", terms.id), "missing", "not before the offer is sent");
    assert.deepEqual((await seen(buyer, "vendor", quote.id)).offers, []);
    // Naming a file that is there already does no harm.
    const sent = await saved(step(maker, "supplier", drafted, "send", { offer: offer({ attachmentIds: [terms.id] }) }));
    assert.deepEqual(sent.offers[0].files.map(file => file.id), [terms.id]);
    assert.deepEqual((await seen(buyer, "vendor", quote.id)).offers[0].files, sent.offers[0].files);
    assert.deepEqual((await seen(buyer, "vendor", quote.id)).request.files, []);
    assert.equal(await opens("buyer", terms.id), "ok");
    assert.equal(await opens("maker", terms.id), "ok");
    for (const name of ["stranger", "rival", "keeper"]) assert.equal(await opens(name, terms.id), "missing", name);

    const record = `${quote.id}-v1`;
    const revision = sent.offers[0].files[0].revision;
    assert.equal((await upload("maker", "quote-attachment", record)).outcome, "denied");
    assert.equal((await files("maker", "delete_file($1,$2)", [terms.id, revision])).outcome, "denied");
    assert.equal((await files("maker", "arrange_files('store-m','quote-attachment',$1,$2,$3)", [record, [], []])).outcome, "denied");
    // The next version takes its own files, and only from a person who may write offers.
    assert.equal((await upload("maker", "quote-attachment", `${quote.id}-v2`)).outcome, "ok");
    assert.equal((await upload("keeper", "quote-attachment", `${quote.id}-v2`)).outcome, "denied");
    assert.equal((await upload("rival", "quote-attachment", `${quote.id}-v2`)).outcome, "denied");
    assert.equal((await upload("buyer", "quote-attachment", null)).outcome, "denied");

    // A thrown away draft takes its files along.
    const mine = await saved(step(maker, "supplier", null, "draft",
      { traderId: "shop-a", offer: offer({ attachmentIds: [(await upload("maker", "quote-attachment", null)).file.id] }) }));
    assert.equal(mine.draft.files.length, 1);
    await saved(step(maker, "supplier", mine, "delete"));
    assert.equal(await count(`souqak.files WHERE parent_id = '${mine.id}-v1'`), 0);
  });

  await t.test("a vendor sees the picture of a product it may see, and a word for its stock", async () => {
    const pictured = async (product) => {
      const { file } = await upload("maker", "product-picture", product, { type: "image/png" });
      await scanned(file.id);
      return file.id;
    };
    const [sheet, robe] = [await pictured("sheet"), await pictured("robe")];
    const pictures = async (who, ...of) => (await listProducts(who, ...of, new URLSearchParams())).value.products.map(p => p.pictureId);
    assert.deepEqual(await pictures(buyer, "vendor", "north-mill"), [null, null], "closed: no name of a file");
    assert.ok((await pictures(maker, "supplier", null)).includes(sheet), "the supplier always sees its own");
    process.env.SOUQAK_SUPPLIER_PICTURES = "1";
    t.after(() => { delete process.env.SOUQAK_SUPPLIER_PICTURES; });
    const shown = (await listProducts(buyer, "vendor", "north-mill", new URLSearchParams())).value.products;
    assert.deepEqual(shown.map(product => [product.id, product.stock, product.pictureId]),
      [["sheet", "available", sheet], ["towel", "unknown", null]]);
    const only = (await listProducts(buyer, "vendor", "north-mill", new URLSearchParams("available=yes"))).value;
    assert.deepEqual([only.total, only.products[0].id], [1, "sheet"]);
    assert.equal(await opens("buyer", sheet), "ok");
    assert.equal(await opens("stranger", sheet), "ok", "every vendor who may ask for quotes");
    assert.equal(await opens("buyer", robe), "missing", "never a draft");
    assert.equal(await opens("clerk", sheet), "missing");
    assert.equal(await opens("rival", sheet), "missing", "another supplier");
    // Never for the public: a supplier sells to traders only.
    const guest = await db.query(null, "SELECT souqak.open_file($1) AS answer", [sheet]);
    assert.equal(guest.rows[0].answer.outcome, "missing");
    await admin("UPDATE directory.profiles SET listed = false WHERE merchant_id = 'store-m'");
    assert.equal(await opens("buyer", sheet), "missing");
    await admin("UPDATE directory.profiles SET listed = true, approved_revision = revision WHERE merchant_id = 'store-m'");
  });

  await t.test("the minimum order is saved with a permission, a revision and a history", async () => {
    const save = (who, product, quantity, revision) => setMinimum(who, product, { quantity, revision });
    assert.deepEqual((await readMinimum(maker, "sheet")).value, { quantity: 1, revision: "0" });
    assert.deepEqual((await save(maker, "sheet", 5, "0")).value, { quantity: 5, revision: "1" });
    assert.deepEqual((await save(maker, "sheet", 5, "0")).value, { quantity: 5, revision: "1" }, "a double click");
    const late = await save(maker, "sheet", 7, "0");
    assert.deepEqual([late.code, late.revision], ["stale", "1"]);
    assert.deepEqual((await save(maker, "sheet", 1, "1")).value, { quantity: 1, revision: "2" });
    assert.deepEqual(await admin("SELECT actor, quantity FROM sourcing.minimum_history ORDER BY id"),
      [{ actor: "maker", quantity: 5 }, { actor: "maker", quantity: 1 }]);

    assert.deepEqual((await save(maker, "sheet", 0, "x")).errors, { quantity: "invalid", revision: "invalid" });
    assert.equal((await save(maker, "rug", 2, "0")).code, "missing", "another store's product");
    assert.equal((await save(member("drafter"), "sheet", 2, "2")).code, "denied");
    assert.equal((await save(member("drafter", { permissions: ["supplier.catalog.write"] }), "sheet", 2, "2")).code,
      "denied", "the database refuses by itself");
    // A published product also needs the right to publish. A draft does not.
    assert.equal((await save(member("keeper"), "sheet", 2, "2")).code, "denied");
    assert.equal((await save(member("keeper"), "robe", 2, "0")).ok, true);
    const vendorStore = member("buyer", { permissions: ["supplier.catalog.write", "supplier.catalog.read"] });
    assert.equal((await save(vendorStore, "sheet", 2, "2")).code, "denied");
    assert.equal((await readMinimum(vendorStore, "sheet")).code, "denied");
  });

  await t.test("a right of one kind opens nothing in a store of the other", async () => {
    await admin("UPDATE souqak.memberships SET permissions = permissions || $1 WHERE user_id = 'buyer'", [supplier]);
    const before = await everything();
    const posing = member("buyer", { permissions: supplier });
    assert.equal(await code(step(posing, "supplier", null, "draft", { traderId: "shop-a", offer: offer() })), "denied");
    assert.deepEqual(await everything(), before);
    await admin("UPDATE souqak.memberships SET permissions = $1 WHERE user_id = 'buyer'", [vendor]);
  });

  const grant = (name, permissions) => admin("UPDATE souqak.memberships SET permissions = permissions || $2 WHERE user_id = $1",
    [name, permissions]);
  const call = async (name, sql, values) => (await member(name).query(`SELECT ${sql} AS answer`, values)).rows[0].answer;
  const stock = async id => (await admin("SELECT on_hand::int, held::int FROM souqak.product_combinations WHERE id = $1", [id]))[0];
  let small, medium;

  await t.test("a supplier cannot make an option: the right to make an attribute is a vendor's", async () => {
    const answer = await call("maker", "souqak.change_term($1,$2::bigint,'create',$3::jsonb)",
      ["t-" + randomUUID(), null, JSON.stringify(form("attribute", "Size", { values: [value("S"), value("M")] }))]);
    assert.equal(answer.outcome, "denied");
  });

  await t.test("options: named on the line, priced by the option, checked against the product", async () => {
    // Stands in for the missing right of the supplier. Nobody receives it in the app.
    await grant("maker", ["vendor.taxonomy.write", "vendor.taxonomy.publish", "supplier.stock.write"]);
    const size = await call("maker", "souqak.change_term($1,$2::bigint,'create',$3::jsonb)",
      ["t-" + randomUUID(), null, JSON.stringify(form("attribute", "Size", { values: [value("S"), value("M")] }))]);
    assert.equal(size.outcome, "ok", JSON.stringify(size));
    const made = await call("maker", "souqak.save_product_options($1,$2::bigint,$3::jsonb)", ["sheet", 0, JSON.stringify({
      options: [size.term.id],
      combinations: size.term.values.map((entry, index) => ({ valueIds: [entry.id], sku: null,
        priceMinor: 300 + index * 100, originalPriceMinor: 300 + index * 100, onHand: 2 })),
    })]);
    assert.equal(made.outcome, "ok", JSON.stringify(made));
    [small, medium] = (await admin("SELECT id FROM souqak.product_combinations WHERE product_id = 'sheet' ORDER BY position"))
      .map(row => row.id);

    const shown = (await listProducts(buyer, "vendor", "north-mill", new URLSearchParams())).value.products;
    assert.deepEqual(shown.find(product => product.id === "sheet").options.map(option =>
      [option.id, option.labelEn, option.unitPriceMinor, option.stock, "available" in option]),
    [[small, "S", 300, "available", false], [medium, "M", 400, "available", false]]);
    assert.ok(!("options" in shown.find(product => product.id === "towel")));

    const wrong = lines => step(buyer, "vendor", null, "send", { supplierId: "north-mill", request: request({ lines }) });
    const before = await everything();
    assert.deepEqual((await wrong([{ productId: "sheet", quantity: 1 }])).errors, { "lines.0.optionId": "required" });
    assert.deepEqual((await wrong([{ productId: "towel", quantity: 10, optionId: small },
      { productId: "sheet", quantity: 1, optionId: "v-none" }])).errors,
    { "lines.0.optionId": "not_found", "lines.1.optionId": "not_found" });
    assert.deepEqual((await wrong([{ productId: "sheet", quantity: 1, optionId: small },
      { productId: "sheet", quantity: 1, optionId: small }])).errors, { "lines.1.productId": "duplicate" });
    // The minimum order is of the product: two sizes add up.
    await admin("UPDATE sourcing.minimums SET quantity = 3 WHERE product_id = 'sheet'");
    assert.deepEqual((await wrong([{ productId: "sheet", quantity: 2, optionId: small }])).errors,
      { "lines.0.quantity": "below_minimum" });
    assert.deepEqual(await everything(), before);
    const both = await saved(wrong([{ productId: "sheet", quantity: 2, optionId: small },
      { productId: "sheet", quantity: 1, optionId: medium }]));
    assert.deepEqual(both.request.lines.map(line => [line.optionId, line.optionEn, line.unitPriceMinor]),
      [[small, "S", 300], [medium, "M", 400]]);
    assert.equal(both.request.totalMinor, 1000);
    await admin("UPDATE sourcing.minimums SET quantity = 1 WHERE product_id = 'sheet'");
  });

  await t.test("accepting holds the stock of each option, all or nothing", async () => {
    const lines = [{ productId: "sheet", quantity: 2, unitPriceMinor: 250, optionId: small },
      { productId: "sheet", quantity: 3, unitPriceMinor: 350, optionId: medium }];
    const quote = await seen(buyer, "vendor", (await offered(await asked(buyer,
      { lines: [{ productId: "towel", quantity: 10 }] }), { lines, discountMinor: 0 })).id);
    assert.equal(quote.offers[0].lines[1].optionEn, "M");
    const before = await everything();
    // Three of M are asked, two are there: S, which would fit, is not held either.
    const accept = { key: randomUUID() };
    assert.equal(await code(step(buyer, "vendor", quote, "accept", accept)), "out_of_stock");
    assert.deepEqual(await everything(), before);
    assert.deepEqual([await stock(small), await stock(medium)], [{ on_hand: 2, held: 0 }, { on_hand: 2, held: 0 }]);
    await admin("UPDATE souqak.product_combinations SET on_hand = 5 WHERE id = $1", [medium]);
    const accepted = await saved(step(buyer, "vendor", quote, "accept", accept));
    await saved(step(buyer, "vendor", quote, "accept", accept));
    assert.deepEqual([await stock(small), await stock(medium)], [{ on_hand: 2, held: 2 }, { on_hand: 5, held: 3 }]);
    const [order] = await admin("SELECT title_en FROM dashboard.activity WHERE id = $1", [accepted.orderId]);
    assert.equal(order.title_en, "En sheet (S) + En sheet (M)");
  });

  await t.test("products named in one language are ordered too, and a title has no empty place", async () => {
    const titles = async (...lines) => {
      const all = lines.map(line => ({ quantity: 10, ...line }));
      const { id } = await offered(await asked(buyer, { lines: all }), { lines: all.map(line => ({ ...line, unitPriceMinor: 100 })), discountMinor: 0 });
      const { orderId } = await saved(step(buyer, "vendor", await seen(buyer, "vendor", id), "accept"));
      const [order] = await admin("SELECT title_ar, title_en FROM dashboard.activity WHERE id = $1", [orderId]);
      return [order.title_ar, order.title_en];
    };
    const towel = { productId: "towel" }, robe = { productId: "robe" };
    await admin("UPDATE souqak.products SET published = true WHERE id = 'robe'");
    await admin("UPDATE souqak.products SET name_en = '' WHERE id = 'towel'");
    assert.deepEqual(await titles(towel), ["ع towel", ""]);
    assert.deepEqual(await titles(towel, robe), ["ع towel + ع robe", "ع towel + En robe"]);
    await admin("UPDATE souqak.products SET name_en = '' WHERE id = 'robe'");
    assert.deepEqual(await titles(towel, robe), ["ع towel + ع robe", ""], "never only a plus");
    await admin("UPDATE souqak.products SET name_ar = '', name_en = 'En towel' WHERE id = 'towel'");
    assert.deepEqual(await titles(towel), ["", "En towel"]);
    await admin("UPDATE souqak.products SET name_en = $1 WHERE id = $2", ["En robe", "robe"]);
    assert.deepEqual(await titles(towel, robe), ["En towel + ع robe", "En towel + En robe"]);
    // A size with an Arabic name only.
    const [{ id, ar }] = await admin(`UPDATE souqak.product_combinations c SET on_hand = 100 FROM souqak.combination_values l
      JOIN souqak.attribute_values v ON v.id = l.value_id WHERE l.combination_id = c.id AND c.product_id = 'sheet' AND v.name_en = 'M'
      RETURNING c.id, v.name_ar AS ar`);
    await admin("UPDATE souqak.attribute_values SET name_en = '' WHERE name_en = 'M'");
    assert.deepEqual(await titles({ productId: "sheet", optionId: id }), [`ع sheet (${ar})`, `En sheet (${ar})`]);
    // Each only where the other title is written, so that one rule alone refuses it.
    for (const words of ["title_ar = '', title_en = ''", "title_en = ' ' WHERE title_ar <> ''", "title_ar = ' ' WHERE title_en <> ''", "detail_en = ''"])
      await assert.rejects(admin(`UPDATE dashboard.activity SET ${words}`), { code: "23514" }, words);
  });

  await t.test("an option the supplier dropped since the offer cannot be accepted", async () => {
    const lines = [{ productId: "sheet", quantity: 1, unitPriceMinor: 350, optionId: medium }];
    const quote = await seen(buyer, "vendor", (await offered(await asked(buyer,
      { lines: [{ productId: "towel", quantity: 10 }] }), { lines, discountMinor: 0 })).id);
    await admin("UPDATE souqak.product_combinations SET retired_at = now() WHERE id = $1", [medium]);
    const before = await everything();
    assert.equal(await code(step(buyer, "vendor", quote, "accept")), "option_gone");
    assert.deepEqual(await everything(), before);
    await admin("UPDATE souqak.product_combinations SET retired_at = NULL WHERE id = $1", [medium]);
  });

  await t.test("both sides of a quote talk about it, nobody else", async () => {
    // The sheet loses its options again, for the requests from here on.
    await admin("UPDATE souqak.product_combinations SET retired_at = now()");
    for (const name of ["buyer", "maker", "stranger", "rival"])
      await grant(name, ["business.message.read", "business.message.send"]);
    const start = (name, ref) => call(name, "messaging.start_conversation('quote',$1,$2,'hello','{}')", [ref, randomUUID()]);
    const look = async (name, ref) => (await call(name, "messaging.look_up('quote',$1)", [ref])).outcome;
    const quote = await asked();
    for (const name of ["stranger", "rival"]) {
      assert.equal(await look(name, quote.id), "missing", name);
      assert.equal((await start(name, quote.id)).outcome, "missing", name);
    }
    assert.equal((await start("maker", quote.id)).outcome, "ok");
    assert.equal((await start("buyer", quote.id)).outcome, "ok");
    const found = await admin("SELECT asker_business, answerer, last_number, title_en FROM messaging.conversations WHERE subject_id = $1",
      [quote.id]);
    assert.deepEqual(found, [{ asker_business: "shop-a", answerer: "store-m", last_number: 2, title_en: "Quote " + quote.number }]);
    // A draft is one side's own.
    const draft = await saved(step(buyer, "vendor", null, "draft", { supplierId: "north-mill",
      request: request({ lines: [{ productId: "towel", quantity: 10 }] }) }));
    for (const name of ["buyer", "maker"]) assert.equal(await look(name, draft.id), "missing", name);
  });

  await t.test("neither side learns the other's people, store ID or private notes", async () => {
    const quote = await offered(await asked());
    await saved(step(maker, "supplier", await seen(maker, "supplier", quote.id), "draft", { offer: offer({ notes: "our secret margin" }) }));
    const toVendor = JSON.stringify([await seen(buyer, "vendor", quote.id),
      (await listQuotes(buyer, "vendor", new URLSearchParams("size=50"))).value,
      (await listProducts(buyer, "vendor", "north-mill", new URLSearchParams())).value]);
    for (const secret of ["store-m", "maker", "drafter", "secret"]) assert.ok(!toVendor.includes(secret), secret);
    const toSupplier = JSON.stringify([await seen(maker, "supplier", quote.id),
      (await listQuotes(maker, "supplier", new URLSearchParams("size=50"))).value]);
    for (const secret of ["buyer", "stranger"]) assert.ok(!toSupplier.includes(secret), secret);
  });
});
