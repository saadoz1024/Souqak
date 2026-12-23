// One embedded PostgreSQL behind lib/server/db.ts, used as the app's limited login.
// PGlite has a single connection, so whoever wants it waits for the one before.
import { protocol } from "@electric-sql/pglite";

export function embeddedPool(pglite, login) {
  let free = Promise.resolve();
  async function lease(user) {
    const before = free;
    let done;
    free = new Promise(resolve => { done = resolve; });
    await before;
    await pglite.exec("SET SESSION AUTHORIZATION " + user);
    return async () => {
      await pglite.exec("SET SESSION AUTHORIZATION postgres");
      done();
    };
  }
  return {
    pool: {
      on() {},
      async end() {},
      async connect() {
        const release = await lease(login);
        return {
          async query({ text, values }) {
            // PGlite hides the command tag, which tells a real COMMIT from a silent rollback.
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
    },
    /** One statement as another login. The database owner when none is given. */
    async as(user, sql, values) {
      const release = await lease(user ?? "postgres");
      try {
        return (await pglite.query(sql, values)).rows;
      } finally {
        await release();
      }
    },
  };
}
