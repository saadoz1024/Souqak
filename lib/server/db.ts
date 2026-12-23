// The app's one database connection. Server only.
//
// SOUQAK_DATABASE_URL names a limited login that belongs to sq_app (see
// db/migrations/2026-12-24-01-app-connection.sql). Without it appDatabase() is null and
// the app keeps its sample data and closed routes. The connection is encrypted and the
// server's certificate is checked. A database on this computer needs ?sslmode=disable.
//
// Every request runs in one transaction that names the person and the active business.
// The row rules in the database read exactly those two settings. The person must come
// from a session the server has checked, never from anything the browser sent as is.

export type Identity = Readonly<{ personId: string; businessId?: string | null }>;
export type Result = { rows: Record<string, unknown>[]; rowCount: number | null };
export type Query = (sql: string, values?: unknown[]) => Promise<Result>;
export type Options = Readonly<{ readOnly?: boolean; signal?: AbortSignal }>;

export type Database = {
  /**
   * Commits when work resolves and rolls back when it throws. A null identity sees only public data.
   * A write whose COMMIT gets no answer may be saved or not: check the error with isCommitUnknown.
   */
  transaction<T>(identity: Identity | null, work: (query: Query) => Promise<T>, options?: Options): Promise<T>;
  /** One statement in its own transaction. Resolves only after COMMIT. */
  query(identity: Identity | null, sql: string, values?: unknown[], options?: Options): Promise<Result>;
  /** For repositories that take `(account, work)` and want rows back. */
  forAccount(options?: Options): <T>(account: string,
    work: (query: (sql: string, values: unknown[]) => Promise<Result["rows"]>) => Promise<T>) => Promise<T>;
  close(): Promise<void>;
};

type Client = {
  query(config: { text: string; values?: unknown[]; queryMode?: "extended" }):
    Promise<Result & { command?: string }>;
  release(destroy?: boolean): void;
  /** "I" when no transaction is open. Pools in tests may leave it out. */
  getTransactionStatus?(): string | null;
};
type Listening = { on(event: "error", handler: () => void): unknown };
export type Pool = Listening & {
  connect(): Promise<Client>;
  on(event: "connect", handler: (client: Listening) => void): unknown;
  end(): Promise<void>;
};

/**
 * True when COMMIT was sent and no clear answer came back, so the change may be saved or not.
 * Ask the person to check before trying again. Never say "not saved" and never repeat the write.
 * It compares a code because Next can load this file twice, and instanceof would then miss it.
 */
export const isCommitUnknown = (error: unknown) =>
  (error as { code?: unknown } | null | undefined)?.code === "COMMIT_UNKNOWN";

// Everything up to COMMIT, including the caller's own work, must finish in this time.
const transactionMs = 15_000;
// Then COMMIT, ROLLBACK and the clean-up may each take this long: a little more than the server's
// 5 seconds for a statement. The server stops that clock before it commits, so for COMMIT this is
// the only limit.
const endingMs = 6_000;

const id = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Ending a transaction inside work would drop the person for whatever runs next.
const transactionControl = /^\s*(?:BEGIN|START|COMMIT|END|ABORT|ROLLBACK(?!\s+TO\b))\b/i;

// Never the owner's login: only a member of sq_app that belongs to nothing else, and that cannot
// bypass or own the rules. USAGE for sq_app, because whoever creates a role is a member of it too.
const identify = `
  SELECT set_config('souqak.person_id', $1, true), set_config('souqak.merchant_id', $2, true),
    (current_user = session_user AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole
      AND NOT r.rolcreatedb AND NOT r.rolreplication
      AND EXISTS (SELECT FROM pg_catalog.pg_roles a
                  WHERE a.rolname = 'sq_app' AND pg_has_role(session_user, a.oid, 'USAGE'))
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_roles o
                      WHERE o.oid <> r.oid AND pg_has_role(session_user, o.oid, 'MEMBER')
                        AND o.rolname NOT IN ('sq_app', 'sq_guest', 'sq_member', 'sq_shopper', 'sq_accounts'))
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_namespace n
                      WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
                        AND pg_has_role(session_user, n.nspowner, 'MEMBER'))
    ) AS limited
  FROM pg_catalog.pg_roles r WHERE r.rolname = session_user`;

