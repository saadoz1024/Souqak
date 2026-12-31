import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { readRequestFiles } from "../lib/server/manufacturing.ts";

const requestRead = "factory.request.read";
const attachmentRead = "factory.attachment.read";
const both = [requestRead, attachmentRead];

test("factory attachment references stay paired to the authorized offer", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE migrator; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_accounts; CREATE ROLE sq_app; CREATE ROLE app_login IN ROLE sq_app;
    GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
    GRANT sq_publish TO migrator WITH INHERIT FALSE, SET TRUE;
    DO $$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO migrator', current_database()); END $$;
    SET ROLE migrator`);
  const migrations = new URL("../db/migrations/", import.meta.url);
  for (const name of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(name, migrations), "utf8"));
  }
  await db.exec(`RESET ROLE;
    INSERT INTO souqak.stores (id, active) VALUES ('factory-a',true), ('factory-b',true), ('supplier-a',true), ('supplier-b',true);
    INSERT INTO souqak.identities (user_id) VALUES ('worker');
    INSERT INTO souqak.memberships VALUES
      ('worker','factory-a',true,ARRAY['factory.request.read','factory.attachment.read']),
      ('worker','factory-b',true,ARRAY['factory.request.read','factory.attachment.read']);`);

  async function makeOffer(factory) {
    const request = randomUUID(), offer = randomUUID();
    await db.query(`INSERT INTO manufacturing.requests (id, merchant_id, status, sent_at, factories,
        category, product_type, quantity, packaging, speed)
      VALUES ($1,'supplier-a','sent',now(),ARRAY[$2]::text[],$3,$3,10,'basic','normal')`, [request, factory, { ar: "Sample", en: "Sample" }]);
    await db.query(`INSERT INTO manufacturing.offers (id, request_id, factory_id, factory, status, sent_at)
      VALUES ($1,$2,$3,'{}','ready',now())`, [offer, request, factory]);
    return { request, offer };
  }

  const own = await makeOffer("factory-a");
  const sibling = await makeOffer("factory-a");
  const other = await makeOffer("factory-b");
  const empty = await makeOffer("factory-a");
  async function attach(parent, name, position, store = "supplier-a", purpose = "manufacturing-attachment", scan = "clean") {
    const file = { id: `f-${randomUUID()}`, name, bytes: 1024 };
    await db.query(`INSERT INTO souqak.files (id, merchant_id, purpose, parent_id, position, name,
        media_type, bytes, sha256, storage_key, scan, uploaded_by, upload_key)
      VALUES ($1,$2,$3,$4,$5,$6,'application/pdf',$7,$8,$9,$10,'fixture',$11)`,
    [file.id, store, purpose, parent, position, name, file.bytes, "a".repeat(64), randomUUID(), scan, randomUUID()]);
    return file;
  }
  const pattern = await attach(own.request, "pattern.pdf", 1);
  const picture = await attach(own.request, "picture.pdf", 2, "supplier-a", "manufacturing-attachment", "waiting");
  await db.query("UPDATE manufacturing.requests SET picture=$2 WHERE id=$1", [own.request, picture.id]);
  const siblingFile = await attach(sibling.request, "sibling.pdf", 1);
  await attach(other.request, "other-factory.pdf", 1);
  await attach(own.request, "wrong-supplier.pdf", 3, "supplier-b");
  await attach(own.request, "wrong-purpose.pdf", 3, "supplier-a", "store-document");
  await attach(null, "draft.pdf", null);

  function actor(store, claims = both, selectedStore = store) {
    return {
      accountId: "worker", merchantId: store,
      memberships: [{ userId: "worker", merchantId: store, active: true, permissions: claims }],
      async query(sql, args) {
        await db.exec("SET SESSION AUTHORIZATION app_login");
        try {
          return await db.transaction(async tx => {
            await tx.query("SELECT set_config('souqak.person_id',$1,true), set_config('souqak.merchant_id',$2,true)",
              ["worker", selectedStore]);
            return tx.query(sql, args);
          });
        } finally {
          await db.exec("SET SESSION AUTHORIZATION postgres");
        }
      },
    };
  }
  const member = actor("factory-a");
  const grant = permissions => db.query("UPDATE souqak.memberships SET permissions=$1 WHERE merchant_id='factory-a'", [permissions]);

  await t.test("returns exact metadata in picture-first order and distinguishes an empty offer", async () => {
    assert.deepEqual(await readRequestFiles(member, own.offer), [picture, pattern]);
    assert.deepEqual(await readRequestFiles(member, sibling.offer), [siblingFile]);
    assert.deepEqual(await readRequestFiles(member, empty.offer), []);
  });

  await t.test("refuses another factory's offer, a supplier request ID, and a mismatched selection", async () => {
    assert.equal(await readRequestFiles(member, other.offer), null);
    assert.equal(await readRequestFiles(member, own.request), null);
    assert.equal(await readRequestFiles(member, randomUUID()), null);
    assert.equal(await readRequestFiles(member, "bad-id"), null);
    assert.equal(await readRequestFiles(actor("factory-a", both, "factory-b"), own.offer), null);
  });

  await t.test("rechecks both grants even if the server has stale membership claims", async () => {
    for (const permission of both) {
      await grant([permission]);
      assert.equal(await readRequestFiles(member, own.offer), null);
    }
    await grant(both);
    assert.deepEqual(await readRequestFiles(member, own.offer), [picture, pattern]);
    await db.exec("UPDATE souqak.memberships SET active=false WHERE merchant_id='factory-a'");
    assert.equal(await readRequestFiles(member, own.offer), null);
    await db.exec("UPDATE souqak.memberships SET active=true WHERE merchant_id='factory-a'");
  });

  await t.test("keeps a file with its current request and hides references for rejected or closed offers", async () => {
    await db.query("UPDATE souqak.files SET parent_id=$2 WHERE id=$1", [picture.id, sibling.request]);
    assert.deepEqual(await readRequestFiles(member, own.offer), [pattern]);
    assert.deepEqual(await readRequestFiles(member, sibling.offer), [siblingFile, picture]);
    for (const status of ["rejected", "closed"]) {
      await db.query("UPDATE manufacturing.offers SET status=$2, reason=$3 WHERE id=$1",
        [own.offer, status, status === "rejected" ? "Sample refusal" : null]);
      assert.equal(await readRequestFiles(member, own.offer), null);
    }
  });
});
