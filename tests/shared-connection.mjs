// The server files that moved to the app's one database, on embedded PostgreSQL.
// Run with: node --test tests/shared-connection.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createActorResolver } from "../lib/server/actor.ts";
import { createDashboardService } from "../lib/server/dashboard-service.ts";
import { createDirectoryService } from "../lib/server/directories.ts";
import { isCommitUnknown } from "../lib/server/db.ts";
import { createDocumentMetadataRead } from "../lib/server/document-metadata-read.ts";
import { createDocumentService } from "../lib/server/document-service.ts";
import { createInventory } from "../lib/server/inventory.ts";
import { createOwnTeamReader } from "../lib/server/team-repository.ts";
import { createDatabaseShopperBasketReader } from "../lib/server/shopper-basket-reader.ts";
import { basketListings, changeBasket, clearBasket, readBasket } from "../lib/server/shopper-basket.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

test("basket of a signed-in person", async t => {
  const app = await embeddedApp(t);
  const { admin, auth, a, b, db } = app;
  // What lib/server/request.ts gives a route: the person and their transaction.
  const person = id => ({ accountId: id, transaction: work => db.transaction({ personId: id }, work) });
  const alice = person(a.id);
  const bob = person(b.id);
  const quantity = (slug, count, selection) => ({ type: "quantity", slug, quantity: count, ...selection && { selection } });
  const save = (slug, saved) => ({ type: "save", slug, saved });
  const value = async answer => {
    const result = await answer;
    assert.equal(result.ok, true, JSON.stringify(result));
    return result.value;
  };
  const cupA = { productId: "shop-a-cup", merchantId: "shop-a" };
  const cupB = { productId: "shop-b-cup", merchantId: "shop-b" };
  const empty = { revision: "0", currency: "SAR", items: [], count: 0, itemsMinor: 0, savingsMinor: 0 };
  const stored = async () => admin(`SELECT account_id, slug, quantity, saved FROM souqak.shopper_items
    ORDER BY account_id, slug`);
  const revisions = async () => Object.fromEntries(
    (await admin("SELECT account_id, revision::int FROM souqak.shopper_baskets")).map(r => [r.account_id, r.revision]));

  await t.test("a new basket is empty, and a first item carries what the screen shows", async () => {
    assert.deepEqual(await value(readBasket(alice)), empty);
    assert.deepEqual(await value(changeBasket(alice, "0", quantity("shop-a-cup", 2))), {
      revision: "1", currency: "SAR", count: 2, itemsMinor: 202, savingsMinor: 18,
      items: [{
        slug: "shop-a-cup", ...cupA, nameAr: "a", nameEn: "b", storeName: "store",
        image: "/design/shop-a-cup.webp", priceMinor: 101, originalPriceMinor: 110,
        quantity: 2, saved: false, availability: "sufficient",
      }],
    });
    const more = await value(changeBasket(alice, "1", quantity("shop-a-cup", 8)));
    assert.equal(more.items[0].availability, "insufficient");
    // Pieces held for somebody's unpaid order are not available, as in checkout.
    await admin("UPDATE inventory.stock SET held = on_hand WHERE product_id = 'shop-a-cup'");
    assert.equal((await value(readBasket(alice))).items[0].availability, "out-of-stock");
    await admin("UPDATE inventory.stock SET held = 0 WHERE product_id = 'shop-a-cup'");
    assert.equal((await value(changeBasket(alice, "2", save("shop-b-cup", true)))).items[1].availability, null);
  });

  await t.test("a person reaches only their own basket, on the server and in the database", async () => {
    assert.deepEqual(await value(readBasket(bob)), empty);
    await value(clearBasket(bob, "0"));
    assert.equal((await value(readBasket(alice))).count, 8, "clearing one basket leaves the other");
    const rows = await db.query({ personId: b.id }, "SELECT * FROM souqak.shopper_items");
    assert.deepEqual(rows.rows, []);
    const changed = await db.query({ personId: b.id },
      "UPDATE souqak.shopper_items SET quantity = 1 WHERE account_id = $1", [a.id]);
    assert.equal(changed.rowCount ?? 0, 0);
    await assert.rejects(db.query({ personId: b.id },
      "INSERT INTO souqak.shopper_baskets(account_id) VALUES ($1)", [a.id]), { code: "42501" });
    // A person the database does not know, and an ID that says another person than the transaction.
    assert.deepEqual(await readBasket(person("nobody-here")), { ok: false, code: "denied" });
    assert.deepEqual(await readBasket({ accountId: a.id, transaction: bob.transaction }), { ok: false, code: "denied" });
    assert.deepEqual(await readBasket(person("Not An Id")), { ok: false, code: "denied" });
  });

  await t.test("wrong input says which field, and changes nothing", async () => {
    const before = await stored();
    for (const [revision, change, errors] of [
      [undefined, quantity("shop-a-cup", 1), { revision: "required" }],
      ["-1", quantity("shop-a-cup", 1), { revision: "invalid" }],
      ["3", undefined, { change: "required" }],
      ["3", { type: "other" }, { change: "invalid" }],
      ["3", quantity("Cup", 1), { slug: "invalid" }],
      ["3", quantity("shop-a-cup", 0), { quantity: "invalid" }],
      ["3", quantity("shop-a-cup", 100), { quantity: "invalid" }],
      ["3", { type: "quantity", slug: "shop-a-cup" }, { quantity: "required" }],
      ["3", save("shop-a-cup", 1), { saved: "invalid" }],
      ["3", quantity("shop-a-cup", 1, { productId: "x" }), { selection: "invalid" }],
      ["3", { ...quantity("shop-a-cup", 1), accountId: b.id }, { change: "invalid" }],
      ["3", { type: "merge", id: randomUUID(), items: [] }, { items: "invalid" }],
      ["3", { type: "merge", id: randomUUID(), items: [{ slug: "shop-a-cup", quantity: 1, saved: false }] },
        { selection: "required" }],
    ]) assert.deepEqual(await changeBasket(alice, revision, change), { ok: false, code: "invalid", errors },
      JSON.stringify(change));
    assert.deepEqual(await clearBasket(alice, 3), { ok: false, code: "invalid", errors: { revision: "invalid" } });
    assert.deepEqual(await basketListings(alice, []), { ok: false, code: "invalid", errors: { slugs: "invalid" } });
    assert.deepEqual(await stored(), before);
  });

  await t.test("double click, edit conflict and a product that is not for sale leave nothing behind", async () => {
    const [items, versions] = [await stored(), await revisions()];
    const twice = await Promise.all([1, 2].map(() => changeBasket(alice, "3", quantity("shop-a-cup", 3))));
    assert.deepEqual(twice.map(r => r.ok ? r.value.revision : r), ["4", { ok: false, code: "stale", revision: "4" }]);
    await value(changeBasket(alice, "4", quantity("shop-a-cup", 8)));
    assert.deepEqual(await clearBasket(alice, "4"), { ok: false, code: "stale", revision: "5" });
    assert.deepEqual(await stored(), items);
    assert.equal((await revisions())[a.id], versions[a.id] + 2);
    for (const slug of ["shop-a-draft", "no-such-thing"])
      assert.deepEqual(await changeBasket(alice, "5", quantity(slug, 1)), { ok: false, code: "not_for_sale", field: slug });
    assert.deepEqual(await changeBasket(alice, "5", quantity("shop-a-cup", 1, cupB)),
      { ok: false, code: "not_for_sale", field: "shop-a-cup" });
    // A write from stale content on a basket that was never written.
    assert.equal((await changeBasket(person(b.id), "9", quantity("shop-a-cup", 1))).code, "stale");
    assert.deepEqual(await stored(), items);
    assert.equal((await revisions())[a.id], 5);
  });

  await t.test("merge after showing the listings, only once", async () => {
    const { listings } = await value(basketListings(bob, ["shop-b-cup", "shop-a-cup", "shop-a-draft", "gone"]));
    assert.deepEqual(listings.map(l => [l.slug, l.productId, l.merchantId, l.priceMinor]),
      [["shop-a-cup", "shop-a-cup", "shop-a", 101], ["shop-b-cup", "shop-b-cup", "shop-b", 101]]);
    const merge = { type: "merge", id: randomUUID(), items: [
      { slug: "shop-a-cup", quantity: 2, saved: false, selection: cupA },
      { slug: "shop-b-cup", quantity: null, saved: true, selection: cupB },
    ] };
    const merged = await value(changeBasket(bob, "1", merge));
    assert.deepEqual([merged.revision, merged.count], ["2", 2]);
    assert.deepEqual(await changeBasket(bob, "2", merge), { ok: false, code: "used" });
    assert.deepEqual(await changeBasket(alice, "5", merge), { ok: false, code: "used" });
    assert.equal((await revisions())[a.id], 5);
  });

  await t.test("a product taken off sale can only be removed, and clearing keeps what is saved", async () => {
    await value(changeBasket(alice, "5", save("shop-a-cup", true)));
    await admin("UPDATE souqak.products SET published = false WHERE id = 'shop-a-cup'");
    const gone = (await value(readBasket(alice))).items[0];
    assert.deepEqual([gone.nameEn, gone.image, gone.priceMinor, gone.quantity, gone.availability],
      [null, null, null, 8, "unavailable"]);
    assert.deepEqual(await changeBasket(alice, "6", quantity("shop-a-cup", 1)),
      { ok: false, code: "not_for_sale", field: "shop-a-cup" });
    const cleared = await value(clearBasket(alice, "6"));
    assert.deepEqual([cleared.revision, cleared.count, cleared.items.map(i => [i.slug, i.quantity, i.saved])],
      ["7", 0, [["shop-a-cup", null, true], ["shop-b-cup", null, true]]]);
    const removed = await value(changeBasket(alice, "7", save("shop-a-cup", false)));
    assert.deepEqual(removed.items.map(i => i.slug), ["shop-b-cup"]);
    await admin("UPDATE souqak.products SET published = true WHERE id = 'shop-a-cup'");
  });

  await t.test("an unanswered COMMIT is unconfirmed, never a failure", async () => {
    app.loseNextCommit = true;
    assert.deepEqual(await changeBasket(alice, "8", quantity("shop-a-cup", 1)), { ok: false, code: "unconfirmed" });
    // It was saved, which the person finds out by reading.
    assert.equal((await value(readBasket(alice))).revision, "9");
  });

  await t.test("the reader of the older sign-in runs on the same database", async () => {
    const read = createDatabaseShopperBasketReader(auth, () => true, db);
    assert.deepEqual((await read(a.session)).items.map(i => i.slug), ["shop-a-cup", "shop-b-cup"]);
  });
});

