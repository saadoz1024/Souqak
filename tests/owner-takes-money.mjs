// Only the owner of a store takes money out or changes the bank account, on embedded PostgreSQL. Synthetic data only.
// Run with: node --test tests/owner-takes-money.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { previewWithdrawal, readWallet, requestWithdrawal, saveDestination } from "../lib/server/ledger.ts";
import { acceptInvitation, addPerson, changePerson, listTeam } from "../lib/server/vendor-team.ts";
import { openDatabase } from "./fixtures/service-database.mjs";
import { addAccount, approveStore } from "./fixtures/team-people.mjs";

const right = "vendor.money.withdraw", closed = { permissions: "owner_only" };
const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
const why = result => { assert.equal(result.ok, false, JSON.stringify(result)); return result.errors ?? result.code; };

test("only the owner takes money out", async t => {
  const app = await openDatabase();
  t.after(() => app.close());
  const { db, one } = app, people = {};
  for (const name of ["boss", "sara", "omar", "maker", "clerk"]) people[name] = await addAccount(app, `${name}@example.test`);
  await approveStore(app, "shop-one", people.boss);
  await approveStore(app, "supply", people.maker, "supplier");
  // The password step has its own tests.
  await db.query("CREATE OR REPLACE FUNCTION souqak.password_confirmed(step text) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT true'");
  for (const store of ["shop-one", "supply"])
    await db.query(`WITH made AS (INSERT INTO money.events (key,kind,merchant_id,withdrawal_id,gross_minor,occurred_at,actor)
        VALUES ('test-' || $1,'withdrawal_cancelled',$1,gen_random_uuid(),1000,now(),'test') RETURNING id)
      INSERT INTO money.entries SELECT id, l.account, l.amount FROM made, (VALUES ('store',1000),('bank',-1000)) l(account, amount)`, [store]);

  const boss = await app.member(people.boss, "shop-one");
  const list = async search => good(await listTeam(boss, { search }));
  const change = async (name, action, more = {}) => {
    const [person] = (await list(`${name}@`)).people;
    return changePerson(boss, person.id, { action, revision: person.revision, ...more });
  };
  const invite = async (name, role = "accountant") => good(await addPerson(boss,
    { key: randomUUID(), name, email: `${name}@example.test`, role, status: "active" })).person;
  const accept = (name, { id }) => acceptInvitation(app.person(people[name]), id);
  /** Rights from before this rule, written by the owner of the database: the revision stays. */
  const older = (store, account, permissions) => db.query(`UPDATE team_private.state SET payload = jsonb_set(payload, '{members}',
      (SELECT jsonb_agg(CASE WHEN m->>0 = $2 THEN jsonb_set(m, '{1,permissions}', $3::jsonb) ELSE m END) FROM jsonb_array_elements(payload->'members') m))
    WHERE merchant_id = $1`, [store, account, JSON.stringify(permissions)]);
  const confirm = who => async (_password, work) => ({ ok: true, value: await work(who.query) });
  const bank = { revision: "0", label: "Main", bankName: "Example Bank", lastFour: "4821", password: "x" };
  const wallet = who => ({
    account: (revision = "0") => saveDestination(who, confirm(who), { ...bank, revision }),
    preview: () => previewWithdrawal(who, "100"),
    withdraw: async () => requestWithdrawal(who, confirm(who), { key: randomUUID(), amountMinor: 100, password: "x",
      seen: (await readWallet(who)).value?.withdrawals[0]?.id ?? null }),
  });

  await t.test("the page learns the closed rights from the server, and no role has one", async () => {
    const { ownerOnly, roles } = await list();
    assert.deepEqual(ownerOnly, ["supplier.money.withdraw", right]);
    assert.ok(roles.every(({ permissions }) => !permissions.some(name => ownerOnly.includes(name))));
  });

  await t.test("the owner gives it to nobody: member, invited or stopped", async () => {
    const invited = await invite("sara");
    const wanted = { permissions: ["vendor.money.read", right] };
    assert.deepEqual(why(await change("sara", "rights", wanted)), closed, "invited");
    good(await accept("sara", invited));
    assert.deepEqual(why(await change("sara", "rights", wanted)), closed, "member");
    good(await change("sara", "stop"));
    assert.deepEqual(why(await change("sara", "rights", wanted)), closed, "stopped");
    good(await change("sara", "start"));
    good(await change("sara", "rights", { permissions: ["vendor.money.read"] }));
  });

  await t.test("a role that would contain it cannot be given", async () => {
    await db.query("UPDATE team_private.roles SET permissions = permissions || $1::text WHERE key = 'support'", [right]);
    assert.deepEqual(why(await addPerson(boss, { key: randomUUID(), name: "x", email: "x@example.test", role: "support", status: "active" })), { role: "owner_only" });
    assert.deepEqual(why(await change("sara", "edit", { name: "Sara", role: "support" })), closed);
    await db.query("UPDATE team_private.roles SET permissions = array_remove(permissions, $1) WHERE key = 'support'", [right]);
  });

  await t.test("a member who holds it from before reads the wallet and cannot use the right", async () => {
    await older("shop-one", people.sara, ["vendor.money.read", right]);
    const sara = await app.member(people.sara, "shop-one");
    assert.ok(sara.memberships[0].permissions.includes(right), "it is still there");
    assert.equal(good(await readWallet(sara)).withdrawClosed, "owner_only");
    assert.equal(good(await readWallet(boss)).withdrawClosed, null);
    for (const [what, run] of Object.entries(wallet(sara))) assert.equal(why(await run()), "denied", what);
    good(await wallet(boss).account());
    assert.equal(good(await wallet(boss).preview()).receiveMinor, 100);
    good(await wallet(boss).withdraw());
    assert.equal(why(await wallet(sara).account("1")), "denied", "nor another account");
    assert.deepEqual(await one("SELECT count(*)::int AS n, min(requested_by) AS who FROM money.withdrawals"), { n: 1, who: people.boss });
  });

  await t.test("such a person can be edited, stopped and freed of it, but not started or renewed with it", async () => {
    good(await change("sara", "edit", { name: "Sara New", role: "accountant" }));
    good(await change("sara", "stop"));
    assert.deepEqual(why(await change("sara", "start")), closed);
    good(await change("sara", "rights", { permissions: ["vendor.money.read"] }));
    good(await change("sara", "start"));
    assert.deepEqual((await one("SELECT permissions FROM souqak.memberships WHERE user_id = $1", [people.sara])).permissions, ["vendor.money.read"]);

    const invited = await invite("omar");
    await db.query("UPDATE team_private.people SET permissions = permissions || $2::text WHERE id = $1", [invited.id, right]);
    assert.equal(why(await accept("omar", invited)), "expired");
    assert.deepEqual(why(await change("omar", "renew")), closed);
    good(await change("omar", "rights", { permissions: ["vendor.order.read"] }));
    good(await change("omar", "renew"));
    good(await accept("omar", invited));
  });

  await t.test("the team record refuses it too, for a member and for an invitation", async () => {
    // As lib/server/team.ts writes: one more event and the next revision.
    const event = { action: "change", merchantId: "shop-one", actor: people.boss, target: people.omar, at: Date.now() };
    const write = (path, value) => db.query(`UPDATE team_private.state SET revision = revision + 1, payload =
      jsonb_set(payload, $1::text[], (payload #> $1::text[]) || $2::jsonb) || jsonb_build_object('events', (payload->'events') || $3::jsonb)
      WHERE merchant_id = 'shop-one'`, [path, JSON.stringify(value), JSON.stringify([event])]);
    const place = Number((await one(`SELECT m.place - 1 AS at FROM team_private.state t, jsonb_array_elements(t.payload->'members')
      WITH ORDINALITY AS m(member, place) WHERE t.merchant_id = 'shop-one' AND m.member->>0 = $1`, [people.omar])).at);
    const refusal = /Only the owner of a store holds this right/;
    await assert.rejects(write(["members", String(place), "1", "permissions"], [right]), refusal);
    const invitation = permissions => [[people.clerk, { inviter: people.boss, digest: "a".repeat(64), expires: Date.now() + 60_000,
      grant: { permissions, manage: false, owner: false } }]];
    await assert.rejects(write(["pending"], invitation([right])), refusal);
    await write(["pending"], invitation(["vendor.order.read"]));
  });

  await t.test("a supplier's money is closed in the same way", async () => {
    const maker = await app.member(people.maker, "supply");
    const rights = ["supplier.money.read", "supplier.money.withdraw"];
    await db.query(`UPDATE team_private.state SET payload = jsonb_set(payload, '{members}', payload->'members' || $1::jsonb)
      WHERE merchant_id = 'supply'`, [JSON.stringify([[people.clerk, { permissions: rights, manage: false, owner: false, membershipVersion: randomUUID() }]])]);
    const clerk = await app.member(people.clerk, "supply");
    assert.equal(good(await readWallet(clerk)).withdrawClosed, "owner_only");
    for (const [what, run] of Object.entries(wallet(clerk))) assert.equal(why(await run()), "denied", what);
    good(await wallet(maker).account());
    // The owner is not closed out: also another account later, with nobody else able to.
    assert.equal(why(await wallet(clerk).account("1")), "denied");
    const { destination } = good(await readWallet(maker));
    good(await saveDestination(maker, confirm(maker), { ...bank, revision: destination.revision, lastFour: "7755" }));
    assert.equal(good(await readWallet(maker)).destination.lastFour, "7755");
    good(await wallet(maker).withdraw());
  });

  for (const [store, first, second] of [["shop-one", "boss", "clerk"], ["supply", "maker", "omar"]])
    await t.test(`while the one owner of ${store} is not clear, nobody takes money out, and the page learns why`, async () => {
      const kind = store === "supply" ? "supplier" : "vendor";
      const rights = [`${kind}.money.read`, `${kind}.money.withdraw`];
      const record = payload => db.query("UPDATE team_private.state SET payload = $2::jsonb WHERE merchant_id = $1", [store, JSON.stringify(payload)]);
      const account = () => one("SELECT * FROM money.destinations WHERE merchant_id = $1", [store]);
      const asked = async () => (await one("SELECT count(*)::int AS n FROM money.withdrawals")).n;
      const { payload } = await one("SELECT payload FROM team_private.state WHERE merchant_id = $1", [store]);
      const before = [await account(), await asked()];
      const closedFor = async (reason, names = [first, second]) => {
        for (const name of names) {
          const who = await app.member(people[name], store);
          assert.equal(good(await readWallet(who)).withdrawClosed, reason, name);
          for (const [what, run] of Object.entries(wallet(who))) assert.equal(why(await run()), reason, `${reason} ${name} ${what}`);
        }
      };
      await db.query(`INSERT INTO souqak.memberships (user_id, merchant_id, active, permissions) VALUES ($1,$2,true,$3)
        ON CONFLICT (user_id, merchant_id) DO UPDATE SET active = true, permissions = $3`, [people[second], store, rights]);
      const members = [...payload.members.filter(([id]) => id !== people[second]),
        [people[second], { permissions: rights, manage: true, owner: true, membershipVersion: randomUUID() }]];
      await record({ ...payload, members });
      await closedFor("several_owners");
      await record({ ...payload, members: members.map(([id, grant]) => [id, { ...grant, owner: false }]) });
      await closedFor("no_owner");
      await record({ ...payload, members: members.map(([id, grant]) => [id, { ...grant, owner: id === people[first] }]) });
      const active = on => db.query("UPDATE souqak.memberships SET active = $3 WHERE user_id = $1 AND merchant_id = $2", [people[first], store, on]);
      await active(false);
      await closedFor("owner_not_active", [second]);
      await active(true);
      assert.deepEqual([await account(), await asked()], before, "nothing moved");

      await record(payload);
      const owner = await app.member(people[first], store);
      assert.equal(good(await readWallet(owner)).withdrawClosed, null, "settled: open again");
      good(await wallet(owner).withdraw());
    });

  await t.test("one line opens it again", async () => {
    await older("shop-one", people.sara, ["vendor.money.read", right]);
    const sara = await app.member(people.sara, "shop-one");
    assert.equal(why(await wallet(sara).withdraw()), "denied");
    await db.query(`CREATE OR REPLACE FUNCTION team_private.owner_only() RETURNS text[] LANGUAGE sql IMMUTABLE
      SET search_path = pg_catalog, pg_temp AS $$ SELECT '{}'::text[] $$`);
    good(await wallet(sara).withdraw());
    good(await change("omar", "rights", { permissions: ["vendor.money.read", right] }));
    assert.deepEqual((await list()).ownerOnly, []);
  });
});
