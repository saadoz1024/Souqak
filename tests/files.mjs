// The files table and its functions on embedded PostgreSQL. Run with: node --test tests/files.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const catalog = ["vendor.catalog.read", "vendor.catalog.write", "vendor.catalog.publish"];
const people = {
  owner: ["shop-a", [...catalog, "vendor.document.read", "vendor.document.write"]],
  writer: ["shop-a", ["vendor.catalog.read", "vendor.catalog.write"]],
  reader: ["shop-a", ["vendor.catalog.read"]],
  other: ["shop-b", catalog],
};
// Only while 2026-12-23-permissions.sql is not in this tree. It takes the constraint's place.
const permissionsStandIn = `
  CREATE TABLE souqak.permissions (name text PRIMARY KEY, kind text NOT NULL);
  INSERT INTO souqak.permissions SELECT unnest(ARRAY['vendor.catalog.read','vendor.catalog.write',
    'vendor.catalog.publish','vendor.catalog.archive','supplier.order.read','supplier.document.read',
    'investor.metrics.read','factory.request.read','factory.attachment.read']), 'business';
  ALTER TABLE souqak.memberships DROP CONSTRAINT memberships_permissions_check;`;

test("files in the database", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE migrator; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_accounts; CREATE ROLE sq_app; CREATE ROLE app_login IN ROLE sq_app;
    GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
    GRANT sq_publish TO migrator WITH INHERIT FALSE, SET TRUE;`);
  const { rows: [{ name: database }] } = await db.query("SELECT current_database() AS name");
  await db.exec(`ALTER DATABASE ${database} OWNER TO migrator; SET ROLE migrator`);
  const folder = new URL("../db/migrations/", import.meta.url);
  const names = (await readdir(folder)).filter(name => name.endsWith(".sql")).sort();
  for (const name of names) {
    if (name === "2026-12-24-files.sql" && !names.some(other => other.endsWith("-permissions.sql")))
      await db.exec(permissionsStandIn);
    await db.exec(await readFile(new URL(name, folder), "utf8"));
  }
  await db.exec("RESET ROLE; INSERT INTO souqak.stores VALUES ('shop-a',true),('shop-b',true)");
  for (const [name, [store, permissions]] of Object.entries(people)) {
    await db.query("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
    await db.query("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [name, store, permissions]);
  }
  await db.query(`INSERT INTO souqak.products VALUES
    ('cup','shop-a','cup',false,'a','b','c','d','cat','brand',101,110,4,'store',7)`);

  // One shared app login. The person and the active business are set for one transaction.
  async function as(name, call, values = [], business = name ? people[name][0] : "") {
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
  async function upload(name, parent = null, { click = randomUUID(), purpose = "product-picture", content = picture(), store = "shop-a" } = {}) {
    const key = randomUUID();
    const begun = await as(name, "begin_upload($1,$2,$3,$4,$5,$6)", [key, click, store, purpose, parent, content.bytes]);
    if (begun.outcome !== "ok" || begun.file) return begun;
    return as(name, "finish_upload($1,$2,$3,$4,$5,$6,$7)", [key, click, store, purpose, parent, `f-${randomUUID()}`, content]);
  }
  const open = async (name, id) => (await as(name, "open_file($1)", [id])).outcome;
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

  await t.test("other stores, guests and members without the permission are refused", async () => {
    assert.equal((await upload("reader", "cup")).outcome, "denied");
    assert.equal((await upload("other", "cup")).outcome, "denied");
    assert.equal(await open("reader", main.id), "ok");
    for (const name of ["other", null]) assert.equal(await open(name, main.id), "missing");
    assert.equal((await as("other", "delete_file($1,1)", [main.id])).outcome, "missing");
    assert.equal((await as("reader", "delete_file($1,1)", [main.id])).outcome, "denied");
    assert.equal((await as("writer", "read_files('shop-a','application-document','x')")).outcome, "denied");
    await assert.rejects(as("owner", "attach_files('shop-a','product-picture','cup','{}')"), /permission denied/);
  });

  await t.test("a picture is public only while its product is published", async () => {
    assert.deepEqual(await as(null, "product_pictures('cup')"), []);
    await db.exec("UPDATE souqak.products SET published=true WHERE id='cup'");
    assert.equal(await open(null, main.id), "ok");
    assert.deepEqual((await as(null, "product_pictures('cup')")).map(p => p.id), [main.id]);
    assert.equal((await upload("writer", "cup")).outcome, "denied", "changing a published product needs publish");
    await db.exec("UPDATE souqak.products SET published=false WHERE id='cup'");
    assert.equal(await open(null, main.id), "missing");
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
      [["delete", "owner"], ["replace", "owner"], ["move", "writer"], ["add", "owner"]]);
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
    await as("owner", "begin_upload($1,$2,'shop-a','application-document','x',1)", [key, randomUUID()]);
    await db.exec("UPDATE souqak.file_leftovers SET due=now()");
    assert.ok((await as("owner", "next_file_cleaning(50)")).includes(key));
    const late = await as("owner", "finish_upload($1,$2,'shop-a','application-document','x',$3,$4)",
      [key, randomUUID(), `f-${randomUUID()}`, picture()]);
    assert.equal(late.outcome, "expired");
  });

  await t.test("another piece joins with one function and one line", async () => {
    await db.exec(`SET ROLE migrator;
      CREATE FUNCTION souqak.test_files(owner_id text, parent text, step text) RETURNS boolean LANGUAGE sql
      AS $$ SELECT souqak.allowed('shop-a','vendor.document.write') OR (step = 'read' AND parent = 'r-1'
        AND souqak.allowed('shop-b','vendor.catalog.read')) $$;
      UPDATE souqak.file_purposes SET gate='souqak.test_files' WHERE name='manufacturing-attachment'; RESET ROLE`);
    const file = async parent => (await upload("owner", parent, { purpose: "manufacturing-attachment" })).file.id;
    assert.equal(await open("other", await file("r-1")), "ok");
    assert.equal(await open("other", await file("r-2")), "missing");
    await assert.rejects(db.exec("UPDATE souqak.file_purposes SET gate='souqak.nothing'"), /Unknown permission or gate/);
  });

  await t.test("a deleted product takes its pictures along", async () => {
    await db.exec("DELETE FROM souqak.products WHERE id='cup'");
    assert.equal(await count("files WHERE purpose='product-picture' AND parent_id IS NOT NULL"), 0);
  });
});
