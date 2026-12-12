// This test cannot point at an existing database. All files go to a new, offline cluster by stdin.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const desktop = join(process.env.LOCALAPPDATA ?? "", "Programs/DockerDesktop/resources/bin/docker.exe");
const docker = existsSync(desktop) ? desktop : "docker";
const context = "desktop-linux";

function run(args, input) {
  const result = spawnSync(docker, args, { input, encoding: "utf8", timeout: 60000 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || "Docker command failed");
  return result.stdout.trim();
}

const endpoint = run(["context", "inspect", context, "--format", "{{.Endpoints.docker.Host}}"]);
if (endpoint !== "npipe:////./pipe/dockerDesktopLinuxEngine") throw new Error("Local Docker Desktop required");

export function testFile(file) {
  return readFileSync(new URL(file, import.meta.url), "utf8");
}

export const freshSchema = testFile("bootstrap.sql") + "\n" +
  testFile("../../db/migrations/2026-12-12-merchant-boundaries.sql");

export function isolatedPostgres(sql) {
  const output = run([
    "--context", context, "run", "--rm", "-i", "--pull=never", "--network=none", "--read-only",
    "--user=postgres", "--cap-drop=ALL", "--security-opt=no-new-privileges",
    "--tmpfs", "/tmp:rw,noexec,nosuid,size=192m,mode=1777",
    "--tmpfs", "/var/lib/postgresql/data:rw,noexec,nosuid,size=1m",
    "--entrypoint", "sh", "postgres:17.12-bookworm", "-ec", `
      export PGDATA=/tmp/cluster PGHOST=/tmp
      initdb --auth-host=reject --auth-local=trust --encoding=UTF8 --locale=C >/dev/null
      pg_ctl -l /tmp/log -o "-k /tmp -h '' -c shared_buffers=16MB" -w start >/dev/null
      trap 'pg_ctl -m fast -w stop >/dev/null' EXIT
      psql -X -w -qAt -v ON_ERROR_STOP=1 -d postgres -f -
    `,
  ], sql + "\n\\echo fixture finished\n");
  if (!output.endsWith("fixture finished")) throw new Error("PostgreSQL did not complete all tests");
  return output.slice(0, -"fixture finished".length).trim();
}
