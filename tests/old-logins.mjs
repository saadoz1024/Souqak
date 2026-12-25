// Who may use what in the database, read from the database itself, on embedded PostgreSQL.
// Older personal logins hold sq_guest, sq_member or sq_shopper. Everything new belongs to sq_app,
// the website's one connection, because the server checks and switches stand in front of it.
// Run with: node --test tests/old-logins.mjs
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

// The first file of the one connection. Older logins keep what the files before it give, except `closed`.
const firstNew = "2026-12-24-01-app-connection.sql";

// New, and not the website's: still open to an older role, or for work in the background. Each needs its reason.
const exceptions = {
  // Says yes or no about the asking person alone.
  "sq_member: EXECUTE function souqak.staff_allowed(text)": "the person's own staff right",
  "sq_shopper: EXECUTE function souqak.shopper_allowed(text)": "the person's own shopper right",
  // The row rules of souqak.products ask it, so without it an older login could not read its own products.
  "sq_member: EXECUTE function souqak.catalog_allowed(text,text)": "the row rules of the products",
  // sq_publish is no login: it only owns souqak.publish_product, which asks these three.
  "sq_publish: EXECUTE function souqak.catalog_allowed(text,text)": "the row rules of the products",
  "sq_publish: EXECUTE function souqak.hold_store_of(text)": "inside souqak.publish_product",
  "sq_publish: EXECUTE function souqak.listing_review_on()": "inside souqak.publish_product",
  // The worker, through a login of its own. It reads no table.
  "sq_worker: USAGE schema souqak": "for the functions below",
  "sq_worker: EXECUTE function souqak.next_file_scans(integer)": "the next files to scan",
  "sq_worker: EXECUTE function souqak.set_scan_result(uuid,text)": "what the scanner said",
  "sq_worker: EXECUTE function souqak.next_file_cleaning(integer)": "files whose content is no longer needed",
  "sq_worker: EXECUTE function souqak.file_cleaned(uuid)": "the content is gone",
  "sq_worker: EXECUTE function souqak.expire_unpaid_orders(integer)": "frees the stock of unpaid orders",
  "sq_worker: EXECUTE function souqak.claim_outbox(text[],integer)": "the next notice to send",
  "sq_worker: EXECUTE function souqak.mark_outbox_sent(bigint,uuid)": "a notice was sent",
  "sq_worker: EXECUTE function souqak.mark_outbox_failed(bigint,uuid,text)": "a notice was not sent",
  // What decides about money, through a login of its own. sq_app must never get one of these five.
  "sq_payments: USAGE schema souqak": "for these five",
  "sq_payments: EXECUTE function souqak.payment_started(text,text,text,text)": "the company opened a payment",
  "sq_payments: EXECUTE function souqak.settle_payment(text,text,text,text,bigint,text)": "the company says how it ended",
  "sq_payments: EXECUTE function souqak.next_payment_to_look_up(text)": "a payment nobody told us the end of",
  "sq_payments: EXECUTE function souqak.next_refund(text)": "the next refund to send",
  "sq_payments: EXECUTE function souqak.settle_refund(text,text,text)": "the company says how a refund ended",
  // The cards a shopper kept. sq_app must never get one of these three either.
  "sq_payments: EXECUTE function souqak.keep_payment_method(text,text,text,text,text,text)": "the company gave a token for a card the shopper keeps",
  "sq_payments: EXECUTE function souqak.next_method_to_forget(text)": "the next removed card that the company must forget",
  "sq_payments: EXECUTE function souqak.method_forgotten(text,text)": "the company forgot it",
};

// Taken away on purpose. Each needs its reason.
const closed = {
  // Both write the draft that the store page now keeps, past its checks. The website pages took their place.
  "sq_member: EXECUTE function appearance_private.access_draft(text,text,text,bigint,jsonb)": "the pilot's old editor",
  "sq_member: EXECUTE function appearance_private.publish_draft(text,text,text,bigint)": "the pilot's old editor",
};

// Every right on a schema, function, table, view, sequence or column that is not the owner's.
// A function without a list of its own is open to everybody: acldefault says so.
const rights = `WITH spaces AS (
    SELECT * FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname NOT IN ('information_schema', 'public')
  ), lists AS (
    SELECT 'schema ' || nspname AS what, nspacl AS list FROM spaces
    UNION ALL SELECT 'function ' || p.oid::regprocedure, coalesce(p.proacl, acldefault('f', p.proowner))
      FROM pg_proc p JOIN spaces s ON s.oid = p.pronamespace
    UNION ALL SELECT 'table ' || c.oid::regclass, c.relacl FROM pg_class c JOIN spaces s ON s.oid = c.relnamespace
    UNION ALL SELECT 'column ' || c.oid::regclass || '.' || a.attname, a.attacl
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN spaces s ON s.oid = c.relnamespace
  )
  SELECT CASE WHEN x.grantee = 0 THEN 'everybody' ELSE x.grantee::regrole::text END || ': '
    || x.privilege_type || ' ' || what AS line
  FROM lists, aclexplode(list) x WHERE x.grantee = 0 OR x.grantee <> 'migrator'::regrole ORDER BY 1`;

