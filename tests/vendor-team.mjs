// The people of a store: adding, accepting, rights, stopping, on embedded PostgreSQL. Synthetic data only.
// Two changes at the same moment need real connections: tests/vendor-team-native.mjs.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { acceptInvitation, addPerson, changePerson, invitationsRoute, listInvitations, listTeam, roles,
  teamRoute } from "../lib/server/vendor-team.ts";
import { privateActions } from "../lib/membership.ts";
import { openDatabase } from "./fixtures/service-database.mjs";
import { addAccount, approveStore } from "./fixtures/team-people.mjs";

const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
const why = result => { assert.equal(result.ok, false, JSON.stringify(result)); return result.errors ?? result.code; };
const form = (more = {}) => ({ key: randomUUID(), name: "Sara Example", email: "sara@example.test", role: "orders", status: "active", ...more });

test("staff and users of a store", async t => {
  const app = await openDatabase();
  t.after(() => app.close());
  const { db, one, count } = app;
  const people = {};
  for (const name of ["boss", "sara", "omar", "noura", "rival"]) people[name] = await addAccount(app, `${name}@example.test`);
  await approveStore(app, "shop-one", people.boss);
  await approveStore(app, "shop-two", people.rival);
  const owner = await app.member(people.boss, "shop-one"), rival = await app.member(people.rival, "shop-two");
  const inStore = name => app.member(people[name], "shop-one");
  const list = async (who, input = {}) => good(await listTeam(who, input));
  const held = async name => (await one("SELECT active, permissions FROM souqak.memberships WHERE user_id=$1 AND merchant_id='shop-one'", [people[name]]));
  const role = Object.fromEntries((await list(owner)).roles.map(({ key, permissions }) => [key, permissions]));
  /** Adds and accepts. */
  async function join(name, more = {}) {
    const { person } = good(await addPerson(owner, form({ name, email: `${name}@example.test`, ...more })));
    good(await acceptInvitation(app.person(people[name]), person.id));
    return (await list(owner, { search: `${name}@` })).people[0];
  }

  await t.test("the owner is there from the approval, with the name and phone of the application", async () => {
    const { people: [me], ...rest } = await list(owner);
    assert.deepEqual({ ...me, id: "", permissions: [] }, { id: "", name: "Owner Example", email: null, phone: "+966500000000", role: "owner",
      permissions: [], custom: false, status: "active", lastSignInAt: null, owner: true, me: true, revision: "1" });
    assert.notEqual(me.id, people.boss);
    assert.deepEqual([rest.total, rest.counts, rest.may], [1, { all: 1, active: 1, inactive: 0, invited: 0, custom: 0 }, { invite: true, manage: true }]);
    assert.deepEqual(rest.roles.map(({ key }) => key), [...roles]);
    for (const { permissions } of rest.roles) for (const name of permissions) assert.ok(privateActions.has(name) && me.permissions.includes(name), name);
    assert.ok(rest.roles.every(({ permissions }) => !permissions.includes("vendor.money.withdraw")), "no role takes money out");
  });

  let invited;
  await t.test("adding waits for the person, sends nothing and says nothing about an account", async () => {
    const wanted = form({ phone: "+966 51 234 5678" });
    invited = good(await addPerson(owner, wanted)).person;
    assert.deepEqual([invited.status, invited.expired, invited.phone, invited.permissions, invited.custom, invited.lastSignInAt],
      ["invited", false, "+966512345678", role.orders, false, null]);
    const days = (Date.parse(invited.expiresAt) - Date.now()) / 86_400_000;
    assert.ok(days > 13.9 && days <= 14, `${days}`);
    assert.equal(good(await addPerson(owner, wanted)).person.id, invited.id, "a second click");
    assert.equal(why(await addPerson(owner, { ...wanted, email: "other@example.test" })), "reused");
    assert.equal(why(await addPerson(owner, form({ email: " SARA@Example.test " }))), "taken", "the same address written another way");
    // An address without an account gets the same answer, apart from what was typed.
    const nobody = good(await addPerson(owner, form({ email: "nobody@example.test" }))).person;
    const plain = ({ id, email, expiresAt, phone, ...rest }) => rest;
    assert.deepEqual(plain(nobody), plain(invited));
    good(await changePerson(owner, nobody.id, { action: "remove", revision: "1" }));
    assert.equal(await held("sara"), undefined, "no rights before the yes");
    assert.equal(await count("souqak.notifications", `person_id='${people.sara}'`), 0);
  });

  await t.test("only the account with the confirmed address sees and accepts it, once", async () => {
    const who = app.person(people.sara);
    const [found, ...more] = good(await listInvitations(who)).invitations;
    assert.deepEqual([found, more], [{ id: invited.id, store: { id: "shop-one", name: "Shop shop-one" }, role: "orders",
      permissions: role.orders, expiresAt: invited.expiresAt, expired: false }, []]);
    // A store without a name of its own is called as on an order.
    await db.exec("UPDATE souqak.stores SET label=NULL WHERE id='shop-one'");
    assert.equal(good(await listInvitations(who)).invitations[0].store.name, "shop-one");
    await db.exec("UPDATE souqak.stores SET label='Shop shop-one' WHERE id='shop-one'");
    assert.deepEqual(good(await listInvitations(app.person(people.omar))).invitations, []);
    assert.equal(why(await acceptInvitation(app.person(people.omar), invited.id)), "missing");
    // The address is not confirmed.
    await db.query("UPDATE auth_private.accounts SET confirm_digest=$2, confirm_expires=1 WHERE id=$1", [people.sara, "a".repeat(64)]);
    assert.deepEqual(good(await listInvitations(who)).invitations, []);
    assert.equal(why(await acceptInvitation(who, invited.id)), "missing");
    await db.query("UPDATE auth_private.accounts SET confirm_digest=NULL, confirm_expires=NULL WHERE id=$1", [people.sara]);
    assert.deepEqual(good(await acceptInvitation(who, invited.id)), { store: "shop-one", status: "active" });
    assert.deepEqual(good(await acceptInvitation(who, invited.id)), { store: "shop-one", status: "active" }, "a second click");
    assert.deepEqual(await held("sara"), { active: true, permissions: role.orders });
    const { payload } = await one("SELECT payload FROM team_private.state WHERE merchant_id='shop-one'");
    assert.deepEqual([payload.events.length, payload.events[0].action, payload.members.length], [1, "accept", 2]);
    assert.deepEqual(good(await listInvitations(who)).invitations, []);
  });

  await t.test("the last sign-in counts only from the day the person joined until they are stopped", async () => {
    const sign = at => db.query("INSERT INTO auth_private.history (account_id,event,at) VALUES ($1,'signed_in',now() + $2::interval)", [people.sara, at]);
    const seen = async () => (await list(owner, { search: "sara" })).people[0];
    await sign("-1 day");
    assert.equal((await seen()).lastSignInAt, null);
    await sign("1 second");
    const first = (await seen()).lastSignInAt;
    assert.ok(first);
    const { id, revision } = await seen();
    good(await changePerson(owner, id, { action: "stop", revision }));
    await sign("1 hour");
    assert.equal((await seen()).lastSignInAt ?? null, null, "stopped before that second was over");
    // Signed in elsewhere while stopped: that stays hidden after the start too, however the start came about.
    const between = async () => {
      await db.query("DELETE FROM auth_private.history WHERE account_id=$1 AND event='signed_in'", [people.sara]);
      await db.query("INSERT INTO auth_private.history (account_id,event,at) VALUES ($1,'signed_in',clock_timestamp())", [people.sara]);
    };
    await between();
    assert.equal((await seen()).lastSignInAt, null, "while stopped");
    good(await changePerson(owner, id, { action: "start", revision: (await seen()).revision }));
    assert.equal((await seen()).lastSignInAt, null, "signed in while stopped, then started");
    await sign("1 second");
    assert.ok((await seen()).lastSignInAt, "signed in after the start");
    // Another change of a working person does not begin a new time.
    const working = await seen();
    good(await changePerson(owner, id, { action: "edit", revision: working.revision, name: working.name, phone: "0500000009", role: working.role }));
    assert.equal((await seen()).lastSignInAt, working.lastSignInAt);
    // Back through the team record, not through the start.
    const { payload: before } = await one("SELECT payload FROM team_private.state WHERE merchant_id='shop-one'");
    good(await changePerson(owner, id, { action: "stop", revision: (await seen()).revision }));
    await between();
    await db.query("SELECT team_private.follow_record('shop-one', $1::jsonb)", [JSON.stringify(before)]);
    assert.deepEqual([(await seen()).status, (await seen()).lastSignInAt], ["active", null], "back through the record");
    await db.query("UPDATE team_private.people SET state='inactive', stopped_at=clock_timestamp() WHERE id=$1", [id]);
    good(await changePerson(owner, id, { action: "start", revision: (await seen()).revision }));
  });

  await t.test("stopping takes every right at once and keeps them for the start", async () => {
    let person = (await list(owner, { search: "sara" })).people[0];
    person = good(await changePerson(owner, person.id, { action: "stop", revision: person.revision })).person;
    assert.deepEqual([person.status, person.permissions], ["inactive", role.orders]);
    assert.deepEqual(await held("sara"), { active: false, permissions: [] });
    assert.equal(why(await listTeam({ ...await inStore("sara"), memberships: owner.memberships.map(m => ({ ...m, userId: people.sara })) }, {})), "denied");
    assert.equal(good(await changePerson(owner, person.id, { action: "stop", revision: person.revision })).person.revision, person.revision, "nothing to do");
    person = good(await changePerson(owner, person.id, { action: "start", revision: person.revision })).person;
    assert.deepEqual([person.status, await held("sara")], ["active", { active: true, permissions: role.orders }]);
    assert.equal(await count("team_private.people", `account_id='${people.sara}'`), 1);
  });

  await t.test("another role brings its rights, single rights make it custom", async () => {
    let person = (await list(owner, { search: "sara" })).people[0];
    const change = async input => person = good(await changePerson(owner, person.id, { revision: person.revision, ...input })).person;
    await change({ action: "edit", name: "Sara New", role: "products" });
    assert.deepEqual([person.name, person.phone, person.permissions, person.custom], ["Sara New", null, role.products, false]);
    assert.deepEqual((await held("sara")).permissions, role.products);
    assert.equal(await count("inventory.entitlements", `user_id='${people.sara}'`), 2, "stock came with the role");
    await change({ action: "rights", permissions: ["vendor.order.read", "vendor.catalog.read"] });
    assert.deepEqual([person.permissions, person.custom, person.role], [["vendor.catalog.read", "vendor.order.read"], true, "products"]);
    assert.equal(await count("inventory.entitlements", `user_id='${people.sara}'`), 0, "and went with it");
    await change({ action: "edit", name: "Sara New", role: "products" });
    assert.equal(person.custom, true, "the same role leaves single rights alone");
    const before = person.revision;
    await change({ action: "edit", name: "Sara New", role: "products" });
    assert.equal(person.revision, before);
    assert.equal(why(await changePerson(owner, person.id, { action: "stop", revision: "1" })), "stale");
    await change({ action: "edit", name: "Sara New", role: "orders" });
    assert.equal(person.custom, false);
  });

  await t.test("nobody gives or touches more than they hold, and nobody changes their own place or the owner", async () => {
    const manager = await join("omar", { role: "manager" });
    const omar = await inStore("omar");
    const [first] = (await list(omar)).people;
    assert.deepEqual([first.owner, first.me], [true, false], "the owner comes first");
    assert.equal(why(await changePerson(omar, first.id, { action: "stop", revision: first.revision })), "last_owner");
    assert.equal(why(await changePerson(owner, first.id, { action: "remove", revision: first.revision })), "own");
    assert.equal(why(await changePerson(omar, manager.id, { action: "rights", revision: manager.revision, permissions: ["vendor.order.read"] })), "own");
    const sara = (await list(omar, { search: "sara" })).people[0];
    const give = permissions => changePerson(omar, sara.id, { action: "rights", revision: sara.revision, permissions });
    assert.equal(why(await give(["vendor.money.withdraw"])), "beyond", "a manager does not hold it");
    const raised = good(await changePerson(owner, sara.id, { action: "rights", revision: sara.revision, permissions: ["vendor.money.withdraw"] })).person;
    for (const input of [{ action: "stop" }, { action: "remove" }, { action: "edit", name: "x", role: "orders" }, { action: "rights", permissions: ["vendor.order.read"] }])
      assert.equal(why(await changePerson(omar, sara.id, { revision: raised.revision, ...input })), "beyond", input.action);
    good(await changePerson(owner, sara.id, { action: "edit", revision: raised.revision, name: "Sara", role: "products" }));
    good(await changePerson(owner, sara.id, { action: "edit", revision: String(Number(raised.revision) + 1), name: "Sara", role: "orders" }));
    // Someone who may only invite gives no role that is more than their own.
    const own = [...role.orders, "vendor.team.read", "vendor.team.invite"];
    const now = (await list(owner, { search: "sara" })).people[0];
    good(await changePerson(owner, now.id, { action: "rights", revision: now.revision, permissions: own }));
    const inviter = await inStore("sara");
    assert.deepEqual((await list(inviter)).may, { invite: true, manage: false });
    assert.equal(why(await addPerson(inviter, form({ email: "new@example.test", role: "manager" }))), "beyond");
    const small = good(await addPerson(inviter, form({ email: "noura@example.test", role: "support" }))).person;
    assert.equal(why(await changePerson(inviter, small.id, { action: "remove", revision: "1" })), "denied");
  });

  await t.test("an invitation is worth only what its giver still holds, and ends after 14 days", async () => {
    const noura = app.person(people.noura);
    const invitation = async () => (await list(owner, { search: "noura" })).people[0];
    let found = await invitation();
    const giver = (await list(owner, { search: "sara@" })).people[0];
    good(await changePerson(owner, giver.id, { action: "rights", revision: giver.revision, permissions: ["vendor.order.read", "vendor.team.invite"] }));
    assert.equal(why(await acceptInvitation(noura, found.id)), "expired");
    assert.equal(await held("noura"), undefined);
    found = good(await changePerson(owner, found.id, { action: "renew", revision: found.revision })).person;
    await db.query("UPDATE team_private.people SET expires_at=now() - interval '1 second' WHERE id=$1", [found.id]);
    assert.equal((await invitation()).expired, true);
    const ended = async who => good(await listInvitations(who)).invitations.map(({ id, expired }) => [id, expired]);
    assert.deepEqual([await ended(noura), await ended(app.person(people.omar))], [[[found.id, true]], []], "only for the invited account");
    assert.equal(why(await acceptInvitation(noura, found.id)), "expired");
    found = good(await changePerson(owner, found.id, { action: "renew", revision: found.revision })).person;
    assert.equal(found.expired, false);
    good(await acceptInvitation(noura, found.id));
    assert.deepEqual((await held("noura")).permissions, role.support);
    assert.equal(why(await changePerson(owner, found.id, { action: "renew", revision: "4" })), "stale", "nothing left to renew");
  });

  await t.test("removing takes the place, and the person can be added again as not active", async () => {
    let found = (await list(owner, { search: "noura" })).people[0];
    assert.deepEqual(good(await changePerson(owner, found.id, { action: "remove", revision: found.revision })), { person: null });
    assert.deepEqual(await held("noura"), { active: false, permissions: [] });
    assert.equal(why(await changePerson(owner, found.id, { action: "stop", revision: found.revision })), "missing");
    assert.equal(why(await acceptInvitation(app.person(people.noura), found.id)), "missing");
    found = await join("noura", { status: "inactive", role: "assistant" });
    assert.deepEqual([found.status, (await held("noura")).active], ["inactive", false]);
    const signed = () => db.query("INSERT INTO auth_private.history (account_id,event,at) VALUES ($1,'signed_in',clock_timestamp())", [people.noura]);
    const lastSeen = async () => (await list(owner, { search: "noura@" })).people[0].lastSignInAt;
    await signed();
    assert.equal(await lastSeen(), null, "accepted, but not working yet");
    good(await changePerson(owner, found.id, { action: "start", revision: found.revision }));
    assert.equal(await lastSeen(), null, "signed in before the start");
    assert.deepEqual(await held("noura"), { active: true, permissions: role.assistant });
  });

  await t.test("search, filters, pages and counts", async () => {
    const names = async input => (await list(owner, input)).people.map(({ name }) => name);
    for (let n = 1; n <= 7; n++) good(await addPerson(owner, form({ name: `فاطمة ${n}`, email: `f${n}@example.test`, phone: `05999900${10 + n}`, role: "accountant" })));
    assert.equal((await names({ search: "فاطمه" })).length, 7, "letters that people mix up");
    assert.deepEqual(await names({ search: "F3@EXAMPLE" }), ["فاطمة 3"]);
    for (const search of ["0599990013", "٠٥٩٩٩٩٠٠١٣", "+966 59999 0013", "90013"]) assert.deepEqual(await names({ search }), ["فاطمة 3"], search);
    for (const search of ["%", "_", "\\", people.sara]) assert.deepEqual(await names({ search }), [], search);
    const part = await list(owner, { role: "accountant", status: "invited", page: "2", size: "5" });
    assert.deepEqual([part.people.length, part.total, part.page, part.size], [2, 7, 2, 5]);
    assert.deepEqual([part.counts.all, part.counts.invited], [11, 7]);
    assert.deepEqual(why(await listTeam(owner, { role: "boss", status: "gone", page: "0", size: "51", search: "x".repeat(101) })),
      { role: "invalid", status: "invalid", page: "invalid", size: "invalid", search: "too_long" });
  });

  await t.test("wrong fields are named and nothing is saved", async () => {
    const before = await count("team_private.people");
    const bad = async more => why(await addPerson(owner, form({ email: "bad@example.test", ...more })));
    assert.deepEqual(await bad({ name: "\u200B", email: "x", phone: "123", role: "owner", status: "invited", key: "1" }),
      { name: "invalid", email: "invalid", phone: "invalid", role: "invalid", status: "invalid", key: "invalid" });
    assert.deepEqual(await bad({ name: "a\u202Eb", permissions: [] }), { name: "invalid", permissions: "not_supported" });
    assert.deepEqual(await bad({ name: "x".repeat(101) }), { name: "too_long" });
    const { id } = (await list(owner, { search: "sara" })).people[0];
    for (const permissions of [undefined, [], ["staff.rights.manage"], ["supplier.catalog.read"], ["nothing"], "vendor.order.read"])
      assert.ok(why(await changePerson(owner, id, { action: "rights", revision: "1", permissions })).permissions, `${permissions}`);
    assert.deepEqual(why(await changePerson(owner, id, { action: "edit", revision: "1", name: "a", role: "orders", email: "b@example.test" })), { email: "not_supported" });
    assert.deepEqual(why(await changePerson(owner, id, { action: "toString" })), { action: "invalid" });
    assert.deepEqual(why(await changePerson(owner, id, { action: "stop" })), { revision: "required" });
    assert.equal(await count("team_private.people"), before);
  });

  await t.test("every step needs its own right, on the server and in the database", async () => {
    const target = (await list(owner, { search: "noura" })).people[0];
    const waiting = (await list(owner, { search: "f1@" })).people[0];
    const manage = action => who => changePerson(who, target.id, { action, revision: target.revision,
      ...(action === "edit" && { name: "x", role: "support" }), ...(action === "rights" && { permissions: ["vendor.order.read"] }) });
    const steps = [["vendor.team.read", who => listTeam(who, {})], ["vendor.team.invite", who => addPerson(who, form({ email: "z@example.test" }))],
      ["vendor.team.invite", who => changePerson(who, waiting.id, { action: "renew", revision: waiting.revision })],
      ...["edit", "rights", "stop", "start", "remove"].map(action => ["vendor.team.manage", manage(action)])];
    const all = owner.memberships[0].permissions, state = await one("SELECT array_agg(p ORDER BY id) AS p FROM team_private.people p");
    for (const [right, step] of steps) {
      const others = all.filter(name => name !== right);
      assert.equal(why(await step(await app.member(people.boss, "shop-one", others))), "denied", `server: ${right}`);
      await db.query("UPDATE souqak.memberships SET permissions=$1 WHERE user_id=$2 AND merchant_id='shop-one'", [others, people.boss]);
      assert.equal(why(await step(owner)), "denied", `database: ${right}`);
      await db.query("UPDATE souqak.memberships SET permissions=$1 WHERE user_id=$2 AND merchant_id='shop-one'", [all, people.boss]);
    }
    assert.deepEqual(await one("SELECT array_agg(p ORDER BY id) AS p FROM team_private.people p"), state);
  });

  await t.test("no store reaches the people of another, and nobody reads the tables", async () => {
    const target = (await list(owner, { search: "noura" })).people[0];
    assert.equal((await list(rival)).total, 1);
    for (const action of ["stop", "remove"]) assert.equal(why(await changePerson(rival, target.id, { action, revision: target.revision })), "missing");
    // The owner of one store names the other one, with every right in the request.
    const thief = await app.member(people.rival, "shop-one", owner.memberships[0].permissions);
    for (const answer of [await listTeam(thief, {}), await addPerson(thief, form({ email: "q@example.test" })),
      await changePerson(thief, target.id, { action: "remove", revision: target.revision })]) assert.equal(why(answer), "denied");
    for (const sql of ["SELECT * FROM team_private.people", "SELECT * FROM team_private.roles", "UPDATE team_private.people SET state='active'",
      "SELECT team_private.write_member('shop-one','x','{vendor.team.read}','accept',NULL)", "SELECT team_private.lock_team('shop-one')"])
      await assert.rejects(owner.query(sql), { code: "42501" }, sql);
  });

  await t.test("a stopped store changes nobody, and its invitations wait", async () => {
    const add = await addPerson(owner, form({ email: "rival@example.test" })), who = app.person(people.rival);
    assert.equal(good(await listInvitations(who)).invitations.length, 1);
    await db.exec("UPDATE souqak.stores SET active=false WHERE id='shop-one'");
    assert.deepEqual(good(await listInvitations(who)).invitations, []);
    assert.equal(why(await acceptInvitation(who, good(add).person.id)), "missing");
    assert.equal(why(await addPerson(owner, form({ email: "late@example.test" }))), "denied");
    await db.exec("UPDATE souqak.stores SET active=true WHERE id='shop-one'");
  });

  await t.test("the history says who, when and what, without a name, an address or a number", async () => {
    const { rows } = await db.query("SELECT actor, action, at, changes FROM souqak.setting_history WHERE subject='team' AND merchant_id='shop-one' ORDER BY id");
    assert.deepEqual([...new Set(rows.map(({ action }) => action))].sort(), ["accept", "edit", "invite", "remove", "renew", "rights", "start", "stop"]);
    assert.ok(rows.every(({ actor, at }) => Object.values(people).includes(actor) && at));
    assert.doesNotMatch(JSON.stringify(rows.map(({ changes }) => changes)), /example|Sara|\+966|فاطمة/);
    assert.deepEqual(rows.find(({ action, changes }) => action === "edit" && changes.role).changes.role, { from: "orders", to: "products" });
  });

  await t.test("the addresses", async () => {
    const origin = "http://127.0.0.1:3000";
    const parts = who => ({ origin, who: { member: async (_, store) => who?.merchantId === store ? who : null, person: async () => who } });
    const request = (body, search = "") => new Request(`${origin}/x${search}`, { method: body ? "POST" : "GET",
      headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json" }, ...(body && { body: JSON.stringify(body) }) });
    const team = async (who, body, id, search) => {
      const answer = await teamRoute(request(body, search), "shop-one", id, parts(who));
      return [answer.status, await answer.json(), answer.headers.get("cache-control")];
    };
    const [status, { result }, cache] = await team(owner, undefined, undefined, "?status=active&size=6");
    assert.deepEqual([status, result.size, cache], [200, 6, "no-store"]);
    assert.equal((await team(null))[0], 401);
    assert.equal((await team(owner, undefined, undefined, "?store=shop-two"))[0], 400);
    const one = result.people.at(-1);
    assert.equal((await team(owner, { action: "stop", revision: "999" }, one.id))[0], 409);
    assert.deepEqual((await team(owner, { action: "stop", revision: "1" }, result.people[0].id))[1].error, "own");
    assert.equal((await team(owner, { action: "stop", revision: "1" }, result.people[0].id))[0], 403);
    assert.equal((await team(owner, { action: "stop", revision: "1" }, randomUUID()))[0], 404);
    const mine = async (who, body) => { const answer = await invitationsRoute(request(body), parts(who)); return [answer.status, await answer.json()]; };
    const [, { result: { invitations } }] = await mine(app.person(people.rival));
    assert.equal(invitations.length, 1);
    assert.deepEqual([(await mine(null))[0], (await mine(app.person(people.rival), { action: "take", id: invitations[0].id }))[0]], [401, 400]);
    assert.equal((await mine(app.person(people.rival), { action: "accept", id: invitations[0].id }))[0], 200);
    assert.equal((await teamRoute(request(), "shop-one", undefined, null)).status, 404, "without a database");
  });
});

test("the migration gives members from before a place, and keeps the right to invite", async t => {
  const app = await openDatabase({ until: "2027-01-02-team-people.sql" });
  t.after(() => app.close());
  const { db } = app;
  const owner = await addAccount(app, "old@example.test"), helper = await addAccount(app, "helper@example.test");
  await approveStore(app, "old-shop", owner);
  const rights = ["vendor.order.read"], grant = { permissions: rights, manage: false, owner: false, membershipVersion: randomUUID() };
  // The database owner writes the record by hand: the revision stays, so nobody of the team gives anything.
  await db.query("UPDATE team_private.state SET payload = jsonb_set(payload, '{members}', payload->'members' || $1::jsonb)", [JSON.stringify([[helper, grant]])]);
  await app.finish();
  const { rows } = await db.query("SELECT account_id, name, email, role, permissions, state FROM team_private.people ORDER BY role DESC");
  assert.deepEqual(rows.map(({ permissions, ...rest }) => rest), [
    { account_id: owner, name: "Owner Example", email: null, role: "owner", state: "active" },
    { account_id: helper, name: "", email: null, role: "assistant", state: "active" }]);
  assert.deepEqual(rows[1].permissions, rights);
  const { rows: [held] } = await db.query("SELECT permissions FROM souqak.memberships WHERE user_id=$1", [owner]);
  // The other two come from 2027-01-03-owner-team-rights.sql: see tests/team-owner-rights.mjs.
  assert.deepEqual(held.permissions.filter(name => name.startsWith("vendor.team.")).sort(), ["vendor.team.invite", "vendor.team.manage", "vendor.team.read"]);
  // A change of the record by the older code reaches the people too.
  await db.query("UPDATE team_private.state SET payload = jsonb_set(payload, '{members}', jsonb_build_array(payload->'members'->0))");
  assert.deepEqual((await db.query("SELECT account_id FROM team_private.people")).rows, [{ account_id: owner }]);
});
