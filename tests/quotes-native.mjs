// What only two real connections can show: two people, or two clicks, on one quote at the very same
// moment. The rest is in tests/quotes.mjs, where everybody waits for one connection.
//
// Starts its own disposable PostgreSQL 17, so it runs on GitHub's machine and not on the demo PC:
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/quotes-native.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { changeQuote, readQuote, setMinimum } from "../lib/server/quotes.ts";
import { startServer } from "./fixtures/native-server.mjs";

const vendor = ["vendor.quote.read", "vendor.quote.request", "vendor.quote.accept", "vendor.quote.decline"];
const supplier = ["supplier.quote.read", "supplier.quote.write", "supplier.quote.send", "supplier.quote.decline",
  "supplier.catalog.read", "supplier.catalog.write", "supplier.catalog.publish"];
const day = shift => new Date(Date.now() + shift * 86_400_000 + 3 * 3_600_000).toISOString().slice(0, 10);
// Often enough that each of the two sometimes comes first.
const rounds = 12;

test("two people and one quote at the same moment", { timeout: 90_000 }, async t => {
  const { a, b, db, admin } = await startServer(t);
  await admin("INSERT INTO souqak.stores (id, active, kind) VALUES ('store-m', true, 'supplier')");
  await admin("UPDATE souqak.memberships SET permissions = $2 WHERE user_id = $1", [a.id, vendor]);
  await admin("INSERT INTO souqak.memberships VALUES ($1, 'store-m', true, $2)", [b.id, supplier]);
  await admin(`INSERT INTO directory.profiles (merchant_id, kind, profile, active)
    VALUES ('store-m', 'supplier', $1, true)`, [JSON.stringify({ id: "north-mill", name: { ar: "مصنع", en: "Mill" },
    city: { ar: "جدة", en: "Jeddah" }, category: { ar: "نسيج", en: "Textile" }, products: [], rating: 4,
    minimumHalalas: 0 })]);
  await admin("UPDATE directory.profiles SET listed = true, approved_revision = revision WHERE merchant_id = 'store-m'");
  await admin(`INSERT INTO souqak.products
    VALUES ('sheet','store-m','sheet',true,'ع','En','c','d','home','brand',101,110,4,'store',7)`);
  const member = (accountId, merchantId, permissions) => ({
    accountId, merchantId,
    memberships: [{ userId: accountId, merchantId, active: true, permissions }],
    query: (sql, values) => db.query({ personId: accountId, businessId: merchantId }, sql, values),
  });
  const buyer = member(a.id, "shop-a", vendor);
  const maker = member(b.id, "store-m", supplier);

  const offer = price => ({
    lines: [{ productId: "sheet", quantity: 2, unitPriceMinor: price }], currency: "SAR", shippingMinor: 0,
    validUntil: day(7), deliveryDaysMin: 1, deliveryDaysMax: 2,
  });
  const saved = async result => {
    const answer = await result;
    assert.ok(answer.ok, JSON.stringify(answer));
    return answer.value.quote;
  };
  /** A request with one offer, as each side reads it. */
  async function offered() {
    const asked = await saved(changeQuote(buyer, "vendor", null, { key: randomUUID(), action: "send",
      supplierId: "north-mill", request: { lines: [{ productId: "sheet", quantity: 2 }] } }));
    const theirs = await saved(changeQuote(maker, "supplier", asked.id,
      { key: randomUUID(), action: "send", revision: (await saved(readQuote(maker, "supplier", asked.id))).revision,
        offer: offer(100) }));
    return { mine: await saved(readQuote(buyer, "vendor", asked.id)), theirs };
  }
  const accept = (quote, key = randomUUID()) =>
    changeQuote(buyer, "vendor", quote.id, { key, action: "accept", revision: quote.revision });
  const outcomes = answers => answers.map(answer => answer.ok ? "ok" : answer.code).sort();
  const orders = async quote => (await admin(
    "SELECT count(*)::int AS n FROM souqak.orders WHERE id = $1", ["so-" + quote.id.slice(2)]))[0].n;

  await t.test("accept while the supplier sends a new offer: one of the two, never both", async () => {
    for (let round = 0; round < rounds; round++) {
      const { mine, theirs } = await offered();
      const revise = () => changeQuote(maker, "supplier", theirs.id,
        { key: randomUUID(), action: "send", revision: theirs.revision, offer: offer(90) });
      // Taking turns which one starts.
      const answers = await Promise.all(round % 2 ? [revise(), accept(mine)].reverse() : [accept(mine), revise()]);
      assert.deepEqual(outcomes(answers), ["ok", "stale"]);
      const now = await saved(readQuote(buyer, "vendor", mine.id));
      const won = now.status === "accepted";
      assert.deepEqual([now.status, now.offers.length, await orders(mine)], won ? ["accepted", 1, 1] : ["offered", 2, 0]);
    }
  });

  await t.test("accept twice: one order", async () => {
    for (let round = 0; round < rounds; round++) {
      // The same click twice, as a double click sends it.
      const { mine } = await offered();
      const key = randomUUID();
      const same = await Promise.all([accept(mine, key), accept(mine, key)]);
      assert.deepEqual(outcomes(same), ["ok", "ok"]);
      assert.equal(await orders(mine), 1);
      // Two tabs, each with a click of its own.
      const other = (await offered()).mine;
      assert.deepEqual(outcomes(await Promise.all([accept(other), accept(other)])), ["ok", "stale"]);
      assert.equal(await orders(other), 1);
    }
  });

  await t.test("two first saves of a minimum order: one is kept", async () => {
    const answers = await Promise.all([5, 7].map(quantity =>
      setMinimum(maker, "sheet", { quantity, revision: "0" })));
    assert.deepEqual(outcomes(answers), ["ok", "stale"]);
  });
});
