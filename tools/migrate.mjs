// Brings a PostgreSQL 17 database up to date: roles, migrations and the logins of the app. For any
// server: this computer, Supabase, Google Cloud. The local merchant pilot keeps its own runner,
// tools/merchant-pilot-db.mjs.
//
//   node tools/migrate.mjs [--dry-run]
//
// Every system, test or real, needs a database server of its own, because logins and roles belong to the
// whole server. A server that already holds Souqak in another database is refused.
//
// SOUQAK_OWNER_DATABASE_URL names the database and the login that owns it. That login needs CREATEROLE
// and need not be a superuser. Only this command uses it: never give it to the app or the worker.
//
// These three are the addresses the app and the worker use anyway. For each one that is set, its login
// is made here, or gets the password that the address now holds. So a password lives in one place. The
// addresses are printed without their passwords and not tried: look whether all lead to the same server.
//   SOUQAK_DATABASE_URL            the website
//   SOUQAK_WORKER_DATABASE_URL     the background worker
//   SOUQAK_PAYMENTS_DATABASE_URL   payments and refunds
//
// The connection is encrypted and the server's certificate is checked. A certificate of the provider's
// own goes in with ?sslmode=verify-full&sslrootcert=<file>. ?sslmode=disable works only for this
// computer and for a container in the same private network.
//
// Everything happens in one transaction: it all succeeds or nothing changes. --dry-run does the same
// work and then takes all of it back. While either runs on a live database, tables it changes wait.
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";

const repository = new URL("../db/", import.meta.url);
// lib/server/db.ts and lib/server/worker-db.ts ask for these same settings whenever they connect, but a
// pooler such as Supabase's drops that. So each login has them as its own too. Change both places together.
const serverSettings = { statement_timeout: "15s", lock_timeout: "3s", jit: "off" };
const logins = [
  ["SOUQAK_DATABASE_URL", "sq_app",
    { statement_timeout: "5s", lock_timeout: "3s", idle_in_transaction_session_timeout: "10s", jit: "off" }],
  ["SOUQAK_WORKER_DATABASE_URL", "sq_worker", serverSettings],
  ["SOUQAK_PAYMENTS_DATABASE_URL", "sq_payments", serverSettings],
];

/** The parts of a database address. A mistake names the setting, never what it holds. */
function readAddress(name, env) {
  const text = env[name];
  if (!text) return null;
  const url = URL.canParse(text) ? new URL(text) : null;
  const database = url && decodeURIComponent(url.pathname.slice(1));
  // Whatever the address says wins over our own settings, so it may only say how to encrypt.
  if (!url || !/^postgres(ql)?:$/.test(url.protocol) || !url.hostname || !url.username || !database
    || [...url.searchParams.keys()].some(key => !/^ssl[a-z]+$/.test(key))) {
    throw Error(`${name} must be postgresql://login:password@host:port/database, with only ssl parameters after it`);
  }
  // A pooler such as Supabase's wants login.project. The role in the database is the part before the dot.
  // All its projects share one host, so `place`, which may be printed, keeps the login as it was written.
  return { text, host: url.hostname, place: `${url.username} at ${url.host}`, database,
    login: decodeURIComponent(url.username).split(".")[0], password: decodeURIComponent(url.password) };
}

/** Opens the connection of the database owner. */
export async function connectAsOwner(env = process.env) {
  const name = "SOUQAK_OWNER_DATABASE_URL";
  const address = readAddress(name, env);
  if (!address) throw Error(`${name} is not set`);
  const client = new pg.Client({ connectionString: address.text, ssl: true, connectionTimeoutMillis: 10_000 });
  // This computer, or a name without a dot, which only a private network can answer.
  const near = /^(?:127(?:\.\d+){3}|\[::1\]|[a-z][a-z0-9_-]*)$/i.test(address.host);
  if (!near && (!client.ssl || client.ssl.rejectUnauthorized === false)) {
    throw Error(`${name} must encrypt and check the server's certificate: use sslmode=verify-full`);
  }
  // Heard here, so that a lost connection does not end the process. The next statement reports it.
  client.on("error", () => {});
  await client.connect();
  return { client, address };
}

/** Ends the transaction. An answer that never came does not say whether it was saved. */
export async function commit(client) {
  await client.query("COMMIT").catch(error => {
    if (error.severity === "ERROR") throw error;
    throw Object.assign(Error("The connection was lost at the very end, so the work may be saved or not. Run it again"),
      { unsure: true });
  });
}

