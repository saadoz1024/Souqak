// Permission names on embedded PostgreSQL. Run with: node --test tests/permissions.mjs
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { privateActions, shopperActions, staffActions } from "../lib/membership.ts";

// What a membership could hold before the table existed.
const old = [
  "vendor.catalog.read", "vendor.catalog.publish", "supplier.order.read", "supplier.document.read",
  "investor.metrics.read", "factory.request.read", "factory.attachment.read",
];
// Asked only of the team record on the server. Whoever adds it to the table removes it here.
const serverOnly = ["vendor.team.invite"];

test("permission names", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE migrator; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_accounts; CREATE ROLE sq_app; CREATE ROLE outsider;
    CREATE ROLE app_login IN ROLE sq_app;
    GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
    GRANT sq_publish TO migrator WITH INHERIT FALSE, SET TRUE;
    DO $$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO migrator', current_database()); END $$`);
  const folder = new URL("../db/migrations/", import.meta.url);
  const files = (await readdir(folder)).filter(name => name.endsWith(".sql")).sort();
  async function migrate(names) {
    await db.exec("SET ROLE migrator");
    for (const name of names) await db.exec(await readFile(new URL(name, folder), "utf8"));
    await db.exec("RESET ROLE");
  }

  // What lib/server/db.ts does: one shared login, the person and store set for one transaction.
  async function as(person, store, sql, values) {
    await db.exec("SET SESSION AUTHORIZATION app_login");
    try {
      return await db.transaction(async tx => {
        await tx.query("SELECT set_config('souqak.person_id',$1,true), set_config('souqak.merchant_id',$2,true)",
          [person, store]);
        return (await tx.query(sql, values)).rows;
      });
    } finally {
      await db.exec("SET SESSION AUTHORIZATION postgres");
    }
  }
  const names = async kind => (await db.query(
    `SELECT name FROM souqak.permissions WHERE kind=$1 ORDER BY name COLLATE "C"`, [kind])).rows.map(row => row.name);

  // Members from before this change: one for each old name, and one of every other sort.
  const at = files.indexOf("2026-12-24-02-permissions.sql");
  await migrate(files.slice(0, at));
  await db.exec("INSERT INTO souqak.stores VALUES ('shop-a',true),('shop-b',true),('closed',false)");
  const members = [
    ...old.map(name => [name.replaceAll(".", "-"), "shop-a", true, [name]]),
    ["everything", "shop-a", true, old], ["everything", "closed", true, old],
    ["nothing", "shop-a", true, []], ["ended", "shop-a", false, old], ["elsewhere", "shop-b", true, old],
  ];
  for (const [person, ...membership] of members) {
    await db.query("INSERT INTO souqak.identities (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [person]);
    await db.query("INSERT INTO souqak.memberships VALUES ($1,$2,$3,$4)", [person, ...membership]);
  }
  async function access() {
    const found = { rows: (await db.query("SELECT * FROM souqak.memberships ORDER BY user_id, merchant_id")).rows };
    for (const person of new Set(members.map(member => member[0])))
      for (const store of ["shop-a", "shop-b", "closed"])
        found[`${person} in ${store}`] = (await as(person, store,
          "SELECT name FROM unnest($1::text[]) AS name WHERE souqak.allowed($2, name)", [old, store])).map(row => row.name);
    return found;
  }
  const before = await access();
  await migrate([files[at]]);
  const filled = { business: await names("business"), shopper: await names("shopper"), staff: await names("staff") };
  await migrate(files.slice(at + 1));

  await t.test("the table starts with the seven old names and one for shoppers", () => {
    assert.deepEqual(filled, { business: old.toSorted(), shopper: ["shopper.basket.own"], staff: [] });
  });

  await t.test("nobody's access changes, nobody receives a new name and nobody is staff", async () => {
    for (const name of old) assert.deepEqual(before[name.replaceAll(".", "-") + " in shop-a"], [name]);
    assert.deepEqual(before["everything in shop-a"], old);
    assert.deepEqual(before["everything in closed"], old.filter(name => name !== "vendor.catalog.publish"));
    for (const none of ["everything in shop-b", "nothing in shop-a", "ended in shop-a", "elsewhere in shop-a"])
      assert.deepEqual(before[none], [], none);
    assert.deepEqual(await access(), before);
    assert.deepEqual((await db.query("SELECT user_id FROM souqak.staff")).rows, []);
  });

  await t.test("every name is both on the server and in the table", async () => {
    assert.deepEqual([...privateActions].sort(), [...await names("business"), ...serverOnly].sort());
    assert.deepEqual([...shopperActions].sort(), await names("shopper"));
    assert.deepEqual([...staffActions].sort(), await names("staff"));
  });

  await t.test("a membership holds only known business names", async () => {
    const add = list => db.query("INSERT INTO souqak.memberships VALUES ('nothing','shop-b',true,$1)", [list]);
    const change = list => db.query("UPDATE souqak.memberships SET permissions=$1 WHERE user_id='nothing'", [list]);
    for (const list of [
      ["vendor.catalog.erase"], ["shopper.basket.own"], ["vendor.catalog.read", "shopper.basket.own"],
      ["vendor.catalog.read", null], ["Vendor.catalog.read"], ["vendor.catalog.read "], [""],
    ]) for (const write of [add, change]) await assert.rejects(write(list), { code: "23514" }, JSON.stringify(list));
    await assert.rejects(db.exec(`UPDATE souqak.memberships
      SET permissions='{{vendor.catalog.read},{vendor.catalog.publish}}' WHERE user_id='nothing'`), { code: "23514" });
    assert.deepEqual((await db.query("SELECT merchant_id, permissions FROM souqak.memberships WHERE user_id='nothing'")).rows,
      [{ merchant_id: "shop-a", permissions: [] }]);
    for (const list of [await names("business"), ["vendor.catalog.read", "vendor.catalog.read"], []]) await change(list);
  });

  const may = async (gate, person, name, store = null) =>
    (await as(person, store, `SELECT souqak.${gate}($1) AS ok`, [name]))[0].ok;

  await t.test("only a known person holds a shopper name, and no other name", async () => {
    await db.exec("INSERT INTO souqak.identities (user_id) VALUES ('shopper')");
    const asks = (person, name) => may("shopper_allowed", person, name);
    for (const name of await names("shopper")) {
      assert.equal(await asks("shopper", name), true, name);
      for (const person of [null, "", "nobody"]) assert.equal(await asks(person, name), false, `${person} ${name}`);
    }
    for (const name of [...await names("business"), "shopper.basket", "shopper.basket.erase", "", null])
      assert.equal(await asks("everything", name), false, String(name));
  });

  await t.test("only an active staff member holds a staff name, and only the ones granted", async () => {
    const [read, write] = ["souqak.example.read", "souqak.example.write"];
    await db.exec(`INSERT INTO souqak.permissions VALUES ('${read}','staff'),('${write}','staff');
      INSERT INTO souqak.identities (user_id) VALUES ('helper'),('former');
      INSERT INTO souqak.staff VALUES ('helper',true,'{${read}}'),('former',false,'{${read}}')`);
    for (const store of [null, "shop-a"]) assert.equal(await may("staff_allowed", "helper", read, store), true);
    // "everything" owns a store and holds every business name there.
    for (const [person, name] of [["helper", write], ["helper", "vendor.catalog.read"], ["helper", "shopper.basket.own"],
      ["helper", "souqak.example.erase"], ["helper", ""], ["helper", null], ["former", read], ["shopper", read],
      ["everything", read], ["everything", "vendor.catalog.read"], ["nobody", read], ["", read], [null, read]])
      assert.equal(await may("staff_allowed", person, name, "shop-a"), false, `${person} ${name}`);
    assert.deepEqual(await as("helper", "shop-a", "SELECT name FROM unnest($1::text[]) AS name WHERE souqak.allowed('shop-a', name)",
      [[read, ...await names("business")]]), [], "staff rights open no store");

    const staff = list => db.query("UPDATE souqak.staff SET permissions=$1 WHERE user_id='helper'", [list]);
    const enter = list => db.query("INSERT INTO souqak.staff VALUES ('shopper',true,$1)", [list]);
    for (const list of [["vendor.catalog.read"], ["shopper.basket.own"], [read, "vendor.catalog.read"], ["souqak.example.erase"], [null]])
      for (const put of [staff, enter]) await assert.rejects(put(list), { code: "23514" }, JSON.stringify(list));
    await assert.rejects(db.exec(`UPDATE souqak.staff SET permissions='{{${read}},{${write}}}'`), { code: "23514" });
    await assert.rejects(db.query("INSERT INTO souqak.staff VALUES ('nobody',true,'{}')"), { code: "23503" });
    for (const list of [[read], ["vendor.catalog.read", read]])
      await assert.rejects(db.query("UPDATE souqak.memberships SET permissions=$1 WHERE user_id='nothing'", [list]), { code: "23514" });
    await staff([read, write]);
    assert.equal(await may("staff_allowed", "helper", write), true);
    // The kind is asked again at every check, not only when a name is granted.
    await db.exec(`UPDATE souqak.permissions SET kind='business' WHERE name='${write}'`);
    assert.equal(await may("staff_allowed", "helper", write), false);
  });

  await t.test("no app role reaches the tables, and each gate has one role", async () => {
    const roles = ["sq_guest", "sq_member", "sq_publish", "sq_accounts", "outsider", "sq_shopper", "app_login"];
    for (const table of ["souqak.permissions", "souqak.staff"]) {
      const { rows } = await db.query(`SELECT role FROM unnest($1::text[]) AS role
        WHERE has_any_column_privilege(role, $2, 'SELECT, INSERT, UPDATE, REFERENCES')
          OR has_table_privilege(role, $2, 'DELETE, TRUNCATE, TRIGGER')`, [roles, table]);
      assert.deepEqual(rows, [], table);
      assert.deepEqual((await db.query("SELECT relrowsecurity AS on FROM pg_class WHERE oid=$1::regclass", [table])).rows, [{ on: true }]);
    }
    for (const [gate, role] of [["shopper_allowed", "sq_shopper"], ["staff_allowed", "sq_member"]]) {
      const { rows } = await db.query(`SELECT role FROM unnest($1::text[]) AS role
        WHERE has_function_privilege(role, 'souqak.' || $2 || '(text)', 'EXECUTE')`, [roles, gate]);
      assert.deepEqual(rows.map(row => row.role), [role, "app_login"], gate);
    }
    for (const sql of ["SELECT name FROM souqak.permissions", "DELETE FROM souqak.permissions",
      "INSERT INTO souqak.permissions VALUES ('vendor.example.write','business')",
      "SELECT user_id FROM souqak.staff", "UPDATE souqak.staff SET active=true", "DELETE FROM souqak.staff",
      "INSERT INTO souqak.staff VALUES ('everything',true,'{}')"])
      for (const person of ["everything", "helper"]) await assert.rejects(as(person, "shop-a", sql), { code: "42501" }, sql);
  });

  await t.test("later pieces add names without erasing each other's", async () => {
    const add = (name, kind = "business") => db.query("INSERT INTO souqak.permissions (name, kind) VALUES ($1,$2)", [name, kind]);
    await add("vendor.first-piece.write");
    await add("vendor.second-piece.write");
    await db.query("UPDATE souqak.memberships SET permissions=$1 WHERE user_id='nothing'",
      [["vendor.first-piece.write", "vendor.second-piece.write", ...old]]);
    await assert.rejects(add("vendor.first-piece.write", "shopper"), { code: "23505" });
    await assert.rejects(add("vendor.third.write", "admin"), { code: "23514" });
    for (const name of ["vendor", "Vendor.third.write", "vendor.third.", ".third", "vendor..write", "vendor.*", "vendor.third.write\n"])
      await assert.rejects(add(name), { code: "23514" }, name);
    // The old way of adding a name fails, so it cannot replace the list any more.
    await assert.rejects(db.exec("ALTER TABLE souqak.memberships DROP CONSTRAINT memberships_permissions_check"),
      { code: "42704" });
  });
});
