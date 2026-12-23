// The limit on unknown coupon codes on embedded PostgreSQL: one count for the basket's check, the checkout's
// review and the order. Run with: node --test tests/coupon-tries.mjs
// Two requests of one person at the same moment need real connections: tests/coupons-native.mjs.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createShopperCoupon } from "../lib/server/coupons.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const home = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null,
  building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" };

test("unknown coupon codes are limited", async t => {
  const app = await embeddedApp(t);
  const { admin, db, auth, a, b } = app;
  const ask = async (person, sql, values) => (await db.query({ personId: person.id }, sql, values)).rows[0].answer;
  const check = (person, code) => ask(person, "SELECT souqak.check_coupon($1,'{}'::jsonb) AS answer", [code]);
  const basket = createShopperBasket(auth, () => true, db.forAccount());
  async function fill(person) {
    const { revision } = await basket.read(person.session);
    const selection = await basket.select(person.session, "shop-a-cup");
    await basket.write(person.session, revision, { type: "quantity", slug: "shop-a-cup", quantity: 1, selection });
  }
  const address = { id: randomUUID(), revision: "1" };
  assert.equal((await ask(a, "SELECT souqak.add_address($1,$2::jsonb,false,20) AS answer",
    [address.id, JSON.stringify(home)])).outcome, "ok");
  const choice = { delivery: "express", method: "card", address };
  const review = (person, coupon) => ask(person, "SELECT souqak.review_checkout($1::jsonb) AS answer",
    [JSON.stringify({ ...choice, coupon })]);
  const place = (person, seen, coupon) => ask(person, "SELECT souqak.place_order($1,$2,$3::jsonb) AS answer",
    [randomUUID(), seen, JSON.stringify({ ...choice, coupon })]);
  const counted = async person => (await admin(
    "SELECT count(*)::int AS n FROM souqak.coupon_tries WHERE person_id=$1 AND NOT accepted", [person.id]))[0].n;
  // As if this much time had passed since every try.
  const later = minutes => admin("UPDATE souqak.coupon_tries SET at = at - make_interval(mins => $1)", [minutes]);

  for (const [id, code, fields] of [["c-ten", "TEN", {}], ["c-two", "SECOND", {}],
    ["c-old", "OVER", { starts_on: "2026-01-01", ends_on: "2026-01-02" }], ["c-min", "BIG", { minimum_minor: 100000 }]])
    await admin(`INSERT INTO souqak.coupons SELECT * FROM jsonb_populate_record(NULL::souqak.coupons, $1::jsonb)`,
      [JSON.stringify({ id, merchant_id: "shop-a", name: "Offer", code, kind: "amount", value: 10, currency: "SAR",
        every_product: true, starts_on: "2026-01-01", ends_on: "2099-12-31", state: "active", revision: 1,
        created_at: "2026-01-01", ...fields })]);

  await t.test("with nothing in the basket there is nothing to guess, so nothing counts", async () => {
    for (let n = 0; n < 12; n++) assert.equal((await check(a, `EMPTY${n}`)).outcome, "unknown");
    assert.equal(await counted(a), 0);
  });
  await fill(a);
  await fill(b);

  await t.test("only an unknown code counts, and the same one once", async () => {
    for (let n = 0; n < 12; n++) {
      assert.equal((await check(a, n % 2 ? "wrong0" : " WRONG0 ")).outcome, "unknown");
      assert.equal((await check(a, "OVER")).outcome, "ended");
      assert.equal((await check(a, "BIG")).outcome, "below_minimum");
      assert.equal((await check(a, "no code!")).outcome, "unknown");
    }
    assert.equal((await check(a, "TEN")).outcome, "ok");
    assert.equal(await counted(a), 1);
  });

  await t.test("the check, the review and the order share one count of ten", async () => {
    for (let n = 1; n <= 3; n++) assert.equal((await check(a, `WRONG${n}`)).outcome, "unknown");
    for (let n = 4; n <= 6; n++) assert.equal((await review(a, `WRONG${n}`)).review.coupon.outcome, "unknown");
    assert.equal((await review(a, "WRONG6")).review.coupon.outcome, "unknown", "a page that refreshes");
    for (let n = 7; n <= 9; n++) {
      const placed = await place(a, "0".repeat(64), `WRONG${n}`);
      assert.deepEqual([placed.outcome, placed.review.coupon.outcome], ["changed", "unknown"]);
    }
    assert.equal(await counted(a), 10);

    // The same answer for a code that exists, one that does not and one already tried.
    for (const code of ["SECOND", "NOSUCH", "WRONG1", "OVER"]) {
      const { retryAfterMs, ...answer } = await check(a, code);
      assert.deepEqual(answer, { outcome: "too_many" }, code);
      assert.ok(retryAfterMs > 14 * 60_000 && retryAfterMs <= 15 * 60_000, `${code}: ${retryAfterMs}`);
      const { review: seen } = await review(a, code);
      assert.deepEqual([seen.coupon.outcome, seen.review, seen.discountMinor], ["too_many", null, 0], code);
      const placed = await place(a, "0".repeat(64), code);
      assert.deepEqual([placed.outcome, placed.review.coupon.outcome], ["changed", "too_many"], code);
    }
    assert.equal(await counted(a), 10, "a refused try is not counted");
    assert.equal((await check(b, "NOSUCH")).outcome, "unknown", "another person");
    assert.equal((await check(b, "SECOND")).outcome, "ok");
  });

  await t.test("blocked, the basket without a code and an accepted code still work", async () => {
    const plain = (await review(a)).review;
    assert.match(plain.review, /^[0-9a-f]{64}$/);
    assert.equal((await check(a, "ten")).outcome, "ok");
    const { review: quote } = await review(a, "TEN");
    assert.deepEqual([quote.coupon.outcome, quote.discountMinor], ["ok", 10]);
    const placed = await place(a, quote.review, "TEN");
    assert.equal(placed.outcome, "ok", JSON.stringify(placed));
    await ask(a, "SELECT souqak.settle_simulated_payment($1,'abandoned') AS answer", [placed.order.id]);
  });

  await t.test("the route answers 429 with the time to wait", async () => {
    const person = { accountId: a.id, query: (sql, values) => db.query({ personId: a.id }, sql, values) };
    const route = createShopperCoupon(async () => person, "http://127.0.0.1:3000");
    const response = await route(new Request("http://127.0.0.1:3000/api/shopper/coupon", {
      method: "POST", headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json" },
      body: JSON.stringify({ code: "SECOND" }),
    }));
    const body = await response.json();
    assert.deepEqual([response.status, body.error, Number(response.headers.get("retry-after"))],
      [429, "too_many", Math.ceil(body.retryAfterMs / 1000)]);
  });

  await t.test("it opens again when the oldest wrong code leaves the 15 minutes", async () => {
    await later(10);
    const { retryAfterMs } = await check(a, "NOSUCH");
    assert.ok(retryAfterMs > 4 * 60_000 && retryAfterMs <= 5 * 60_000, String(retryAfterMs));
    await later(6);
    assert.equal((await check(a, "SECOND")).outcome, "ok");
    assert.equal((await check(a, "NOSUCH")).outcome, "unknown");
    assert.equal(await counted(a), 1, "the old ones are gone");
  });

  await t.test("the numbers are settings", async () => {
    await admin("UPDATE souqak.coupon_try_settings SET wrong_codes=1, window_minutes=2");
    const { outcome, retryAfterMs } = await check(a, "SECOND2");
    assert.equal(outcome, "too_many");
    assert.ok(retryAfterMs <= 2 * 60_000);
    await admin("UPDATE souqak.coupon_try_settings SET wrong_codes=10, window_minutes=15");
  });

  // One connection cannot run two requests at once. This shows that each path holds the person's lock
  // until it ends; tests/coupons-native.mjs shows what that does.
  await t.test("each path holds a lock of the person until its transaction ends", async () => {
    for (const sql of ["SELECT souqak.check_coupon('NOSUCH','{}'::jsonb)",
      `SELECT souqak.review_checkout('{"delivery":"express","coupon":"NOSUCH"}'::jsonb)`,
      `SELECT souqak.place_order(gen_random_uuid(), repeat('0',64), '${JSON.stringify({ ...choice, coupon: "NOSUCH" })}'::jsonb)`]) {
      const held = await db.transaction({ personId: a.id }, async query => {
        await query(sql);
        return (await query("SELECT count(*)::int AS n FROM pg_locks WHERE locktype='advisory'")).rows[0].n;
      });
      assert.equal(held, 1, sql);
    }
  });

  await t.test("the app login reaches neither the tables nor the counting functions", async () => {
    for (const sql of ["SELECT * FROM souqak.coupon_tries", "DELETE FROM souqak.coupon_tries",
      "UPDATE souqak.coupon_try_settings SET wrong_codes=1000", "SELECT souqak.note_coupon_try('A','ok')",
      "SELECT souqak.coupon_wait('A')", "SELECT souqak.lock_coupon_tries()"])
      await assert.rejects(db.query({ personId: a.id }, sql), { code: "42501" }, sql);
  });
});
