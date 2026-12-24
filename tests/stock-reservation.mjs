import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuth } from "../lib/server/auth.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";

test("stock reservation through restricted database principals", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec("CREATE ROLE sq_app; CREATE ROLE sq_guest; CREATE ROLE sq_member; CREATE ROLE sq_publish; CREATE ROLE sq_shopper; CREATE ROLE sq_accounts NOLOGIN;"
    + "CREATE ROLE sq_worker; CREATE ROLE sq_payments;"
    + "CREATE ROLE shopper_a IN ROLE sq_shopper; CREATE ROLE shopper_b IN ROLE sq_shopper;"
    + "CREATE ROLE seller IN ROLE sq_member; CREATE ROLE unmapped IN ROLE sq_shopper");
  const migrations = new URL("../db/migrations/", import.meta.url);
  const reservationMigration = "2026-12-15-stock-reservation.sql";
  const migrationFiles = (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort();
  const reservationIndex = migrationFiles.indexOf(reservationMigration);
  assert.notEqual(reservationIndex, -1, "The stock reservation upgrade migration is required");
  for (const file of migrationFiles.slice(0, reservationIndex)) {
    await db.exec(await readFile(new URL(file, migrations), "utf8"));
  }

  let proof;
  const auth = createAuth(Date.now, (_recipient, _purpose, code) => { proof = code; });
  function signIn(label) {
    const contact = label + "@example.invalid";
    const phrase = "synthetic-" + label + "-fixture";
    assert.ok(auth.register(contact, phrase).ok && auth.confirm(proof).ok);
    const { session } = auth.signIn(contact, phrase);
    return { session, id: auth.resolve(session).accountId };
  }
  const a = signIn("stock-a");
  const b = signIn("stock-b");
  await db.query("INSERT INTO souqak.identities VALUES ($1,'shopper_a'),($2,'shopper_b'),('seller','seller')",
    [a.id, b.id]);
  await db.exec("INSERT INTO souqak.stores VALUES ('store-a',true),('store-b',true)");
  const add = (id, merchant, slug) => db.query(
    "INSERT INTO souqak.products VALUES ($1,$2,$3,true,'a','b','c','d','cat','brand',120,120,4,'store',7)",
    [id, merchant, slug]);
  for (const slug of ["listing", "unknown", "zero", "saved"]) await add(slug, "store-a", slug);
  await db.exec("INSERT INTO inventory.stock VALUES ('listing','store-a',3,1),('zero','store-a',0,1),"
    + "('saved','store-a',3,1); INSERT INTO souqak.memberships VALUES ('seller','store-a',true,'{}');"
    + "INSERT INTO team_private.state (merchant_id,payload) VALUES ('store-a',"
    + "'{\"members\":[[\"seller\",{\"membershipVersion\":\"v1\"}]],\"pending\":[],\"events\":[]}');"
    + "INSERT INTO inventory.entitlements VALUES ('seller','store-a','v1','inventory.adjust'),"
    + "('seller','store-a','v1','inventory.read')");

  // Upgrade the seeded legacy stock before applying migrations that depend on reservations.
  for (const file of migrationFiles.slice(reservationIndex)) {
    await db.exec(await readFile(new URL(file, migrations), "utf8"));
  }

  async function as(role, run) {
    await db.exec("SET SESSION AUTHORIZATION " + role);
    try {
      return await run();
    } finally {
      await db.exec("SET SESSION AUTHORIZATION postgres");
    }
  }
  let overrideRole;
  let afterQuery;
  let afterCommit;
  const transaction = async (id, work) => {
    const result = await as(overrideRole ?? (id === a.id ? "shopper_a" : "shopper_b"), () =>
      db.transaction(tx => work(async (sql, params) => {
        const { rows } = await tx.query(sql, params);
        afterQuery?.();
        return rows;
      })));
    afterCommit?.();
    return result;
  };
  const basket = createShopperBasket(auth, (_, permission) => permission === "shopper.basket.own", transaction);
  const quantity = (slug, count) => ({ type: "quantity", slug, quantity: count });
  let revision = "0";
  for (const slug of ["listing", "unknown", "zero"]) revision = await basket.write(a.session, revision, quantity(slug, 2));
  revision = await basket.write(a.session, revision, { type: "save", slug: "saved", saved: true });
  let bRevision = await basket.write(b.session, "0", quantity("listing", 2));
  const key = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const request = { merchantId: "store-a", productId: "listing", slug: "listing", revision, quantity: 2,
    requestKey: key(1) };
  const reserveSql = "SELECT souqak.reserve_basket_stock($1,$2,$3,$4,$5,$6,$7) AS outcome";
  const releaseSql = "SELECT souqak.release_basket_stock($1,$2,$3) AS outcome";
  const reserveArgs = (actor, line) => [
    actor.id, line.merchantId, line.productId, line.slug, line.revision, line.quantity, line.requestKey,
  ];
  const reserve = (role, actor, changes = {}) =>
    as(role, async () => (await db.query(reserveSql, reserveArgs(actor, { ...request, ...changes }))).rows);
  const release = (role, actor, merchant = "store-a", requestKey = request.requestKey) =>
    as(role, async () => (await db.query(releaseSql, [actor.id, merchant, requestKey])).rows);
  const grant = (actor, action, merchant = "store-a") =>
    db.query("INSERT INTO inventory.basket_stock_entitlements VALUES ($1,$2,$3)", [actor.id, merchant, action]);
  const revoke = (actor, action) =>
    db.query("DELETE FROM inventory.basket_stock_entitlements WHERE account_id=$1 AND capability=$2", [actor.id, action]);
  const outcome = value => [{ outcome: value }];
  const availability = () => as("shopper_b", async () => (await db.query(
    "SELECT * FROM souqak.shopper_basket_availability() WHERE slug='listing'")).rows);
  const stock = async (product = "listing") => (await db.query(
    "SELECT on_hand::text, held::text, revision::text FROM inventory.stock WHERE product_id=$1", [product])).rows;
  const sellerAdjust = (expected, count, product = "listing") => as("seller", () => db.transaction(async tx => {
    await tx.exec("SET LOCAL souqak.merchant_id = 'store-a'");
    return (await tx.query("SELECT * FROM inventory.adjust_stock('seller','store-a','v1',$1,$2,$3::jsonb)",
      [product, expected, JSON.stringify(count)])).rows;
  }));

  await t.test("basket and inventory permissions alone confer neither action", async () => {
    assert.deepEqual(await reserve("shopper_a", a), outcome("denied"));
    assert.deepEqual(await release("shopper_a", a), outcome("denied"));
    await grant(a, "shopper.stock.reserve");
    assert.deepEqual(await release("shopper_a", a), outcome("denied"));
    for (const role of ["shopper_b", "unmapped", "postgres"]) {
      assert.deepEqual(await reserve(role, a), outcome("denied"));
    }
    assert.deepEqual(await reserve("shopper_a", a, { merchantId: "store-b" }), outcome("denied"));
    await grant(a, "shopper.stock.reserve", "store-b");
    assert.deepEqual(await reserve("shopper_a", a, { merchantId: "store-b" }), outcome("stale"));
    await as("seller", () => assert.rejects(db.query(reserveSql, reserveArgs(a, request)), { code: "42501" }));
    await as("shopper_a", async () => {
      for (const table of ["stock", "basket_stock_entitlements", "basket_stock_holds"]) {
        await assert.rejects(db.query("SELECT * FROM inventory." + table), { code: "42501" });
      }
    });
  });

  await t.test("fresh exact persisted lines alone can hold available stock", async () => {
    const attempt = changes => reserve("shopper_a", a, changes);
    assert.deepEqual(await attempt({ revision: "0" }), outcome("stale"));
    assert.deepEqual(await attempt({ quantity: 1 }), outcome("stale"));
    assert.deepEqual(await attempt({ slug: "other" }), outcome("stale"));
    for (const [slug, expected] of [["saved", "stale"], ["unknown", "unavailable"], ["zero", "unavailable"]]) {
      assert.deepEqual(await attempt({ slug, productId: slug }), outcome(expected));
    }
    await db.exec("UPDATE souqak.stores SET active=false WHERE id='store-a'");
    assert.deepEqual(await attempt({}), outcome("unavailable"));
    await db.exec("UPDATE souqak.stores SET active=true WHERE id='store-a'");
    await db.exec("UPDATE souqak.products SET published=false WHERE id='listing'");
    assert.deepEqual(await attempt({}), outcome("unavailable"));
    await db.exec("UPDATE souqak.products SET published=true WHERE id='listing'");
    assert.deepEqual(await availability(), [{ slug: "listing", availability: "sufficient" }]);
  });

  await t.test("stock is held once on a lost response and free stock limits sellers and other shoppers", async () => {
    const { createStockReservation } = await import("../lib/server/stock-reservation.ts");
    let allowed = true;
    const service = createStockReservation(auth, (_, permission) =>
      allowed && permission === "shopper.stock.reserve", transaction);
    await assert.rejects(service.reserve("", request), /^Error: Denied$/);
    overrideRole = "shopper_b";
    try {
      assert.equal(await service.reserve(a.session, request), "denied");
    } finally {
      overrideRole = undefined;
    }
    afterQuery = () => { allowed = false; };
    try {
      await assert.rejects(service.reserve(a.session, request), /^Error: Denied$/);
    } finally {
      afterQuery = undefined;
      allowed = true;
    }
    assert.deepEqual(await stock(), [{ on_hand: "3", held: "0", revision: "1" }]);
    afterCommit = () => { throw Error("synthetic lost response"); };
    try {
      await assert.rejects(service.reserve(a.session, request), /^Error: Stock reservation unavailable$/);
    } finally {
      afterCommit = undefined;
    }
    assert.equal(await service.reserve(a.session, request), "reserved");
    assert.deepEqual(await stock(), [{ on_hand: "3", held: "2", revision: "2" }]);
    assert.equal(await service.reserve(a.session, { ...request, quantity: 3 }), "conflict");
    assert.equal(await service.reserve(a.session, { ...request, merchantId: "store-b" }), "conflict");
    assert.equal(await service.reserve(a.session, { ...request, requestKey: key(2) }), "conflict");
    await grant(b, "shopper.stock.reserve");
    assert.deepEqual(await reserve("shopper_b", b, { revision: bRevision }), outcome("unavailable"));
    assert.deepEqual(await availability(), [{ slug: "listing", availability: "insufficient" }]);
    assert.deepEqual(await sellerAdjust("1", 4), [{ outcome: "stale", revision: null }]);
    await assert.rejects(sellerAdjust("2", 1), { code: "23514" });
    assert.deepEqual(await sellerAdjust("2", 2), [{ outcome: "ok", revision: "3" }]);
    assert.deepEqual(await availability(), [{ slug: "listing", availability: "out-of-stock" }]);
  });

  await t.test("release survives quantity changes, removal, delisting and replacement", async () => {
    await grant(a, "shopper.stock.release");
    await grant(a, "shopper.stock.release", "store-b");
    await grant(b, "shopper.stock.release");
    assert.deepEqual(await release("shopper_b", b), outcome("unavailable"));
    assert.deepEqual(await release("shopper_b", a), outcome("denied"));
    assert.deepEqual(await release("shopper_a", a, "store-b"), outcome("unavailable"));
    await revoke(a, "shopper.stock.reserve");
    assert.deepEqual(await reserve("shopper_a", a), outcome("denied"));
    revision = await basket.write(a.session, revision, quantity("listing", 3));
    await grant(a, "shopper.stock.reserve");
    assert.deepEqual(await reserve("shopper_a", a, { requestKey: key(2) }), outcome("stale"));
    assert.deepEqual(await reserve("shopper_a", a, { quantity: 3, revision, requestKey: key(2) }),
      outcome("conflict"));
    revision = await basket.write(a.session, revision, quantity("listing", null));
    assert.deepEqual(await reserve("shopper_a", a, { revision, requestKey: key(2) }), outcome("stale"));
    await db.exec("UPDATE souqak.products SET published=false, slug='old-listing' WHERE id='listing'");
    await add("replacement", "store-b", "listing");
    await db.exec("INSERT INTO inventory.stock VALUES ('replacement','store-b',9,1)");
    await revoke(a, "shopper.stock.release");
    assert.deepEqual(await release("shopper_a", a), outcome("denied"));
    await grant(a, "shopper.stock.release");
    const { createStockReservation } = await import("../lib/server/stock-reservation.ts");
    const service = createStockReservation(auth, (_, permission) => permission === "shopper.stock.release", transaction);
    afterQuery = () => { throw Error("synthetic release rollback"); };
    try {
      await assert.rejects(service.release(a.session, request), /^Error: Stock reservation unavailable$/);
    } finally {
      afterQuery = undefined;
    }
    assert.deepEqual(await stock(), [{ on_hand: "2", held: "2", revision: "3" }]);
    afterCommit = () => { throw Error("synthetic lost release response"); };
    try {
      await assert.rejects(service.release(a.session, request), /^Error: Stock reservation unavailable$/);
    } finally {
      afterCommit = undefined;
    }
    assert.equal(await service.release(a.session, request), "released");
    assert.deepEqual(await release("shopper_a", a), outcome("released"));
    assert.deepEqual(await reserve("shopper_a", a), outcome("released"));
    assert.deepEqual(await stock(), [{ on_hand: "2", held: "0", revision: "4" }]);
    assert.deepEqual(await stock("replacement"), [{ on_hand: "9", held: "0", revision: "1" }]);
    assert.deepEqual(await reserve("shopper_b", b, { revision: bRevision, requestKey: key(2) }), outcome("unavailable"));
  });

  await t.test("queued submissions share one stock balance and hard deletion retires the original hold", async () => {
    await add("contest", "store-a", "contest");
    await db.exec("INSERT INTO inventory.stock (product_id,merchant_id,on_hand,revision) VALUES ('contest','store-a',2,1)");
    revision = await basket.write(a.session, revision, quantity("contest", 2));
    bRevision = await basket.write(b.session, bRevision, quantity("contest", 2));
    const contest = { ...request, productId: "contest", slug: "contest", requestKey: key(3) };
    // PGlite queues these transactions on one connection. Native lock
    // contention and rechecks on separate sessions require separate evidence.
    const submit = (role, actor, line) => db.transaction(async tx => {
      await tx.exec("SET LOCAL SESSION AUTHORIZATION " + role);
      return (await tx.query(reserveSql, reserveArgs(actor, line))).rows;
    });
    assert.deepEqual(await Promise.all([
      submit("shopper_a", a, { ...contest, revision }),
      submit("shopper_a", a, { ...contest, revision, requestKey: key(4) }),
      submit("shopper_b", b, { ...contest, revision: bRevision }),
    ]), [outcome("reserved"), outcome("conflict"), outcome("unavailable")]);
    assert.deepEqual(await stock("contest"), [{ on_hand: "2", held: "2", revision: "2" }]);

    await db.exec("DELETE FROM souqak.products WHERE id='contest'");
    await add("new-contest", "store-b", "contest");
    await db.exec("INSERT INTO inventory.stock (product_id,merchant_id,on_hand,revision) VALUES ('new-contest','store-b',7,1)");
    for (let retry = 0; retry < 2; retry++) {
      await as("shopper_a", async () => assert.deepEqual(
        (await db.query(releaseSql, [a.id, "store-a", contest.requestKey])).rows, outcome("released")));
    }
    assert.deepEqual(await stock("contest"), []);
    assert.deepEqual(await stock("new-contest"), [{ on_hand: "7", held: "0", revision: "1" }]);
  });

  const max = 9223372036854775807n;
  const near = distance => String(max - BigInt(distance));
  async function boundary(slug, start, firstKey) {
    await add(slug, "store-a", slug);
    await db.query("INSERT INTO inventory.stock (product_id,merchant_id,on_hand,revision) VALUES ($1,'store-a',8,$2)",
      [slug, near(start)]);
    revision = await basket.write(a.session, revision, quantity(slug, 1));
    bRevision = await basket.write(b.session, bRevision, quantity(slug, 3));
    const line = { ...request, slug, productId: slug };
    return [
      { ...line, requestKey: key(firstKey), revision, quantity: 1 },
      { ...line, requestKey: key(firstKey + 1), revision: bRevision, quantity: 3 },
    ];
  }

  await t.test("a reserve that would strand its release leaves stock and the UUID untouched", async () => {
    const [line] = await boundary("overflow", 1, 10);
    const { createStockReservation } = await import("../lib/server/stock-reservation.ts");
    const service = createStockReservation(auth, (_, permission) => permission === "shopper.stock.reserve", transaction);
    const opened = await service.reserve(a.session, line);
    const closed = await release("shopper_a", a, "store-a", line.requestKey)
      .catch(error => ({ sqlState: error.code }));
    assert.deepEqual({ opened, closed }, { opened: "unavailable", closed: outcome("unavailable") });
    assert.deepEqual(await reserve("shopper_a", a, line), outcome("unavailable"));
    assert.deepEqual(await stock("overflow"), [{ on_hand: "8", held: "0", revision: near(1) }]);
    assert.deepEqual((await db.query(
      "SELECT count(*)::int AS count FROM inventory.basket_stock_holds WHERE account_id=$1 AND request_key=$2",
      [a.id, line.requestKey])).rows, [{ count: 0 }]);
  });

  await t.test("the last safe reserve preserves an increment per hold despite unequal quantities", async () => {
    const [first, second] = await boundary("reserve-limit", 4, 20);
    const { createStockReservation } = await import("../lib/server/stock-reservation.ts");
    const service = createStockReservation(auth, (_, permission) =>
      ["shopper.stock.reserve", "shopper.stock.release"].includes(permission), transaction);
    assert.equal(await service.reserve(a.session, first), "reserved");
    assert.deepEqual(await reserve("shopper_b", b, second), outcome("reserved"));
    assert.deepEqual(await stock("reserve-limit"), [{ on_hand: "8", held: "4", revision: near(2) }]);
    await assert.rejects(sellerAdjust(near(2), 9, "reserve-limit"), { code: "23514" });
    assert.equal(await service.reserve(b.session, second), "reserved");
    assert.equal(await service.release(b.session, second), "released");
    assert.deepEqual(await stock("reserve-limit"), [{ on_hand: "8", held: "1", revision: near(1) }]);
    const retry = { ...second, requestKey: key(22) };
    assert.equal(await service.reserve(b.session, retry), "unavailable");
    assert.equal(await service.reserve(b.session, retry), "unavailable");
    assert.equal(await service.release(a.session, first), "released");
    assert.equal(await service.release(b.session, second), "released");
    assert.deepEqual(await release("shopper_a", a, "store-a", first.requestKey), outcome("released"));
    assert.deepEqual(await stock("reserve-limit"), [{ on_hand: "8", held: "0", revision: near(0) }]);
  });

  await t.test("seller adjustments use only spare capacity and queued calls preserve both releases", async () => {
    const [first, second] = await boundary("adjust-limit", 6, 30);
    const { createInventory } = await import("../lib/server/inventory.ts");
    const inventory = createInventory({
      resolveSelection: () => ({ accountId: "seller", merchantId: "store-a", membershipVersion: "v1" }),
    }, async () => {
      await db.exec("SET SESSION AUTHORIZATION seller");
      return { query: (sql, params) => db.query(sql, params),
        release: () => db.exec("SET SESSION AUTHORIZATION postgres") };
    }, async () => ({
      memberships: [{ userId: "seller", merchantId: "store-a", active: true, membershipVersion: "v1" }],
    }));
    const adjust = (expected, count) => inventory.adjust("fixture-seller", "fixture-selection", "adjust-limit",
      expected, count);

    assert.deepEqual(await reserve("shopper_a", a, first), outcome("reserved"));
    assert.equal(await adjust(near(5), 9), near(4));
    assert.deepEqual(await reserve("shopper_b", b, second), outcome("reserved"));
    assert.equal(await adjust(near(3), 10), near(2));
    const blocked = await Promise.allSettled([
      db.transaction(async tx => {
        await tx.exec("SET LOCAL SESSION AUTHORIZATION seller; SET LOCAL souqak.merchant_id = 'store-a'");
        return tx.query("SELECT * FROM inventory.adjust_stock('seller','store-a','v1','adjust-limit',$1,'11'::jsonb)",
          [near(2)]);
      }),
      db.transaction(async tx => {
        await tx.exec("SET LOCAL SESSION AUTHORIZATION shopper_b");
        return (await tx.query(reserveSql, reserveArgs(b, second))).rows;
      }),
    ]);
    assert.equal(blocked[0].status, "rejected");
    assert.equal(blocked[0].reason.code, "23514");
    assert.deepEqual(blocked[1], { status: "fulfilled", value: outcome("reserved") });
    await assert.rejects(adjust(near(2), 12), /^Error: Inventory unavailable$/);
    assert.deepEqual(await stock("adjust-limit"), [{ on_hand: "10", held: "4", revision: near(2) }]);
    assert.deepEqual(await release("shopper_a", a, "store-a", first.requestKey), outcome("released"));
    await assert.rejects(sellerAdjust(near(1), 12, "adjust-limit"), { code: "23514" });
    assert.deepEqual(await release("shopper_b", b, "store-a", second.requestKey), outcome("released"));
    assert.deepEqual(await release("shopper_b", b, "store-a", second.requestKey), outcome("released"));
    assert.deepEqual(await stock("adjust-limit"), [{ on_hand: "10", held: "0", revision: near(0) }]);
  });

  await t.test("a seller adjustment and new reserve cannot spend the same revision capacity", async () => {
    const [first, contender] = await boundary("capacity-contest", 4, 40);
    assert.deepEqual(await reserve("shopper_a", a, first), outcome("reserved"));
    // PGlite serializes these transactions. The adjustment leaves one spare
    // increment, while a new hold needs one now and one for its eventual release.
    const [adjusted, reserved] = await Promise.all([
      db.transaction(async tx => {
        await tx.exec("SET LOCAL SESSION AUTHORIZATION seller; SET LOCAL souqak.merchant_id = 'store-a'");
        return (await tx.query("SELECT * FROM inventory.adjust_stock('seller','store-a','v1','capacity-contest',$1,'9'::jsonb)",
          [near(3)])).rows;
      }),
      db.transaction(async tx => {
        await tx.exec("SET LOCAL SESSION AUTHORIZATION shopper_b");
        return (await tx.query(reserveSql, reserveArgs(b, contender))).rows;
      }),
    ]);
    assert.deepEqual(adjusted, [{ outcome: "ok", revision: near(2) }]);
    assert.deepEqual(reserved, outcome("unavailable"));
    assert.deepEqual(await reserve("shopper_b", b, contender), outcome("unavailable"));
    assert.deepEqual(await release("shopper_b", b, "store-a", contender.requestKey), outcome("unavailable"));
    assert.deepEqual(await stock("capacity-contest"), [{ on_hand: "9", held: "1", revision: near(2) }]);
    assert.deepEqual(await sellerAdjust(near(2), 10, "capacity-contest"), [{ outcome: "ok", revision: near(1) }]);
    await assert.rejects(sellerAdjust(near(1), 11, "capacity-contest"), { code: "23514" });
    assert.deepEqual(await release("shopper_a", a, "store-a", first.requestKey), outcome("released"));
    assert.deepEqual(await stock("capacity-contest"), [{ on_hand: "10", held: "0", revision: near(0) }]);
  });
});
