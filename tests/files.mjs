// The files table and its functions on embedded PostgreSQL. Run with: node --test tests/files.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const catalog = ["vendor.catalog.read", "vendor.catalog.write", "vendor.catalog.publish"];
// A store and rights there, or nothing for people without a store.
const people = {
  owner: ["shop-a", [...catalog, "business.document.read", "business.document.write"]],
  writer: ["shop-a", ["vendor.catalog.read", "vendor.catalog.write"]],
  reader: ["shop-a", ["vendor.catalog.read"]],
  other: ["shop-b", catalog],
  applicant: [], stranger: [], reviewer: [],
};

test("files in the database", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE migrator; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_worker; CREATE ROLE sq_payments; CREATE ROLE sq_accounts; CREATE ROLE sq_app; CREATE ROLE app_login IN ROLE sq_app;
    CREATE ROLE sq_scanner; CREATE ROLE scan_login IN ROLE sq_scanner;
    GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
    GRANT sq_publish TO migrator WITH INHERIT FALSE, SET TRUE;`);
  const { rows: [{ name: database }] } = await db.query("SELECT current_database() AS name");
  await db.exec(`ALTER DATABASE ${database} OWNER TO migrator; SET ROLE migrator`);
  const folder = new URL("../db/migrations/", import.meta.url);
  const names = (await readdir(folder)).filter(name => name.endsWith(".sql")).sort();
  for (const name of names) await db.exec(await readFile(new URL(name, folder), "utf8"));
  // The scanner's own login, with exactly the grants that the migration names.
  await db.exec(`
    GRANT USAGE ON SCHEMA souqak TO sq_scanner;
    GRANT EXECUTE ON FUNCTION souqak.next_file_scans(integer), souqak.set_scan_result(uuid,text) TO sq_scanner;
    RESET ROLE; INSERT INTO souqak.stores VALUES ('shop-a',true),('shop-b',true)`);
  for (const [name, [store, permissions]] of Object.entries(people)) {
    await db.query("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
    if (store) await db.query("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [name, store, permissions]);
  }
  await db.query(`INSERT INTO souqak.products VALUES
    ('cup','shop-a','cup',false,'a','b','c','d','cat','brand',101,110,4,'store',7)`);

  // One shared app login. The person and the active business are set for one transaction.
  async function as(name, call, values = [], business = people[name]?.[0] ?? "") {
    await db.exec("SET SESSION AUTHORIZATION app_login");
    try {
      return await db.transaction(async tx => {
        await tx.query("SELECT set_config('souqak.person_id',$1,true), set_config('souqak.merchant_id',$2,true)",
          [name ?? "", business]);
        return (await tx.query(`SELECT souqak.${call} AS answer`, values)).rows[0].answer;
      });
    } finally {
      await db.exec("SET SESSION AUTHORIZATION postgres");
    }
  }
  const picture = (extra = {}) => ({ name: "cup.png", mediaType: "image/png", bytes: 1000, width: 600, height: 600,
    sha256: "a".repeat(64), ...extra });
  async function upload(name, parent = null,
    { click = randomUUID(), purpose = "product-picture", content = picture(), store = "shop-a" } = {}) {
    const key = randomUUID();
    const begun = await as(name, "begin_upload($1,$2,$3,$4,$5,$6)", [key, click, store, purpose, parent, content.bytes]);
    if (begun.outcome !== "ok" || begun.file) return begun;
    return as(name, "finish_upload($1,$2,$3,$4,$5,$6,$7)", [key, click, store, purpose, parent, `f-${randomUUID()}`, content]);
  }
  // No server code asks this yet, so the app holds no right to it. The owner of the database asks here.
  const pictures = async slug => (await db.query("SELECT souqak.product_pictures($1) AS answer", [slug])).rows[0].answer;
  const open = async (name, id) => (await as(name, "open_file($1)", [id])).outcome;
  async function scanner(call, values) {
    await db.exec("SET SESSION AUTHORIZATION scan_login");
    try {
      return (await db.query(`SELECT souqak.${call} AS answer`, values)).rows[0].answer;
    } finally {
      await db.exec("SET SESSION AUTHORIZATION postgres");
    }
  }
  const keyOf = async id => (await db.query("SELECT storage_key FROM souqak.files WHERE id=$1", [id])).rows[0].storage_key;
  const scan = async (id, result = "clean") => scanner("set_scan_result($1,$2)", [await keyOf(id), result]);
  // Every function that the migration of this piece makes.
  const declared = async () => (await readFile(new URL("2026-12-24-12-shared-files.sql", folder), "utf8"))
    .matchAll(/^CREATE FUNCTION souqak\.(\w+)/gm).map(([, name]) => name);
  const count = async sql => Number((await db.query(`SELECT count(*) FROM souqak.${sql}`)).rows[0].count);

  let main;
  await t.test("a stored upload is a file, and a double click saves one", async () => {
    const click = randomUUID();
    main = (await upload("owner", "cup", { click })).file;
    assert.equal(main.revision, "1");
    assert.equal((await upload("owner", "cup", { click })).file.id, main.id);
    assert.equal(await count("files"), 1);
    assert.equal(await count("file_leftovers"), 0);
  });

  await t.test("nobody opens a file before the scan calls it clean, not even its owner", async () => {
    await db.exec("UPDATE souqak.products SET published=true WHERE id='cup'");
    const waiting = await as("owner", "open_file($1)", [main.id]);
    const { name, bytes, scan: state } = waiting.file;
    assert.deepEqual([waiting.outcome, name, bytes, state], ["waiting", "cup.png", 1000, "waiting"]);
    // "store" is the owner, which only the server reads. It sends "file" alone (tests/files.test.ts).
    assert.deepEqual(Object.keys(waiting).sort(), ["file", "outcome", "permissions", "public", "store"], "no way to the content");
    assert.ok(!("store" in waiting.file));
    assert.equal(await open(null, main.id), "missing", "guests do not even see the name");
    assert.deepEqual(await pictures("cup"), []);

    const bad = (await upload("owner", "cup")).file;
    assert.equal(await scan(bad.id, "refused"), true);
    for (const name of ["owner", "writer", "reader"]) {
      const answer = await as(name, "open_file($1)", [bad.id]);
      assert.deepEqual([answer.outcome, answer.file.scan, answer.storageKey], ["refused", "refused", undefined], name);
    }
    for (const name of ["other", null]) assert.equal(await open(name, bad.id), "missing", String(name));
    assert.equal(await scan(bad.id, "clean"), false, "a refusal is final");
    assert.equal(await open("owner", bad.id), "refused");
    assert.deepEqual(await pictures("cup"), []);
    assert.equal((await as("owner", "delete_file($1,1)", [bad.id])).outcome, "ok");

    assert.equal(await scan(main.id), true);
    assert.equal(await open("owner", main.id), "ok");
    await db.exec("UPDATE souqak.products SET published=false WHERE id='cup'; DELETE FROM souqak.file_leftovers");
  });

  await t.test("no role of the app can change the scan state", async () => {
    const bad = (await upload("owner")).file;
    const key = await keyOf(bad.id);
    for (const [call, values] of [["set_scan_result($1,'clean')", [key]], ["next_file_scans(10)", []]])
      for (const name of ["owner", null]) await assert.rejects(as(name, call, values), { code: "42501" }, call);
    await db.exec("SET SESSION AUTHORIZATION app_login");
    for (const sql of ["UPDATE souqak.files SET scan='clean'", "SELECT scan, storage_key FROM souqak.files",
      "UPDATE souqak.file_purposes SET public=true", "SET ROLE sq_scanner"])
      await assert.rejects(db.exec(sql), { code: "42501" }, sql);
    await db.exec("SET SESSION AUTHORIZATION postgres");
    const roles = ["sq_guest", "sq_member", "sq_shopper", "sq_accounts", "sq_publish", "sq_app", "app_login"];
    const { rows } = await db.query(`SELECT role FROM unnest($1::text[]) AS role
      WHERE has_function_privilege(role, 'souqak.set_scan_result(uuid,text)', 'EXECUTE')
        OR has_function_privilege(role, 'souqak.next_file_scans(integer)', 'EXECUTE')
        OR has_any_column_privilege(role, 'souqak.files', 'SELECT, INSERT, UPDATE, REFERENCES')
        OR has_table_privilege(role, 'souqak.files', 'DELETE, TRUNCATE, TRIGGER')`, [roles]);
    assert.deepEqual(rows, []);
    assert.equal(await open("owner", bad.id), "waiting");

    // The scanner itself reaches the two functions and nothing else.
    for (const call of ["open_file($1)", "delete_file($1,1)"]) await assert.rejects(scanner(call, [bad.id]), { code: "42501" });
    await assert.rejects(scanner("set_scan_result($1,'waiting')", [key]), { code: "22023" });
    assert.deepEqual(await scanner("next_file_scans(10)"), [key]);
    assert.deepEqual(await scanner("next_file_scans(10)"), [], "handed out once");
    await db.exec("UPDATE souqak.files SET scan_due=now()");
    assert.deepEqual(await scanner("next_file_scans(10)"), [key], "and again when no result came");

    // A result is for the content that was scanned. The next content waits for its own.
    const next = (await upload("owner")).file;
    assert.equal((await as("owner", "replace_file($1,1,$2)", [bad.id, next.id])).outcome, "ok");
    assert.equal(await scanner("set_scan_result($1,'clean')", [key]), false);
    assert.equal(await open("owner", bad.id), "waiting");
    const poisoned = (await upload("owner")).file;
    await scan(poisoned.id, "refused");
    assert.equal((await as("owner", "replace_file($1,2,$2)", [bad.id, poisoned.id])).outcome, "refused");
    assert.equal((await as("owner", "arrange_files('shop-a','product-picture','cup',$1,$2)",
      [[main.id, poisoned.id], [1, 1]])).outcome, "refused");
    for (const [id, revision] of [[bad.id, 2], [poisoned.id, 1]])
      assert.equal((await as("owner", "delete_file($1,$2)", [id, revision])).outcome, "ok");
    await db.exec("DELETE FROM souqak.file_leftovers");
  });

  await t.test("other stores, guests and members without the permission are refused", async () => {
    assert.equal((await upload("reader", "cup")).outcome, "denied");
    assert.equal((await upload("other", "cup")).outcome, "denied");
    assert.equal(await open("reader", main.id), "ok");
    for (const name of ["other", null]) assert.equal(await open(name, main.id), "missing");
    assert.equal((await as("other", "delete_file($1,1)", [main.id])).outcome, "missing");
    assert.equal((await as("reader", "delete_file($1,1)", [main.id])).outcome, "denied");
    assert.equal((await as("writer", "read_files('shop-a','store-document','x')")).outcome, "denied");
    await assert.rejects(as("owner", "attach_files('shop-a','product-picture','cup','{}')"), /permission denied/);
  });

  await t.test("a picture is public only while its product is published", async () => {
    assert.deepEqual(await pictures("cup"), []);
    await db.exec("UPDATE souqak.products SET published=true WHERE id='cup'");
    assert.equal(await open(null, main.id), "ok");
    assert.deepEqual((await pictures("cup")).map(p => p.id), [main.id]);
    assert.equal((await upload("writer", "cup")).outcome, "denied", "changing a published product needs publish");
    await db.exec("UPDATE souqak.products SET published=false WHERE id='cup'");
    assert.equal(await open(null, main.id), "missing");
  });

  await t.test("pictures of a supplier's published product are not public", async () => {
    await db.exec(`INSERT INTO souqak.stores (id, active, kind) VALUES ('shop-s',true,'supplier');
      INSERT INTO souqak.identities (user_id) VALUES ('maker'),('misfit');
      INSERT INTO souqak.memberships VALUES
        ('maker','shop-s',true,'{supplier.catalog.read,supplier.catalog.write,supplier.catalog.publish}'),
        ('misfit','shop-s',true,'{vendor.catalog.read,vendor.catalog.write,vendor.catalog.publish}');
      INSERT INTO souqak.products VALUES
        ('bolt','shop-s','bolt',true,'a','b','c','d','cat','brand',101,110,4,'store',7)`);
    for (const parent of ["bolt", null]) {
      const { outcome } = await as("misfit", "begin_upload($1,$2,'shop-s','product-picture',$3,1000)",
        [randomUUID(), randomUUID(), parent], "shop-s");
      assert.equal(outcome, "denied", "a vendor's rights open no supplier's store");
    }
    const [key, click] = [randomUUID(), randomUUID()];
    await as("maker", "begin_upload($1,$2,'shop-s','product-picture','bolt',1000)", [key, click], "shop-s");
    const { file } = await as("maker", "finish_upload($1,$2,'shop-s','product-picture','bolt',$3,$4)",
      [key, click, `f-${randomUUID()}`, picture()], "shop-s");
    await scan(file.id);
    const seen = async (name, business) => (await as(name, "open_file($1)", [file.id], business)).outcome;
    assert.equal(await seen("maker", "shop-s"), "ok");
    assert.equal(await seen("misfit", "shop-s"), "missing");
    for (const name of [null, "applicant", "owner"]) {
      assert.equal(await open(name, file.id), "missing", String(name));
    }
    assert.deepEqual(await pictures("bolt"), []);
    await db.exec("DELETE FROM souqak.products WHERE id='bolt'; DELETE FROM souqak.file_leftovers");
  });

  await t.test("new pictures need a new approval, and nobody approves pictures they did not see", async () => {
    await db.exec(`INSERT INTO souqak.products VALUES
        ('mug','shop-a','mug',true,'a','b','c','d','cat','brand',101,110,4,'store',7);
      INSERT INTO souqak.identities (user_id) VALUES ('judge');
      INSERT INTO souqak.staff VALUES ('judge',true,'{staff.listing.review}')`);
    const turn = on => db.query("INSERT INTO souqak.listing_review_switch (is_on, actor) VALUES ($1,'chief')", [on]);
    const state = async () => {
      const { rows: [{ published, waiting, revision }] } = await db.query("SELECT * FROM souqak.products WHERE id='mug'");
      return { is: published ? "published" : waiting ? "waiting" : "draft", revision: String(revision) };
    };
    const decide = (revision, seen = []) =>
      as("judge", "decide_listing('mug',$1,true,NULL,$2)", [revision, seen.map(({ id }) => id)]);
    const files = async () => (await db.query(
      "SELECT id, revision FROM souqak.files WHERE parent_id='mug' ORDER BY position")).rows;
    const order = (name, wanted) => as(name, "arrange_files('shop-a','product-picture','mug',$1,$2)",
      [wanted.map(f => f.id), wanted.map(f => f.revision)]);
    const changes = {
      add: name => upload(name, "mug"),
      async replace(name) {
        const { file } = await upload(name);
        const [first] = await files();
        return as(name, "replace_file($1,$2,$3)", [first.id, first.revision, file.id]);
      },
      reorder: async name => order(name, (await files()).toReversed()),
      async remove(name) {
        const [first] = await files();
        return as(name, "delete_file($1,$2)", [first.id, first.revision]);
      },
    };
    for (let n = 0; n < 2; n += 1) assert.equal((await changes.add("owner")).outcome, "ok");
    assert.equal((await state()).is, "published", "without the switch nothing waits");
    await turn(true);
    for (const [step, change] of Object.entries(changes)) {
      assert.equal((await change("owner")).outcome, "ok", step);
      const seen = await state();
      assert.equal(seen.is, "waiting", step);
      assert.equal((await change("writer")).outcome, "denied", `${step} without the right to publish`);
      assert.deepEqual(await state(), seen, step);

      // The staff member looks at the product. Then its pictures change, and the decision comes.
      assert.equal((await change("owner")).outcome, "ok", step);
      const now = await state();
      assert.equal(now.is, "waiting", step);
      assert.deepEqual(await decide(seen.revision), { outcome: "stale", revision: now.revision }, step);
      assert.deepEqual(await state(), now, step);
      // A new picture is scanned first, and then somebody has to see it.
      const pictures = await files();
      if (step === "add" || step === "replace") {
        assert.equal((await decide(now.revision, pictures)).outcome, "not_ready", step);
        for (const { id } of pictures) await scan(id);
      }
      assert.equal((await decide(now.revision, pictures.slice(1))).outcome, "stale", step);
      assert.equal((await decide(now.revision, pictures)).outcome, "ok", step);
      assert.equal((await state()).is, "published", step);
    }
    const approved = await state();
    assert.equal((await order("owner", await files())).outcome, "ok");
    assert.equal((await upload("owner")).outcome, "ok");
    assert.deepEqual(await state(), approved, "the same order again and a draft change nothing");
    await turn(false);
    assert.equal((await changes.add("owner")).outcome, "ok");
    assert.deepEqual(await state(), approved, "the switch is off again");
    await db.exec(`DELETE FROM souqak.products WHERE id='mug'; DELETE FROM souqak.files WHERE parent_id IS NULL;
      DELETE FROM souqak.file_leftovers`);
  });

  await t.test("arrange, replace and delete keep versions and history", async () => {
    const draft = (await upload("writer")).file;
    assert.equal(await open("owner", draft.id), "missing", "a draft belongs to its uploader");
    const wanted = ["arrange_files('shop-a','product-picture','cup',$1,$2)", [[draft.id, main.id], [1, 1]]];
    const arranged = await as("writer", ...wanted);
    assert.deepEqual(arranged.files.map(f => f.id), [draft.id, main.id]);
    assert.equal((await as("writer", ...wanted)).outcome, "ok", "the same click again");
    const back = [[main.id, draft.id], [1, 1]];
    assert.equal((await as("owner", wanted[0], back)).outcome, "stale");

    const revision = arranged.files[1].revision;
    const next = (await upload("owner", null, { content: picture({ name: "new.png", bytes: 5 }) })).file;
    const replaced = await as("owner", "replace_file($1,$2,$3)", [main.id, revision, next.id]);
    assert.deepEqual([replaced.file.id, replaced.file.name], [main.id, "new.png"]);
    assert.equal((await as("owner", "replace_file($1,$2,$3)", [main.id, revision, next.id])).outcome, "ok");
    assert.equal((await as("owner", "delete_file($1,$2)", [main.id, revision])).outcome, "stale");
    assert.equal((await as("owner", "delete_file($1,$2)", [main.id, replaced.file.revision])).outcome, "ok");
    const { history } = await as("reader", "read_files('shop-a','product-picture','cup')");
    assert.deepEqual(history.filter(h => h.fileId === main.id).map(h => [h.action, h.actor]),
      [["delete", "owner"], ["replace", "owner"], ["move", "writer"], ["scan", null], ["add", "owner"]]);
    assert.equal(await count("file_leftovers"), 2, "both old contents wait to be cleaned");
    const keys = await as("owner", "next_file_cleaning(10)");
    assert.equal(keys.length, 2);
    for (const key of keys) await as("owner", "file_cleaned($1)", [key]);
    assert.equal(await count("file_leftovers"), 0);
  });

  await t.test("limits hold, and an abandoned upload cannot finish", async () => {
    assert.equal((await upload("owner", "cup", { content: picture({ bytes: 10485761 }) })).outcome, "too_large");
    assert.equal((await upload("owner", "cup", { content: picture({ width: 599 }) })).outcome, "too_small");
    assert.equal((await upload("owner", "cup", { content: picture({ mediaType: "application/pdf" }) })).outcome, "wrong_type");
    while (await count("files WHERE parent_id='cup'") < 8) assert.equal((await upload("owner", "cup")).outcome, "ok");
    assert.equal((await upload("owner", "cup")).outcome, "too_many");
    const key = randomUUID();
    await as("owner", "begin_upload($1,$2,'shop-a','store-document','documents',1)", [key, randomUUID()]);
    await db.exec("UPDATE souqak.file_leftovers SET due=now()");
    assert.ok((await as("owner", "next_file_cleaning(50)")).includes(key));
    const late = await as("owner", "finish_upload($1,$2,'shop-a','store-document','documents',$3,$4)",
      [key, randomUUID(), `f-${randomUUID()}`, picture()]);
    assert.equal(late.outcome, "expired");
  });

  const document = { purpose: "store-document" };
  await t.test("without a gate a store has one record, so the limit cannot be passed with invented ones", async () => {
    const { rows } = await db.query(`SELECT name FROM souqak.file_purposes WHERE owner_kind='store'
      AND gate IS NULL AND write_permissions <> '{}' AND max_owner_bytes IS NULL`);
    assert.deepEqual(rows, []);
    await db.exec("UPDATE souqak.file_purposes SET max_total_bytes=2500 WHERE name='store-document'");
    for (const parent of ["x1", "documents-2"]) assert.equal((await upload("owner", parent, document)).outcome, "denied");
    for (let n = 0; n < 2; n += 1) assert.equal((await upload("owner", "documents", document)).outcome, "ok");
    assert.equal((await upload("owner", "documents", document)).outcome, "full", "all files of the record together");
    await db.exec("UPDATE souqak.file_purposes SET max_total_bytes=5368709120, max_owner_bytes=2500 WHERE name='store-document'");
    assert.equal((await upload("owner", null, document)).outcome, "full", "drafts count for the store too");
    await db.exec("UPDATE souqak.file_purposes SET max_owner_bytes=5368709120 WHERE name='store-document'");
    await db.exec("SELECT souqak.delete_files_of('shop-a','store-document','documents')");
  });

  await t.test("uploads under way are counted for each person", async () => {
    await db.exec("DELETE FROM souqak.file_leftovers");
    const begin = (name, bytes = 1) => as(name, "begin_upload($1,$2,'shop-a','product-picture',NULL,$3)",
      [randomUUID(), randomUUID(), bytes]).then(answer => answer.outcome);
    for (let n = 0; n < 10; n += 1) assert.equal(await begin("owner"), "ok");
    assert.equal(await begin("owner"), "busy");
    assert.equal(await begin("writer"), "ok", "another person");
    await db.exec("UPDATE souqak.file_leftovers SET due=now()");
    assert.equal(await begin("owner"), "ok", "a broken upload does not count for ever");
    await db.exec("UPDATE souqak.file_leftovers SET bytes=134217727, due=now() + interval '1 hour' WHERE person_id='writer'");
    assert.equal(await begin("writer"), "ok");
    assert.equal(await begin("writer"), "busy", "too much at once");
    await db.exec("DELETE FROM souqak.file_leftovers");
  });

  await t.test("a wrong record, size or side is refused before anything is stored", async () => {
    const begin = (parent, size) => as("owner", "begin_upload($1,$2,'shop-a','store-document',$3,$4)",
      [randomUUID(), randomUUID(), parent, size]).then(answer => answer.outcome);
    for (const [parent, size] of [["Documents", 1], ["a--b", 1], ["a".repeat(129), 1], ["documents", null], [null, 0], [null, -5]])
      assert.equal(await begin(parent, size), "denied", `${parent} ${size}`);
    assert.equal(await count("file_leftovers"), 0);
    for (const sides of [{ width: null, height: null }, { width: 10000, height: null }, { width: null, height: 10000 }])
      assert.equal((await upload("owner", null, { content: picture(sides) })).outcome, "too_small", JSON.stringify(sides));
    await db.exec("DELETE FROM souqak.file_leftovers");
  });

  await t.test("a closed store, an archived product and a former member change no picture", async () => {
    const { rows: [{ id }] } = await db.query("SELECT id FROM souqak.files WHERE parent_id='cup' ORDER BY position LIMIT 1");
    const states = [
      ["a closed store", "UPDATE souqak.stores SET active=$1 WHERE id='shop-a'", [false, true], "denied"],
      ["an archived product", "UPDATE souqak.products SET archived_at=$1 WHERE id='cup'", ["2026-12-01", null], "denied"],
      ["a former member", "UPDATE souqak.memberships SET active=$1 WHERE user_id='owner'", [false, true], "missing"],
    ];
    await db.exec("DELETE FROM souqak.files WHERE id IN (SELECT id FROM souqak.files WHERE parent_id='cup' ORDER BY position DESC LIMIT 1)");
    for (const [state, sql, [on, off], outcome] of states) {
      await db.query(sql, [on]);
      assert.equal((await upload("owner", "cup")).outcome, "denied", state);
      assert.equal((await as("owner", "delete_file($1,1)", [id])).outcome, outcome, state);
      await db.query(sql, [off]);
    }
    assert.equal((await upload("owner", "cup")).outcome, "ok", "and afterwards it works again");
  });

  await t.test("drafts are limited, and go after 7 days", async () => {
    await db.exec("DELETE FROM souqak.file_leftovers");
    const { file } = await upload("writer");
    const { rows: [old] } = await db.query("SELECT * FROM souqak.files WHERE id=$1", [file.id]);
    await db.query("UPDATE souqak.files SET bytes=524288000 - 1000 WHERE id=$1", [file.id]);
    assert.equal((await upload("writer")).outcome, "ok", "exactly 500 MB");
    assert.equal((await upload("writer", null, { content: picture({ bytes: 1 }) })).outcome, "too_many");
    await db.query("UPDATE souqak.files SET bytes=1000 WHERE id=$1", [file.id]);
    while (await count("files WHERE uploaded_by='writer' AND parent_id IS NULL") < 50)
      assert.equal((await upload("writer")).outcome, "ok");
    assert.equal((await upload("writer")).outcome, "too_many");
    const age = days => db.query(`UPDATE souqak.files SET uploaded_at=now() - $1::interval
      WHERE uploaded_by='writer' AND parent_id IS NULL`, [days]);
    await age("6 days 23 hours");
    assert.deepEqual(await as("writer", "next_file_cleaning(100)"), []);
    await db.exec("UPDATE souqak.files SET uploaded_at=now() - interval '1 year' WHERE parent_id='cup'");
    await age("7 days 1 minute");
    const keys = await as("writer", "next_file_cleaning(100)");
    assert.deepEqual([keys.length, keys.includes(old.storage_key)], [50, true]);
    assert.equal(await count("files WHERE uploaded_by='writer' AND parent_id IS NULL"), 0);
    assert.equal(await count("files WHERE parent_id='cup'"), 8, "files at a record stay");
    await db.exec("DELETE FROM souqak.file_leftovers");
  });

  await t.test("the key of a click belongs to one box", async () => {
    const click = randomUUID();
    const { file } = await upload("owner", null, { click });
    assert.equal((await upload("owner", "documents", { ...document, click })).outcome, "key_used");
    assert.equal((await as("owner", "delete_file($1,1)", [file.id])).outcome, "ok");
  });

  await t.test("a scan result finds its content when a replacement moves it at the same moment", async () => {
    const [target, draft] = [(await upload("owner")).file, (await upload("owner")).file];
    await scan(draft.id);
    const key = await keyOf(draft.id);
    // There is one connection only, so a trigger does what the replacement would do while the scan waits.
    await db.exec(`CREATE FUNCTION souqak.test_moves() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        DELETE FROM souqak.files WHERE id=OLD.id;
        UPDATE souqak.files SET storage_key=OLD.storage_key, scan=OLD.scan WHERE id='${target.id}';
        RETURN NULL;
      END $$;
      CREATE TRIGGER test_moves BEFORE UPDATE OF scan ON souqak.files FOR EACH ROW
        WHEN (OLD.id = '${draft.id}') EXECUTE FUNCTION souqak.test_moves()`);
    assert.equal(await scanner("set_scan_result($1,'refused')", [key]), true);
    assert.equal(await open("owner", target.id), "refused");
    await db.exec("DROP TRIGGER test_moves ON souqak.files; DROP FUNCTION souqak.test_moves()");
    assert.equal((await as("owner", "delete_file($1,1)", [target.id])).outcome, "ok");
  });

  await t.test("the app can call these functions of the files and no others", async () => {
    const { rows } = await db.query(`SELECT p.proname AS name, r.role
      FROM pg_proc p CROSS JOIN unnest(ARRAY['app_login','sq_guest','sq_member','sq_shopper','sq_publish','sq_accounts','public']) AS r(role)
      WHERE p.pronamespace = 'souqak'::regnamespace AND p.proname = ANY($1) AND has_function_privilege(r.role, p.oid, 'EXECUTE')
      ORDER BY name, role`, [[...await declared()]]);
    assert.deepEqual(rows.map(row => `${row.role} ${row.name}`), ["arrange_files", "begin_upload", "delete_file",
      "file_cleaned", "file_limits", "finish_upload", "next_file_cleaning", "open_file", "read_files", "replace_file"]
      .map(name => "app_login " + name));
  });

  await t.test("another piece joins with one function and one line", async () => {
    await db.exec(`SET ROLE migrator;
      CREATE FUNCTION souqak.test_files(store_id text, parent text, step text) RETURNS boolean LANGUAGE sql
      AS $$ SELECT store_id = 'shop-a' AND (souqak.allowed(store_id,'business.document.write')
        OR (step = 'read' AND parent = 'r-1' AND souqak.allowed('shop-b','vendor.catalog.read'))) $$;
      UPDATE souqak.file_purposes SET gate='souqak.test_files' WHERE name='manufacturing-attachment'; RESET ROLE`);
    async function file(parent) {
      const { file: { id } } = await upload("owner", parent, { purpose: "manufacturing-attachment" });
      await scan(id);
      return id;
    }
    assert.equal(await open("other", await file("r-1")), "ok");
    assert.equal(await open("other", await file("r-2")), "missing");
    await assert.rejects(db.exec("UPDATE souqak.file_purposes SET gate='souqak.nothing'"), /Unknown permission or gate/);
  });

  await t.test("even a careless gate opens no draft in the name of another store", async () => {
    await db.exec(`SET ROLE migrator;
      CREATE FUNCTION souqak.test_careless(store_id text, parent text, step text) RETURNS boolean LANGUAGE sql AS 'SELECT true';
      UPDATE souqak.file_purposes SET gate='souqak.test_careless' WHERE name='manufacturing-attachment'; RESET ROLE`);
    const box = { purpose: "manufacturing-attachment" };
    assert.equal((await upload("owner", null, { ...box, store: "shop-b" })).outcome, "denied");
    assert.equal((await upload("stranger", null, box)).outcome, "denied");
    const { file } = await upload("owner", null, box);
    assert.equal((await as("owner", "delete_file($1,1)", [file.id])).outcome, "ok");
    const { file: closed } = await upload("owner", "r-3", box);
    await scan(closed.id);
    assert.equal(await open(null, closed.id), "missing", "a guest opens nothing of a purpose that is not public");
    await db.exec("UPDATE souqak.file_purposes SET gate='souqak.test_files' WHERE name='manufacturing-attachment'");
  });

  await t.test("a guest opens a file only when the gate answers the step 'public'", async () => {
    await db.exec(`SET ROLE migrator;
      CREATE TABLE souqak.test_looks (id text PRIMARY KEY, visible boolean);
      INSERT INTO souqak.test_looks VALUES ('logo', false);
      CREATE FUNCTION souqak.test_look_files(store_id text, parent text, step text) RETURNS boolean LANGUAGE sql AS $$
        SELECT CASE step WHEN 'public' THEN EXISTS (SELECT FROM souqak.test_looks l WHERE l.id = parent AND l.visible)
          WHEN 'read' THEN true WHEN 'add' THEN true ELSE false END $$;
      UPDATE souqak.file_purposes SET gate='souqak.test_look_files' WHERE name='store-picture'; RESET ROLE`);
    const { file } = await upload("owner", "logo", { purpose: "store-picture" });
    await scan(file.id);
    assert.equal(await open(null, file.id), "missing", "the right to read is not the right of everyone");
    await db.exec("UPDATE souqak.test_looks SET visible=true");
    assert.equal(await open(null, file.id), "ok");
    await db.exec("UPDATE souqak.file_purposes SET gate=NULL WHERE name='store-picture'");
  });

  const paper = { purpose: "application-document", store: null, content: picture({ name: "licence.png" }) };

  await t.test("a person without a store uploads, and nobody else sees or attaches the draft", async () => {
    const draft = (await upload("applicant", null, paper)).file;
    assert.deepEqual((await as("applicant", "read_files(NULL,'application-document',NULL)")).files.map(f => f.id), [draft.id]);
    assert.deepEqual((await as("stranger", "read_files(NULL,'application-document',NULL)")).files, []);
    assert.equal(await open("applicant", draft.id), "waiting");
    await scan(draft.id);
    assert.equal(await open("applicant", draft.id), "ok");
    for (const name of ["stranger", "owner", null]) {
      assert.equal(await open(name, draft.id), "missing", String(name));
      assert.equal((await as(name, "delete_file($1,1)", [draft.id])).outcome, "missing", String(name));
    }
    assert.equal((await upload(null, null, paper)).outcome, "denied", "a guest");
    assert.equal((await upload("applicant", "app-1", paper)).outcome, "denied", "nobody knows yet whose record it is");

    const next = (await upload("applicant", null, { ...paper, content: picture({ name: "new.png", bytes: 7 }) })).file;
    assert.equal((await as("stranger", "replace_file($1,1,$2)", [draft.id, next.id])).outcome, "missing");
    const replaced = await as("applicant", "replace_file($1,1,$2)", [draft.id, next.id]);
    assert.deepEqual([replaced.file.id, replaced.file.name, replaced.file.revision], [draft.id, "new.png", "2"]);
    assert.equal((await as("applicant", "replace_file($1,1,$2)", [draft.id, next.id])).outcome, "ok", "the same click again");
    assert.equal((await as("applicant", "delete_file($1,2)", [draft.id])).outcome, "ok");
    assert.equal(await count("files WHERE person_id IS NOT NULL"), 0);
    assert.equal(await count("file_history WHERE person_id IS NOT NULL"), 0, "drafts leave no history");
  });

  // What piece 14 will write: a gate, and a function that saves the record with its files.
  async function save(name, record, ids, purpose = "application-document", store = null) {
    return as(name, "test_attach($1,$2,$3,$4)", [store, purpose, record, ids]);
  }
  await t.test("after attaching, the gate of the purpose decides", async () => {
    await db.exec(`SET ROLE migrator;
      CREATE TABLE souqak.test_applications (id text PRIMARY KEY, person text, sent boolean);
      CREATE FUNCTION souqak.test_application_files(store_id text, parent text, step text) RETURNS boolean LANGUAGE plpgsql
      AS $$ DECLARE a souqak.test_applications%ROWTYPE;
      BEGIN
        IF step IN ('add', 'change') THEN
          IF parent IS NULL THEN RETURN step = 'add'; END IF;
          -- Whoever sends the application waits until this change is saved, or the other way round.
          SELECT * INTO a FROM souqak.test_applications x WHERE x.id = parent FOR SHARE;
          RETURN FOUND AND a.person = souqak.request_user() AND NOT a.sent;
        END IF;
        RETURN step = 'read' AND EXISTS (SELECT FROM souqak.test_applications x WHERE x.id = parent
          AND (x.person = souqak.request_user() OR (x.sent AND souqak.request_user() = 'reviewer')));
      END $$;
      CREATE FUNCTION souqak.test_attach(store_id text, purpose text, record text, ids text[]) RETURNS text
      LANGUAGE sql SECURITY DEFINER AS $$ SELECT souqak.attach_files(store_id, purpose, record, ids) $$;
      INSERT INTO souqak.test_applications VALUES ('app-1','applicant',false),('app-2','stranger',false),
        ('app-3','applicant',false);
      UPDATE souqak.file_purposes SET gate='souqak.test_application_files' WHERE name LIKE 'application-%'; RESET ROLE`);
    const draft = (await upload("applicant", null, paper)).file;
    assert.equal(await save("stranger", "app-2", [draft.id]), "missing", "another person cannot attach it");
    assert.equal(await save("applicant", "app-1", [draft.id]), null, "a waiting file can be attached");
    assert.equal((await upload("applicant", "app-1", paper)).outcome, "ok", "directly at the record");
    assert.equal((await upload("stranger", "app-1", paper)).outcome, "denied");
    assert.equal((await as("stranger", "read_files(NULL,'application-document','app-1')")).outcome, "denied");
    assert.equal(await open("reviewer", draft.id), "missing", "not sent yet");
    await db.exec("UPDATE souqak.test_applications SET sent=true WHERE id='app-1'");
    assert.equal(await open("reviewer", draft.id), "waiting");
    await scan(draft.id);
    assert.equal(await open("reviewer", draft.id), "ok");
    assert.equal(await open("stranger", draft.id), "missing");
    assert.equal((await as("applicant", "delete_file($1,2)", [draft.id])).outcome, "denied", "sent is sent");
    assert.equal((await as("reviewer", "delete_file($1,2)", [draft.id])).outcome, "denied");
    const seen = await as("reviewer", "read_files(NULL,'application-document','app-1')");
    assert.deepEqual([seen.files.length, seen.history.length], [2, 0], "the history names people");
    assert.equal((await as("applicant", "read_files(NULL,'application-document','app-1')")).history.length, 2);
  });

  await t.test("a draft that joins a sent record at the same moment is not changed any more", async () => {
    const draft = (await upload("applicant", null, paper)).file;
    const next = (await upload("applicant", null, paper)).file;
    // There is one connection only, so this gate does what another tab would do after the check.
    await db.exec(`SET ROLE migrator;
      CREATE FUNCTION souqak.test_sends(store_id text, parent text, step text) RETURNS boolean LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE souqak.files f SET parent_id='app-1', position=9, revision=f.revision+1
        WHERE f.id='${draft.id}' AND f.parent_id IS NULL;
        RETURN parent IS NULL;
      END $$;
      UPDATE souqak.file_purposes SET gate='souqak.test_sends' WHERE name='application-document'; RESET ROLE`);
    for (const [call, values] of [["replace_file($1,2,$2)", [draft.id, next.id]], ["delete_file($1,2)", [draft.id]]]) {
      assert.deepEqual(await as("applicant", call, values), { outcome: "stale", revision: "2" }, call);
      await db.query("UPDATE souqak.files SET parent_id=NULL, position=NULL, revision=1 WHERE id=$1", [draft.id]);
    }
    await db.exec("UPDATE souqak.file_purposes SET gate='souqak.test_application_files' WHERE name='application-document'");
    for (const { id } of [draft, next]) assert.equal((await as("applicant", "delete_file($1,1)", [id])).outcome, "ok");
  });

  await t.test("a personal file gets no store purpose, nor the other way round", async () => {
    assert.equal((await upload("owner", null, { ...paper, store: "shop-a" })).outcome, "denied");
    assert.equal((await upload("owner", null, { store: null })).outcome, "denied");
    const personal = (await upload("owner", null, paper)).file;
    const shops = (await upload("owner")).file;
    assert.equal(await save("owner", "cup", [personal.id], "product-picture", "shop-a"), "missing");
    assert.equal(await save("owner", "app-9", [shops.id]), "missing");
    for (const change of ["purpose='product-picture'", "merchant_id='shop-a', person_id=NULL"])
      await assert.rejects(db.query(`UPDATE souqak.files SET ${change} WHERE id=$1`, [personal.id]), { code: "23503" });
    for (const change of ["merchant_id='shop-a'", "person_id=NULL"])
      await assert.rejects(db.query(`UPDATE souqak.files SET ${change} WHERE id=$1`, [personal.id]), { code: "23514" });
    assert.equal((await as("owner", "replace_file($1,1,$2)", [personal.id, shops.id])).outcome, "missing");
    for (const { id } of [personal, shops]) await as("owner", "delete_file($1,1)", [id]);
  });

  await t.test("the limits of a personal purpose count per person", async () => {
    await db.exec("UPDATE souqak.file_purposes SET max_owner_bytes=5000 WHERE name='application-document'");
    const large = { ...paper, content: picture({ bytes: 3001 }) };
    assert.equal((await upload("applicant", null, large)).outcome, "full", "2000 are attached already");
    assert.equal((await upload("stranger", null, large)).outcome, "ok");
    assert.equal((await upload("stranger", "app-2", large)).outcome, "full", "a draft counts too");
    await db.exec("UPDATE souqak.file_purposes SET max_owner_bytes=5368709120 WHERE name='application-document'");
  });

  await t.test("the approval hands the files to the store, and only the store's rights count", async () => {
    const { files: papers } = await as("applicant", "read_files(NULL,'application-document','app-1')");
    const ids = papers.map(file => file.id);
    const hand = (given, purpose = "store-document", store = "shop-n") =>
      db.query("SELECT souqak.hand_over_files($1,$2,$3,'documents') AS answer", [given, store, purpose])
        .then(({ rows }) => rows[0].answer);
    await assert.rejects(as("applicant", "hand_over_files($1,'shop-a','store-document','documents')", [ids]), /permission denied/);
    await db.query("INSERT INTO souqak.stores VALUES ('shop-n',true)");
    assert.equal(await hand(ids), "missing", "the person is not a member of that store");
    await db.query("INSERT INTO souqak.memberships VALUES ('applicant','shop-n',false,'{vendor.catalog.read}')");
    assert.equal(await hand(ids), "missing", "a former member");
    await db.query("UPDATE souqak.memberships SET active=true WHERE merchant_id='shop-n'");

    const draft = (await upload("applicant", null, paper)).file;
    const { rows: [theirs] } = await db.query("SELECT id FROM souqak.files WHERE person_id='stranger'");
    for (const wrong of [draft.id, theirs.id, ids[0]]) assert.equal(await hand([...ids, wrong]), "missing");
    const bad = (await upload("applicant", "app-3", paper)).file;
    await scan(bad.id, "refused");
    assert.equal(await hand([...ids, bad.id]), "refused");
    assert.equal(await hand(ids, "application-document"), "missing", "not a store's purpose");
    assert.equal(await hand(ids, "store-picture"), "too_many");
    assert.equal(await count("files WHERE merchant_id='shop-n'"), 0, "nothing moved");

    assert.equal(await hand(ids.toReversed()), null);
    assert.equal(await hand([]), null);
    const { rows: moved } = await db.query(
      "SELECT id, person_id FROM souqak.files WHERE merchant_id='shop-n' ORDER BY position");
    assert.deepEqual(moved,
      ids.toReversed().map(id => ({ id, person_id: null })));
    assert.equal(await open("reviewer", ids[0]), "missing");
    for (const business of ["shop-n", ""])
      assert.equal((await as("applicant", "open_file($1)", [ids[0]], business)).outcome, "missing", "no right to documents");
    await db.exec("UPDATE souqak.memberships SET permissions='{business.document.read}' WHERE merchant_id='shop-n'");
    assert.equal((await as("applicant", "open_file($1)", [ids[0]], "shop-n")).outcome, "ok");
    assert.equal(await open("applicant", ids[0]), "missing", "only while acting for the store");
    assert.equal((await as("applicant", "delete_file($1,3)", [ids[0]], "shop-n")).outcome, "denied");
    const { history } = await as("applicant", "read_files('shop-n','store-document','documents')", [], "shop-n");
    assert.deepEqual(history.map(line => [line.action, line.actor]), [["hand_over", null], ["hand_over", null]]);
  });

  await t.test("a deleted product takes its pictures along", async () => {
    await db.transaction(async tx => {
      await tx.query("DELETE FROM souqak.products WHERE id='cup'");
      const { rows } = await tx.query(`SELECT FROM pg_locks WHERE locktype='advisory'
        AND ((classid::bigint << 32) | objid::bigint) = hashtextextended('souqak.files/store/shop-a', 0)`);
      assert.equal(rows.length, 1, "an upload at the same moment waits for the deletion");
    });
    assert.equal(await count("files WHERE purpose='product-picture' AND parent_id IS NOT NULL"), 0);
  });
});
