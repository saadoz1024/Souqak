import assert from "node:assert/strict";
import { test } from "node:test";
import type { App, Person } from "../lib/server/request.ts";
import { businessCases, customerCases, staffCases } from "../lib/server/support.ts";
import * as mine from "../app/api/cases/[kind]/route.ts";
import * as one from "../app/api/cases/[kind]/[case]/route.ts";
import * as store from "../app/api/business/[store]/cases/[kind]/route.ts";
import * as storeOne from "../app/api/business/[store]/cases/[kind]/[case]/route.ts";
import * as queue from "../app/api/staff/cases/[kind]/route.ts";
import * as staffOne from "../app/api/staff/cases/[kind]/[case]/route.ts";

const origin = "http://127.0.0.1:3000";
const key = "0f0e0d0c-0b0a-4908-8706-050403020100";

function send(body?: unknown) {
  return new Request(`${origin}/api/cases/support`, {
    method: body === undefined ? "GET" : "POST",
    headers: { host: "127.0.0.1:3000", ...(body !== undefined && { origin, "content-type": "application/json" }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

function open(granted: string[] = []) {
  const calls: { sql: string; values: unknown[] }[] = [];
  const person: Person = {
    accountId: "user-a",
    query: async (sql, values = []) => {
      calls.push({ sql, values });
      return { rows: [{ answer: { outcome: "ok", case: { id: "c-1" }, cases: [] } }], rowCount: 1 };
    },
    transaction: () => { throw Error("not used"); },
  };
  const app: App = {
    origin, guest: person.query,
    who: {
      person: async () => person,
      member: async (_headers, id) => ({ ...person, merchantId: id,
        memberships: [{ userId: "user-a", merchantId: id, active: true, permissions: granted }] }),
      staff: async () => ({ ...person, granted }),
      businesses: async () => [],
    },
  };
  return { app, calls };
}

test("without a database the case routes are closed", async () => {
  const at = <T>(params: T) => ({ params: Promise.resolve(params) });
  const [kind, single] = [{ kind: "support" }, { kind: "support", case: "c-1" }];
  for (const response of [
    await mine.GET(send(), at(kind)), await one.GET(send(), at(single)),
    await store.POST(send({}), at({ ...kind, store: "shop" })), await storeOne.GET(send(), at({ ...single, store: "shop" })),
    await queue.GET(send(), at(kind)), await staffOne.POST(send({}), at(single)),
  ]) assert.equal(response.status, 404);
});

test("the server checks the right before the database is asked", async () => {
  const { app, calls } = open();
  for (const response of [
    await businessCases(app, send(), "shop", "support"), await staffCases(app, send(), "dispute"),
    await staffCases(app, send(), "support", "c-1"), await staffCases(app, send({ words: "x", key }), "support", "c-1"),
    await staffCases(app, send({ action: "take", revision: "1" }), "dispute", "c-1"),
  ]) assert.deepEqual([response.status, await response.json()], [403, { error: "denied" }]);
  assert.equal((await customerCases(app, send(), "chat")).status, 404);
  assert.equal(calls.length, 0);
});

test("a staff request carries a message or a change, never both", async () => {
  const { app, calls } = open(["staff.support.answer"]);
  assert.equal((await staffCases(app, send({ words: "Hello", key: key.toUpperCase() }), "support", "c-1")).status, 200);
  assert.deepEqual(calls[0].values, ["support", "c-1", key, "Hello", "[]"]);
  assert.equal((await staffCases(app, send({ action: "take", revision: "1" }), "support", "c-1")).status, 200);
  assert.deepEqual(calls[1].values, ["support", "c-1", "1", "take", null, null]);
  const both = await staffCases(app, send({ action: "take", revision: "1", key }), "support", "c-1");
  assert.deepEqual((await both.json()).fields, { key: "not_supported" });
  assert.equal(calls.length, 2);
});
