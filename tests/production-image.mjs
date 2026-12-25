// The product image by itself, without a database. Needs Docker, so it is run by hand:
//
//   docker build --file deploy/production/Dockerfile --tag souqak-product:test .
//   node --test tests/production-image.mjs        (another image: SOUQAK_IMAGE=<name>)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { connect } from "node:net";
import { after, before, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";

const image = process.env.SOUQAK_IMAGE ?? "souqak-product:test";
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", timeout: 60_000 }).trim();
let id;
let origin;

async function answering() {
  // Docker chooses a new port on every start.
  origin = "http://" + docker("port", id, "4123/tcp").split("\n")[0];
  for (let tries = 0; tries < 60; tries += 1) {
    if (await fetch(origin + "/api/health?only=alive").then(r => r.ok, () => false)) return;
    await pause(1_000);
  }
  throw new Error("The image did not answer:\n" + docker("logs", id));
}

before(async () => {
  // Another port than the image's own, to see that PORT counts.
  id = docker("run", "--detach", "--env", "PORT=4123", "--publish", "127.0.0.1::4123", image);
  await answering();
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

test("the demo and test pages that are built in stay closed", async () => {
  // Each of them opens only with a SOUQAK_LOCAL_ setting, and the image has none. For the three with 403 this is
  // the only proof: they give the same answer to a stranger while they are open.
  assert.doesNotMatch(docker("exec", id, "env"), /SOUQAK_/);
  // production-start.test.mjs notices when one is missing here.
  const closed = {
    "GET 404": ["/demo/help-center", "/demo/recovery", "/demo/registration", "/demo/sign-in", "/investor/demo/portfolio",
      "/investor/demo/directory", "/investor/demo/comparison", "/investor/demo/analytics", "/investor/demo/chat",
      "/customer/test", "/api/customer-test/register", "/local-cart", "/api/local-investor/watchlist",
      "/api/local-shopper/orders", "/api/local-shopper/orders/one", "/api/local-shopper/checkout-outcome/one"],
    "GET 403": ["/api/local-investor/chat-session"],
    "POST 404": ["/api/local-cart/estimate"],
    "POST 403": ["/api/local-conversations", "/api/supplier/quote-preview"],
  };
  for (const [answer, paths] of Object.entries(closed)) {
    const [method] = answer.split(" ");
    for (const path of paths) {
      const { status } = await fetch(origin + path, { method, redirect: "manual" });
      assert.equal(`${method} ${status}`, answer, path);
    }
  }
});

test("no demo, invented company, setting, sample data or test picture in the files", () => {
  const files = docker("exec", id, "sh", "-c", "ls tools; find . -path ./node_modules -prune -o -type f -print");
  assert.doesNotMatch(files, /tools\/demo|review-gallery|public\/demo-app|_art\/|test-one-product|test-(?:payment|sign-in)-company|\/\.env/);
  assert.doesNotMatch(files, /2026-12-20-fictional-stores|2026-12-21-synthetic-order-reads/);
  assert.notEqual(docker("exec", id, "id", "-u"), "0");
});

// 143 is a clean end after SIGTERM. 137 would be a kill. Docker waits as long as Cloud Run does.
function stop() {
  const began = Date.now();
  docker("stop", "--time", "10", id);
  const state = docker("inspect", "--format", "{{.State.ExitCode}} {{.State.OOMKilled}}", id);
  return { state, ms: Date.now() - began };
}

test("SIGTERM ends it at once while nobody asks anything", () => {
  const { state, ms } = stop();
  assert.equal(state, "143 false");
  assert.ok(ms < 6_000, `${ms} ms`);
});

test("SIGTERM ends it cleanly within Cloud Run's 10 seconds, even with an unfinished request", async t => {
  docker("start", id);
  await answering();
  const { hostname, port } = new URL(origin);
  const socket = connect(Number(port), hostname);
  t.after(() => socket.destroy());
  socket.on("error", () => {});
  await once(socket, "connect");
  // Without the empty line that would end it.
  socket.write("GET /api/health?only=alive HTTP/1.1\r\nHost: souqak\r\n");
  await pause(1_000);
  assert.equal(stop().state, "143 false");
});
