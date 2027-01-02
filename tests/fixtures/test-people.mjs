// Four invented people who can sign in, on a new embedded database. For tests and local screen checks.
// Passwords are made at each start and exist only in memory: never write or log them.
import { randomBytes, randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { createPostgresAccountStore } from "../../lib/server/account-store.ts";
import { createStoredAuth } from "../../lib/server/auth.ts";
import { appDatabase, createDatabase } from "../../lib/server/db.ts";
import { prepare } from "./app-database.mjs";
import { embeddedPool } from "./embedded-pool.mjs";
import { openNativePostgres } from "./native-postgres.mjs";

const stores = { "test-one": true, "test-two": true, "test-three": true, "test-closed": false };

// "all" is the usual vendor test access. Export needs an explicit grant in its own test.
const cast = {
  shopper: {},
  vendor: { "test-one": "all" },
  twoStores: { "test-two": "all", "test-three": "read" },
  closedStore: { "test-closed": "all" },
};

/** Twelve products of one store: ten published, a draft, an archived one, and some without stock. */
async function fillStore(as, person, store) {
  const version = store + "-v1";
  await as(null, "INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [store,
    JSON.stringify({ members: [[person, { membershipVersion: version }]], pending: [], events: [] })]);
  await as(null, "INSERT INTO inventory.entitlements VALUES ($1,$2,$3,'inventory.read')", [person, store, version]);
  for (let n = 1; n <= 12; n++) {
    const id = `${store}-product-${n}`;
    await as(null, `INSERT INTO souqak.products VALUES ($1,$2,$1,$3,$4,$5,'وصف تجريبي','Test description','home','brand',
      $6,$7,4,'store',$8)`, [id, store, n <= 10, `منتج تجريبي ${n}`, `Test product ${n}`, n * 1000, n * 1000 + 500, n % 4]);
    // The last one keeps no row: nobody has entered its stock yet.
    if (n < 12) await as(null, "INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,$2,$3,1)",
      [id, store, n % 4]);
  }
  await as(null, "UPDATE souqak.products SET archived_at=now() WHERE id=$1", [`${store}-product-11`]);
}

/**
 * Answers { people, database, as, addPerson, close }. Each person has email, password, accountId and stores.
 * The store test-one has products, and its vendor may see their stock. The other stores are empty.
 * With `origin`, the app's own routes and pages in this same process use this database too. The
 * database lives in memory, so a server in another process cannot reach it.
 * With `native`, the bin folder of a PostgreSQL 17, a temporary one takes the place of the embedded database, and the
 * app makes its own connections to it. That needs `origin` too.
 */
export async function openTestPeople({ origin, native, through } = {}) {
  if (native && !origin) throw Error("A native database needs an origin");
  if (origin && (process.env.SOUQAK_DATABASE_URL || globalThis.souqakDatabase))
    throw Error("Test people need a process without a database");
  const { database, as, end, migrate } = native ? await onNative(native) : await onEmbedded(through);
  try {
    let code;
    const auth = createStoredAuth(Date.now, (_to, _purpose, proof) => { code = proof; },
      createPostgresAccountStore((sql, values) => database.query(null, sql, values)));

    for (const [id, active] of Object.entries(stores)) await as(null, "INSERT INTO souqak.stores VALUES ($1,$2)", [id, active]);
    const [{ all }] = await as(null, `SELECT array_agg(name ORDER BY name) AS all FROM souqak.permissions
      WHERE kind='business' AND name LIKE 'vendor.%' AND name <> 'vendor.catalog.export'`);
    const rights = { all, read: ["vendor.catalog.read"] };

    const people = {};
    async function addPerson(name, works = {}) {
      const email = `${name.toLowerCase()}@example.test`;
      const password = randomBytes(24).toString("hex");
      if (!(await auth.register(email, password)).ok || !(await auth.confirm(code, password)).ok) throw Error(`Test person ${name}`);
      const login = await auth.signIn(email, password);
      const { accountId } = await auth.resolve(login.session);
      await auth.signOut(login.session);
      await as(null, "INSERT INTO souqak.identities (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [accountId]);
      for (const [store, kind] of Object.entries(works))
        await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [accountId, store, rights[kind]]);
      return people[name] = { email, password, accountId, stores: Object.keys(works) };
    }
    for (const [name, works] of Object.entries(cast)) await addPerson(name, works);

    await fillStore(as, people.vendor.accountId, "test-one");

    const earlier = process.env.SOUQAK_ORIGIN;
    if (origin && !native) {
      globalThis.souqakDatabase = Promise.resolve(database);
      // Never dialled: the app takes the database above. It only has to be set.
      process.env.SOUQAK_DATABASE_URL = "embedded";
    }
    if (origin) process.env.SOUQAK_ORIGIN = origin;
    return {
      people, database, as, addPerson, migrate,
      async close() {
        if (origin) {
          delete globalThis.souqakDatabase;
          delete process.env.SOUQAK_DATABASE_URL;
          if (earlier === undefined) delete process.env.SOUQAK_ORIGIN;
          else process.env.SOUQAK_ORIGIN = earlier;
        }
        await end();
      },
    };
  } catch (error) {
    await end();
    throw error;
  }
}

async function onEmbedded(through) {
  const pglite = new PGlite();
  try {
    await prepare({ exec: sql => pglite.exec(sql), query: (sql, values) => pglite.query(sql, values) },
      randomUUID(), randomUUID(), through);
    const { pool, as } = embeddedPool(pglite, "souqak_app");
    return { database: createDatabase(pool), as, end: () => pglite.close(),
      migrate: sql => pglite.exec(`SET ROLE sq_owner; ${sql}\nRESET ROLE;`) };
  } catch (error) {
    await pglite.close();
    throw error;
  }
}

/** The app opens this one itself, from its address, as it does where it runs. */
async function onNative(bin) {
  const { exec, query, as, password, url, version, close } = await openNativePostgres(bin);
  try {
    await prepare({ exec, query, password }, randomUUID(), randomUUID());
    process.env.SOUQAK_DATABASE_URL = url("souqak_app");
    const database = await appDatabase();
    console.log("Temporary native PostgreSQL " + version);
    return { database, as, async end() {
      delete globalThis.souqakDatabase;
      delete process.env.SOUQAK_DATABASE_URL;
      await database.close();
      await close();
    } };
  } catch (error) {
    delete process.env.SOUQAK_DATABASE_URL;
    await close();
    throw error;
  }
}
