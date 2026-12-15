import assert from "node:assert/strict";
import test from "node:test";
import { createDirectoryService } from "../lib/server/directories.ts";

const selected = { accountId: "a", merchantId: "v", membershipVersion: "1" };
const input = { action: "vendor.suppliers.read" };

test("only exact reads with a live version may lease", async () => {
  let version: string | undefined = "1";
  const read = createDirectoryService({
    resolveSelection: session => session ? { ...selected, membershipVersion: version } : null,
  }, async () => { throw Error("unexpected lease"); });
  for (const value of [null, [], {}, Object.create(input), { ...input, merchantId: "v" },
    { action: "vendor.home.read" }, { action: "guest.suppliers.read" }, { action: "seller.list" },
    { get action() { throw Error(); } }]) assert.equal(await read("s", "g", value), null);
  assert.equal(await read("", "g", input), null);
  version = undefined;
  assert.equal(await read("s", "g", input), null);
});

test("broken rollback discards lease and conceals driver details", async () => {
  let discarded = false;
  const read = createDirectoryService({ resolveSelection: () => selected }, async () => ({
    async query(sql) {
      if (sql === "ROLLBACK") throw Error("internal");
      return { rows: [] };
    },
    release(flag) { discarded = flag; },
  }));
  await assert.rejects(read("s", "g", input), { message: "Directory unavailable" });
  assert.ok(discarded);
});

test("recheck the selected membership after lease release", async () => {
  let version = "1";
  const read = createDirectoryService({
    resolveSelection: () => ({ ...selected, membershipVersion: version }),
  }, async () => ({
    async query() { return { rows: [{ snapshot: '{"entries":[]}' }] }; },
    release() { version = "2"; },
  }));
  assert.equal(await read("s", "g", input), null);
  assert.equal(version, "2");
});