// The app's database with the two shops of the fixture, their teams and what the two services read.
async function business(t) {
  const app = await embeddedApp(t);
  const { admin, auth, a, b, db } = app;
  const permissions = ["vendor.catalog.read", "vendor.catalog.publish"];
  for (const [person, shop] of [[a, "shop-a"], [b, "shop-b"]])
    await admin(`UPDATE team_private.state SET payload = jsonb_build_object('members', jsonb_build_array(
      jsonb_build_array($1::text, jsonb_build_object('permissions', $3::jsonb, 'membershipVersion', $2 || '-v1',
        'manage', true, 'owner', true))), 'pending', '[]'::jsonb, 'events', '[]'::jsonb) WHERE merchant_id = $2`,
      [person.id, shop, JSON.stringify(permissions)]);
  const readTeam = createOwnTeamReader(db);
  // What the session layer says. It may claim too much: the database still has to agree.
  const claim = (person, shop) => {
    const actor = createActorResolver(auth, () => ({
      memberships: [{ userId: person.id, merchantId: shop, active: true, permissions, membershipVersion: shop + "-v1" }],
      orders: [], products: [], files: [], requests: [],
    }));
    return { actor, session: person.session, generation: actor.select(person.session, shop) };
  };
  return Object.assign(app, { readTeam, claim, permissions });
}

