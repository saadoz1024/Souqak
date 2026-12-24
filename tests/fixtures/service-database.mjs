// The app's database in memory, for the tests of applications, staff and support.
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const folder = new URL("../../db/migrations/", import.meta.url);

// The driver's own error repeats the whole file. Name the place instead.
async function migrate(db, file) {
  const sql = await readFile(new URL(file, folder), "utf8");
  await db.exec(sql).catch(({ message, position }) => {
    throw Error(`${file}, line ${sql.slice(0, Number(position ?? 0)).split("\n").length}: ${message}`);
  });
}

/** `until` stops before that migration. `finish` applies the rest, over the rows that a test put in. */
export async function openDatabase({ until } = {}) {
  const db = new PGlite();
  // The roles as in the app connection migration: one shared login that may not switch roles.
  await db.exec(`
    CREATE ROLE migrator; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_accounts; CREATE ROLE sq_app; CREATE ROLE app_login IN ROLE sq_app;
    CREATE ROLE sq_worker; CREATE ROLE sq_payments;
    GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
    GRANT sq_publish TO migrator WITH INHERIT FALSE, SET TRUE;
    DO $$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO migrator', current_database()); END $$;
    SET ROLE migrator`);
  const files = (await readdir(folder)).filter(name => name.endsWith(".sql")).sort();
  const early = until ? files.indexOf(until) : files.length;
  if (early < 0) throw Error(`No migration ${until}`);
  for (const file of files.slice(0, early)) await migrate(db, file);
  await db.exec("RESET ROLE");

  // What lib/server/db.ts does: name the person and the store for one transaction.
  async function transaction(name, store, work) {
    await db.exec("SET SESSION AUTHORIZATION app_login");
    try {
      return await db.transaction(async tx => {
        await tx.query("SELECT set_config('souqak.person_id',$1,true), set_config('souqak.merchant_id',$2,true)",
          [name ?? "", store ?? ""]);
        return work(async (sql, values) => {
          const { rows, affectedRows } = await tx.query(sql, values);
          return { rows, rowCount: affectedRows ?? null };
        });
      });
    } finally {
      await db.exec("SET SESSION AUTHORIZATION postgres");
    }
  }
  const reach = (name, store) => ({
    accountId: name,
    query: (sql, values) => transaction(name, store, query => query(sql, values)),
    transaction: work => transaction(name, store, work),
  });
  const one = async (sql, values) => (await db.query(sql, values)).rows[0];

  return {
    db, one,
    count: async (table, where = "true") => Number((await one(`SELECT count(*) FROM ${table} WHERE ${where}`)).count),
    async finish() {
      await db.exec("SET ROLE migrator");
      for (const file of files.slice(early)) await migrate(db, file);
      await db.exec("RESET ROLE");
    },
    close: () => db.close(),
    addPerson: name => db.query("INSERT INTO souqak.identities (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [name]),
    person: name => reach(name),
    // Lies are possible on purpose: they prove that the database refuses by itself.
    async member(name, store, permissions) {
      const row = await one("SELECT permissions FROM souqak.memberships WHERE user_id=$1 AND merchant_id=$2 AND active",
        [name, store]);
      const held = permissions ?? row?.permissions;
      return { ...reach(name, store), merchantId: store,
        memberships: held ? [{ userId: name, merchantId: store, active: true, permissions: held }] : [] };
    },
    async staff(name, granted) {
      const row = await one("SELECT permissions FROM souqak.staff WHERE user_id=$1 AND active", [name]);
      return { ...reach(name), granted: granted ?? row?.permissions ?? [] };
    },
  };
}
