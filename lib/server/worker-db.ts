// The two connections that act for Souqak itself and for no person. Server only.
//
//   SOUQAK_WORKER_DATABASE_URL    a login of sq_worker: scans, cleaning, unpaid orders, the outbox
//   SOUQAK_PAYMENTS_DATABASE_URL  a login of sq_payments: how a payment or a refund ended
//
// tools/migrate.mjs makes both logins. They reach functions only, never a table. A request of a person
// never uses them, except that the notice of a payment company is answered with the second one.
// As in db.ts the connection is encrypted and the server's certificate is checked. A database on this
// computer needs ?sslmode=disable.
import type { Pool, Result } from "./db.ts";

export type ServerDatabase = Readonly<{
  /**
   * One statement in its own transaction. Resolves only after it is saved. When no clear answer came
   * back it may be saved or not: check the error with isCommitUnknown of db.ts.
   */
  query(sql: string, values?: unknown[]): Promise<Result>;
  close(): Promise<void>;
}>;

type Group = "sq_worker" | "sq_payments";

// The same demands as in db.ts, for a login that belongs to this one group and to nothing else.
const identify = `
  SELECT (current_user = session_user AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole
      AND NOT r.rolcreatedb AND NOT r.rolreplication
      AND EXISTS (SELECT FROM pg_catalog.pg_roles g
                  WHERE g.rolname = $1 AND pg_has_role(session_user, g.oid, 'USAGE'))
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_roles o
                      WHERE o.oid <> r.oid AND o.rolname <> $1 AND pg_has_role(session_user, o.oid, 'MEMBER'))
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_namespace n
                      WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
                        AND pg_has_role(session_user, n.nspowner, 'MEMBER'))
    ) AS limited
  FROM pg_catalog.pg_roles r WHERE r.rolname = session_user`;

const ignore = () => {};

export function createServerDatabase(pool: Pool, group: Group): ServerDatabase {
  // As in db.ts: an unheard connection error would stop the process. Never log the raw error.
  pool.on("error", () => console.warn("Database connection lost"));
  pool.on("connect", client => client.on("error", ignore));
  let closing: Promise<void> | undefined;

  async function query(sql: string, values: unknown[] = []): Promise<Result> {
    // connect() can also throw at once, for example when a certificate file is missing.
    const client = await (async () => pool.connect())().catch(unavailable);
    // A connection goes back to the pool only when the server has said clearly how it went.
    let destroy = true;
    try {
      // The extended protocol runs one statement only, so the text cannot carry a second one.
      const seen = await client.query({ text: identify, values: [group], queryMode: "extended" }).catch(unavailable);
      if (seen.rows[0]?.limited !== true) throw Error("Database login is not allowed");
      const { rows, rowCount } = await client.query({ text: sql, values, queryMode: "extended" }).catch(error => {
        // Only the server's own ERROR proves that nothing was saved. Class 08 is about the connection.
        if (error?.severity === "ERROR" && !String(error.code).startsWith("08")) {
          destroy = false;
          throw error;
        }
        throw Object.assign(Error("The change may or may not be saved"),
          { name: "CommitUnknownError", code: "COMMIT_UNKNOWN" });
      });
      // A BEGIN would leave everything after it unsaved.
      if (client.getTransactionStatus?.() !== "I") throw Error("Transaction control is not allowed");
      destroy = false;
      return { rows, rowCount };
    } finally {
      client.release(destroy);
    }
  }

  return Object.freeze({ query, close: () => closing ??= pool.end() });
}

function unavailable(error: unknown): never {
  // A connection error can quote the server address or login. Only its code is safe to log.
  console.error("Database unavailable:", (error as { code?: unknown } | null)?.code
    ?? "no code (no answer in time, or a server without encryption)");
  throw Error("Database unavailable");
}

// On globalThis, because Next can load this file twice.
const shared = globalThis as typeof globalThis & { souqakServerDatabases?: Map<Group, Promise<ServerDatabase>> };

/** For the background worker. Null when SOUQAK_WORKER_DATABASE_URL is not set. */
export const workerDatabase = () => open("SOUQAK_WORKER_DATABASE_URL", "sq_worker");

/** For payments and refunds only. Null when SOUQAK_PAYMENTS_DATABASE_URL is not set. */
export const paymentsDatabase = () => open("SOUQAK_PAYMENTS_DATABASE_URL", "sq_payments");

async function open(setting: string, group: Group): Promise<ServerDatabase | null> {
  const connectionString = process.env[setting];
  if (!connectionString) return null;
  const databases = shared.souqakServerDatabases ??= new Map();
  let database = databases.get(group);
  if (!database) {
    database = connect(setting, connectionString, group);
    databases.set(group, database);
    database.catch(() => databases.delete(group));
  }
  return database;
}

async function connect(setting: string, connectionString: string, group: Group) {
  // Whatever the address says wins over the settings below, so it may only say how to encrypt.
  if (!URL.canParse(connectionString)
    || [...new URL(connectionString).searchParams.keys()].some(name => !/^ssl[a-z]+$/.test(name)))
    throw Error(`${setting} must be an address whose only parameters are ssl ones, such as sslmode`);
  const { default: pg } = await import("pg");
  return createServerDatabase(new pg.Pool({
    connectionString,
    ssl: true,
    max: 4,
    connectionTimeoutMillis: 3_000,
    idleTimeoutMillis: 10_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 5_000,
    // Longer than for a person's request: one call may work through a hundred orders. The last one is
    // our own clock, for a server that has gone silent. A pooler can drop the limits and jit, so
    // tools/migrate.mjs gives them to both logins as well. Change both places together.
    statement_timeout: 15_000,
    lock_timeout: 3_000,
    query_timeout: 20_000,
    options: "-c search_path=pg_catalog,pg_temp -c jit=off",
  }), group);
}
