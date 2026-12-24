import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuth } from "../lib/server/auth.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { createShopperBasketSelection } from "../lib/server/shopper-basket-selection.ts";

test("WEB-049 signed-in seller grouping fixture", async t => {
  const db = new PGlite();
  t.after(() => db.close());

  let proof;
  const auth = createAuth(Date.now, (_, __, code) => { proof = code; });
  function register() {
    const email = `${randomUUID()}@example.invalid`;
    const password = randomUUID();
    assert.ok(auth.register(email, password).ok);
    assert.ok(auth.confirm(proof).ok);
    return () => {
      const result = auth.signIn(email, password);
      assert.ok(result.ok);
      return result.session;
    };
  }

  const signIn = register();
  const first = signIn();
  const secondSession = signIn();
  const other = register()();
  assert.notEqual(first, secondSession);
  const account = auth.resolve(first).accountId;
  const otherAccount = auth.resolve(other).accountId;
  assert.equal(auth.resolve(secondSession).accountId, account);
  assert.notEqual(account, otherAccount);

  await db.exec(`
    CREATE ROLE sq_app; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_accounts NOLOGIN;
    CREATE ROLE sq_worker; CREATE ROLE sq_payments;
    CREATE ROLE shopper_a IN ROLE sq_shopper;
    CREATE ROLE shopper_b IN ROLE sq_shopper;`);
  const migrations = new URL("../db/migrations/", import.meta.url);
  for (const file of (await readdir(migrations)).filter(file => file.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(file, migrations), "utf8"));
  }
  await db.query("INSERT INTO souqak.identities VALUES ($1,'shopper_a'),($2,'shopper_b')", [account, otherAccount]);
  await db.exec("INSERT INTO souqak.stores VALUES ('cedar',true),('dune',true)");
  const addListing = (id, merchant, slug) => db.query(`
    INSERT INTO souqak.products
    VALUES ($1,$2,$3,true,'a','b','c','d','cat','brand',101,110,4,'store',7)`, [id, merchant, slug]);
  await addListing("cedar-shirt-blue", "cedar", "shirt-blue");
  await addListing("cedar-shirt-red", "cedar", "shirt-red");
  await addListing("cedar-hat", "cedar", "hat");
  await addListing("dune-socks", "dune", "socks");

  const roles = new Map([[account, "shopper_a"], [otherAccount, "shopper_b"]]);
  const permitted = new Set(roles.keys());
  const permits = (id, permission) => permitted.has(id) && permission === "shopper.basket.own";
  const basket = createShopperBasket(auth,
    permits,
    async (id, work) => {
      await db.exec(`SET SESSION AUTHORIZATION ${roles.get(id)}`);
      try {
        return await db.transaction(tx => work(async (sql, params) => (await tx.query(sql, params)).rows));
      } finally {
        await db.exec("SET SESSION AUTHORIZATION postgres");
      }
    });
  let misroute = false;
  let poolLookups = 0;
  const open = createShopperBasketSelection(auth, permits, id => {
    poolLookups++;
    const role = roles.get(misroute ? otherAccount : id);
    if (!role) return undefined;
    return {
      async connect() {
        await db.exec(`SET SESSION AUTHORIZATION ${role}`);
        return {
          async query(sql, params = []) {
            if (sql === "BEGIN READ ONLY") {
              await db.exec(sql);
              const { rows } = await db.query("SHOW transaction_read_only");
              assert.equal(rows[0].transaction_read_only, "on");
              return { rows: [] };
            }
            if (sql === "COMMIT" || sql === "ROLLBACK") {
              await db.exec(sql);
              await db.exec("SET SESSION AUTHORIZATION postgres");
              return { rows: [] };
            }
            return db.query(sql, params);
          },
          release(destroy) {
            assert.equal(destroy, false);
          },
        };
      },
    };
  });

  const read = session => basket.read(session, { includeSelection: true });
  const quantity = (slug, count, selection) => ({ type: "quantity", slug, quantity: count, selection });
  const blue = { slug: "shirt-blue", quantity: 2, saved: false, priceHalalas: 101,
    selection: { productId: "cedar-shirt-blue", merchantId: "cedar" } };
  const red = { slug: "shirt-red", quantity: 3, saved: false, priceHalalas: 101,
    selection: { productId: "cedar-shirt-red", merchantId: "cedar" } };
  const socks = { slug: "socks", quantity: 1, saved: false, priceHalalas: 101,
    selection: { productId: "dune-socks", merchantId: "dune" } };
  const hat = { slug: "hat", quantity: null, saved: true, priceHalalas: 101,
    selection: { productId: "cedar-hat", merchantId: "cedar" } };

  let revision = "0";
  for (const { slug, quantity: count, selection } of [blue, red, socks]) {
    revision = await basket.write(first, revision, quantity(slug, count, selection));
  }
  assert.equal(await basket.write(first, revision, { type: "save", slug: hat.slug, saved: true,
    selection: hat.selection }), "4");
  assert.equal(await basket.write(other, "0", quantity(blue.slug, 7, blue.selection)), "1");
  const initial = { revision: "4", items: [hat, blue, red, socks] };
  const otherBasket = { revision: "1", items: [{ ...blue, quantity: 7 }] };
  const snapshot = await read(first);
  assert.deepEqual(snapshot, initial);
  assert.deepEqual(await read(other), otherBasket);

  const gate = "SOUQAK_LOCAL_BASKET_SELECTION";
  const originalGate = process.env[gate];
  t.after(() => {
    if (originalGate === undefined) delete process.env[gate];
    else process.env[gate] = originalGate;
  });
  delete process.env[gate];
  assert.throws(() => open(first), /Disabled/);
  assert.equal(poolLookups, 0);
  process.env[gate] = "1";
  const originalRender = process.env.RENDER;
  process.env.RENDER = "1";
  try {
    assert.throws(() => open(first), /Disabled/);
    assert.equal(poolLookups, 0);
  } finally {
    if (originalRender === undefined) delete process.env.RENDER;
    else process.env.RENDER = originalRender;
  }

  const view = open(first);
  const secondView = open(secondSession);
  const otherView = open(other);
  const selectedSlugs = ({ sellers }) => sellers.flatMap(
    ({ lines }) => lines.filter(line => line.selected).map(line => line.slug),
  );
  const assertSelected = (current, ...slugs) => assert.deepEqual(selectedSlugs(current), slugs);

  await t.test("seller and line toggles leave both persisted baskets intact", async () => {
    assert.deepEqual(await view.read(), {
      revision: "4",
      sellers: [
        { merchantId: "cedar", selection: "none", lines: [
          { ...blue, selected: false }, { ...red, selected: false },
        ] },
        { merchantId: "dune", selection: "none", lines: [{ ...socks, selected: false }] },
      ],
    });
    assert.deepEqual(await otherView.read(), {
      revision: "1",
      sellers: [{ merchantId: "cedar", selection: "none", lines: [
        { ...blue, quantity: 7, selected: false },
      ] }],
    });
    const partial = await view.toggle("4", { line: red });
    assert.equal(partial.sellers[0].selection, "some");
    assertSelected(await view.toggle("4", { line: socks }), red.slug, socks.slug);
    const all = await view.toggle("4", { seller: "cedar" });
    assert.equal(all.sellers[0].selection, "all");
    assertSelected(all, blue.slug, red.slug, socks.slug);
    assertSelected(await view.toggle("4", { seller: "cedar" }), socks.slug);
    assertSelected(await view.toggle("4", { line: blue }), blue.slug, socks.slug);
    await assert.rejects(view.toggle("4", { line: hat }), /Unavailable/);
    await assert.rejects(view.toggle("4", { seller: "absent" }), /Unavailable/);
    assertSelected(await secondView.read());
    assertSelected(await otherView.read());
    assert.deepEqual(await read(first), initial);
    assert.deepEqual(await read(other), otherBasket);
  });

  await t.test("every action requires current permission and a matching database identity", async () => {
    assert.throws(() => open(""), /Denied/);
    const before = poolLookups;
    permitted.delete(account);
    try {
      await assert.rejects(view.toggle("4", { seller: "cedar" }), /Denied/);
      await assert.rejects(secondView.read(), /Denied/);
      assert.equal(poolLookups, before);
      assertSelected(await otherView.read());
    } finally {
      permitted.add(account);
    }
    misroute = true;
    try {
      await assert.rejects(view.read(), /Denied/);
    } finally {
      misroute = false;
    }
    assertSelected(await view.read());
    assert.deepEqual(await read(first), initial);
    delete process.env[gate];
    await assert.rejects(view.read(), /Disabled/);
    process.env[gate] = "1";
  });

  await t.test("refresh retains the same listing across revisions and clears a replacement", async () => {
    const skippedView = open(first);
    for (const active of [view, skippedView]) {
      await active.toggle("4", { line: blue });
      await active.toggle("4", { line: socks });
    }
    assert.equal(await basket.write(secondSession, snapshot.revision, quantity(blue.slug, 4, blue.selection)), "5");
    await assert.rejects(view.toggle("4", { seller: "cedar" }), /Basket changed/);
    const advanced = await view.read();
    assert.equal(advanced.revision, "5");
    const updatedBlue = { ...blue, quantity: 4 };
    assert.deepEqual(advanced.sellers[0].lines[0], { ...updatedBlue, selected: true });
    assertSelected(advanced, blue.slug, socks.slug);

    await db.query("UPDATE souqak.products SET slug = 'shirt-blue-retired' WHERE id = $1", [blue.selection.productId]);
    await addListing("cedar-shirt-blue-replacement", "cedar", blue.slug);
    const replacement = await basket.select(first, blue.slug);
    assert.deepEqual(replacement, { productId: "cedar-shirt-blue-replacement", merchantId: "cedar" });
    await assert.rejects(view.toggle("5", { line: blue }), /Unavailable/);
    const refreshed = await view.read();
    assert.equal(refreshed.revision, "5");
    assert.deepEqual(refreshed.sellers[0].lines, [{ ...red, selected: false }]);
    assertSelected(refreshed, socks.slug);
    assert.deepEqual(await read(first), { revision: "5", items: [
      hat, { ...updatedBlue, priceHalalas: null }, red, socks,
    ] });

    const cleared = await basket.write(secondSession, refreshed.revision, quantity(blue.slug, null, blue.selection));
    assert.equal(cleared, "6");
    assert.equal(await basket.write(secondSession, cleared, quantity(blue.slug, 4, replacement)), "7");
    const reselected = await skippedView.read();
    assert.equal(reselected.revision, "7");
    assert.deepEqual(reselected.sellers[0].lines[0], {
      ...updatedBlue, selection: replacement, selected: false,
    });
    assertSelected(reselected, socks.slug);
    await assert.rejects(skippedView.toggle("7", { line: blue }), /Unavailable/);
    assert.deepEqual(await otherView.read(), { revision: "1", sellers: [] });
    assert.deepEqual(await read(other), { revision: "1", items: [{ ...blue, quantity: 7, priceHalalas: null }] });

    assert.ok(auth.signOut(first).ok);
    await assert.rejects(view.read(), /Denied/);
    assertSelected(await secondView.read());
  });
});
