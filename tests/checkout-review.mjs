import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createCheckoutReview } from "../lib/server/checkout-review.ts";

test("WEB-053 uses granted reads against the synthetic checkout schema", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE sq_app; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_accounts NOLOGIN;
    CREATE ROLE sq_worker; CREATE ROLE sq_payments;
    CREATE ROLE review_a IN ROLE sq_shopper;
    CREATE ROLE review_b IN ROLE sq_shopper;
  `);
  const migrations = new URL("../db/migrations/", import.meta.url);
  for (const name of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(name, migrations), "utf8"));
  }
  await db.exec(`
    INSERT INTO souqak.identities VALUES ('review-a','review_a'), ('review-b','review_b');
    INSERT INTO souqak.stores VALUES ('cedar',true), ('dune',true);
    INSERT INTO souqak.products
      SELECT product, store, slug, true, 'a','b','c','d','cat','brand', 101,110,4,'store',7
      FROM (VALUES ('cedar-cup','cedar','cup'), ('cedar-plate','cedar','plate'),
                   ('dune-bowl','dune','bowl'), ('cedar-tray','cedar','tray')) items(product,store,slug);
    INSERT INTO souqak.shopper_baskets VALUES ('review-a',7), ('review-b',7);
    INSERT INTO souqak.shopper_items (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection)
    VALUES ('review-a','cup',2,false,'cedar-cup','cedar',false),
           ('review-a','plate',NULL,true,'cedar-plate','cedar',false),
           ('review-a','bowl',3,false,'dune-bowl','dune',false),
           ('review-b','tray',4,false,'cedar-tray','cedar',false);
  `);

  const sessions = new Map([
    ["session-a", { accountId: "review-a", expiresAt: 100 }],
    ["session-b", { accountId: "review-b", expiresAt: 100 }],
  ]);
  const stores = new Map([["review-a", "cedar"], ["review-b", "cedar"]]);
  let allowed = true;
  let misroute = false;
  let onCommit;
  let leases = 0;
  const commands = [];
  const options = {
    auth: { resolve: session => sessions.get(session) ?? null },
    permits: (account, permission) => allowed && stores.has(account) && permission === "shopper.basket.own",
    selectedStore: account => stores.get(account),
    poolForAccount: account => ({
      async connect() {
        const role = account === "review-a" && !misroute ? "review_a" : "review_b";
        await db.exec("SET SESSION AUTHORIZATION " + role);
        leases++;
        return {
          async query(sql, params = []) {
            commands.push(sql.trim().split(/\s+/)[0]);
            const result = await db.query(sql, params);
            if (sql === "BEGIN READ ONLY") {
              const { rows } = await db.query("SHOW transaction_read_only");
              assert.equal(rows[0].transaction_read_only, "on");
            }
            if (sql === "COMMIT") onCommit?.();
            return result;
          },
          release(destroy) {
            assert.equal(destroy, false);
          },
        };
      },
    }),
  };

  // This serial PGlite fixture models dedicated login pools with session authorization.
  function localReview(settings) {
    const review = createCheckoutReview(settings);
    return async (...args) => {
      const before = leases;
      try {
        return await review(...args);
      } finally {
        if (leases !== before) {
          await db.exec("SET SESSION AUTHORIZATION postgres");
          const { rows } = await db.query("SELECT session_user");
          assert.equal(rows[0].session_user, "postgres");
        }
      }
    };
  }

  const review = localReview({ ...options, enabled: true });
  await t.test("default-off, anonymous, missing grant and wrong store refuse before a lease", async () => {
    await assert.rejects(localReview(options)("session-a", "cedar", "7"), /^Error: Unavailable$/);
    await assert.rejects(review("none", "cedar", "7"), /^Error: Denied$/);
    await assert.rejects(review("session-a", "dune", "7"), /^Error: Denied$/);
    allowed = false;
    await assert.rejects(review("session-a", "cedar", "7"), /^Error: Denied$/);
    allowed = true;
    assert.equal(leases, 0);
  });

  await t.test("equal revisions stay isolated by account and selected store; saved-only lines stay out", async () => {
    const charge = { status: "unavailable", amountHalalas: null };
    assert.deepEqual(await review("session-a", "cedar", "7"), {
      merchantId: "cedar",
      revision: "7",
      lines: [{ slug: "cup", productId: "cedar-cup", quantity: 2, unitHalalas: 101, lineHalalas: 202 }],
      subtotalHalalas: 202,
      charges: { shipping: charge, tax: charge, total: charge },
    });
    assert.deepEqual((await review("session-b", "cedar", "7")).lines.map(line => line.slug), ["tray"]);
    stores.set("review-a", "dune");
    assert.deepEqual((await review("session-a", "dune", "7")).lines.map(line => line.slug), ["bowl"]);
    stores.set("review-a", "cedar");
    stores.set("review-b", "dune");
    await assert.rejects(review("session-b", "dune", "7"), /^Error: Unavailable$/);
    stores.set("review-b", "cedar");
  });

  await t.test("stale, invalid and misbound reads disclose no review", async () => {
    await db.exec("UPDATE souqak.shopper_baskets SET revision = 8 WHERE account_id = 'review-a'");
    await assert.rejects(review("session-a", "cedar", "7"), /^Error: Stale$/);
    const before = leases;
    for (const invalid of ["08", "9223372036854775808", 8]) {
      await assert.rejects(review("session-a", "cedar", invalid), /^Error: Invalid$/);
    }
    assert.equal(leases, before);
    misroute = true;
    await assert.rejects(review("session-a", "cedar", "8"), /^Error: Denied$/);
    assert.equal(commands.at(-1), "ROLLBACK");
    misroute = false;
  });

  await t.test("sign-out, grant loss and store switches during commit suppress the review", async () => {
    const changes = [
      [() => sessions.delete("session-a"), () => sessions.set("session-a", { accountId: "review-a", expiresAt: 100 })],
      [() => { allowed = false; }, () => { allowed = true; }],
      [() => stores.set("review-a", "dune"), () => stores.set("review-a", "cedar")],
    ];
    for (const [change, restore] of changes) {
      onCommit = change;
      try {
        await assert.rejects(review("session-a", "cedar", "8"), /^Error: Denied$/);
      } finally {
        onCommit = undefined;
        restore();
      }
    }
  });

  await t.test("a reused listing slug retains the persisted product and leaves its subtotal unavailable", async () => {
    await db.exec(`
      UPDATE souqak.products SET slug = 'old-cup', published = false WHERE id = 'cedar-cup';
      INSERT INTO souqak.products VALUES
        ('new-cup','cedar','cup',true,'a','b','c','d','cat','brand', 999,1000,4,'store',7);
    `);
    const result = await review("session-a", "cedar", "8");
    assert.deepEqual(result.lines, [
      { slug: "cup", productId: "cedar-cup", quantity: 2, unitHalalas: null, lineHalalas: null },
    ]);
    assert.equal(result.subtotalHalalas, null);
    assert.ok(commands.every(command => ["BEGIN", "SELECT", "COMMIT", "ROLLBACK"].includes(command)));
    const { rows: [state] } = await db.query(`
      SELECT (SELECT count(*)::int FROM inventory.checkout_orders) AS orders,
        (SELECT count(*)::int FROM inventory.basket_stock_holds) AS holds,
        (SELECT count(*)::int FROM souqak.shopper_items) AS items
    `);
    assert.deepEqual(state, { orders: 0, holds: 0, items: 4 });
  });
});
