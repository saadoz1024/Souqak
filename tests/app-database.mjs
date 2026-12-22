// Who sees what through the app's one login, on embedded PostgreSQL (PGlite 0.3.14).
// node --test tests/app-database.mjs
//
// PGlite has one connection and no password sign-in. Each lease switches the login with SET
// SESSION AUTHORIZATION and checks that session_user really changed. Parallel requests, time
// limits, cancellation and real sign-in need tests/app-database-native.mjs.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { PGlite, protocol } from "@electric-sql/pglite";
import { createDatabase } from "../lib/server/db.ts";
import { createDatabaseShopperBasketReader } from "../lib/server/shopper-basket-reader.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { customers, prepare, refusedLogins } from "./fixtures/app-database.mjs";

test("row rules follow the person named by the app login", async t => {
  const pglite = new PGlite();
  t.after(() => pglite.close());

  // One user of the single connection at a time, always starting from the administrator.
  let free = Promise.resolve();
  async function lease(user) {
    const before = free;
    let done;
    free = new Promise(resolve => { done = resolve; });
    await before;
    if (user) await pglite.exec("SET SESSION AUTHORIZATION " + user);
    const { rows } = await pglite.query("SELECT session_user::text AS login, current_user::text AS role");
    assert.deepEqual(rows, [{ login: user ?? "postgres", role: user ?? "postgres" }]);
    return async () => {
      await pglite.exec("SET SESSION AUTHORIZATION postgres");
      done();
    };
  }
  async function as(user, work) {
    const release = await lease(user);
    try {
      return await work((sql, values) => pglite.query(sql, values));
    } finally {
      await release();
    }
  }
  const admin = (sql, values) => as(null, query => query(sql, values));

  // The server tells after each message whether a transaction is open.
  const state = async () => (await pglite.execProtocol(protocol.serialize.sync())).messages
    .find(m => m.name === "readyForQuery").status;

  const released = [];
  const poolFor = user => ({
    async connect() {
      const release = await lease(user);
      let status = await state();
      return {
        async query({ text, values }) {
          try {
            // PGlite hides the command tag, and the tag tells a real COMMIT from a silent rollback.
            if (text === "COMMIT") {
              const { messages } = await pglite.execProtocol(protocol.serialize.query(text));
              return { rows: [], rowCount: null, command: messages.find(m => m.name === "commandComplete").text };
            }
            const { rows, affectedRows } = await pglite.query(text, values);
            return { rows, rowCount: affectedRows || rows.length };
          } finally {
            status = await state();
          }
        },
        release(destroy) { released.push(destroy); void release(); },
        getTransactionStatus: () => status,
      };
    },
    on() {},
    async end() {},
  });

  const { auth, a, b } = customers();
  await prepare({ exec: sql => pglite.exec(sql), query: (sql, values) => pglite.query(sql, values) }, a.id, b.id);
  const db = createDatabase(poolFor("souqak_app"));
  const asA = { personId: a.id, businessId: "shop-a" };
  const asB = { personId: b.id, businessId: "shop-b" };
  const rows = async (identity, sql, values) => (await db.query(identity, sql, values)).rows;
  const items = "SELECT account_id, slug, quantity FROM souqak.shopper_items ORDER BY slug";
  const products = "SELECT id FROM souqak.products ORDER BY id";

  const basket = createShopperBasket(auth, () => true, db.forAccount());
  for (const [{ session }, slug, quantity] of [[a, "shop-a-cup", 1], [b, "shop-b-cup", 2]]) {
    const selection = await basket.select(session, slug);
    assert.equal(await basket.write(session, "0", { type: "quantity", slug, quantity, selection }), "1");
  }

  await t.test("people without a database login work through the app login", async () => {
    const { rows: people } = await admin("SELECT principal FROM souqak.identities WHERE user_id = ANY($1)", [[a.id, b.id]]);
    assert.deepEqual(people, [{ principal: null }, { principal: null }]);
    for (const { id } of [a, b])
      assert.deepEqual(await rows({ personId: id }, "SELECT souqak.shopper_id() AS id"), [{ id }]);
  });

  await t.test("the moved reader and every table give each person only their own rows", async () => {
    const read = createDatabaseShopperBasketReader(auth, () => true, db);
    assert.deepEqual((await read(a.session)).items.map(i => [i.slug, i.quantity]), [["shop-a-cup", 1]]);
    assert.deepEqual((await read(b.session)).items.map(i => [i.slug, i.quantity]), [["shop-b-cup", 2]]);
    assert.deepEqual(await rows(asA, items), [{ account_id: a.id, slug: "shop-a-cup", quantity: 1 }]);
    assert.deepEqual(await rows(asB, items), [{ account_id: b.id, slug: "shop-b-cup", quantity: 2 }]);
    assert.deepEqual((await rows(asA, products)).map(r => r.id), ["shop-a-cup", "shop-a-draft"]);
    assert.deepEqual(await rows({ personId: a.id }, products), []);

    assert.deepEqual(await rows(asA, "UPDATE souqak.shopper_items SET quantity=9 WHERE account_id=$1 RETURNING slug", [b.id]), []);
    assert.deepEqual(await rows(asA, "DELETE FROM souqak.shopper_items WHERE account_id=$1 RETURNING slug", [b.id]), []);
    await assert.rejects(rows(asA, "INSERT INTO souqak.shopper_items VALUES ($1,'x',1,false,'shop-b-cup','shop-b',false)", [b.id]),
      { code: "42501" });
    for (const identity of [asA, { ...asA, businessId: "shop-b" }])
      assert.deepEqual(await rows(identity, "SELECT souqak.publish_product('shop-b-draft') AS done"), [{ done: false }]);
    await assert.rejects(db.transaction(asA, query => query("DELETE FROM souqak.shopper_items"), { readOnly: true }),
      { code: "25006" });
  });

  await t.test("a person can publish their own draft", async () => {
    const publish = "SELECT souqak.publish_product('shop-a-draft') AS done";
    await assert.rejects(db.transaction(asA, async query => {
      assert.deepEqual((await query(publish)).rows, [{ done: true }]);
      assert.equal((await query("SELECT slug FROM souqak.public_catalog WHERE slug='shop-a-draft'")).rowCount, 1);
      throw Error("undo");
    }), /undo/);
    assert.deepEqual(await rows(null, "SELECT slug FROM souqak.public_catalog WHERE slug='shop-a-draft'"), []);
  });

  await t.test("finding the person stays an index lookup, however many people there are", async () => {
    const { rows: [{ body }] } = await admin("SELECT prosrc AS body FROM pg_proc WHERE oid='souqak.request_user()'::regprocedure");
    const lookups = body.match(/SELECT i\.user_id [^;]+(?=\);)/g);
    // With few rows PostgreSQL would read them all, so ask what it does when it may choose an index.
    const plans = await as(null, async query => {
      const seen = [];
      await query("SET enable_seqscan = off");
      for (const lookup of lookups) seen.push((await query("EXPLAIN (COSTS OFF) " + lookup)).rows[0]["QUERY PLAN"]);
      await query("RESET enable_seqscan");
      return seen;
    });
    assert.equal(plans.length, 2);
    assert.match(plans[0], /^Index.* using identities_pkey/);
    assert.match(plans[1], /^Index.* using identities_principal_key/);
  });

  await t.test("a request without a person sees only public data", async () => {
    assert.equal((await rows(null, "SELECT slug FROM souqak.public_catalog")).length, 2);
    for (const identity of [null, { personId: "nobody", businessId: "shop-a" }]) {
      assert.deepEqual(await rows(identity, "SELECT souqak.shopper_id() AS id"), [{ id: null }]);
      for (const sql of [items, products, "SELECT * FROM souqak.shopper_baskets", "SELECT * FROM dashboard.activity"])
        assert.deepEqual(await rows(identity, sql), [], sql);
      await assert.rejects(rows(identity, "INSERT INTO souqak.shopper_baskets(account_id) VALUES ($1)", [a.id]), { code: "42501" });
    }
    // The app login has no direct way to the protected tables or to the resolver itself.
    for (const sql of ["SELECT * FROM souqak.identities", "SELECT * FROM souqak.memberships",
      "SELECT * FROM team_private.state", "SELECT * FROM inventory.stock", "SELECT souqak.request_user()"])
      await assert.rejects(rows(asA, sql), { code: "42501" }, sql);
    // The same login outside db.ts, with no person named at all.
    assert.deepEqual((await as("souqak_app", query => query(items))).rows, []);
  });

  // Every probe asks about person A in shop-a and answers only whether the gate let it through.
  const scope = [a.id, "shop-a", "shop-a-v1"];
  const some = sql => async run => (await run(...sql)).rows.length > 0;
  const outcome = sql => async run => (await run(...sql())).rows[0].outcome !== "denied";
  const gates = {
    "souqak.allowed": some(["SELECT id FROM souqak.products WHERE id LIKE 'shop-a-%'"]),
    "dashboard.reader": some(["SELECT id FROM dashboard.activity WHERE merchant_id='shop-a'"]),
    "inventory.authorized": some(["SELECT * FROM inventory.read_stock($1,$2,$3,'shop-a-cup')", scope]),
    "inventory.adjust_stock": outcome(() =>
      ["SELECT outcome FROM inventory.adjust_stock($1,$2,$3,'shop-a-cup','999','1'::jsonb)", scope]),
    "inventory.lock_basket_stock_permission": outcome(() =>
      ["SELECT souqak.reserve_basket_stock($1,'shop-a','shop-a-cup','shop-a-cup',999,1,$2) AS outcome", [a.id, randomUUID()]]),
    "appearance_private.access_draft": outcome(() =>
      ["SELECT outcome FROM appearance_private.access_draft($1,$2,$3,NULL,NULL)", scope]),
    "appearance_private.publish_draft": outcome(() =>
      ["SELECT outcome FROM appearance_private.publish_draft($1,$2,$3,999)", scope]),
  };
  async function opened(identity) {
    const names = [];
    for (const [name, probe] of Object.entries(gates)) if (await db.transaction(identity, probe)) names.push(name);
    return names;
  }

  await t.test("the seven rewritten gates open for the right person only", async () => {
    const all = Object.keys(gates);
    const stock = "inventory.lock_basket_stock_permission";
    assert.equal(all.length, 7);
    assert.deepEqual(await opened(asA), all);
    assert.deepEqual(await opened(asB), [], "wrong person");
    assert.deepEqual(await opened({ ...asB, businessId: "shop-a" }), [], "wrong person in the right business");
    assert.deepEqual(await opened(null), [], "no person");

    // Three gates take the business as an argument and never read the active one. That is how they
    // were before this change. They still refuse a business where the person has no right.
    assert.deepEqual(await opened({ ...asA, businessId: "shop-b" }),
      [stock, "appearance_private.access_draft", "appearance_private.publish_draft"], "wrong active business");
    for (const [sql, values] of [
      ["SELECT outcome FROM inventory.adjust_stock($1,'shop-b',$2,'shop-b-cup','999','1'::jsonb)", [a.id, "shop-b-v1"]],
      ["SELECT outcome FROM appearance_private.access_draft($1,'shop-b',$2,NULL,NULL)", [a.id, "shop-b-v1"]],
      ["SELECT outcome FROM appearance_private.publish_draft($1,'shop-b',$2,999)", [a.id, "shop-b-v1"]],
      ["SELECT souqak.reserve_basket_stock($1,'shop-b','shop-b-cup','shop-b-cup',999,1,$2) AS outcome", [a.id, randomUUID()]],
    ]) for (const businessId of ["shop-a", "shop-b"])
      assert.deepEqual(await rows({ personId: a.id, businessId }, sql, values), [{ outcome: "denied" }], sql);

    await admin("UPDATE souqak.memberships SET active=false WHERE user_id=$1", [a.id]);
    // Holding stock is a shopper's right. It has its own entitlement and no membership.
    assert.deepEqual(await opened(asA), [stock], "inactive membership");
    await admin("DELETE FROM inventory.basket_stock_entitlements WHERE account_id=$1", [a.id]);
    assert.deepEqual(await opened(asA), [], "shopper right removed too");
    await admin("UPDATE souqak.memberships SET active=true WHERE user_id=$1", [a.id]);
    await admin("INSERT INTO inventory.basket_stock_entitlements VALUES ($1,'shop-a','shopper.stock.reserve')", [a.id]);
    assert.deepEqual(await opened(asA), all);
  });

  await t.test("a login outside sq_app cannot become a person through the setting", async () => {
    // maker_login created sq_app, so it is a member of it, but without its rights.
    assert.deepEqual((await admin("SELECT pg_has_role('maker_login','sq_app','MEMBER') AS member")).rows, [{ member: true }]);
    for (const [login, own] of [["legacy_login", "legacy"], ["unmapped_login", null], ["maker_login", null]]) {
      await as(login, async query => {
        await query("SELECT set_config('souqak.person_id',$1,false), set_config('souqak.merchant_id','shop-a',false)", [a.id]);
        assert.deepEqual((await query("SELECT souqak.shopper_id() AS id")).rows, [{ id: own }]);
        for (const sql of [items, products]) assert.deepEqual((await query(sql)).rows, [], login);
        await query("RESET ALL");
      });
    }
  });

  await t.test("db.ts refuses the owner's, a superuser's and other logins", async () => {
    for (const login of ["postgres", ...refusedLogins]) {
      let ran = false;
      await assert.rejects(createDatabase(poolFor(login)).transaction(asA, async () => { ran = true; }),
        /not allowed/, login);
      assert.equal(ran, false, login);
    }
  });

  await t.test("a failure rolls back and leaves no person on the connection", async () => {
    const change = "UPDATE souqak.shopper_items SET quantity=50";
    const settings = `SELECT coalesce(current_setting('souqak.person_id',true),'') AS person,
      coalesce(current_setting('souqak.merchant_id',true),'') AS business`;
    const clean = async label => {
      // First without db.ts, which would overwrite the settings and hide a leak.
      assert.deepEqual((await as("souqak_app", query => query(settings))).rows, [{ person: "", business: "" }], label);
      assert.deepEqual((await as("souqak_app", query => query(items))).rows, [], label);
      assert.deepEqual(await rows(null, items), [], label);
      assert.deepEqual(await rows(asB, items), [{ account_id: b.id, slug: "shop-b-cup", quantity: 2 }], label);
      assert.deepEqual(await rows(asA, items), [{ account_id: a.id, slug: "shop-a-cup", quantity: 1 }], label);
    };
    await clean("after success");
    await assert.rejects(db.transaction(asA, async query => { await query(change); throw Error("boom"); }), /boom/);
    await clean("after an error in the work");
    await assert.rejects(db.transaction(asA, async query => { await query(change); await query("SELECT 1/0"); }), { code: "22012" });
    await clean("after a database error");
    await assert.rejects(db.transaction(asA, async query => {
      await query(change);
      await query("SELECT 1/0").catch(() => {});
    }), /Transaction failed/);
    await clean("after a swallowed database error");
    await assert.rejects(db.transaction(asA, async query => {
      await query(change);
      void query("SELECT 1/0");
    }), /Transaction failed/);
    await clean("after a database error nobody waited for");
    await assert.rejects(db.transaction(asA, async query => {
      await query(change);
      // The driver cannot write a BigInt as JSON, so PostgreSQL never hears of this statement.
      void query("SELECT $1::jsonb", [{ amount: 5n }]);
    }), /Transaction failed/);
    await clean("after a statement that was never sent");
    await assert.rejects(db.transaction(asA, query => query("/* x */ COMMIT")), /Transaction control/);
    await clean("after a hidden COMMIT");
    await assert.rejects(rows(asA, `SELECT 1; SELECT set_config('souqak.person_id','${b.id}',false)`), { code: "42601" });
    await clean("after a refused second statement");
    await db.query(asA, "SELECT set_config('souqak.person_id',$1,false), set_config('souqak.merchant_id','shop-a',false)", [a.id]);
    await clean("after a setting meant for the whole session");
    assert.ok(released.every(destroy => destroy === false), "every connection was reused");
  });
});
