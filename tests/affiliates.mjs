// The commission that a vendor offers to marketers, on embedded PostgreSQL. Run with: node --test tests/affiliates.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { affiliates, readAffiliates, saveAffiliateRate } from "../lib/server/affiliates.ts";
import { openDatabase } from "./fixtures/service-database.mjs";
import { addAccount, approveStore } from "./fixtures/team-people.mjs";

const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
const why = result => { assert.equal(result.ok, false, JSON.stringify(result)); return result.errors ?? result.code; };

test("the commission of a store", async t => {
  process.env.SOUQAK_AFFILIATES = "1";
  t.after(() => { delete process.env.SOUQAK_AFFILIATES; });
  const app = await openDatabase();
  t.after(() => app.close());
  const { db, one, count } = app;
  const owner = await addAccount(app, "owner@example.test"), other = await addAccount(app, "other@example.test");
  await approveStore(app, "shop-one", owner);
  await approveStore(app, "shop-two", other);
  const vendor = await app.member(owner, "shop-one"), second = await app.member(other, "shop-two");
  const empty = { rate: null, revision: "0", least: 5, most: 30, code: null, link: null, counting: false,
    figures: { marketers: 0, orders: 0, salesHalalas: 0, commissionHalalas: 0 } };
  const lines = () => count("souqak.setting_history", "subject='affiliates'");

  await t.test("nothing is chosen at the start, and the picture's 15 is not a default", async () => {
    assert.deepEqual(good(await readAffiliates(vendor)), empty);
  });

  await t.test("a percentage is saved once, with who, when and what", async () => {
    assert.deepEqual(good(await saveAffiliateRate(vendor, 15, "0")), { ...empty, rate: 15, revision: "1" });
    assert.equal(good(await saveAffiliateRate(vendor, 15, "0")).revision, "1", "a second click");
    assert.equal(await lines(), 1);
    assert.deepEqual(good(await saveAffiliateRate(vendor, 30, "1")), { ...empty, rate: 30, revision: "2" });
    assert.deepEqual(await one(`SELECT merchant_id, actor, action, revision::int, changes FROM souqak.setting_history
      WHERE subject='affiliates' ORDER BY id DESC LIMIT 1`),
    { merchant_id: "shop-one", actor: owner, action: "rate", revision: 2, changes: { from: 15, to: 30 } });
  });

  await t.test("whoever saw an older percentage gets a conflict, and nothing changes", async () => {
    for (const revision of ["0", "1", "3"]) {
      const late = await saveAffiliateRate(vendor, 20, revision);
      assert.deepEqual([why(late), late.revision], ["stale", "2"]);
    }
    assert.deepEqual([good(await readAffiliates(vendor)).rate, await lines()], [30, 2]);
  });

  await t.test("only whole percents from 5 to 30", async () => {
    for (const rate of [4, 31, 0, -5, 7.5, "15", NaN, true, [15]])
      assert.deepEqual(why(await saveAffiliateRate(vendor, rate, "2")), { rate: "invalid" }, String(rate));
    assert.deepEqual(why(await saveAffiliateRate(vendor, undefined, undefined)), { rate: "required", revision: "required" });
    for (const revision of [2, "", "-1", "02", "1.5"])
      assert.deepEqual(why(await saveAffiliateRate(vendor, 10, revision)), { revision: "invalid" }, String(revision));
    for (const rate of [4, 31])
      await assert.rejects(db.query("UPDATE souqak.affiliate_rates SET rate=$1", [rate]), { code: "23514" });
    assert.equal(good(await saveAffiliateRate(vendor, 5, "2")).rate, 5);
  });

  await t.test("another store has its own, and reaches no other", async () => {
    assert.deepEqual(good(await readAffiliates(second)), empty);
    assert.equal(good(await saveAffiliateRate(second, 12, "0")).rate, 12);
    assert.equal(good(await readAffiliates(vendor)).rate, 5);
    // The server believes too much: the database still knows whose store it is.
    const liar = await app.member(other, "shop-one", ["vendor.affiliate.read", "vendor.affiliate.write"]);
    assert.equal(why(await readAffiliates(liar)), "denied");
    assert.equal(why(await saveAffiliateRate(liar, 6, "3")), "denied");
    await assert.rejects(vendor.query("SELECT * FROM souqak.affiliate_rates"), { code: "42501" });
  });

  await t.test("reading and saving are two rights, on the server and in the database", async () => {
    const reader = await app.member(owner, "shop-one", ["vendor.affiliate.read"]);
    const writer = await app.member(owner, "shop-one", ["vendor.affiliate.write"]);
    assert.equal(why(await saveAffiliateRate(reader, 6, "3")), "denied");
    assert.equal(why(await readAffiliates(writer)), "denied");
    const hold = async names => {
      await db.query(`UPDATE souqak.memberships SET permissions=$1 WHERE user_id=$2 AND merchant_id='shop-one'`, [names, owner]);
    };
    await hold(["vendor.affiliate.read"]);
    good(await readAffiliates(vendor));
    assert.equal(why(await saveAffiliateRate(vendor, 6, "3")), "denied");
    await hold(["vendor.affiliate.write"]);
    assert.equal(why(await readAffiliates(vendor)), "denied");
    good(await saveAffiliateRate(vendor, 6, "3"));
    await hold(["vendor.affiliate.read", "vendor.affiliate.write"]);
    await db.query("UPDATE souqak.stores SET active=false WHERE id='shop-one'");
    assert.equal(why(await saveAffiliateRate(vendor, 7, "4")), "denied", "a store that Souqak stopped changes nothing");
    await db.query("UPDATE souqak.stores SET active=true WHERE id='shop-one'");
  });

  await t.test("the public name appears once the store's page is live", async () => {
    await db.exec(`INSERT INTO souqak.store_handles (handle, merchant_id) VALUES ('nice-shop','shop-one') ON CONFLICT DO NOTHING;
      INSERT INTO appearance_private.published_versions (merchant_id, revision, layout) VALUES ('shop-one', 1, '{}');
      INSERT INTO appearance_private.live_versions (merchant_id, revision, handle) VALUES ('shop-one', 1, 'nice-shop')`);
    const { code, link } = good(await readAffiliates(vendor));
    assert.deepEqual([code, link], ["nice-shop", null]);
    assert.equal(good(await readAffiliates(second)).code, null);
  });

  await t.test("the route", async () => {
    const parts = { origin: "http://127.0.0.1:3000", who: { member: async () => vendor } };
    const ask = async (body, search = "", from = parts) => {
      const response = await affiliates(from, new Request(`http://127.0.0.1:3000/x${search}`, {
        method: body ? "POST" : "GET", headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000",
          "content-type": "application/json" }, ...(body && { body: JSON.stringify(body) }) }), "shop-one");
      return [response.status, await response.json().catch(() => null)];
    };
    assert.equal((await ask())[0], 200);
    assert.equal((await ask(null, "?x=1"))[0], 400);
    assert.deepEqual(await ask({ rate: 9, revision: "1" }), [409, { error: "stale", revision: "4" }]);
    assert.deepEqual(await ask({ rate: 50, revision: "4" }), [400, { error: "invalid", fields: { rate: "invalid" } }]);
    assert.deepEqual(await ask({ rate: 9, revision: "4", pay: true }), [400, { error: "invalid", fields: { pay: "not_supported" } }]);
    assert.equal((await ask({ rate: 9, revision: "4" }))[1].result.rate, 9);
    assert.equal((await ask(null, "", { ...parts, who: { member: async () => null } }))[0], 401);
    assert.equal((await ask(null, "", null))[0], 404, "without a database");
    process.env.SOUQAK_AFFILIATES = "0";
    assert.deepEqual([await ask(), await ask({ rate: 10, revision: "5" })], Array(2).fill([503, { error: "affiliates_closed" }]));
    process.env.SOUQAK_AFFILIATES = "1";
    assert.equal(good(await readAffiliates(vendor)).rate, 9);
  });
});
