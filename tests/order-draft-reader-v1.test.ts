import assert from "node:assert/strict";
import test from "node:test";
import { createOrderDraftReaderV1 } from "./fixtures/order-draft-reader-v1.ts";

const ownId = "11111111-1111-4111-8111-11111111111a";
const foreignId = "22222222-2222-4222-8222-22222222222b";
const missingId = "33333333-3333-4333-8333-33333333333c";
const historical = {
  merchantId: "fixture-store",
  currency: "SAR" as const,
  lines: [{ productId: "original-product", slug: "reused-slug", quantity: 2, unitHalalas: 129, lineHalalas: 258 }],
  subtotalHalalas: 258,
  shippingHalalas: null,
  taxHalalas: null,
  totalHalalas: null,
};

function setup() {
  const state = {
    granted: true,
    boundAccount: "fixture-a",
    dedicated: true,
    expiresAt: 100,
    onRead: () => {},
    onCommit: () => {},
  };
  const commands: string[] = [];
  const reads: string[][] = [];
  const released: boolean[] = [];
  const options = {
    enabled: true,
    auth: {
      resolve: (session: string) => session === "fixture-session"
        ? { accountId: "fixture-a", expiresAt: state.expiresAt }
        : null,
    },
    permits(account: string, permission: string) {
      return account === "fixture-a" && permission === "shopper.order-draft.read.own" && state.granted;
    },
    poolForAccount(account: string) {
      assert.equal(account, "fixture-a");
      return {
        async connect() {
          return {
            async query(sql: string) {
              commands.push(sql);
              if (sql === "COMMIT") state.onCommit();
              return { rows: sql.startsWith("SELECT") ? [{ dedicated: state.dedicated, id: state.boundAccount }] : [] };
            },
            release(destroy = false) {
              released.push(destroy);
            },
          };
        },
      };
    },
    async readSavedDraft(account: string, id: string) {
      reads.push([account, id]);
      state.onRead();
      if (id === ownId) return { accountId: "fixture-a", id, ...historical };
      if (id === foreignId) return { accountId: "fixture-b", id, ...historical };
      return undefined;
    },
  };
  return { state, options, commands, reads, released, readOwn: createOrderDraftReaderV1(options).readOwn };
}

test("WEB-053 draft fixture denies by default and requires the proposed own-read grant", async () => {
  const { options, state, commands, readOwn } = setup();
  const disabled = createOrderDraftReaderV1({ ...options, enabled: undefined });
  const unbound = createOrderDraftReaderV1({ ...options, readSavedDraft: undefined });
  await assert.rejects(disabled.readOwn("fixture-session", ownId), { message: "Unavailable" });
  await assert.rejects(unbound.readOwn("fixture-session", ownId), { message: "Unavailable" });
  await assert.rejects(readOwn("guest", ownId), { message: "Denied" });
  await assert.rejects(readOwn("fixture-session", "bad-id"), { message: "Invalid" });
  state.granted = false;
  await assert.rejects(readOwn("fixture-session", ownId), { message: "Denied" });
  assert.deepEqual(commands, []);
});

test("WEB-053 draft fixture preserves persisted identity and amounts in the versioned projection", async () => {
  const { readOwn, commands, reads, released } = setup();
  const draft = await readOwn("fixture-session", ownId.toUpperCase());
  assert.deepEqual(draft, { version: 1, id: ownId, ...historical });
  assert.notStrictEqual(draft.lines[0], historical.lines[0]);
  assert.deepEqual(reads, [["fixture-a", ownId]]);
  assert.deepEqual(commands, [
    "BEGIN READ ONLY",
    "SELECT current_user = session_user AS dedicated, souqak.shopper_id() AS id",
    "COMMIT",
  ]);
  assert.deepEqual(released, [false]);
});

test("WEB-053 draft fixture gives missing and foreign drafts the same outcome", async () => {
  const { readOwn, commands, released } = setup();
  for (const id of [foreignId, missingId]) {
    await assert.rejects(readOwn("fixture-session", id), { message: "Unavailable" });
  }
  assert.equal(commands.filter(sql => sql === "ROLLBACK").length, 2);
  assert.deepEqual(released, [false, false]);
});

test("WEB-053 draft fixture denies wrong and switched database principals before storage reads", async () => {
  const { state, readOwn, reads, commands } = setup();
  state.boundAccount = "fixture-b";
  await assert.rejects(readOwn("fixture-session", ownId), { message: "Denied" });
  state.boundAccount = "fixture-a";
  state.dedicated = false;
  await assert.rejects(readOwn("fixture-session", ownId), { message: "Denied" });
  assert.equal(commands.filter(sql => sql === "ROLLBACK").length, 2);
  assert.deepEqual(reads, []);
});

test("WEB-053 draft fixture rechecks grant during reads and session after commit", async () => {
  const { state, readOwn, commands, released } = setup();
  state.onRead = () => { state.granted = false; };
  await assert.rejects(readOwn("fixture-session", ownId), { message: "Denied" });
  assert.equal(commands.at(-1), "ROLLBACK");
  state.granted = true;
  state.onRead = () => {};
  state.onCommit = () => { state.expiresAt++; };
  await assert.rejects(readOwn("fixture-session", ownId), { message: "Denied" });
  assert.equal(commands.at(-1), "COMMIT");
  assert.deepEqual(released, [false, false]);
});
