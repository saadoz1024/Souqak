// Four invented people who can sign in, on a new embedded database. For tests and local screen checks.
// Passwords are made at each start and exist only in memory: never write or log them.
import { randomBytes, randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { createPostgresAccountStore } from "../../lib/server/account-store.ts";
import { createStoredAuth } from "../../lib/server/auth.ts";
import { createDatabase } from "../../lib/server/db.ts";
import { prepare } from "./app-database.mjs";
import { embeddedPool } from "./embedded-pool.mjs";

const stores = { "test-one": true, "test-two": true, "test-three": true, "test-closed": false };

// "all" is every vendor right the database knows, "read" only looking at products.
const cast = {
  shopper: {},
  vendor: { "test-one": "all" },
  twoStores: { "test-two": "all", "test-three": "read" },
  closedStore: { "test-closed": "all" },
};

/**
 * Answers { people, database, as, close }. Each person has email, password, accountId and stores.
 * With `origin`, the app's own routes and pages in this same process use this database too. The
 * database lives in memory, so a server in another process cannot reach it.
 */
export async function openTestPeople({ origin } = {}) {
  if (origin && (process.env.SOUQAK_DATABASE_URL || globalThis.souqakDatabase))
    throw Error("Test people need a process without a database");
  const pglite = new PGlite();
  try {
    await prepare({ exec: sql => pglite.exec(sql), query: (sql, values) => pglite.query(sql, values) },
      randomUUID(), randomUUID());
    const { pool, as } = embeddedPool(pglite, "souqak_app");
    const database = createDatabase(pool);
    let code;
    const auth = createStoredAuth(Date.now, (_to, _purpose, proof) => { code = proof; },
      createPostgresAccountStore((sql, values) => database.query(null, sql, values)));

    for (const [id, active] of Object.entries(stores)) await as(null, "INSERT INTO souqak.stores VALUES ($1,$2)", [id, active]);
    const [{ all }] = await as(null, `SELECT array_agg(name ORDER BY name) AS all FROM souqak.permissions
      WHERE kind='business' AND name LIKE 'vendor.%'`);
    const rights = { all, read: ["vendor.catalog.read"] };

    const people = {};
    for (const [name, works] of Object.entries(cast)) {
      const email = `${name.toLowerCase()}@example.test`;
      const password = randomBytes(24).toString("hex");
      if (!(await auth.register(email, password)).ok || !(await auth.confirm(code)).ok) throw Error(`Test person ${name}`);
      const login = await auth.signIn(email, password);
      const { accountId } = await auth.resolve(login.session);
      await auth.signOut(login.session);
      await as(null, "INSERT INTO souqak.identities (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [accountId]);
      for (const [store, kind] of Object.entries(works))
        await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [accountId, store, rights[kind]]);
      people[name] = { email, password, accountId, stores: Object.keys(works) };
    }

    const earlier = process.env.SOUQAK_ORIGIN;
    if (origin) {
      globalThis.souqakDatabase = Promise.resolve(database);
      // Never dialled: the app takes the database above. It only has to be set.
      process.env.SOUQAK_DATABASE_URL = "embedded";
      process.env.SOUQAK_ORIGIN = origin;
    }
    return {
      people, database, as,
      async close() {
        if (origin) {
          delete globalThis.souqakDatabase;
          delete process.env.SOUQAK_DATABASE_URL;
          if (earlier === undefined) delete process.env.SOUQAK_ORIGIN;
          else process.env.SOUQAK_ORIGIN = earlier;
        }
        await pglite.close();
      },
    };
  } catch (error) {
    await pglite.close();
    throw error;
  }
}
