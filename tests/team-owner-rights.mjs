// The migration that lets the owners of older stores see and manage their team, on embedded PostgreSQL. Synthetic data only.
// Run with: node --test tests/team-owner-rights.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { listTeam } from "../lib/server/vendor-team.ts";
import { openDatabase } from "./fixtures/service-database.mjs";
import { addAccount, approveStore } from "./fixtures/team-people.mjs";

const file = "2027-01-03-owner-team-rights.sql";
const added = ["vendor.team.manage", "vendor.team.read"];

test("owners of older stores get two rights, and nobody else gets anything", async t => {
  // Stores from before the people of a store existed, brought up to date in two steps.
  const app = await openDatabase({ until: "2027-01-02-team-people.sql" });
  t.after(() => app.close());
  const { db } = app;
  const all = async sql => (await db.query(sql)).rows;
  const members = (store, change, ...values) => db.query(
    `UPDATE team_private.state SET payload = jsonb_set(payload, '{members}', ${change}) WHERE merchant_id = $1`, [store, ...values]);
  const grant = (permissions, owner = false) => ({ permissions, manage: owner, owner, membershipVersion: randomUUID() });
  const who = {};
  for (const name of ["plain", "helper", "manager", "narrow", "two", "second", "none", "lost", "gone", "supplier", "closed"])
    who[name] = await addAccount(app, `${name}@example.test`);

  await approveStore(app, "plain-shop", who.plain);
  // Beside the owner a helper, and somebody whose record says "manage" without being the owner.
  await members("plain-shop", "payload->'members' || $2::jsonb", JSON.stringify([
    [who.helper, grant(["vendor.order.read"])], [who.manager, { ...grant(["vendor.team.invite", "vendor.order.read"]), manage: true }]]));
  // An owner whose membership has less than the record: what was taken there must not come back.
  await approveStore(app, "narrow-shop", who.narrow);
  await db.query("UPDATE souqak.memberships SET permissions = '{vendor.order.read}' WHERE merchant_id = 'narrow-shop'");
  await approveStore(app, "closed-shop", who.closed);
  await db.query("UPDATE souqak.stores SET active = false WHERE id = 'closed-shop'");
  await approveStore(app, "supply", who.supplier, "supplier");

  await approveStore(app, "two-shop", who.two);
  await members("two-shop", "payload->'members' || $2::jsonb", JSON.stringify([[who.second, grant(["vendor.order.read"], true)]]));
  await approveStore(app, "none-shop", who.none);
  await members("none-shop", "jsonb_set(payload->'members', '{0,1,owner}', 'false')");
  await approveStore(app, "lost-shop", who.lost);
  await db.query("DELETE FROM team_private.state WHERE merchant_id = 'lost-shop'");
  await approveStore(app, "gone-shop", who.gone);
  await db.query("UPDATE souqak.memberships SET active = false WHERE merchant_id = 'gone-shop'");

  // Everything up to this migration, then this one alone.
  const until = async name => {
    const folder = new URL("../db/migrations/", import.meta.url);
    await db.exec("SET ROLE migrator");
    const said = [];
    await db.exec(await readFile(new URL(name, folder), "utf8"), { onNotice: note => said.push(note) });
    await db.exec("RESET ROLE");
    return said.filter(({ severity }) => severity === "WARNING").map(({ message }) => message);
  };
  await until("2027-01-02-team-people.sql");

  const look = async () => ({
    memberships: await all("SELECT user_id, merchant_id, active, permissions FROM souqak.memberships ORDER BY 2, 1"),
    records: await all("SELECT merchant_id, revision::text, payload FROM team_private.state ORDER BY 1"),
    people: await all("SELECT * FROM team_private.people ORDER BY merchant_id, account_id"),
    rest: await all(`SELECT (SELECT count(*) FROM souqak.notifications) AS told, (SELECT count(*) FROM souqak.setting_history) AS lines,
      (SELECT jsonb_agg(e ORDER BY e::text) FROM inventory.entitlements e) AS stock,
      (SELECT jsonb_agg(p ORDER BY p.name) FROM souqak.permissions p) AS names, (SELECT jsonb_agg(r ORDER BY r.key) FROM team_private.roles r) AS roles`),
  });
  const list = async name => listTeam(await app.member(who[name], `${name}-shop`), {});
  const before = await look();
  assert.deepEqual([(await list("plain")).ok, (await list("plain")).code], [false, "denied"], "the page refuses the owner today");

  const said = await until(file);
  const after = await look();

  // What should have changed is changed here by hand on the state from before, and then all of it must be equal.
  const lucky = { "plain-shop": who.plain, "narrow-shop": who.narrow, "closed-shop": who.closed };
  const expected = structuredClone(before);
  for (const row of expected.memberships) if (lucky[row.merchant_id] === row.user_id) row.permissions.push(...added);
  for (const { merchant_id: store, payload } of expected.records)
    for (const [account, member] of payload.members) if (lucky[store] === account) member.permissions.push(...added);
  for (const row of expected.people) if (lucky[row.merchant_id] === row.account_id) {
    row.permissions = [...row.permissions, ...added].sort();
    row.revision = Number(row.revision) + 1;
  }
  assert.deepEqual(after, expected);
  assert.deepEqual(after.memberships.filter(({ permissions }) => added.some(name => permissions.includes(name)))
    .map(({ merchant_id, user_id }) => [merchant_id, user_id]),
  [["closed-shop", who.closed], ["narrow-shop", who.narrow], ["plain-shop", who.plain]]);

  await t.test("a store without a clear owner is listed with its reason, and not guessed", async () => {
    const unclear = [["gone-shop", "owner_not_active"], ["lost-shop", "no_record"], ["none-shop", "no_owner"], ["two-shop", "several_owners"]];
    assert.deepEqual((await all("SELECT merchant_id, reason, account_id FROM team_private.store_owners WHERE reason IS NOT NULL ORDER BY 1"))
      .map(row => [row.merchant_id, row.reason, row.account_id]), unclear.map(pair => [...pair, null]));
    assert.deepEqual(said, [`Stores without a clear owner, left as they are: ${unclear.map(([store, reason]) => `${store} (${reason})`).join(", ")}`]);
    for (const role of ["sq_app", "sq_member", "sq_guest"])
      assert.equal((await all(`SELECT has_table_privilege('${role}', 'team_private.store_owners', 'SELECT') AS may`))[0].may, false, role);
  });

  await t.test("the owner opens the page, the others still do not", async () => {
    const page = await list("plain");
    assert.ok(page.ok, JSON.stringify(page));
    assert.deepEqual([page.value.may, page.value.people.length], [{ invite: true, manage: true }, 3]);
    for (const name of ["helper", "manager"])
      assert.equal((await listTeam(await app.member(who[name], "plain-shop"), {})).code, "denied", name);
    for (const name of ["two", "none", "lost"]) assert.equal((await list(name)).code, "denied", name);
  });

  await t.test("a second run changes nothing", async () => {
    await until(file);
    assert.deepEqual(await look(), after);
  });

  await t.test("the record is followed again afterwards", async () => {
    await members("plain-shop", "jsonb_build_array(payload->'members'->0)");
    assert.deepEqual((await all("SELECT account_id FROM team_private.people WHERE merchant_id = 'plain-shop'")), [{ account_id: who.plain }]);
    const held = (await all(`SELECT active FROM souqak.memberships WHERE merchant_id = 'plain-shop' AND user_id = '${who.helper}'`))[0];
    assert.equal(held.active, false);
  });
});