test("rights in the database", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE migrator; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_worker; CREATE ROLE sq_payments; CREATE ROLE sq_accounts; CREATE ROLE sq_app;
    GRANT sq_publish TO migrator WITH INHERIT FALSE, SET TRUE;
    DO $$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO migrator', current_database()); END $$`);
  const folder = new URL("../db/migrations/", import.meta.url);
  const files = (await readdir(folder)).filter(name => name.endsWith(".sql")).sort();
  assert.ok(files.includes(firstNew));
  async function migrate(sql) {
    await db.exec("SET ROLE migrator");
    await db.exec(sql);
    await db.exec("RESET ROLE");
  }
  const read = async () => (await db.query(rights)).rows.map(row => row.line);
  const ofTheApp = line => /^sq_(app|accounts): /.test(line);

  for (const name of files.filter(name => name < firstNew)) await migrate(await readFile(new URL(name, folder), "utf8"));
  const before = await read();
  for (const name of files.filter(name => name >= firstNew)) await migrate(await readFile(new URL(name, folder), "utf8"));
  const after = await read();
  const opened = lines => lines.filter(line => !ofTheApp(line) && !before.includes(line)).sort();

  await t.test("older logins and everybody get nothing new, except what is named here", () => {
    assert.deepEqual(before.filter(ofTheApp), []);
    assert.deepEqual(opened(after), Object.keys(exceptions).sort());
  });

  await t.test("older logins lose nothing, except what is named here", () => {
    assert.ok(before.length > 40);
    assert.deepEqual(before.filter(line => !after.includes(line)).sort(), Object.keys(closed).sort());
  });

  await t.test("the app may call only what the server code calls", async () => {
    const server = new URL("../lib/server/", import.meta.url);
    let code = "";
    for (const name of (await readdir(server, { recursive: true })).filter(name => name.endsWith(".ts")))
      code += await readFile(new URL(name.replaceAll("\\", "/"), server), "utf8");
    const called = new Set(code.match(/\w+/g));
    // A name with an end that is chosen while running, as in souqak.save_product_${action}.
    const starts = [...code.matchAll(/souqak\.(\w+)\$\{/g)].map(found => found[1]);
    const names = after.filter(line => ofTheApp(line) && line.includes(" function "))
      .map(line => line.match(/([\w.]+)\(/)[1]);
    assert.ok(names.length > 200);
    assert.deepEqual(names.map(name => name.split(".").at(-1))
      .filter(name => !called.has(name) && !starts.some(start => name.startsWith(start))), []);
  });

  await t.test("whatever the server code calls, one of our logins may call", async () => {
    const server = new URL("../lib/server/", import.meta.url);
    let code = "";
    for (const name of (await readdir(server, { recursive: true })).filter(name => name.endsWith(".ts")))
      code += await readFile(new URL(name.replaceAll("\\", "/"), server), "utf8");
    const called = [...new Set([...code.matchAll(/(?:SELECT|FROM|JOIN) souqak\.(\w+)\(/g)].map(found => found[1]))].sort();
    // Also what a login may do as a member of an older role.
    const { rows } = await db.query(`SELECT DISTINCT p.proname AS name FROM pg_proc p, pg_roles r
      WHERE p.pronamespace = 'souqak'::regnamespace AND r.rolname LIKE 'sq\\_%' AND has_function_privilege(r.oid, p.oid, 'EXECUTE')`);
    const mayCall = new Set(rows.map(({ name }) => name));
    assert.ok(called.length > 150, "only " + called.length);
    // db/pilot makes the first, for the pilot alone. Only a local or a test database gives the second back, see 2027-01-10-03.
    assert.deepEqual(called.filter(name => !mayCall.has(name)), ["read_synthetic_shopper_orders", "settle_simulated_payment"]);
  });

  await t.test("this check sees a function that was forgotten", async () => {
    await migrate(`CREATE FUNCTION souqak.forgotten() RETURNS int LANGUAGE sql AS 'SELECT 1';
      CREATE FUNCTION souqak.direct() RETURNS int LANGUAGE sql AS 'SELECT 1';
      REVOKE ALL ON FUNCTION souqak.direct() FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION souqak.direct() TO sq_guest`);
    assert.deepEqual(opened(await read()).filter(line => !(line in exceptions)),
      ["everybody: EXECUTE function souqak.forgotten()", "sq_guest: EXECUTE function souqak.direct()"]);
  });
});