test("team place, dashboard and directory on the app's database", async t => {
  const app = await business(t);
  const { admin, db, a, b, readTeam, claim, permissions } = app;
  for (const tab of ["home", "orders", "products", "notifications"])
    await admin("INSERT INTO dashboard.entitlements VALUES ($1,'shop-a','vendor',$2) ON CONFLICT DO NOTHING", [a.id, tab]);
  await admin(`INSERT INTO dashboard.activity VALUES
    ('shop-a','vendor','orders','order-1','new','2026-12-22','ط','Order','ت','Detail',1,500,true),
    ('shop-b','vendor','orders','order-2','new','2026-12-22','ط','Other shop','ت','Detail',1,900,true)`);
  await admin("INSERT INTO directory.entitlements VALUES ($1,'shop-a','vendor.suppliers.read')", [a.id]);
  const label = { ar: "م", en: "Supplier" };
  await admin(`INSERT INTO directory.profiles (merchant_id, kind, profile, active, listed)
    VALUES ('shop-b','supplier',$1::jsonb,true,true)`, [JSON.stringify({ id: "supplier-b", name: label,
    city: label, category: label, products: [label], rating: 4, minimumHalalas: 100 })]);
  // Listed only after a curator approved exactly this revision.
  await admin("UPDATE directory.profiles SET listed = true, approved_revision = revision");
  const clock = () => Date.parse("2026-12-23T09:00:00Z");
  const dashboard = (who, team = readTeam) => createDashboardService(who.actor, db, team, clock)(
    who.session, who.generation, { action: "vendor.home.read" });
  const directory = who => createDirectoryService(who.actor, db)(
    who.session, who.generation, { action: "vendor.suppliers.read" });
  const orders = async who => (await dashboard(who))?.tabs[0].items.map(i => i.title.en) ?? null;

  await t.test("a person reads only their own place in a team", async () => {
    assert.deepEqual(await readTeam("shop-a", a.id), { memberships: [{ userId: a.id, merchantId: "shop-a",
      active: true, membershipVersion: "shop-a-v1", permissions }] });
    for (const [shop, id] of [["shop-b", a.id], ["shop-a", b.id], ["shop-a", "nobody-here"], ["no-shop", a.id]])
      assert.deepEqual(await readTeam(shop, id), { memberships: [] }, shop);
    // Without the active store the function answers nothing, whatever it is asked for.
    assert.equal((await db.query({ personId: a.id }, "SELECT souqak.my_team_place('shop-a') AS place")).rows[0].place, null);
    await assert.rejects(db.query({ personId: a.id }, "SELECT payload FROM team_private.state"), { code: "42501" });
  });

  await t.test("the right person reads their store's dashboard and the listed suppliers", async () => {
    assert.deepEqual(await orders(claim(a, "shop-a")), ["Order", "b"]);
    assert.deepEqual((await directory(claim(a, "shop-a"))).items.map(i => i.id), ["supplier-b"]);
  });

  await t.test("another store, a missing entitlement and a withdrawn right get nothing", async () => {
    // b claims to work in shop-a, and the team reader is made to agree.
    const lie = async (shop, id) => ({ memberships: [{ userId: id, merchantId: shop, active: true,
      permissions, membershipVersion: shop + "-v1" }] });
    for (const who of [claim(b, "shop-a"), claim(a, "shop-b")]) {
      assert.equal(await dashboard(who), null);
      assert.equal(await dashboard(who, lie), null);
      assert.equal(await directory(who), null);
    }
    await admin("DELETE FROM directory.entitlements WHERE user_id = $1", [a.id]);
    assert.equal(await directory(claim(a, "shop-a")), null);
    await admin("UPDATE souqak.memberships SET active = false WHERE user_id = $1", [a.id]);
    assert.equal(await dashboard(claim(a, "shop-a")), null);
    assert.equal(await dashboard(claim(a, "shop-a"), lie), null);
    await admin("UPDATE souqak.memberships SET active = true WHERE user_id = $1", [a.id]);
    assert.deepEqual(await orders(claim(a, "shop-a")), ["Order", "b"]);
  });

  await t.test("the app may not call the functions that trust what they are given", async () => {
    const rows = await admin(`SELECT p.proname, has_function_privilege('souqak_app', p.oid, 'EXECUTE') AS may
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'aftercare_private' AND p.proname IN ('cancel_order', 'request_return')`);
    assert.deepEqual(rows.map(r => [r.proname, r.may]).sort(), [["cancel_order", false], ["request_return", false]]);
  });

  await t.test("a dashboard with many rows stays fast enough", async () => {
    await admin(`INSERT INTO dashboard.activity SELECT 'shop-a','vendor','orders','bulk-' || n,'new',
      '2026-12-22','ط','Bulk','ت','Detail',1,1,true FROM generate_series(1,3000) n`);
    const started = performance.now();
    assert.equal((await dashboard(claim(a, "shop-a"))).tabs[0].items.length, 3002);
    t.diagnostic(`3002 rows: ${Math.round(performance.now() - started)} ms`);
  });
});

