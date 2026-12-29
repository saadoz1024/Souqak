// A right that is withdrawn while the supplier page loads: after the page's own check, during the read, and after its
// last snapshot. The change comes from a second connection, which the embedded database cannot have.
//
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/supplier-directory-rights-native.mjs
import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { supplierProfiles } from "../lib/demo-directory.ts";
import { homeRights } from "../app/(dash)/[area]/home/vendor-supplier-directory.ts";
import { createDatabase } from "../lib/server/db.ts";
import { createDirectoryService } from "../lib/server/directories.ts";
import { customers, prepare } from "./fixtures/app-database.mjs";
import { openNativePostgres } from "./fixtures/native-postgres.mjs";

const bin = process.env.SOUQAK_PG_BIN;
const store = "directory-reader";
const action = "vendor.suppliers.read";
const profile = supplierProfiles.find(({ listed }) => listed);

test("a right withdrawn while the page loads gives no supplier directory", { timeout: 180_000 }, async t => {
  assert.ok(bin, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const native = await openNativePostgres(bin);
  let database;
  t.after(async () => { await database?.close(); await native.close(); });
  const { a, b } = customers();
  await prepare({ exec: native.exec, query: native.query, password: native.password }, a.id, b.id);
  const change = (sql, values) => native.as(null, sql, values);
  const pool = new pg.Pool({ connectionString: native.url("souqak_app"), max: 2 });
  database = createDatabase(pool);

  const own = [a.id, store];
  await change("INSERT INTO souqak.stores (id, active) VALUES ($1,true)", [store]);
  await change("INSERT INTO souqak.stores (id, active, kind, label) VALUES ('listed-supplier',true,'supplier','Sample')");
  await change("INSERT INTO souqak.identities (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [a.id]);
  const giveMembership = () => change(`INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)
    ON CONFLICT (user_id, merchant_id) DO UPDATE SET active=true, permissions=excluded.permissions`, [...own, homeRights]);
  const giveDirectory = () => change("INSERT INTO directory.entitlements VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [...own, action]);
  await giveMembership();
  await giveDirectory();
  await change("INSERT INTO dashboard.entitlements VALUES ($1,$2,'vendor','home')", own);
  await change("INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ('listed-supplier','supplier',$1::jsonb,true)",
    [JSON.stringify(profile)]);
  await change("UPDATE directory.profiles SET listed=true, approved_revision=revision WHERE merchant_id='listed-supplier'");

  const without = right => () => change(
    "UPDATE souqak.memberships SET permissions=array_remove(permissions,$3) WHERE user_id=$1 AND merchant_id=$2", [...own, right]);
  const restore = async () => { await giveMembership(); await giveDirectory(); };

  /** Reads as the page does. `after` runs once, on another connection, when that many snapshots have been taken, and
   * `afterRights` when the rights have been asked for the first time. */
  async function read(rights, { snapshots = 0, after, afterRights } = {}) {
    let taken = 0, asked = 0;
    const source = { ...database, transaction: (who, work, options) => database.transaction(who, query => work(async (sql, values) => {
      const answer = await query(sql, values);
      if (sql.includes("directory.snapshot") && ++taken === snapshots) await after();
      if (afterRights && sql.includes("souqak.allowed") && ++asked === 1) await afterRights();
      return answer;
    }), options) };
    const selected = { accountId: a.id, merchantId: store, membershipVersion: "request" };
    const service = createDirectoryService({ resolveSelection: () => selected }, source, rights);
    const once = async () => (await service("request", "request", { action }))?.items.map(({ id }) => id) ?? null;
    const first = await once();
    const answers = first ? [first] : [first, await once()];
    if (snapshots) assert.ok(taken >= snapshots, "the change came during the read");
    if (afterRights) assert.ok(asked, "the change came after the rights were asked");
    return answers;
  }
  const all = [[profile.id]];
  const refused = [null, null];

  await t.test("with every right the directory is there", async () => {
    assert.deepEqual(await read(homeRights), all);
  });

  const withdrawals = {
    "the directory right": () => change("DELETE FROM directory.entitlements WHERE user_id=$1 AND merchant_id=$2", own),
    "vendor.order.read": without("vendor.order.read"),
    "vendor.catalog.read": without("vendor.catalog.read"),
    "the membership": () => change("UPDATE souqak.memberships SET active=false WHERE user_id=$1 AND merchant_id=$2", own),
  };
  for (const [name, withdraw] of Object.entries(withdrawals)) {
    await t.test(name + " withdrawn before the read", async () => {
      await withdraw();
      assert.deepEqual(await read(homeRights), refused);
      await restore();
      assert.deepEqual(await read(homeRights), all, "restored");
    });
    await t.test(name + " withdrawn between the two snapshots, also when it is read again", async () => {
      assert.deepEqual(await read(homeRights, { snapshots: 1, after: withdraw }), refused);
      await restore();
    });
  }

  for (const rights of [homeRights, homeRights.toReversed()]) {
    await t.test(`${rights[0]} exchanged for ${rights[1]} during the check was never both`, async () => {
      const holdOnly = right => change("UPDATE souqak.memberships SET permissions=$3 WHERE user_id=$1 AND merchant_id=$2", [...own, [right]]);
      await holdOnly(rights[0]);
      assert.deepEqual(await read(rights, { afterRights: () => holdOnly(rights[1]) }), refused);
      await restore();
      assert.deepEqual(await read(rights), all, "restored");
    });
  }

  for (const right of homeRights) {
    await t.test(right + " withdrawn after the last snapshot", async () => {
      assert.deepEqual(await read(homeRights, { snapshots: 2, after: without(right) }), refused);
      await restore();
    });
    await t.test("a caller that asks for no more rights is not changed by " + right, async () => {
      await without(right)();
      assert.deepEqual(await read(undefined), all);
      await restore();
    });
  }
});