/** Ends a command that failed. */
export function report(error) {
  console.error((error.unsure ? "" : "Nothing has changed. ") + error.message);
  process.exitCode = 1;
}

// Append steps to preserve recorded positions. The positions are those of db/pilot/migrations.json,
// also for the pilot's invented stores, which never go into any other database.
function readSteps(folder) {
  const read = path => readFileSync(new URL(path, folder), "utf8").replaceAll("\r\n", "\n");
  const pinned = JSON.parse(read("pilot/migrations.json"));
  const files = readdirSync(new URL("migrations/", folder)).filter(file => file.endsWith(".sql")).sort();
  const listed = pinned.filter(([, , kind]) => kind === undefined).map(([file]) => file);
  if (JSON.stringify(files) !== JSON.stringify(listed)) {
    throw Error("db/pilot/migrations.json differs from the files in db/migrations");
  }
  const steps = pinned.flatMap(([file, sha256, kind], index) => {
    if (kind === "fixture") return [];
    if (kind !== undefined || !/^[a-z0-9.-]+\.sql$/.test(file)) throw Error("Invalid line in db/pilot/migrations.json");
    const sql = read("migrations/" + file);
    if (createHash("sha256").update(sql).digest("hex") !== sha256) {
      throw Error(`${file} is not the file that was reviewed: its checksum differs`);
    }
    // The runner owns the transaction, so that a change and its line in the history belong together.
    const match = sql.match(/^((?:--[^\n]*\n|\n)*)BEGIN;\n([\s\S]*)\nCOMMIT;((?:\n(?:--[^\n]*)?)*\s*)$/);
    if (!match) throw Error(`${file} must start with BEGIN; and end with COMMIT;`);
    return [{ position: index + 1, file, sha256, body: match[1] + match[2] + match[3] }];
  });
  return { roles: read("roles.sql"), steps };
}

/** What PostgreSQL stores instead of a password. Made here, so that no server log can show the password. */
function scramVerifier(password) {
  const salt = randomBytes(16);
  const salted = pbkdf2Sync(password, salt, 4096, 32, "sha256");
  const sign = text => createHmac("sha256", salted).update(text).digest();
  const stored = createHash("sha256").update(sign("Client Key")).digest("base64");
  return `SCRAM-SHA-256$4096:${salt.toString("base64")}$${stored}:${sign("Server Key").toString("base64")}`;
}

function readLogins(owner, env) {
  const found = logins.flatMap(([setting, group, options]) => {
    const address = readAddress(setting, env);
    if (!address) return [];
    const { login, password, database, place } = address;
    if (database !== owner.database) throw Error(`${setting} names another database than SOUQAK_OWNER_DATABASE_URL`);
    if (!/^[a-z_][a-z0-9_]{0,62}$/.test(login)) throw Error(`The login in ${setting} may hold only a-z, 0-9 and _`);
    // Beyond plain ASCII both sides would have to rewrite the password in the same way first.
    if (!/^[\x21-\x7e]{16,}$/.test(password)) {
      throw Error(`The password in ${setting} needs at least 16 characters, only letters, digits and common signs`);
    }
    return [{ setting, group, options, login, password, place }];
  });
  if (new Set([owner.login, ...found.map(each => each.login)]).size !== found.length + 1) {
    throw Error("The owner, the website, the worker and payments each need a login of their own");
  }
  return found;
}

async function makeLogin(client, { setting, group, options, login, password, place }) {
  const name = pg.escapeIdentifier(login);
  const { rows: [found] } = await client.query(`
    SELECT rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication AS strong,
      ARRAY(SELECT DISTINCT held.rolname::text FROM pg_auth_members m JOIN pg_roles held ON held.oid = m.roleid
            WHERE m.member = r.oid) AS groups
    FROM pg_roles r WHERE rolname = $1`, [login]);
  // Never take over a login that belongs to somebody else, such as one of the provider's.
  if (found && (found.strong || found.groups.join() !== group)) {
    throw Error(`The login in ${setting} exists already and is not only a member of ${group}. Choose another name`);
  }
  await client.query(`${found ? "ALTER" : "CREATE"} ROLE ${name} LOGIN PASSWORD ${pg.escapeLiteral(scramVerifier(password))}`);
  if (!found) await client.query(`GRANT ${group} TO ${name} WITH INHERIT TRUE, SET FALSE`);
  for (const [option, value] of Object.entries(options)) {
    await client.query(`ALTER ROLE ${name} SET ${option} = '${value}'`);
  }
  // A statement whose caller has gone stops early. A server on Windows cannot do this.
  await client.query(`DO $$ BEGIN
    ALTER ROLE ${name} SET client_connection_check_interval = '1s';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END $$`);
  return `${login} (${group}): ${found ? "password set again" : "made"}. ${setting} names ${place}`;
}

