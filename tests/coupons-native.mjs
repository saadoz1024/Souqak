// Two people taking the last use of a coupon at the same moment. The embedded database has one connection
// and cannot show this. Synthetic data only.
//
// Starts its own disposable PostgreSQL 17, so it runs on GitHub's machine and not on the demo PC:
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/coupons-native.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { startServer } from "./fixtures/native-server.mjs";

test("two checks of one person at the same moment cannot both pass the limit", { timeout: 120_000 }, async t => {
  const { a, db, admin } = await startServer(t);
  await admin(`UPDATE souqak.coupon_try_settings SET wrong_codes=1;
    INSERT INTO souqak.shopper_baskets (account_id) VALUES ('${a.id}');
    INSERT INTO souqak.shopper_items (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection)
    VALUES ('${a.id}','shop-a-cup',1,false,'shop-a-cup','shop-a',false)`);
  const check = async (query, code) =>
    (await query("SELECT souqak.check_coupon($1,'{}'::jsonb) AS answer", [code])).rows[0].answer.outcome;

  let second, waited = true;
  const first = await db.transaction({ personId: a.id }, async query => {
    const answer = await check(query, "GUESS1");
    second = db.transaction({ personId: a.id }, other => check(other, "GUESS2")).finally(() => { waited = false; });
    await delay(500);
    assert.ok(waited, "the second check waits for the first");
    return answer;
  });
  assert.deepEqual([first, await second], ["unknown", "too_many"]);
});

test("the last use of a coupon goes to one of two orders", { timeout: 120_000 }, async t => {
  const { a, b, db, admin } = await startServer(t);
  // What the orders piece does: its own function, run by the owner, calls ours inside its transaction.
  await admin(`SET ROLE sq_owner;
    CREATE FUNCTION souqak.take_code(new_order text) RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
      SELECT souqak.use_coupon(new_order, 'LAST', '[{"line":"1","productId":"shop-a-cup","amountMinor":101}]')
    $$;
    GRANT EXECUTE ON FUNCTION souqak.take_code(text) TO sq_app;
    INSERT INTO souqak.coupons (id, merchant_id, name, code, kind, value, currency, use_limit, every_product,
      starts_on, ends_on, state)
    VALUES ('c-1','shop-a','Last','LAST','percent',20,'SAR',1,true,'2026-01-01','2099-12-31','active');
    RESET ROLE`);
  const take = async (query, order) => (await query("SELECT souqak.take_code($1) AS answer", [order])).rows[0].answer;

  let second, waited = true;
  const first = await db.transaction({ personId: a.id }, async query => {
    const answer = await take(query, "order-1");
    second = db.transaction({ personId: b.id }, other => take(other, "order-2")).finally(() => { waited = false; });
    await delay(500);
    assert.ok(waited, "the second order waits for the first");
    return answer;
  });
  assert.equal(first.outcome, "ok");
  assert.equal((await second).outcome, "used_up");
  assert.deepEqual(await admin("SELECT order_id FROM souqak.coupon_uses"), [{ order_id: "order-1" }]);
});
