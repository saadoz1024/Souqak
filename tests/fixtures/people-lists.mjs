// The real lib/server/db.ts on one embedded PostgreSQL (PGlite), with the two synthetic customers
// and shops of tests/fixtures/app-database.mjs.
import { protocol } from "@electric-sql/pglite";
import { createDatabase } from "../../lib/server/db.ts";
import { customers, prepare } from "./app-database.mjs";

export async function start(t, pglite) {
  t.after(() => pglite.close());
  const { auth, a, b } = customers();
  await prepare({ exec: sql => pglite.exec(sql), query: (sql, values) => pglite.query(sql, values) }, a.id, b.id);

  // PGlite has one connection, so everybody waits for a turn and starts as the administrator.
  let last = Promise.resolve();
  async function turn() {
    const before = last;
    let done;
    last = new Promise(resolve => { done = resolve; });
    await before;
    return done;
  }
  async function admin(sql, values) {
    const done = await turn();
    try {
      return (await pglite.query(sql, values)).rows;
    } finally {
      done();
    }
  }
  const db = createDatabase({
    async connect() {
      const done = await turn();
      await pglite.exec("SET SESSION AUTHORIZATION souqak_app");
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
        release(destroy) {
          void pglite.exec(`${destroy ? "ROLLBACK;" : ""} SET SESSION AUTHORIZATION postgres`).finally(done);
        },
        on() {},
        removeListener() {},
      };
    },
    on() {},
    async end() {},
  });

  /** What lib/server/request.ts promises for a signed-in person, and for a member of a store. */
  const person = accountId => ({
    accountId,
    query: (sql, values) => db.query({ personId: accountId }, sql, values),
    transaction: work => db.transaction({ personId: accountId }, work),
  });
  const member = (accountId, merchantId, permissions) => ({
    accountId, merchantId,
    memberships: [{ userId: accountId, merchantId, active: true, permissions }],
    query: (sql, values) => db.query({ personId: accountId, businessId: merchantId }, sql, values),
    transaction: work => db.transaction({ personId: accountId, businessId: merchantId }, work),
  });
  return { db, admin, person, member, a: person(a.id), b: person(b.id), auth,
    signIns: { a: a.session, b: b.session } };
}