// Every login besides the given ones that belongs to one of the four groups meant for one login each, also
// through a group in between. Another name in an address makes a new login, and the old one stays behind
// with its password and its rights.
const otherLogins = `
  SELECT r.rolname || ' (' || string_agg(held.rolname, ', ' ORDER BY held.rolname) || ')' AS login
  FROM pg_roles r JOIN pg_roles held ON pg_has_role(r.oid, held.oid, 'MEMBER')
  WHERE held.rolname IN ('sq_owner', 'sq_app', 'sq_worker', 'sq_payments')
    AND r.rolcanlogin AND NOT r.rolsuper AND r.rolname <> ALL($1)
  GROUP BY r.rolname ORDER BY r.rolname`;

// Whatever a server grants by default to roles of its own, such as Supabase's anon and authenticated,
// must not reach our things. Neither must PUBLIC: the website, the worker and payments all have the schema
// souqak, so whatever PUBLIC may call there is open to all three. PostgreSQL opens every new function to
// PUBLIC and leaves its list of rights empty, which acldefault() fills in. So a migration must REVOKE it.
// One function stays open on purpose: a row rule needs it for everyone who reads the activity.
const openToOthers = `
  WITH ours AS (SELECT n.* FROM pg_namespace n JOIN pg_roles o ON o.oid = n.nspowner WHERE o.rolname = 'sq_owner'),
  things (name, owner, rights) AS (
    SELECT 'schema ' || nspname, nspowner, nspacl FROM ours
    UNION ALL SELECT c.oid::regclass::text, c.relowner, c.relacl FROM pg_class c JOIN ours ON ours.oid = c.relnamespace
    UNION ALL SELECT c.oid::regclass || '.' || a.attname, c.relowner, a.attacl
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN ours ON ours.oid = c.relnamespace
    UNION ALL SELECT p.oid::regprocedure::text, p.proowner, coalesce(p.proacl, acldefault('f', p.proowner))
      FROM pg_proc p JOIN ours ON ours.oid = p.pronamespace),
  groups AS (SELECT oid FROM pg_roles WHERE rolname LIKE 'sq\\_%' AND NOT rolcanlogin)
  SELECT DISTINCT name FROM things LEFT JOIN LATERAL aclexplode(rights) AS given ON true
  WHERE owner NOT IN (SELECT oid FROM groups)
    OR given.grantee NOT IN (SELECT oid FROM groups)
      AND NOT (given.grantee = 0 AND name = 'dashboard_policy.supplier_order_allowed(text)')
  ORDER BY name`;

/**
 * Does the whole run. Returns what it did. Throws, with nothing changed, when anything is wrong.
 * `sharedServer` allows a second Souqak on one server. Only for our own tests, so the command has no such option.
 */
