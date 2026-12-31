import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import test from "node:test";
import { catalogBrowserCleanup } from "./fixtures/catalog-browser-cleanup.mjs";
import { cleanUp, endTree, within } from "./fixtures/cleanup.mjs";

test("catalog cleanup disconnects the client before closing the browser server", async () => {
  const calls = [];
  const browser = { close: async () => calls.push("client") };
  const browserServer = {
    close: async () => calls.push("server"),
    process: () => ({ exitCode: 0, signalCode: null }),
  };
  for (const step of catalogBrowserCleanup(browserServer, browser)) await within(...step);
  assert.deepEqual(calls, ["client", "server"]);
});

test("catalog cleanup still stops Chrome and fails the suite when graceful close hangs", { timeout: 20000 }, async () => {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000); // catalog cleanup regression"], {
    detached: process.platform !== "win32", stdio: "ignore", windowsHide: true,
  });
  await once(child, "spawn");
  const pending = new Promise(() => {});
  const browserServer = { close: () => pending, kill: () => pending, process: () => child };
  let finished = false;
  try {
    await assert.rejects(cleanUp([
      ...catalogBrowserCleanup(browserServer),
      ["fixture cleanup continues", () => { finished = true; }],
    ]), (error) => {
      assert.ok(error instanceof AggregateError);
      assert.deepEqual(error.errors.map(({ message }) => message), ["the browser closes did not end in 10000 ms"]);
      return true;
    });
    assert.ok(child.exitCode !== null || child.signalCode !== null, "the browser process ended");
    assert.ok(finished);
  } finally {
    await endTree(child);
  }
});
