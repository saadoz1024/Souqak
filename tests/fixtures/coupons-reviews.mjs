// One embedded database for tests/coupons.mjs and tests/reviews.mjs, with the real lib/server/db.ts and
// the app's one login. Synthetic people and shops.
import { protocol } from "@electric-sql/pglite";
import { createDatabase } from "../../lib/server/db.ts";
import { prepare } from "./app-database.mjs";

/** `pglite` is a new PGlite. `people` maps a name to its store permissions, `{}` for a shopper. */
export async function open(t, pglite, people) {
  t.after(() => pglite.close());

  // PGlite has one connection. One user at a time, and always back to the administrator.
  let free = Promise.resolve();
  async function lease(login) {
    const before = free;
    let done;
    free = new Promise(resolve => { done = resolve; });
    await before;
    await pglite.exec("SET SESSION AUTHORIZATION " + login);
    return async () => {
      try {
        await pglite.exec("SET SESSION AUTHORIZATION postgres");
      } finally {
        // Without this, one failure would leave every later test waiting for ever.
        done();
      }
    };
  }
  const pool = {
    async connect() {
      const release = await lease("souqak_app");
      return {
        async query({ text, values }) {
          // PGlite hides the command tag, and the tag tells a real COMMIT from a silent rollback.
          if (text === "COMMIT") {
            const { messages } = await pglite.execProtocol(protocol.serialize.query(text));
            return { rows: [], rowCount: null, command: messages.find(m => m.name === "commandComplete").text };
          }
          const { rows, affectedRows } = await pglite.query(text, values);
          return { rows, rowCount: affectedRows || rows.length };
        },
        release() { void release(); },
        on() {},
        removeListener() {},
      };
    },
    on() {},
    async end() {},
  };
  /** As the administrator, past every rule: to prepare a case and to look at the tables. */
  async function admin(sql, values) {
    const release = await lease("postgres");
    try {
      return (await pglite.query(sql, values)).rows;
    } finally {
      await release();
    }
  }

  await prepare({ exec: sql => pglite.exec(sql), query: (sql, values) => pglite.query(sql, values) },
    "catalog-a", "catalog-b");
  for (const [name, stores] of Object.entries(people)) {
    await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
    for (const [store, permissions] of Object.entries(stores))
      await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [name, store, permissions]);
  }
  // Shop A sells p-1 to p-4 and shop B sells q-1, at 21.00, 9.99, 0.01, 0 and 50.00 riyals.
  for (const [id, store, price] of [["p-1", "shop-a", 2100], ["p-2", "shop-a", 999], ["p-3", "shop-a", 1],
    ["p-4", "shop-a", 0], ["q-1", "shop-b", 5000]])
    await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar,
      description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      VALUES ($1,$2,$1,true,'منتج','Product','وصف','Text','cat','brand',$3,$3,4,'store',0)`, [id, store, price]);

  const db = createDatabase(pool);
  const bound = identity => ({
    accountId: identity.personId,
    query: (sql, values) => db.query(identity, sql, values),
    transaction: work => db.transaction(identity, work),
  });
  return {
    admin, db,
    guest: (sql, values) => db.query(null, sql, values),
    person: name => bound({ personId: name }),
    /** `claims` lets a test lie to the server's check, to prove that the database refuses by itself. */
    member(name, claims = {}) {
      const [merchantId, permissions] = Object.entries({ ...people[name], ...claims }).at(-1);
      return {
        ...bound({ personId: name, businessId: merchantId }), merchantId,
        memberships: [{ userId: name, merchantId, active: true, permissions }],
      };
    },
  };
}
