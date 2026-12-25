import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const pilot = new URL("../db/pilot/", import.meta.url);
const migrations = new URL("../db/migrations/", import.meta.url);
const read = url => readFileSync(url, "utf8").replaceAll("\r\n", "\n");
// Append steps to preserve recorded positions, including the original fixture.
const pinned = JSON.parse(read(new URL("migrations.json", pilot)));

const files = readdirSync(migrations).filter(file => file.endsWith(".sql")).sort();
const listed = pinned.filter(([, , kind]) => kind === undefined).map(([file]) => file);
if (JSON.stringify(files) !== JSON.stringify(listed)) {
  throw new Error("Pilot migration manifest differs from the repository migration list");
}

const versions = pinned.map(([file, digest, kind], index) => {
  if (!/^[a-z0-9.-]+\.sql$/.test(file) || !/^[a-f0-9]{64}$/.test(digest) ||
    (kind !== undefined && kind !== "fixture")) {
    throw new Error("Invalid pilot migration manifest");
  }
  const directory = kind === "fixture" ? pilot : migrations;
  const sql = read(new URL(file, directory));
  if (createHash("sha256").update(sql).digest("hex") !== digest) {
    throw new Error("Pilot migration checksum mismatch: " + file);
  }
  // Keep the reviewed migration bytes intact on disk. The runner owns the
  // transaction so that DDL and history are committed together.
  const wrapper = /^((?:--[^\n]*\n|\n)*)BEGIN;\n([\s\S]*)\nCOMMIT;((?:\n(?:--[^\n]*)?)*\s*)$/;
  const match = sql.match(wrapper);
  if (!match) throw new Error("Unexpected migration wrapper: " + file);
  return { values: `(${index + 1}, '${file}', '${digest}')`, body: match[1] + match[2] + match[3], position: index + 1 };
});

const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== "--initialize")) {
  throw new Error("Usage: node tools/merchant-pilot-db.mjs [--initialize]");
}

const sql = String.raw`
BEGIN ISOLATION LEVEL READ COMMITTED;
DO $$
BEGIN
    IF current_database() <> 'souqak_merchant_pilot' OR session_user <> 'sq_pilot_admin'
       OR current_setting('server_version_num')::integer / 10000 <> 17 THEN
        RAISE EXCEPTION 'Expected the isolated PostgreSQL 17 merchant pilot';
    END IF;
END
$$;
SELECT pg_advisory_xact_lock(102791, 17);
SELECT to_regclass('pilot_bootstrap.history') IS NULL AS fresh \gset
\if :fresh
\if :initialize
DO $$
BEGIN
    IF EXISTS (
        SELECT FROM pg_namespace
        WHERE nspname NOT IN ('public', 'pg_catalog', 'information_schema', 'pg_toast')
          AND nspname !~ '^pg_(toast_)?temp_[0-9]+$'
    ) OR EXISTS (
        SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace
    ) OR EXISTS (
        SELECT FROM pg_depend
        WHERE refclassid = 'pg_namespace'::regclass AND refobjid = 'public'::regnamespace
    ) OR EXISTS (
        SELECT FROM pg_extension WHERE extname <> 'plpgsql'
    ) OR EXISTS (
        SELECT FROM pg_largeobject_metadata
    ) THEN
        RAISE EXCEPTION 'Pilot initialization requires an empty database';
    END IF;
END
$$;
\else
DO $$ BEGIN
    RAISE EXCEPTION 'Pilot history is missing. Use --initialize on a new pilot database';
END $$;
\endif
${read(new URL("roles.sql", pilot))}
\endif
${read(new URL("app-roles.sql", pilot))}
-- A database that took the accounts migration without sq_accounts has no grants, and its history
-- says the migration is done. Nothing here repairs that, so stop.
DO $$
BEGIN
    IF to_regnamespace('auth_private') IS NOT NULL
       AND NOT has_schema_privilege('sq_accounts', 'auth_private', 'USAGE') THEN
        RAISE EXCEPTION 'This database was upgraded without the role sq_accounts: its grants on auth_private are missing. Repair them by hand or start a new pilot database';
    END IF;
END
$$;
SET LOCAL ROLE sq_pilot_owner;
\if :fresh
CREATE SCHEMA pilot_bootstrap;
REVOKE ALL ON SCHEMA pilot_bootstrap FROM PUBLIC;
CREATE TABLE pilot_bootstrap.history (
    position integer PRIMARY KEY,
    filename text NOT NULL UNIQUE,
    sha256 text NOT NULL
);
\else
DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM pilot_bootstrap.history) THEN
        RAISE EXCEPTION 'Pilot migration history is empty';
    END IF;
END $$;
\endif
DO $$
BEGIN
    IF EXISTS (
        SELECT * FROM pilot_bootstrap.history
        EXCEPT
        SELECT * FROM (VALUES ${versions.map(version => version.values).join(", ")}) AS expected
        WHERE column1 <= (SELECT count(*) FROM pilot_bootstrap.history)
    ) THEN
        RAISE EXCEPTION 'Pilot migration history is not a valid prefix';
    END IF;
END
$$;
${versions.map(({ position, body, values }) => String.raw`
SELECT NOT EXISTS (SELECT FROM pilot_bootstrap.history WHERE position = ${position}) AS pending \gset
\if :pending
${body}
INSERT INTO pilot_bootstrap.history VALUES ${values};
\endif`).join("\n")}
-- The local pilot only: here the shopper says how a simulated payment ended. A product database never gets this.
-- A list that ends before the orders has no such function yet.
DO $$
BEGIN
    IF to_regprocedure('souqak.settle_simulated_payment(text,text)') IS NOT NULL THEN
        GRANT EXECUTE ON FUNCTION souqak.settle_simulated_payment(text,text) TO sq_app;
    END IF;
END
$$;
COMMIT;
\echo Merchant pilot database ready.
`;

const port = process.env.SOUQAK_PILOT_PORT ?? "55433";
if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
  throw new Error("Invalid SOUQAK_PILOT_PORT");
}
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)));
Object.assign(env, {
  PGCLIENTENCODING: "UTF8",
  PGCONNECT_TIMEOUT: "5",
  PGPASSFILE: process.env.PGPASSFILE,
  PGPASSWORD: process.env.SOUQAK_PILOT_ADMIN_PASSWORD,
});
const executable = process.env.SOUQAK_PILOT_PG_BIN
  ? join(process.env.SOUQAK_PILOT_PG_BIN, process.platform === "win32" ? "psql.exe" : "psql")
  : "psql";
const result = spawnSync(executable, [
  "--no-psqlrc", "--no-password", "--set", "ON_ERROR_STOP=1",
  "--set", "initialize=" + (args.length === 1),
  "--host", "127.0.0.1", "--port", port, "--username", "sq_pilot_admin",
  "--dbname", "souqak_merchant_pilot", "--quiet", "--file", "-",
], { env, input: sql, stdio: ["pipe", "inherit", "inherit"] });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
