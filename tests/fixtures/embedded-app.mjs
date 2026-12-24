// The real lib/server/db.ts on embedded PostgreSQL, with every migration and the synthetic people and
// shops of app-database.mjs: person a works in shop-a, person b in shop-b, and both can shop.
//
// PGlite has one connection. Each lease switches the login with SET SESSION AUTHORIZATION, so two
// people never act at the same moment here. That needs a real PostgreSQL.
import { PGlite, protocol } from "@electric-sql/pglite";
import { createDatabase } from "../../lib/server/db.ts";
import { customers, prepare } from "./app-database.mjs";

/** `options` go to prepare(). */
export async function embeddedApp(t, options) {
  const pglite = new PGlite();
  t.after(() => pglite.close());
  const app = { pglite, loseNextCommit: false };

  // One user of the single connection at a time, always starting from the administrator.
  let free = Promise.resolve();
  async function lease(user) {
    const before = free;
    let done;
    free = new Promise(resolve => { done = resolve; });
    await before;
    if (user) await pglite.exec("SET SESSION AUTHORIZATION " + user);
    return async () => {
      await pglite.exec("SET SESSION AUTHORIZATION postgres");
      done();
    };
  }

  /** Runs one statement as the administrator, or as the given login without db.ts. */
  app.admin = async (sql, values, user) => {
    const release = await lease(user);
    try {
      return (await pglite.query(sql, values)).rows;
    } finally {
      await release();
    }
  };

  const pool = {
    async connect() {
      const release = await lease("souqak_app");
      return {
        async query({ text, values }) {
          // PGlite hides the command tag, and the tag tells a real COMMIT from a silent rollback.
          if (text === "COMMIT") {
            const { messages } = await pglite.execProtocol(protocol.serialize.query(text));
            if (app.loseNextCommit) {
              app.loseNextCommit = false;
              throw Error("Connection lost after COMMIT");
            }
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

  Object.assign(app, customers());
  await prepare({ exec: sql => pglite.exec(sql), query: (sql, values) => pglite.query(sql, values), ...options },
    app.a.id, app.b.id);
  app.db = createDatabase(pool);
  return app;
}
