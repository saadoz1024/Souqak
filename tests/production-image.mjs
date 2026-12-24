// The product image by itself, without a database. Needs Docker, so it is run by hand:
//
//   docker build --file deploy/production/Dockerfile --tag souqak-product:test .
//   node --test tests/production-image.mjs        (another image: SOUQAK_IMAGE=<name>)
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { after, before, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";

const image = process.env.SOUQAK_IMAGE ?? "souqak-product:test";
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", timeout: 60_000 }).trim();
let id;
let origin;

before(async () => {
  // Another port than the image's own, to see that PORT counts.
  id = docker("run", "--detach", "--env", "PORT=4123", "--publish", "127.0.0.1::4123", image);
  origin = "http://" + docker("port", id, "4123/tcp").split("\n")[0];
  for (let tries = 0; tries < 60; tries += 1) {
    if (await fetch(origin + "/api/health?only=alive").then(r => r.ok, () => false)) return;
    await pause(1_000);
  }
  throw new Error("The image did not answer:\n" + docker("logs", id));
});
after(() => { if (id) docker("rm", "--force", id); });

test("alive, and not ready without a database, without any detail", async () => {
  const alive = await fetch(origin + "/api/health?only=alive");
  assert.deepEqual([alive.status, await alive.json()], [200, { alive: true }]);
  const ready = await fetch(origin + "/api/health");
  assert.deepEqual([ready.status, await ready.json()], [503, { alive: true, ready: false }]);
});

test("no demo and no review gallery at any address", async () => {
  // Without this, a server that answers 404 to everything would pass.
  assert.equal((await fetch(origin + "/design/logo.svg")).status, 200);
  for (const path of ["/demo-app", "/demo-app/index.html", "/demo-app/start-ar.html", "/demo-app/manifest.json",
    "/review-gallery", "/review-gallery/index.html", "/review-gallery/manifest.json"]) {
    assert.equal((await fetch(origin + path, { redirect: "manual" })).status, 404, path);
  }
});

test("no demo, invented company, setting or test picture in the files", () => {
  const files = docker("exec", id, "sh", "-c", "ls tools; find . -path ./node_modules -prune -o -type f -print");
  assert.doesNotMatch(files, /tools\/demo|review-gallery|public\/demo-app|_art\/|test-one-product|test-(?:payment|sign-in)-company|\/\.env/);
  assert.notEqual(docker("exec", id, "id", "-u"), "0");
});

test("SIGTERM ends it cleanly, before Docker would kill it", () => {
  const began = Date.now();
  docker("stop", "--time", "20", id);
  assert.ok(Date.now() - began < 15_000);
  // 143 is what Next answers after a clean end. 137 would be a kill.
  assert.equal(docker("inspect", "--format", "{{.State.ExitCode}}", id), "143");
  assert.equal(spawnSync("docker", ["inspect", "--format", "{{.State.OOMKilled}}", id], { encoding: "utf8" }).stdout.trim(), "false");
});
