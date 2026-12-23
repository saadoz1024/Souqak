// The stock of a product without options, counted by two people or during a sale, on a real PostgreSQL 17.
// Synthetic data only.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/product-stock-native.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { readOptions, saveOptions } from "../lib/server/product-options.ts";
import { startServer } from "./fixtures/native-server.mjs";

const permissions = ["vendor.catalog.read", "vendor.stock.write"];
const rounds = 25;

test("counting at the same moment", { timeout: 120_000 }, async t => {
  const { a, b, db, admin } = await startServer(t);
  await admin("UPDATE souqak.memberships SET permissions = $1 WHERE merchant_id='shop-a'", [permissions]);
  await admin("INSERT INTO souqak.memberships VALUES ($1,'shop-a',true,$2)", [b.id, permissions]);
  const [one, two] = [a, b].map(person => ({ accountId: person.id, merchantId: "shop-a",
    memberships: [{ userId: person.id, merchantId: "shop-a", active: true, permissions }],
    query: (sql, values) => db.query({ personId: person.id, businessId: "shop-a" }, sql, values) }));
  const [{ id }] = await admin("SELECT id FROM souqak.products WHERE merchant_id='shop-a' ORDER BY id LIMIT 1");
  const count = (who, onHand, stockRevision) => saveOptions(who, id, "stock", undefined, [{ onHand, stockRevision }]);
  const row = async () => (await admin("SELECT on_hand::int, held::int, revision::text FROM inventory.stock WHERE product_id=$1", [id]))[0];
  const lines = async () => (await admin("SELECT count(*)::int AS n FROM souqak.catalog_history WHERE action='stock'"))[0].n;
  const forget = () => admin("DELETE FROM inventory.stock WHERE product_id=$1", [id]);
  const codes = answers => answers.map(answer => answer.ok ? "ok" : answer.code).sort();

  await t.test(`two first counts, ${rounds} times: one is kept, the other person is told`, async () => {
    for (let round = 0; round < rounds; round++) {
      await forget();
      const before = await lines();
      const answers = await Promise.all([count(one, 5, "0"), count(two, 9, "0")]);
      assert.deepEqual(codes(answers), ["ok", "stock_changed"], JSON.stringify(answers));
      assert.deepEqual(await row(), { on_hand: answers[0].ok ? 5 : 9, held: 0, revision: "1" });
      assert.equal(await lines(), before + 1);
    }
  });

  await t.test(`two counts of the same number, ${rounds} times: one is kept`, async () => {
    for (let round = 0; round < rounds; round++) {
      const { revision } = await row();
      const answers = await Promise.all([count(one, 100 + round, revision), count(two, 200 + round, revision)]);
      assert.deepEqual(codes(answers), ["ok", "stock_changed"], JSON.stringify(answers));
      assert.deepEqual(await row(), { on_hand: (answers[0].ok ? 100 : 200) + round, held: 0, revision: String(Number(revision) + 1) });
    }
  });

  await t.test(`a count while the last piece is taken, ${rounds} times: the sale is never overwritten`, async () => {
    // The statement of the checkout, which is the only thing that a hold does to this row.
    const hold = async () => (await admin(`UPDATE inventory.stock st SET held = st.held + 1, hold_count = st.hold_count + 1,
      revision = st.revision + 1 WHERE st.product_id = $1 AND st.on_hand - st.held >= 1 RETURNING 1`, [id])).length;
    for (let round = 0; round < rounds; round++) {
      await admin("UPDATE inventory.stock SET on_hand = 1, held = 0, hold_count = 0, revision = revision + 1 WHERE product_id=$1", [id]);
      const { revision } = await row();
      const steps = [() => count(one, 0, revision), hold];
      const both = await Promise.all((round % 2 ? steps.toReversed() : steps).map(step => step()));
      const [counted, held] = round % 2 ? both.toReversed() : both;
      const after = await row();
      // Whoever came first: the piece is gone from the shelf, or it is held for the buyer.
      if (counted.ok) assert.deepEqual([held, after.on_hand, after.held], [0, 0, 0]);
      else assert.deepEqual([counted.code, held, after.on_hand, after.held], ["stock_changed", 1, 1, 1]);
    }
  });

  await t.test("a count waits for a sale that is not finished yet", async () => {
    await admin("UPDATE inventory.stock SET on_hand = 3, held = 0, hold_count = 0, revision = revision + 1 WHERE product_id=$1", [id]);
    const { revision } = await row();
    await admin("BEGIN");
    await admin("UPDATE inventory.stock SET on_hand = on_hand - 1, revision = revision + 1 WHERE product_id=$1", [id]);
    let done = false;
    const waiting = count(one, 10, revision).finally(() => { done = true; });
    for (let tries = 0; tries < 100; tries++) {
      const [{ n }] = await admin("SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted");
      if (n) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(done, false);
    await admin("COMMIT");
    assert.equal((await waiting).code, "stock_changed");
    assert.equal((await row()).on_hand, 2);
    assert.equal((await readOptions(one, id)).value.product.stock.onHand, 2);
  });
});
