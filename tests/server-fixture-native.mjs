// The server that the other native suites start (fixtures/native-server.mjs), on a computer that is too busy for it.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/server-fixture-native.mjs
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import pg from "pg";
import { startServer } from "./fixtures/native-server.mjs";

test("a server that is given up is stopped and leaves nothing behind", { timeout: 90_000 }, async t => {
  const before = { TEMP: process.env.TEMP, TMPDIR: process.env.TMPDIR }, folder = await mkdtemp(join(tmpdir(), "souqak-given-up-"));
  t.after(async () => {
    for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    await rm(folder, { recursive: true, force: true });
  });
  process.env.TEMP = process.env.TMPDIR = folder;
  t.mock.method(pg.Client.prototype, "connect", async () => { throw new Error("no answer yet"); });
  const ends = [];
  await assert.rejects(startServer({ after: end => ends.push(end) }, { patience: 0 }), /no answer yet/);
  // At this moment the server is still coming up, and pg_ctl does not find it.
  for (const end of ends) await end();
  assert.ok(!process.getActiveResourcesInfo().includes("ProcessWrap"), "no server keeps this process alive");
  assert.deepEqual(await readdir(folder), []);
});

test("a server that answers late is waited for", { timeout: 120_000 }, async t => {
  const { connect } = pg.Client.prototype;
  let refused = 0;
  t.mock.method(pg.Client.prototype, "connect", function (...rest) {
    return refused++ < 61 ? Promise.reject(new Error("no answer yet")) : connect.apply(this, rest);
  });
  const { admin } = await startServer(t);
  assert.deepEqual(await admin("SELECT 1 AS one"), [{ one: 1 }]);
});