export async function migrate({ env = process.env, folder = repository, dryRun = false, sharedServer = false } = {}) {
  const { roles, steps } = readSteps(folder);
  const { client, address } = await connectAsOwner(env);
  try {
    const wanted = readLogins(address, env);
    // The names in our files are complete, so nothing in "public" can stand in for them.
    await client.query(`BEGIN ISOLATION LEVEL READ COMMITTED;
      SET LOCAL search_path = pg_catalog, pg_temp;
      SET LOCAL statement_timeout = 0;
      SET LOCAL lock_timeout = '5min'`);
    const { rows: [me] } = await client.query(`
      SELECT current_setting('server_version_num')::integer / 10000 AS version,
        r.rolsuper OR r.rolcreaterole AND pg_has_role(d.datdba, 'USAGE') AS able
      FROM pg_roles r, pg_database d WHERE r.rolname = session_user AND d.datname = current_database()`);
    if (me.version !== 17) throw Error(`This needs PostgreSQL 17, the server is ${me.version}`);
    if (!me.able) throw Error("The login in SOUQAK_OWNER_DATABASE_URL must own the database and have CREATEROLE");
    // One run at a time. A second one waits here, and then finds the work done.
    await client.query("SELECT pg_advisory_xact_lock(102791, 17)");
    // On a shared server the website of a test system could reach the data of the real one, and a login with
    // the same name would get another password while the first system still uses the old one. db/roles.sql and
    // the local pilot both write sq_app into the list of rights of their database.
    const { rows: [elsewhere] } = await client.query(`
      SELECT d.datname AS name FROM pg_database d CROSS JOIN LATERAL aclexplode(d.datacl) AS given
      JOIN pg_roles r ON r.oid = given.grantee
      WHERE r.rolname = 'sq_app' AND d.datname <> current_database()`);
    if (elsewhere && !sharedServer) {
      throw Error(`This server already holds Souqak in the database ${elsewhere.name}. `
        + "Every system, test or real, needs a server of its own");
    }
    // From here a busy table ends the run instead of making the website wait behind it.
    await client.query("SET LOCAL lock_timeout = '10s'; SET LOCAL createrole_self_grant = ''");
    await client.query(roles);

    await client.query("SET LOCAL ROLE sq_owner");
    const { rows: [seen] } = await client.query(`SELECT
      EXISTS (SELECT FROM pg_namespace WHERE nspname = 'souqak_migrations') AS history,
      EXISTS (SELECT FROM pg_namespace WHERE nspname = 'souqak') AS tables`);
    if (!seen.history) {
      if (seen.tables) throw Error("This database holds Souqak's tables without the history of this runner. It stays as it is");
      await client.query(`CREATE SCHEMA souqak_migrations;
        CREATE TABLE souqak_migrations.history (
          position integer PRIMARY KEY,
          filename text NOT NULL UNIQUE,
          sha256 text NOT NULL,
          applied_at timestamptz NOT NULL DEFAULT now()
        )`);
    }
    const { rows: done } = await client.query("SELECT position, filename, sha256 FROM souqak_migrations.history ORDER BY position");
    if (seen.history && !done.length) throw Error("The history of this database is empty");
    // The recorded steps must be the first ones of the list, unchanged and in the same places.
    done.forEach((line, index) => {
      const step = steps[index];
      if (line.position !== step?.position || line.filename !== step.file || line.sha256 !== step.sha256) {
        throw Error(`The history of this database differs from db/pilot/migrations.json at ${line.filename}`);
      }
    });
    const pending = steps.slice(done.length);
    for (const { position, file, sha256, body } of pending) {
      try {
        await client.query(body);
        const { rows: [{ role }] } = await client.query("SELECT current_user AS role");
        if (role !== "sq_owner") throw Error(`It ends as the role ${role}`);
        await client.query("INSERT INTO souqak_migrations.history VALUES ($1, $2, $3)", [position, file, sha256]);
      } catch (error) {
        throw Error(`${file}: ${error.message}`, { cause: error });
      }
    }
    await client.query("RESET ROLE");
    const { rows: open } = await client.query(openToOthers);
    if (open.length) {
      throw Error("Open to roles that are not ours or to PUBLIC, or owned by one: "
        + open.slice(0, 10).map(row => row.name).join(", ")
        + (open.length > 10 ? ` and ${open.length - 10} more` : ""));
    }
    const made = [];
    for (const login of wanted) made.push(await makeLogin(client, login));
    const { rows: others } = await client.query(otherLogins, [[address, ...wanted].map(each => each.login)]);
    if (dryRun) await client.query("ROLLBACK");
    else await commit(client);
    return { database: address.database, owner: address.place, before: done.length,
      added: pending.map(step => step.file), logins: made, others: others.map(row => row.login),
      missing: logins.map(([setting]) => setting).filter(setting => !wanted.some(login => login.setting === setting)) };
  } finally {
    // Without a COMMIT the server takes everything back.
    await client.end().catch(() => {});
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const dryRun = args[0] === "--dry-run";
  try {
    if (args.length > (dryRun ? 1 : 0)) throw Error("Usage: node tools/migrate.mjs [--dry-run]");
    const result = await migrate({ dryRun });
    console.log(`Database ${result.database}, as ${result.owner}: `
      + `${result.before} migrations were there, ${result.added.length} added.`);
    for (const file of result.added) console.log("  " + file);
    for (const login of result.logins) console.log(`Login ${login}.`);
    for (const login of result.others) {
      console.log(`Another login also has our rights: ${login}. If it is an old one of yours, remove it with DROP ROLE.`);
    }
    for (const setting of result.missing) console.log(`No login: ${setting} is not set.`);
    console.log(dryRun ? "Dry run: all of it worked and was taken back. Nothing has changed." : "Done.");
  } catch (error) {
    report(error);
  }
}