test("stock and documents on the app's database", async t => {
  const app = await business(t);
  const { admin, db, a, b, readTeam, claim, permissions } = app;
  const stock = who => createInventory(who.actor, db, readTeam);
  const count = () => admin("SELECT on_hand::int, revision::int FROM inventory.stock WHERE product_id='shop-a-cup'");
  const mine = claim(a, "shop-a");
  const read = (who = mine) => stock(who).read(who.session, who.generation, "shop-a-cup");
  const adjust = (expected, onHand, who = mine) =>
    stock(who).adjust(who.session, who.generation, "shop-a-cup", expected, onHand);

  await t.test("the right person reads and counts stock, once for one expected revision", async () => {
    assert.deepEqual(await read(), { onHand: 7, revision: "1" });
    const twice = await Promise.allSettled([adjust("1", 9), adjust("1", 9)]);
    assert.deepEqual(twice.map(r => r.value ?? r.reason.message), ["2", "Stale"]);
    assert.deepEqual(await count(), [{ on_hand: 9, revision: 2 }]);
  });

  await t.test("another store, a missing entitlement and a withdrawn right change nothing", async () => {
    const lying = who => createInventory(who.actor, db, async (shop, id) => ({ memberships: [{ userId: id,
      merchantId: shop, active: true, permissions, membershipVersion: shop + "-v1" }] }));
    const other = claim(b, "shop-a");
    await assert.rejects(read(other), /Denied/);
    await assert.rejects(lying(other).adjust(other.session, other.generation, "shop-a-cup", "2", 1), /Denied/);
    await admin("DELETE FROM inventory.entitlements WHERE user_id=$1 AND capability='inventory.adjust'", [a.id]);
    await assert.rejects(adjust("2", 1), /Denied/);
    assert.equal((await read()).onHand, 9);
    await admin("UPDATE souqak.memberships SET active=false WHERE user_id=$1", [a.id]);
    await assert.rejects(read(), /Denied/);
    await admin("UPDATE souqak.memberships SET active=true WHERE user_id=$1", [a.id]);
    await admin("INSERT INTO inventory.entitlements VALUES ($1,'shop-a','shop-a-v1','inventory.adjust')", [a.id]);
    assert.deepEqual(await count(), [{ on_hand: 9, revision: 2 }]);
  });

  await t.test("a count whose COMMIT gets no answer is unknown, not unavailable", async () => {
    const lost = createInventory(mine.actor, { transaction: (identity, work, options) => {
      app.loseNextCommit = !options.readOnly;
      return db.transaction(identity, work, options);
    } }, readTeam);
    await assert.rejects(lost.adjust(mine.session, mine.generation, "shop-a-cup", "2", 3),
      error => isCommitUnknown(error));
    assert.deepEqual(await count(), [{ on_hand: 3, revision: 3 }]);
  });

  await t.test("document details only with both grants, in the own store, while ready", async () => {
    const grants = ["supplier.order.read", "supplier.document.read"];
    await admin(`UPDATE souqak.memberships SET permissions = permissions || $2::text[] WHERE user_id=$1`,
      [a.id, grants]);
    await admin("INSERT INTO souqak.orders (id, merchant_id, status) VALUES ('o1','shop-a','new')");
    await admin("INSERT INTO souqak.documents (id, merchant_id, order_id) VALUES ('d1','shop-a','o1')");
    await admin(`INSERT INTO document_private.metadata (document_id, merchant_id, order_id, media_type, bytes,
      expires_at, retain_until) VALUES ('d1','shop-a','o1','application/pdf',10,
      date_trunc('milliseconds', now()) + interval '1 day', date_trunc('milliseconds', now()) + interval '2 days')`);
    const details = (person, shop) => {
      const members = [{ userId: person.id, merchantId: shop, active: true,
        permissions: grants, membershipVersion: shop + "-v1" }];
      const actor = createActorResolver(app.auth, () => ({ memberships: members, orders: [], products: [], files: [], requests: [] }));
      const generation = actor.select(person.session, shop);
      // What the session layer and team claim is generous on purpose. The database decides.
      const service = createDocumentService(actor, () => members, db, async () => ({ memberships: members }));
      return createDocumentMetadataRead(service, { enabled: true, isCurrent: () => true })(
        () => ({ session: person.session, generation }), { kind: "order", id: "o1" }, "d1");
    };
    assert.equal(await details(a, "shop-a"), null, "not scanned yet");
    await admin("UPDATE document_private.metadata SET scan='clean', complete=true");
    assert.deepEqual(await details(a, "shop-a"), { id: "d1", mediaType: "application/pdf", bytes: 10 });
    assert.equal(await details(b, "shop-a"), null);
    await admin("UPDATE souqak.memberships SET permissions = array_remove(permissions, 'supplier.document.read') WHERE user_id=$1",
      [a.id]);
    assert.equal(await details(a, "shop-a"), null);
    await assert.rejects(db.query({ personId: a.id, businessId: "shop-a" },
      "SELECT scan FROM document_private.metadata"), { code: "42501" });
  });
});
