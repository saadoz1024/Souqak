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
import { embeddedApp } from "./fixtures/embedded-app.mjs";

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

test("an older personal login stays refused where only the app's connection may read", async t => {
  const { admin, db, a } = await business(t);
  // This login gets everything that a person can hold in shop-a, so only the missing right refuses it.
  const names = ["vendor.catalog.read", "supplier.order.read", "supplier.document.read"];
  for (const id of ["legacy", a.id]) {
    await admin(`INSERT INTO souqak.memberships VALUES ($1,'shop-a',true,$2) ON CONFLICT (user_id, merchant_id)
      DO UPDATE SET permissions = excluded.permissions`, [id, names]);
    for (const tab of ["home", "orders"])
      await admin("INSERT INTO dashboard.entitlements VALUES ($1,'shop-a','vendor',$2) ON CONFLICT DO NOTHING", [id, tab]);
    await admin("INSERT INTO directory.entitlements VALUES ($1,'shop-a','vendor.suppliers.read')", [id]);
  }
  // The team record names the same rights: a change of it is copied to souqak.memberships.
  await admin(`UPDATE team_private.state SET payload = jsonb_set(payload, '{members}', (payload->'members') ||
    jsonb_build_array(jsonb_build_array('legacy', jsonb_build_object('permissions', $1::jsonb,
      'membershipVersion', 'shop-a-v1')))) WHERE merchant_id='shop-a'`, [JSON.stringify(names)]);
  await admin("INSERT INTO souqak.orders (id, merchant_id, status) VALUES ('o1','shop-a','new')");
  await admin("INSERT INTO souqak.documents (id, merchant_id, order_id) VALUES ('d1','shop-a','o1')");
  await admin(`INSERT INTO document_private.metadata (document_id, merchant_id, order_id, media_type, bytes,
    expires_at, retain_until) VALUES ('d1','shop-a','o1','application/pdf',10,
    date_trunc('milliseconds', now()) + interval '1 day', date_trunc('milliseconds', now()) + interval '2 days')`);
  await admin("UPDATE document_private.metadata SET scan='clean', complete=true");
  const reads = {
    dashboard: "SELECT count(*)::int AS n FROM dashboard.activity",
    gate: "SELECT dashboard.reader('shop-a','vendor','orders') AS n",
    directory: "SELECT directory.snapshot(souqak.shopper_id(),'shop-a','vendor.suppliers.read') AS n",
    documents: "SELECT count(document_id)::int AS n FROM document_private.metadata",
    "document ids": "SELECT count(id)::int AS n FROM document_private.bound_ids",
    team: "SELECT souqak.my_team_place('shop-a') AS n",
  };
  // The login itself works: with its store chosen it reads what it could always read.
  await admin("SELECT set_config('souqak.merchant_id','shop-a',false)");
  assert.deepEqual(await admin("SELECT souqak.shopper_id() AS id", [], "legacy_login"), [{ id: "legacy" }]);
  assert.deepEqual(await admin("SELECT id FROM souqak.documents", [], "legacy_login"), [{ id: "d1" }]);
  for (const [what, sql] of Object.entries(reads))
    await assert.rejects(admin(sql, [], "legacy_login"), { code: "42501" }, what);
  await admin("RESET souqak.merchant_id");
  for (const [what, sql] of Object.entries(reads)) {
    const { rows: [{ n }] } = await db.query({ personId: a.id, businessId: "shop-a" }, sql, [], { readOnly: true });
    assert.ok(n, `the app reads ${what}`);
  }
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