function checked(value: string | null | undefined) {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string" || value.length > 128 || !id.test(value)) throw Error("Invalid identity");
  return value;
}

const ignore = () => {};

export function createDatabase(pool: Pool, limitMs: number = transactionMs, endMs: number = endingMs): Database {
  // An idle connection that drops is replaced by the pool. Never log the raw error.
  pool.on("error", () => console.warn("Database connection lost"));
  // The pool listens only while a connection is idle. Unheard, a shutdown message would stop the
  // process, so every connection is heard for its whole life. The next statement reports the loss.
  pool.on("connect", client => client.on("error", ignore));
  let closing: Promise<void> | undefined;

  async function transaction<T>(identity: Identity | null, work: (query: Query) => Promise<T>,
    options: Options = {}): Promise<T> {
    if (identity !== null && !identity?.personId) throw Error("Invalid identity");
    const person = checked(identity?.personId);
    const business = checked(identity?.businessId);
    const deadline = AbortSignal.timeout(limitMs);
    const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
    signal.throwIfAborted();

    let cancel!: (reason: unknown) => void;
    const cancelled = new Promise<never>((_, reject) => { cancel = reject; });
    cancelled.catch(() => {});
    const onAbort = () => cancel(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    const unlessCancelled = <V>(promise: Promise<V>) => Promise.race([promise, cancelled]);

    let client: Client | undefined;
    let open = true;
    // A connection goes back to the pool only after a confirmed, clean end.
    let destroy = true;
    let unanswered = false;
    try {
      // connect() can also throw at once, for example when a certificate file is missing.
      const connecting = (async () => pool.connect())();
      try {
        client = await unlessCancelled(connecting);
      } catch (error) {
        // The connection may still arrive after the caller has gone.
        connecting.then(late => late.release(), ignore);
        if (signal.aborted) throw error;
        // A connection error can quote the server address or login. Only its code is safe to log.
        console.error("Database unavailable:", (error as { code?: unknown } | null)?.code
          ?? "no code (no answer in time, or a server without encryption)");
        throw Error("Database unavailable");
      }
      const connection = client;
      const run = (text: string, values: unknown[] = []) =>
        // The extended protocol runs one statement only, so the text cannot carry a second one.
        connection.query({ text, values, queryMode: "extended" });
      const finish = (text: string) => within(endMs, run(text));
      try {
        await unlessCancelled(run("BEGIN ISOLATION LEVEL READ COMMITTED"
          + (options.readOnly ? " READ ONLY" : "")));
        const bound = await unlessCancelled(run(identify, [person, business]));
        if (bound.rows[0]?.limited !== true) throw Error("Database login is not allowed");
        const started: Promise<unknown>[] = [];
        let unsent = false;
        const send: Query = async (sql, values) => {
          // A query left running after the transaction must never reach the next person.
          if (!open || signal.aborted) throw Error("Transaction is over");
          if (transactionControl.test(sql)) throw Error("Transaction control is not allowed");
          const { rows, rowCount } = await run(sql, values).catch(error => {
            // The server remembers its own failures until COMMIT. It never saw this one.
            if (!error?.severity) unsent = true;
            throw error;
          });
          return { rows, rowCount };
        };
        const query: Query = (sql, values) => {
          const answer = send(sql, values);
          // This also hears a failure that work never waits for. Unheard, it would stop the process.
          started.push(answer.then(ignore, ignore));
          return answer;
        };
        const result = await unlessCancelled((async () => work(query))());
        open = false;
        // What work started without waiting for it still belongs to this transaction.
        await unlessCancelled(Promise.all(started));
        if (unsent) throw Error("Transaction failed");
        // A comment can hide a COMMIT from the pattern above, but not from the driver.
        if (connection.getTransactionStatus?.() === "I") throw Error("Transaction control is not allowed");
        // An abort cannot interrupt COMMIT: the caller must learn what happened.
        const end = await finish("COMMIT").catch(error => {
          // Only the server's own ERROR proves that nothing was saved. Codes in class 08 are about
          // the connection: a pooler uses them when it lost the server.
          if (error?.severity === "ERROR" && !String(error.code).startsWith("08")) throw error;
          unanswered = true;
          // A read-only transaction has nothing to save, so it is an ordinary failure.
          throw options.readOnly ? Error("Database unavailable")
            : Object.assign(Error("The change may or may not be saved"),
              { name: "CommitUnknownError", code: "COMMIT_UNKNOWN" });
        });
        // PostgreSQL answers ROLLBACK when work swallowed a failed statement.
        if (end.command !== "COMMIT") throw Error("Transaction failed");
        destroy = !await reset(finish);
        return result;
      } catch (error) {
        open = false;
        // A cancelled statement or an unanswered COMMIT may still be running. Send nothing after
        // it and drop the connection.
        if (!signal.aborted && !unanswered) {
          try {
            await finish("ROLLBACK");
            destroy = !await reset(finish);
          } catch {
            // Unconfirmed state. The connection is destroyed below.
          }
        }
        throw error;
      }
    } finally {
      open = false;
      signal.removeEventListener("abort", onAbort);
      client?.release(destroy);
    }
  }

  return Object.freeze({
    transaction,
    query: (identity: Identity | null, sql: string, values?: unknown[], options?: Options) =>
      transaction(identity, run => run(sql, values), options),
    forAccount: (options?: Options) => <T>(account: string,
      work: (query: (sql: string, values: unknown[]) => Promise<Result["rows"]>) => Promise<T>) =>
      transaction({ personId: account },
        query => work((sql, values) => {
          const rows = query(sql, values).then(result => result.rows);
          // A promise of its own, so its failure must be heard as well.
          rows.catch(ignore);
          return rows;
        }), options),
    close: () => closing ??= pool.end(),
  });
}

// Stops waiting after ms. The statement itself may still be running on the server.
async function within<T>(ms: number, answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Error("Database did not answer in time")), ms);
  });
  try {
    return await Promise.race([answer, late]);
  } finally {
    clearTimeout(timer);
  }
}

