import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Needs the Docker CLI, so it is not run on GitHub. See leftOut in tools/test-db.mjs.
test("Compose projects use distinct pilot volumes and loopback ports", () => {
  const compose = fileURLToPath(new URL("../compose.merchant-pilot.yaml", import.meta.url));
  const { COMPOSE_PROJECT_NAME: _project, ...env } = process.env;
  const config = (projectArgs, port) => JSON.parse(execFileSync("docker", [
    "compose", "-f", compose, ...projectArgs, "config", "--format", "json",
  ], { env: { ...env, COMPOSE_DISABLE_ENV_FILE: "1", SOUQAK_PILOT_PORT: port,
    SOUQAK_PILOT_ADMIN_PASSWORD: "synthetic-config-check" },
    encoding: "utf8", timeout: 10_000 }));
  const first = config(["-p", "pilot-test-a"], "55434");
  const second = config(["-p", "pilot-test-b"], "55435");
  for (const [result, project, port] of [
    [first, "pilot-test-a", "55434"],
    [second, "pilot-test-b", "55435"],
  ]) {
    assert.equal(result.volumes.pilot_data.name, project + "-postgres17");
    assert.equal(result.services.database.volumes[0].source, "pilot_data");
    assert.equal(result.services.database.ports[0].host_ip, "127.0.0.1");
    assert.equal(result.services.database.ports[0].published, port);
  }
  const defaultProject = config([], "");
  assert.equal(defaultProject.volumes.pilot_data.name, "souqak-merchant-pilot-postgres17");
  assert.equal(defaultProject.services.database.ports[0].published, "55433");
});
