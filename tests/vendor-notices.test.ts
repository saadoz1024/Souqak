import assert from "node:assert/strict";
import { test } from "node:test";
import * as read from "../app/api/vendor/notices/[store]/read/route.ts";
import type { Member } from "../lib/server/request.ts";
import { createHomeNoticeMarks } from "../lib/server/vendor-notices.ts";

const origin = "http://127.0.0.1:3000";
const id = "11111111-2222-4333-8444-555555555555";

const ask = (body: unknown, headers: Record<string, string> = {}, method = "POST") =>
  new Request(origin + "/api/vendor/notices/shop-a/read", { method,
    headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json", ...headers },
    ...(method === "POST" && { body: JSON.stringify(body) }) });

function open(answer: unknown, signedIn = true) {
  const calls: { sql: string; values: unknown[] }[] = [];
  const handle = createHomeNoticeMarks(async (_headers, store) => signedIn ? {
    accountId: "person-1", merchantId: store, memberships: [],
    query: async (sql, values = []) => {
      calls.push({ sql, values });
      return { rows: [{ answer }], rowCount: 1 };
    },
    transaction: async () => { throw Error("not used"); },
  } satisfies Member : null, origin);
  return { calls, handle };
}

test("the marking asks both rights of the home in its own statement", async () => {
  const { calls, handle } = open({ outcome: "ok", marked: 1, unread: 2 });
  const response = await handle(ask({ ids: [id] }), "shop-a");
  assert.deepEqual([response.status, await response.json()], [200, { result: { marked: 1, unread: 2 } }]);
  assert.equal(calls.length, 1);
  assert.match(calls[0]!.sql, /vendor\.order\.read.+vendor\.catalog\.read.+store_active.+THEN souqak\.mark_notifications\(/s);
  assert.deepEqual(calls[0]!.values, ["shop-a", [id], null, null, "shop-a"]);
});

test("another site, another method, no session and a wrong body never reach the database", async () => {
  const { calls, handle } = open({ outcome: "ok" });
  assert.equal((await handle(ask({ ids: [id] }, { origin: "https://other.example" }), "shop-a")).status, 403);
  assert.equal((await handle(ask(null, {}, "GET"), "shop-a")).status, 405);
  assert.equal((await handle(ask({ ids: [id] }), "Shop A")).status, 403);
  // Only chosen notices: "everything up to this one" belongs to the bell.
  for (const body of [{}, { ids: [] }, { ids: ["x"] }, { through: id }, { ids: [id], topic: "orders" }])
    assert.equal((await handle(ask(body), "shop-a")).status, 400, JSON.stringify(body));
  assert.equal((await open({}, false).handle(ask({ ids: [id] }), "shop-a")).status, 401);
  assert.equal(calls.length, 0);
});

test("an app without a database is unavailable, which is not the answer for notices that are gone", async () => {
  assert.equal(process.env.SOUQAK_DATABASE_URL, undefined);
  const closed = await read.POST(ask({ ids: [id] }), { params: Promise.resolve({ store: "shop-a" }) });
  assert.deepEqual([closed.status, (await closed.json()).error], [503, "unavailable"]);
  const gone = await open({ outcome: "missing" }).handle(ask({ ids: [id] }), "shop-a");
  assert.deepEqual([gone.status, (await gone.json()).error], [404, "missing"]);
});
