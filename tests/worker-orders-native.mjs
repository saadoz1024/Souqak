// Two workers at the same moment on orders that nobody paid, with the stock counted before and after. The embedded
// database has one connection and cannot show this. Synthetic data only. It starts and removes its own server:
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/worker-orders-native.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { expireOrders } from "../lib/server/jobs.ts";
import { startServer } from "./fixtures/native-server.mjs";

test("unpaid orders end once, and their pieces come back once", { timeout: 120_000 }, async t => {
  const { a, db, admin } = await startServer(t);
  await admin("UPDATE inventory.stock SET on_hand = 1000");

  let made = 0;
  /** Orders of one piece from each of these shops, each by a shopper of its own. The first one made ends first. */
  async function orders(count, shops, endsInSeconds = -3600) {
    const range = [made + 1, made += count], each = "FROM generate_series($1::int, $2::int) AS i";
    const id = "'ord-000000-' || lpad(i::text, 8, '0')";
    await admin(`INSERT INTO souqak.identities (user_id) SELECT 'shopper-' || i ${each}`, range);
    const ids = (await admin(`INSERT INTO souqak.shopper_orders (id, account_id, request_key, request_digest, basket_revision,
        held_until, delivery, ship_to, bill_to, items_minor, savings_minor, discount_minor, shipping_minor, tax_minor, total_minor)
      SELECT ${id}, 'shopper-' || i, gen_random_uuid(), 'x', 1,
        now() + $3::int * interval '1 second' + i * interval '1 millisecond', 'standard', '{}', '{}',
        101 * $4::int, 0, 0, 0, 0, 101 * $4::int ${each} RETURNING id`, [...range, endsInSeconds, shops.length]))
      .map(order => order.id);
    await admin(`INSERT INTO souqak.shopper_order_payments (order_id, method, amount_minor)
      SELECT ${id}, 'card', 101 * $3::int ${each}`, [...range, shops.length]);
    for (const shop of shops) {
      await admin(`INSERT INTO souqak.shopper_order_stores (order_id, merchant_id, store_name_ar, store_name_en, items_minor,
          savings_minor, discount_minor, shipping_minor, tax_minor, total_minor, expected_on, placed_at)
        SELECT ${id}, $3, 'a', 'b', 101, 0, 0, 0, 0, 101, current_date, now() ${each}`, [...range, shop]);
      // The hold and the stock as inventory.hold_stock() leaves them.
      await admin(`WITH line AS (
          INSERT INTO souqak.shopper_order_lines (order_id, merchant_id, line, product_id, slug, name_ar, name_en,
            quantity, unit_price_minor, original_price_minor, discount_minor)
          SELECT ${id}, $3::text, 1, $3::text || '-cup', $3::text || '-cup', 'a', 'b', 1, 101, 101, 0 ${each} RETURNING *)
        INSERT INTO inventory.basket_stock_holds
          (account_id, request_key, product_id, merchant_id, slug, basket_revision, quantity)
        SELECT o.account_id, line.hold_key, line.product_id, line.merchant_id, line.slug, 1, 1
        FROM line JOIN souqak.shopper_orders o ON o.id = line.order_id`, [...range, shop]);
    }
    await admin(`UPDATE inventory.stock SET held = held + $1, hold_count = hold_count + $1, revision = revision + $1
      WHERE merchant_id = ANY($2)`, [count, shops]);
    return ids;
  }

  /** By shop: pieces there, pieces held, holds, and how often the row changed. Each hold and each return is one change. */
  const stock = async () => Object.fromEntries((await admin(`SELECT merchant_id, on_hand::int, held::int, hold_count::int,
    revision::int FROM inventory.stock`)).map(row => [row.merchant_id, [row.on_hand, row.held, row.hold_count, row.revision]]));
  /** The stock when so many pieces of each shop were held and came back, each of them once. */
  const returned = (before, pieces) => Object.fromEntries(Object.entries(before).map(([shop, [there, held, holds, changes]]) =>
    [shop, [there, held, holds, changes + 2 * (pieces[shop] ?? 0)]]));
  /** How many of these orders stand how, each with its payment. */
  const states = async ids => Object.fromEntries((await admin(`SELECT o.status || ', ' || p.status AS state, count(*)::int AS n
    FROM souqak.shopper_orders o JOIN souqak.shopper_order_payments p ON p.order_id = o.id
    WHERE o.id = ANY($1) GROUP BY 1`, [ids])).map(({ state, n }) => [state, n]));

  /** The worker's own job, which takes 50 orders at most. */
  const worker = { person: a.id, work: query => expireOrders(query).work() };
  const stopped = Error("The first one stops without saving");
  /**
   * The second starts when the first has done its work and not saved it. Returns both answers, and whether the second
   * passed by or was seen waiting for the first.
   */
  async function overlap(first, second, saves = true) {
    let worked, end, how = "";
    const answer = new Promise(resolve => { worked = resolve; });
    const mayEnd = new Promise(resolve => { end = resolve; });
    const ended = db.transaction({ personId: first.person }, async query => {
      worked(await first.work(query));
      await mayEnd;
      if (!saves) throw stopped;
    }).catch(error => { if (error !== stopped) throw error; });
    const before = await Promise.race([answer, ended]);
    const after = db.transaction({ personId: second.person }, second.work).finally(() => { how ||= "passed by"; });
    after.catch(() => {});
    for (let tries = 0; tries < 200 && !how; tries++) {
      const [{ n }] = await admin(`SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE usename = 'souqak_app' AND wait_event_type = 'Lock'`);
      if (n) how ||= "waited";
      else await pause(10);
    }
    how ||= "not seen";
    end();
    await ended;
    return [before, await after, how];
  }

  await t.test("a worker passes by the orders that another one is ending", async () => {
    const before = await stock();
    const ids = [...await orders(50, ["shop-a"]), ...await orders(10, ["shop-b"])];
    assert.deepEqual(await overlap(worker, worker), [50, 10, "passed by"]);
    assert.deepEqual(await states(ids), { "expired, expired": 60 });
    assert.deepEqual(await stock(), returned(before, { "shop-a": 50, "shop-b": 10 }));
  });

  await t.test("both give back pieces of the same two products", async () => {
    const before = await stock();
    const ids = await orders(60, ["shop-a", "shop-b"]);
    assert.deepEqual(await overlap(worker, worker), [50, 10, "waited"]);
    assert.deepEqual(await states(ids), { "expired, expired": 60 });
    assert.deepEqual(await stock(), returned(before, { "shop-a": 60, "shop-b": 60 }));
  });

  await t.test("what a worker did not save is done by the next round", async () => {
    const before = await stock();
    const ids = await orders(60, ["shop-a"]);
    assert.deepEqual(await overlap(worker, worker, false), [50, 10, "waited"]);
    assert.deepEqual(await states(ids), { "awaiting_payment, processing": 50, "expired, expired": 10 });
    assert.equal(await db.transaction({ personId: worker.person }, worker.work), 50);
    assert.deepEqual(await stock(), returned(before, { "shop-a": 60 }));
  });

  await t.test("a piece that is paid for while the time runs out is sold, and does not come back", async () => {
    const [there, held, holds, changes] = (await stock())["shop-a"];
    const [id] = await orders(1, ["shop-a"], 2);
    const payment = { person: "shopper-" + made, work: async query => {
      const { rows } = await query("SELECT souqak.settle_simulated_payment($1, 'succeeded') AS said", [id]);
      // Now the time is over, and the payment is not saved yet.
      await pause(2_500);
      return rows[0].said.outcome;
    } };
    assert.deepEqual(await overlap(payment, worker), ["ok", 0, "passed by"]);
    assert.equal(await db.transaction({ personId: worker.person }, worker.work), 0);
    assert.deepEqual(await states([id]), { "paid, succeeded": 1 });
    assert.deepEqual((await stock())["shop-a"], [there - 1, held, holds, changes + 2]);
  });

  await t.test("20 times at once: every piece comes back once, and nobody blocks the other for good", async () => {
    for (let round = 0; round < 20; round++) {
      const before = await stock();
      // One begins with the pieces of shop-b, the other with those of shop-a.
      const ids = [];
      for (const [count, shop] of [[25, "shop-b"], [25, "shop-a"], [5, "shop-a"], [5, "shop-b"]]) ids.push(...await orders(count, [shop]));
      const [one, two] = await Promise.all([1, 2].map(() => db.transaction({ personId: worker.person }, worker.work)));
      assert.equal(one + two, 60, `round ${round}: ${one} and ${two}`);
      assert.deepEqual(await states(ids), { "expired, expired": 60 });
      assert.deepEqual(await stock(), returned(before, { "shop-a": 30, "shop-b": 30 }), `round ${round}`);
    }
  });
});
