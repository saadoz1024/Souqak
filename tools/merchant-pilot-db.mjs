import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const pilot = new URL("../db/pilot/", import.meta.url);
const migrations = new URL("../db/migrations/", import.meta.url);
const read = url => readFileSync(url, "utf8").replaceAll("\r\n", "\n");
const pinned = JSON.parse(read(new URL("migrations.json", pilot)));
const entries = pinned.map(([file, digest]) => [migrations, file, digest]);
const [fixture, fixtureDigest] = JSON.parse(read(new URL("fixture.json", pilot)));
entries.push([pilot, fixture, fixtureDigest]);

const files = readdirSync(migrations).filter(file => file.endsWith(".sql")).sort();
if (JSON.stringify(files) !== JSON.stringify(pinned.map(([file]) => file))) {
  throw new Error("Pilot migration manifest differs from the repository migration list");
}

const versions = entries.map(([directory, file, digest], index) => {
  if (!/^[a-z0-9.-]+\.sql$/.test(file) || !/^[a-f0-9]{64}$/.test(digest)) {
    throw new Error("Invalid pilot migration manifest");
  }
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

const sql = String.raw`
BEGIN;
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
${read(new URL("roles.sql", pilot))}
\endif
SET LOCAL ROLE sq_pilot_owner;
\if :fresh
CREATE SCHEMA pilot_bootstrap;
REVOKE ALL ON SCHEMA pilot_bootstrap FROM PUBLIC;
CREATE TABLE pilot_bootstrap.history (
    position integer PRIMARY KEY,
    filename text NOT NULL UNIQUE,
    sha256 text NOT NULL
);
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
  "--host", "127.0.0.1", "--port", port, "--username", "sq_pilot_admin",
  "--dbname", "souqak_merchant_pilot", "--quiet", "--file", "-",
], { env, input: sql, stdio: ["pipe", "inherit", "inherit"] });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
