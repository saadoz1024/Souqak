import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import * as conversationRoute from "../app/api/messages/[conversation]/route.ts";
import * as listRoute from "../app/api/messages/route.ts";
import { createMessages } from "../lib/server/messages.ts";
import type { Who } from "../lib/server/request.ts";

const origin = "https://souqak.example";
const id = "0b6f8a52-5b0e-4c55-9a43-2f1d8f0f7a11";
const key = randomUUID();
const hello = { key, text: "Hello" };
const start = { subject: { kind: "product", id: "cup" }, ...hello };

/** A database that always gives one answer, or fails. */
function setup(answer: unknown = { outcome: "ok" }, permissions = ["business.message.read", "business.message.send"]) {
  const queries: [sql: string, values?: unknown[]][] = [];
  const identified: string[] = [];
  const query = async (sql: string, values?: unknown[]) => {
    queries.push([sql, values]);
    if (answer instanceof Error) throw answer;
    return { rows: [{ answer }], rowCount: 1 };
  };
  const transaction = () => { throw Error("Not needed"); };
  const who: Pick<Who, "person" | "member"> = {
    async person(headers) {
      identified.push("person");
      return headers.has("cookie") ? { accountId: "noura", query, transaction } : null;
    },
    async member(headers, store) {
      identified.push(store);
      return headers.has("cookie") ? { accountId: "amal", merchantId: store, query, transaction,
        memberships: [{ userId: "amal", merchantId: "shop-a", active: true, permissions }] } : null;
    },
  };
  const handle = createMessages(who, origin, true);
  async function ask(method: string, path = "", body?: unknown, headers: Record<string, string | null> = {}) {
    const all = { host: "souqak.example", origin, cookie: "session", "content-type": "application/json", ...headers };
    const request = new Request(`${origin}/api/messages${path}`, {
      method, headers: Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== null),
      ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
    const response = await handle(request, /^\/([^?]+)/.exec(path)?.[1]);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const text = await response.text();
    return { status: response.status, allow: response.headers.get("allow"), body: text ? JSON.parse(text) : null };
  }
  return { ask, queries, identified };
}

test("without a database every message route is closed", async () => {
  const request = () => new Request(`${origin}/api/messages`);
  const params = Promise.resolve({ conversation: id });
  for (const answer of [listRoute.GET(request()), listRoute.POST(request()),
    conversationRoute.GET(request(), { params }), conversationRoute.POST(request(), { params }),
    conversationRoute.PATCH(request(), { params })]) {
    const response = await answer;
    assert.deepEqual([response.status, response.headers.get("cache-control"), await response.text()], [404, "no-store", ""]);
  }
});

test("with a database both routes stay closed until the server's own setting opens them", async t => {
  const settings = { SOUQAK_DATABASE_URL: "postgres://unused.invalid/unused", SOUQAK_ORIGIN: "http://127.0.0.1:3000" };
  Object.assign(process.env, settings);
  t.after(() => { for (const name of [...Object.keys(settings), "SOUQAK_MESSAGES"]) delete process.env[name]; });
  const params = Promise.resolve({ conversation: id });
  const request = (method: string) => new Request(`${settings.SOUQAK_ORIGIN}/api/messages`, { method,
    headers: { host: "127.0.0.1:3000", origin: settings.SOUQAK_ORIGIN, "content-type": "application/json" },
    ...(method !== "GET" && { body: JSON.stringify(hello) }) });
  const all = async () => await Promise.all([listRoute.GET(request("GET")), listRoute.POST(request("POST")),
    conversationRoute.GET(request("GET"), { params }), conversationRoute.POST(request("POST"), { params }),
    conversationRoute.PATCH(request("PATCH"), { params })].map(async answer => {
    const response = await answer;
    return [response.status, (await response.json()).error];
  }));
  for (const value of [undefined, "", "0", "true"]) {
    if (value === undefined) delete process.env.SOUQAK_MESSAGES;
    else process.env.SOUQAK_MESSAGES = value;
    assert.deepEqual(await all(), Array(5).fill([503, "messages_closed"]), String(value));
  }
  process.env.SOUQAK_MESSAGES = "1";
  assert.deepEqual(await all(), Array(5).fill([401, "signed_out"]), "open: now it asks who it is");
});

test("a request from elsewhere is refused before anybody is identified", async () => {
  const { ask, queries, identified } = setup();
  for (const [method, path, allow] of [["PUT", "", "GET, POST"], ["PATCH", "", "GET, POST"],
    ["DELETE", `/${id}`, "GET, POST, PATCH"], ["POST", "/unread", "GET"]]) {
    const answer = await ask(method, path);
    assert.deepEqual([answer.status, answer.allow], [405, allow]);
  }
  const strangers: Record<string, string>[] =
    [{ host: "evil.example" }, { origin: "https://evil.example" }, { origin: "null" }];
  for (const headers of strangers)
    for (const method of ["GET", "POST"])
      assert.equal((await ask(method, "", method === "POST" ? start : undefined, headers)).status, 403);
  assert.equal((await ask("POST", "", start, { origin: null })).status, 403);
  assert.equal((await ask("PATCH", `/${id}`, { read: 1 }, { origin: null })).status, 403);
  assert.deepEqual([queries, identified], [[], []]);
  // A browser sends no origin with an ordinary GET.
  assert.equal((await ask("GET", "", undefined, { origin: null })).status, 200);
});

test("the page says for whom it asks, and only that side is used", async () => {
  const { ask, queries, identified } = setup();
  assert.equal((await ask("GET", "", undefined, { cookie: null })).status, 401);
  assert.equal((await ask("GET", "?business=shop-a", undefined, { cookie: null })).status, 401);
  for (const business of ["", "Shop A", "../shop-a"])
    assert.equal((await ask("GET", `?business=${encodeURIComponent(business)}`)).status, 400);
  assert.deepEqual(identified.splice(0), ["person", "shop-a"]);
  // A member of shop-a who names another store holds no permission there.
  assert.deepEqual((await ask("POST", "?business=shop-b", start)).body, { error: "denied" });
  assert.deepEqual(queries, []);
  assert.equal((await ask("GET", "?business=shop-a")).status, 200);
  assert.equal((await ask("GET")).status, 200);
  assert.deepEqual(identified, ["shop-b", "shop-a", "person"]);
});

test("a member without the permission is refused before the database is asked", async () => {
  const reader = setup(undefined, ["business.message.read"]);
  const none = setup(undefined, ["vendor.catalog.read"]);
  const attempts: [string, string, unknown?][] = [["GET", ""], ["GET", "/unread"], ["GET", `/${id}`],
    ["GET", "?kind=product&id=cup"], ["PATCH", `/${id}`, { read: 1 }],
    ["PATCH", `/${id}`, { typing: true }], ["POST", "", start], ["POST", `/${id}`, hello]];
  const statuses = async ({ ask }: typeof reader) => {
    const found = [];
    for (const [method, path, body] of attempts)
      found.push((await ask(method, `${path}${path.includes("?") ? "&" : "?"}business=shop-a`, body)).status);
    return found;
  };
  assert.deepEqual(await statuses(none), Array(8).fill(403));
  assert.deepEqual(none.queries, []);
  assert.deepEqual(await statuses(reader), [200, 200, 200, 200, 200, 403, 403, 403]);
  assert.equal(reader.queries.length, 5);
});

test("each address calls one database function with clean values", async () => {
  const { ask, queries } = setup();
  const message = { key, text: " مرحبا\r\nبك\t! \n", files: ["f-1"] };
  await ask("POST", "", { ...message, subject: { kind: "order", id: "SQ-1024" } });
  await ask("POST", `/${id}`, message);
  await ask("GET", "?show=unread&find=عطر&before=1798012800123456");
  await ask("GET", `?before=1798012800123456:${id}`);
  await ask("GET");
  await ask("GET", "?kind=product&id=cup");
  await ask("GET", `/${id}?before=51&find=عطر`);
  await ask("GET", `/${id}?after=0`);
  await ask("GET", "/unread");
  await ask("PATCH", `/${id}`, { read: 12 });
  await ask("PATCH", `/${id}`, { favorite: false, typing: true });
  const answer = (call: string) => `SELECT messaging.${call} AS answer`;
  assert.deepEqual(queries, [
    [answer("start_conversation($1,$2,$3,$4,$5)"), ["order", "SQ-1024", key, "مرحبا\nبك\t!", ["f-1"]]],
    [answer("send_message($1,$2,$3,$4)"), [id, key, "مرحبا\nبك\t!", ["f-1"]]],
    [answer("list_conversations($1,$2,$3,$4,$5)"), ["unread", "عطر", "1798012800123456", null, 30]],
    [answer("list_conversations($1,$2,$3,$4,$5)"), ["all", null, "1798012800123456", id, 30]],
    [answer("list_conversations($1,$2,$3,$4,$5)"), ["all", null, null, null, 30]],
    [answer("look_up($1,$2)"), ["product", "cup"]],
    [answer("read_conversation($1,$2,$3,$4,$5)"), [id, "51", null, "عطر", 50]],
    [answer("read_conversation($1,$2,$3,$4,$5)"), [id, null, "0", null, 50]],
    [answer("count_unread()"), []],
    [answer("mark_conversation($1,$2,$3,$4)"), [id, 12, null, null]],
    [answer("mark_conversation($1,$2,$3,$4)"), [id, null, false, true]],
  ]);
});

test("wrong input gets a code for each field and never reaches the database", async () => {
  const { ask, queries } = setup();
  const files = (count: number) => Array.from({ length: count }, (_, i) => `f-${i}`);
  const cases: [method: string, path: string, body: unknown, fields: Record<string, string>][] = [
    ["POST", "", {}, { subject: "required", key: "required", text: "required" }],
    ["POST", "", { ...start, subject: null, sender: "amal" }, { subject: "invalid", sender: "not_supported" }],
    ["POST", "", { ...start, subject: { kind: "product" } }, { subject: "invalid" }],
    ["POST", "", { ...start, subject: { kind: "product; DROP", id: "cup" } }, { subject: "invalid" }],
    ["POST", "", { ...start, subject: { kind: "product", id: "cup", store: "shop-a" } }, { subject: "invalid" }],
    ["POST", `/${id}`, { key: "1", text: 5, files: "f-1" }, { key: "invalid", text: "invalid", files: "invalid" }],
    ["POST", `/${id}`, { key, text: " \n\u200b\u200f " }, { text: "required" }],
    ["POST", `/${id}`, { key, text: "a\u0000b" }, { text: "invalid" }],
    ["POST", `/${id}`, { key, text: "half \ud83d" }, { text: "invalid" }],
    ["POST", `/${id}`, { key, text: "😀".repeat(4001) }, { text: "too_long" }],
    ["POST", `/${id}`, { ...hello, files: files(11) }, { files: "too_many" }],
    ["POST", `/${id}`, { ...hello, files: ["f-1", "f-1"] }, { files: "invalid" }],
    ["POST", `/${id}`, { ...hello, files: ["../secret"] }, { files: "invalid" }],
    ["PATCH", `/${id}`, { read: -1, favorite: "yes", typing: 1, person: "badr" },
      { read: "invalid", favorite: "invalid", typing: "invalid", person: "not_supported" }],
    ["PATCH", `/${id}`, { read: 1.5 }, { read: "invalid" }],
    ["GET", "?before=1:invalid", undefined, { before: "invalid" }],
    ["GET", `?before=1:${id}:extra`, undefined, { before: "invalid" }],
    ["GET", "?show=mine&before=x&page=2", undefined, { show: "invalid", before: "invalid", page: "not_supported" }],
    ["GET", `?find=${"a".repeat(101)}`, undefined, { find: "invalid" }],
    ["GET", "?kind=product", undefined, { id: "required" }],
    ["GET", `/${id}?before=1&after=2`, undefined, { after: "invalid" }],
    ["GET", `/${id}?after=9999999999`, undefined, { after: "invalid" }],
  ];
  for (const [method, path, body, fields] of cases)
    assert.deepEqual(await ask(method, path, body), { status: 400, allow: null, body: { error: "invalid", fields } });

  for (const [body, status] of [["[]", 400], ["{", 400], ["null", 400], [`{"text":"${"a".repeat(65536)}"}`, 413]] as const)
    assert.equal((await ask("POST", "", body)).status, status);
  assert.equal((await ask("POST", "", start, { "content-type": "text/plain" })).status, 415);
  assert.equal((await ask("POST", "?show=all", start)).status, 400);
  // An id that cannot exist looks like one that does not.
  assert.equal((await ask("GET", "/abc")).status, 404);
  assert.deepEqual(queries, []);
});

test("the longest message fits, also when every character is escaped", async () => {
  const { ask, queries } = setup();
  const text = "😀".repeat(4000);
  const escaped = text.replace(/[^\0-\x7f]/g, unit => `\\u${unit.charCodeAt(0).toString(16)}`);
  const body = `{"key":"${key}","text":"${escaped}"}`;
  assert.ok(body.length > 48000);
  assert.equal((await ask("POST", `/${id}`, body)).status, 200);
  assert.equal(queries[0][1]?.[2], text);
  // Files need no words, and marks that nobody sees are not words.
  await ask("POST", `/${id}`, { key, text: "\u200f", files: ["f-1"] });
  await ask("POST", `/${id}`, { key, files: ["f-1"] });
  assert.deepEqual(queries.slice(1).map(([, values]) => values?.[2]), ["", ""]);
});

test("every answer of the database has its status, and no detail leaves the server", async () => {
  const message = { number: 1 };
  const lost = Object.assign(Error("The change may or may not be saved"), { code: "COMMIT_UNKNOWN" });
  for (const [answer, status, body] of [
    [{ outcome: "ok", conversation: id, message, repeated: false }, 201, { result: { conversation: id, message, repeated: false } }],
    [{ outcome: "ok", conversation: id, message, repeated: true }, 200, { result: { conversation: id, message, repeated: true } }],
    [{ outcome: "denied" }, 403, { error: "denied" }],
    [{ outcome: "missing" }, 404, { error: "missing" }],
    [{ outcome: "closed" }, 409, { error: "closed" }],
    [{ outcome: "conflict" }, 409, { error: "conflict" }],
    [{ outcome: "files", reason: "full" }, 400, { error: "invalid", fields: { files: "full" } }],
    [{ outcome: "surprise", person: "badr" }, 503, { error: "unavailable" }],
    [null, 503, { error: "unavailable" }],
    [Error("relation messaging.messages: password=secret"), 503, { error: "unavailable" }],
    // Nobody knows whether it is saved, so the answer does not say that it is not. Nothing is sent again.
    [lost, 503, { error: "unconfirmed" }],
  ] as const) {
    const { ask, queries } = setup(answer);
    assert.deepEqual(await ask("POST", `/${id}`, hello), { status, allow: null, body });
    assert.equal(queries.length, 1);
  }
  const broken = createMessages({ person: () => Promise.reject(Error("down")), member: () => Promise.reject(Error("down")) }, origin, true);
  const response = await broken(new Request(`${origin}/api/messages`, { headers: { host: "souqak.example" } }));
  assert.deepEqual([response.status, await response.json()], [503, { error: "unavailable" }]);
});
