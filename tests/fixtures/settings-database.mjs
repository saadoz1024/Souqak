// Embedded PostgreSQL with every migration, for tests/store-settings.mjs and tests/content.mjs.
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

/** `people` maps a name to its store and permissions. Every store starts active. */
export async function openDatabase(people) {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE migrator; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_accounts; CREATE ROLE sq_app; CREATE ROLE app_login IN ROLE sq_app;
    CREATE ROLE sq_worker; CREATE ROLE sq_payments;
    GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
    GRANT sq_publish TO migrator WITH INHERIT FALSE, SET TRUE;
    DO $$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO migrator', current_database()); END $$;
    SET ROLE migrator`);
  const folder = new URL("../../db/migrations/", import.meta.url);
  for (const file of (await readdir(folder)).filter(name => name.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(file, folder), "utf8")).catch(error => {
      throw Error(`${file}: ${error.message}`, { cause: error });
    });
  }
  await db.exec("RESET ROLE");
  for (const [name, [store, permissions]] of Object.entries(people)) {
    await db.query("INSERT INTO souqak.stores VALUES ($1,true) ON CONFLICT DO NOTHING", [store]);
    await db.query("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
    await db.query("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [name, store, permissions]);
  }

  // What lib/server/db.ts does: one shared login, the person and store set for one transaction.
  async function as(person, store, sql, values) {
    await db.exec("SET SESSION AUTHORIZATION app_login");
    try {
      return await db.transaction(async tx => {
        await tx.query("SELECT set_config('souqak.person_id',$1,true), set_config('souqak.merchant_id',$2,true)",
          [person ?? "", store ?? ""]);
        const { rows, affectedRows } = await tx.query(sql, values);
        return { rows, rowCount: affectedRows ?? null };
      });
    } finally {
      await db.exec("SET SESSION AUTHORIZATION postgres");
    }
  }
  /** `claims` lets a test lie to the server check, to prove the database refuses by itself. */
  function member(name, claims) {
    const [store, permissions] = people[name];
    const merchantId = claims?.merchantId ?? store;
    return {
      accountId: name, merchantId,
      memberships: [{ userId: name, merchantId, active: true, permissions: claims?.permissions ?? permissions }],
      query: (sql, values) => as(name, merchantId, sql, values),
    };
  }
  return {
    db, as, member,
    guest: (sql, values) => as(null, null, sql, values),
    count: async sql => Number((await db.query(sql)).rows[0].count),
  };
}
