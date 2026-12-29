// SUP-016 on a real PostgreSQL 17, with connections side by side: a draft for a factory and the withdrawal of the right to the
// factories have a definite order. Nothing here waits for a time: each side goes on when the database says that the other one waits.
// SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/supplier-factory-create-native.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { changeManufacturing } from "../lib/server/manufacturing.ts";
import { addManufacturing, factoryWork, noWork, rights, shop } from "./fixtures/manufacturing-stores.mjs";
import { openTestPeople } from "./fixtures/test-people.mjs";

test("a draft for a factory and a withdrawal at the same time", { timeout: 240_000 }, async t => {
  const native = process.env.SOUQAK_PG_BIN;
  assert.ok(native, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const { as, addPerson, database, close } = await openTestPeople({ origin: "http://127.0.0.1:3000", native });
  t.after(close);
  const admin = (sql, values) => as(null, sql, values), { join } = await addManufacturing(admin);
  const { accountId } = await addPerson("maker");
  await join(accountId);
  const memberships = [{ userId: accountId, merchantId: shop, active: true, permissions: rights }];
  const scope = { personId: accountId, businessId: shop };
  const actor = query => ({ accountId, merchantId: shop, memberships, query });
  /** One click, in a transaction of its own as in the app. */
  const click = (id, input) => changeManufacturing("supplier", actor((sql, values) => database.transaction(scope, query => query(sql, values))), id, { key: randomUUID(), ...input });
  const bound = { factories: ["sand-loom"], sku: "ONE" };
  const drafts = async () => (await admin("SELECT coalesce(jsonb_object_agg(id, jsonb_build_array(revision, factories)), '{}') AS all FROM manufacturing.requests"))[0].all;
  const until = async (sql, values) => {
    for (const end = Date.now() + 20_000; !(await admin(`SELECT (${sql}) AS yes`, values))[0].yes; await delay(20)) assert.ok(Date.now() < end, "nobody waits: " + sql);
  };
  const giveBack = async () => {
    await admin("INSERT INTO dashboard.entitlements VALUES ($1,$2,'supplier','home') ON CONFLICT DO NOTHING", [accountId, shop]);
    await admin("INSERT INTO directory.entitlements VALUES ($1,$2,'supplier.factories.read') ON CONFLICT DO NOTHING", [accountId, shop]);
    await admin("UPDATE souqak.memberships SET active=true, permissions=$3 WHERE user_id=$1 AND merchant_id=$2", [accountId, shop, rights]);
  };
  const where = `WHERE user_id='${accountId}' AND merchant_id='${shop}'`;
  const ways = {
    "the right to the factories": `DELETE FROM directory.entitlements ${where};`,
    "the home page that it needs": `DELETE FROM dashboard.entitlements ${where};`,
    "the whole membership": `UPDATE souqak.memberships SET active=false ${where};`,
  };
  /** Withdraws, and ends only when somebody waits for it. `after` runs then, in the same transaction. */
  const holding = async (work, after = "") => {
    const mark = "held " + randomUUID();
    const done = admin(`DO $held$ BEGIN /* ${mark} */ ${work}
      FOR n IN 1..1000 LOOP
        EXIT WHEN EXISTS (SELECT FROM pg_locks l WHERE NOT l.granted AND pg_backend_pid() = ANY(pg_blocking_pids(l.pid)));
        PERFORM pg_sleep(0.02);
        IF n = 1000 THEN RAISE EXCEPTION 'nobody waited'; END IF;
      END LOOP; ${after} END $held$`).then(() => null, error => error);
    await until("SELECT EXISTS (SELECT FROM pg_stat_activity WHERE wait_event='PgSleep' AND query LIKE '%' || $1 || '%' AND pid <> pg_backend_pid())", [mark]);
    return { done };
  };

  for (const [name, work] of Object.entries(ways)) {
    await t.test(`${name} is withdrawn first: the write waits, is refused and leaves nothing`, async () => {
      const { value: draft } = await click(null, { sku: "OLD" });
      for (const [id, input] of [[null, bound], [draft.id, { ...bound, action: "edit", revision: draft.revision }]]) {
        const before = await drafts(), { done } = await holding(work), answer = await click(id, input);
        assert.deepEqual([answer, await done], [{ ok: false, code: "denied" }, null]);
        assert.deepEqual(await drafts(), before);
        await giveBack();
      }
    });
    await t.test(`${name} is withdrawn second: it waits for the write, and counts for the next one`, async () => {
      const before = Object.keys(await drafts()).length;
      let done;
      await database.transaction(scope, async query => {
        assert.ok((await changeManufacturing("supplier", actor(query), null, { key: randomUUID(), ...bound })).ok);
        done = admin(work);
        await until("SELECT EXISTS (SELECT FROM pg_locks WHERE NOT granted)");
      });
      await done;
      assert.equal(Object.keys(await drafts()).length, before + 1);
      assert.equal((await click(null, bound)).code, "denied");
      assert.equal(Object.keys(await drafts()).length, before + 1);
      await giveBack();
    });
  }

  await t.test("a withdrawal that is taken back leaves the write as it was", async () => {
    const { done } = await holding(ways["the right to the factories"], "RAISE EXCEPTION 'taken back';");
    const answer = await click(null, bound);
    assert.match((await done).message, /taken back/);
    assert.ok(answer.ok);
  });

  await t.test("what binds no new factory goes on beside another writer, and without the right", async () => {
    const { value: draft } = await click(null, bound);
    let edited, free;
    await database.transaction(scope, async query => {
      // This transaction holds the rows as a writer does; nobody else is kept out by it.
      assert.ok((await changeManufacturing("supplier", actor(query), null, { key: randomUUID(), ...bound })).ok);
      [edited, free] = await Promise.all([click(draft.id, { ...bound, action: "edit", revision: draft.revision, sku: "TWO" }), click(null, { sku: "FREE" })]);
    });
    assert.ok(edited.ok && free.ok);
    await admin(ways["the right to the factories"]);
    assert.ok((await click(draft.id, { ...bound, action: "edit", revision: edited.value.revision, sku: "THREE" })).ok);
    await giveBack();
  });

  await t.test("in the opposite order one of the two is stopped, and a stopped write leaves nothing and can be repeated", async () => {
    const before = await drafts(), key = randomUUID();
    const { done } = await holding(ways["the right to the factories"], ways["the whole membership"]);
    const answer = await click(null, { ...bound, key }), stopped = await done;
    if (stopped) { assert.equal(stopped.code, "40P01"); assert.ok(answer.ok); }
    else { assert.ok(["unavailable", "denied"].includes(answer.code)); assert.deepEqual(await drafts(), before); }
    await giveBack();
    assert.ok((await click(null, { ...bound, key })).ok);
    assert.equal(Object.keys(await drafts()).length, Object.keys(before).length + 1, "one draft for one click");
  });

  await t.test("the same click twice at once is one draft", async () => {
    const before = Object.keys(await drafts()).length, key = randomUUID();
    const both = await Promise.all([click(null, { ...bound, key }), click(null, { ...bound, key })]);
    assert.ok(both.every(({ ok }) => ok));
    assert.equal(both[0].value.id, both[1].value.id);
    assert.equal(Object.keys(await drafts()).length, before + 1);
  });

  await t.test("the app can call only the guarded function", async () => {
    const [row] = await admin(`SELECT has_function_privilege('souqak_app', 'manufacturing.change_request(text,uuid,uuid,text,bigint,jsonb)', 'EXECUTE') AS guarded,
      has_function_privilege('souqak_app', 'manufacturing.change_request_without_directory(text,uuid,uuid,text,bigint,jsonb)', 'EXECUTE') AS inner,
      has_function_privilege('souqak_app', 'manufacturing.may_name_factories(text)', 'EXECUTE') AS asked`);
    assert.deepEqual(row, { guarded: true, inner: false, asked: false });
  });

  assert.deepEqual((await admin(factoryWork))[0], noWork);
});