// Clears anything a repository set for the session, not only for the transaction.
async function reset(run: (sql: string) => Promise<unknown>) {
  try {
    await run("DISCARD ALL");
    return true;
  } catch {
    return false;
  }
}

const shared = globalThis as typeof globalThis & { souqakDatabase?: Promise<Database> };

/** The one pool for this process, or null when no connection is configured. */
export function appDatabase(): Promise<Database | null> {
  const connectionString = process.env.SOUQAK_DATABASE_URL;
  if (!connectionString) return Promise.resolve(null);
  return shared.souqakDatabase ??= connect(connectionString).catch(error => {
    shared.souqakDatabase = undefined;
    throw error;
  });
}

async function connect(connectionString: string) {
  // Whatever the address says wins over the settings below, so it may only say how to encrypt.
  // A bare ?ssl is refused as well: the driver reads it as no encryption.
  if (!URL.canParse(connectionString)
    || [...new URL(connectionString).searchParams.keys()].some(name => !/^ssl[a-z]+$/.test(name)))
    throw Error("SOUQAK_DATABASE_URL must be an address whose only parameters are ssl ones, such as sslmode");
  // Loaded only when a connection is configured.
  const { default: pg } = await import("pg");
  return createDatabase(new pg.Pool({
    connectionString,
    ssl: true,
    max: 10,
    connectionTimeoutMillis: 3_000,
    idleTimeoutMillis: 10_000,
    keepAlive: true,
    // Left out, the system waits about two hours before it first checks a silent connection.
    keepAliveInitialDelayMillis: 5_000,
    statement_timeout: 5_000,
    lock_timeout: 3_000,
    idle_in_transaction_session_timeout: 10_000,
    // PostgreSQL may compile a query before it runs it. For our short queries that took most of the time:
    // a checkout review 380 ms with it, 4 ms without (PostgreSQL 17.12, 23 December 2026).
    options: "-c search_path=pg_catalog,pg_temp -c jit=off",
  }));
}
