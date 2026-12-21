import assert from "node:assert/strict";
import test from "node:test";
import { createLocalConversationReconnect } from "../lib/server/local-conversation-reconnect.ts";

const active = {
  principal: "synthetic-investor-a",
  tenant: "synthetic-merchant-a",
  role: "investor",
  instance: "fixture-session",
  generation: "fixture-selection",
  activeMembership: true,
  syntheticConversationRead: true,
};
const threadId = "demo-investor-update";
const first = { id: "demo-investor-message-1" };
const second = { id: "demo-investor-message-2" };

function fixture(enabled?: boolean) {
  let authority: typeof active | null = { ...active };
  let messages = [first];
  const detail = () => ({ area: "investor" as const, item: { id: threadId, messages } });
  const resolveAuthority = () => authority;
  const readDetail = (scope: Pick<typeof active, "principal" | "tenant" | "role">, input: { id: string }) =>
    scope.principal === active.principal && scope.tenant === active.tenant &&
    scope.role === active.role && input.id === threadId ? detail() : null;
  const reader = createLocalConversationReconnect({ enabled, resolveAuthority, readDetail });
  return {
    ...reader, detail, resolveAuthority, readDetail,
    select: (next: typeof active | null) => { authority = next; },
    setMessages: (next: typeof messages) => { messages = next; },
  };
}

test("the synthetic reconnect binding defaults off before consulting authority", async () => {
  let authorityCalls = 0;
  let detailCalls = 0;
  const reader = createLocalConversationReconnect({
    resolveAuthority: () => {
      authorityCalls += 1;
      return active;
    },
    readDetail: () => {
      detailCalls += 1;
      return null;
    },
  });
  const result = await reader.reconnect(threadId);
  assert.equal(result, null);
  assert.deepEqual({ authorityCalls, detailCalls }, { authorityCalls: 0, detailCalls: 0 });
});

test("a fresh session for the same participant and thread resumes after the last message", async () => {
  const reader = fixture(true);
  assert.deepEqual(await reader.reconnect(threadId), {
    area: "investor", threadId, resumed: false, messages: [first],
  });
  reader.select({ ...active, instance: "replacement-session" });
  reader.setMessages([first, second]);
  assert.deepEqual(await reader.reconnect(threadId), {
    area: "investor", threadId, resumed: true, messages: [second],
  });
  assert.deepEqual((await reader.reconnect(threadId))?.messages, []);
  reader.setMessages([first]);
  assert.deepEqual(await reader.reconnect(threadId), {
    area: "investor", threadId, resumed: false, messages: [first],
  });
});

test("failed reauthorization and foreign selections suppress the result and discard the cursor", async () => {
  for (const scope of [
    null,
    { ...active, activeMembership: false },
    { ...active, syntheticConversationRead: false },
    { ...active, principal: "synthetic-investor-b" },
    { ...active, tenant: "synthetic-merchant-b" },
    { ...active, role: "vendor" },
  ]) {
    const reader = fixture(true);
    await reader.reconnect(threadId);
    reader.select(scope);
    assert.equal(await reader.reconnect(threadId), null);
    reader.select(active);
    reader.setMessages([first, second]);
    assert.deepEqual((await reader.reconnect(threadId))?.messages, [first, second]);
  }
  const reader = fixture(true);
  await reader.reconnect(threadId);
  assert.equal(await reader.reconnect("demo-vendor-stock"), null);
  assert.equal((await reader.reconnect(threadId))?.resumed, false);
});

test("a cursor never crosses an authorized thread or participant change", async () => {
  const source = fixture(true);
  const reader = createLocalConversationReconnect({
    enabled: true,
    resolveAuthority: source.resolveAuthority,
    readDetail: (_scope, input) => ({ area: "investor", item: { id: input.id, messages: [first] } }),
  });
  await reader.reconnect(threadId);
  assert.equal((await reader.reconnect("fixture-second-thread"))?.resumed, false);
  source.select({ ...active, principal: "synthetic-investor-b" });
  assert.deepEqual((await reader.reconnect("fixture-second-thread"))?.messages, [first]);
});

test("authority replacement during a read rejects the previously scoped response", async () => {
  for (const scope of [null, { ...active, instance: "new-session" }, { ...active, generation: "new-selection" }]) {
    const source = fixture(true);
    const held = Promise.withResolvers<ReturnType<typeof source.detail>>();
    const reader = createLocalConversationReconnect({
      enabled: true, resolveAuthority: source.resolveAuthority, readDetail: () => held.promise,
    });
    const pending = reader.reconnect(threadId);
    source.select(scope);
    held.resolve(source.detail());
    assert.equal(await pending, null);
  }
});

test("superseded and cleared reads cannot publish a thread or move the cursor", async () => {
  const source = fixture(true);
  const held = Promise.withResolvers<ReturnType<typeof source.detail>>();
  let reads = 0;
  const reader = createLocalConversationReconnect({
    enabled: true,
    resolveAuthority: source.resolveAuthority,
    readDetail: () => ++reads === 1 ? held.promise : source.detail(),
  });
  const oldRead = reader.reconnect(threadId);
  assert.deepEqual((await reader.reconnect(threadId))?.messages, [first]);
  held.resolve({ area: "investor", item: { id: threadId, messages: [first, second] } });
  assert.equal(await oldRead, undefined);
  source.setMessages([first, second]);
  assert.deepEqual((await reader.reconnect(threadId))?.messages, [second]);
  const pending = reader.reconnect(threadId);
  reader.clear();
  assert.equal(await pending, undefined);
  assert.deepEqual((await reader.reconnect(threadId))?.messages, [first, second]);
});

test("a mismatched or failed read returns no detail and clears its cursor", async () => {
  const source = fixture(true);
  let read = source.detail;
  const reader = createLocalConversationReconnect({
    enabled: true, resolveAuthority: source.resolveAuthority, readDetail: () => read(),
  });
  await reader.reconnect(threadId);
  read = () => ({ ...source.detail(), item: { id: "foreign-thread", messages: [second] } });
  assert.equal(await reader.reconnect(threadId), null);
  read = source.detail;
  assert.equal((await reader.reconnect(threadId))?.resumed, false);
  read = () => { throw new Error("fixture read unavailable"); };
  assert.equal(await reader.reconnect(threadId), null);
});
