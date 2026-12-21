import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { POST } from "../app/api/local-conversations/route.ts";
import type { ConversationsDetailResponse } from "../lib/conversations-contract.ts";
import type { DashboardFixture } from "../lib/dashboard-policy.ts";
import * as dashboard from "../lib/dashboard-server.ts";

const origin = "http://127.0.0.1:3189";
const endpoint = "/api/local-conversations";
const list = { action: "list" } as const;
const stock = { action: "detail", id: "demo-vendor-stock" } as const;
const assignment = {
  source: "synthetic",
  permission: "local.conversations.read",
  activeMembership: true,
  principal: "synthetic-vendor-a",
  role: "vendor",
  tenant: "synthetic-merchant-a",
} as const;

function changeEnv(t: TestContext, name: string, value: string | undefined) {
  const previous = process.env[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
  t.after(() => {
    if (previous === undefined) delete process.env[name];
    else process.env[name] = previous;
  });
}

function localMode(t: TestContext) {
  changeEnv(t, "SOUQAK_DASHBOARD_ORIGIN", origin);
  changeEnv(t, "SOUQAK_LOCAL_CONVERSATIONS", "1");
}

function headers() {
  return new Headers({ Host: "127.0.0.1:3189", Origin: origin });
}

async function ordinarySession() {
  const url = origin + "/api/dashboard/session";
  const session = await dashboard.bootstrap(new Request(url, { method: "POST", headers: headers() }));
  assert.equal(session.status, 204);
  const cookie = session.headers.get("Set-Cookie")?.split(";")[0];
  assert.ok(cookie);
  const confirmed = headers();
  confirmed.set("Cookie", cookie);
  const passive = dashboard.checkSession(new Request(url, { headers: confirmed }));
  const instance = passive.headers.get("X-Session-Instance");
  assert.equal(passive.status, 204);
  assert.equal(passive.headers.get("Set-Cookie"), null);
  assert.equal(await passive.text(), "");
  assert.ok(instance);
  confirmed.set("X-Session-Instance", instance);
  return confirmed;
}

function request(session: Headers, body: unknown = list, url = origin + endpoint) {
  const inputHeaders = new Headers(session);
  inputHeaders.set("Content-Type", "application/json");
  return new Request(url, {
    method: "POST",
    headers: inputHeaders,
    body: JSON.stringify(body),
  });
}

function select(session: Headers, scope: Parameters<typeof dashboard.selectLocalConversationAuthority>[1]) {
  // With the original route, red fails on the observed 403 instead of a missing export.
  return dashboard.selectLocalConversationAuthority?.(request(session), scope);
}

async function denied(response: Response, status = 403) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("Set-Cookie"), null);
  assert.deepEqual(await response.json(), { error: "unavailable" });
}

test("actual POST uses explicitly selected server authority for list and detail", async (t) => {
  localMode(t);
  const session = await ordinarySession();
  await denied(await POST(request(session)));
  select(session, assignment);
  const response = await POST(request(session));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("Set-Cookie"), null);
  assert.deepEqual(await response.json(), {
    area: "vendor",
    items: [{
      id: "demo-vendor-stock",
      subject: { ar: "تحديث المخزون", en: "Stock update" },
      counterparty: { ar: "مورّد تجريبي", en: "Demo supplier" },
      unread: true,
      favorite: true,
    }],
  });
  const opened = await POST(request(session, stock));
  assert.equal(opened.status, 200);
  assert.deepEqual(await opened.json(), {
    area: "vendor",
    item: {
      id: "demo-vendor-stock",
      subject: { ar: "تحديث المخزون", en: "Stock update" },
      counterparty: { ar: "مورّد تجريبي", en: "Demo supplier" },
      unread: true,
      favorite: true,
      messages: [{
        id: "demo-vendor-stock-message-1",
        text: { ar: "المخزون التجريبي جاهز للمراجعة.", en: "Demo stock is ready for review." },
        direction: "incoming",
      }],
    },
  });
  await denied(await POST(request(session, { action: "list", role: "supplier" })), 400);
});

test("actual POST denies missing or stale proof and separates independently selected accounts", async (t) => {
  localMode(t);
  const first = await ordinarySession();
  const second = await ordinarySession();
  const observer = await ordinarySession();
  const otherMerchant = await ordinarySession();
  select(first, assignment);
  select(second, { ...assignment, principal: "synthetic-vendor-b" });
  select(observer, { ...assignment, principal: "synthetic-vendor-observer" });
  select(otherMerchant, { ...assignment, tenant: "synthetic-merchant-b" });

  const choices = [
    [first, "demo-vendor-stock"],
    [second, "demo-vendor-delivery"],
    [otherMerchant, "demo-vendor-catalog"],
    [observer, null],
  ] as const;
  for (const [session, id] of choices) {
    const response = await POST(request(session));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.items.map((item: { id: string }) => item.id), id ? [id] : []);
    if (id !== null) assert.equal((await POST(request(session, { action: "detail", id }))).status, 200);
    if (id !== stock.id) await denied(await POST(request(session, stock)), 404);
  }
  for (const [name, value] of [
    ["Cookie", null],
    ["X-Session-Instance", null],
    ["X-Session-Instance", second.get("X-Session-Instance")],
    ["Cookie", second.get("Cookie")],
  ] as const) {
    const stale = new Headers(first);
    if (value === null) stale.delete(name);
    else stale.set(name, value);
    await denied(await POST(request(stale)));
    await denied(await POST(request(stale, stock)));
  }
});

test("ACC-015 actual POST resumes only within the confirmed session and selection", async (t) => {
  localMode(t);
  const session = await ordinarySession();
  assert.equal(select(session, assignment), true);

  const opened = await POST(request(session, stock));
  assert.equal(opened.status, 200);
  const initial: ConversationsDetailResponse = await opened.json();
  const generation = opened.headers.get("X-Conversation-Generation");
  assert.ok(generation);
  const anchor = initial.item.messages.at(-1)?.id;
  assert.ok(anchor);
  session.set("X-Conversation-After", anchor);
  await denied(await POST(request(session, stock)), 400);
  session.set("X-Conversation-Generation", generation);

  const resumed = await POST(request(session, stock));
  assert.equal(resumed.status, 200);
  assert.equal(resumed.headers.get("X-Conversation-Resumed"), "true");
  assert.deepEqual(await resumed.json(), { ...initial, item: { ...initial.item, messages: [] } });
  await denied(await POST(request(session, { ...stock, id: "demo-vendor-delivery" })), 404);

  session.set("X-Conversation-After", "missing-anchor");
  const full = await POST(request(session, stock));
  assert.equal(full.headers.get("X-Conversation-Resumed"), "false");
  assert.deepEqual(await full.json(), initial);

  const replacement = await ordinarySession();
  assert.equal(select(replacement, assignment), true);
  replacement.set("X-Conversation-Generation", generation);
  replacement.set("X-Conversation-After", anchor);
  await denied(await POST(request(replacement, stock)));

  assert.equal(select(session, { ...assignment, tenant: "synthetic-merchant-b" }), true);
  await denied(await POST(request(session, stock)));
  assert.equal(select(session, null), true);
  await denied(await POST(request(session, stock)));
});

test("actual POST discards pending results on grant revocation and same-scope generation rotation", async (t) => {
  localMode(t);
  const session = await ordinarySession();
  for (const body of [list, stock]) {
    for (const next of [assignment, { ...assignment, role: "supplier" as const }, null]) {
      select(session, assignment);
      assert.equal((await POST(request(session, body))).status, 200);
      const pending = request(session, body);
      const readBody = pending.json.bind(pending);
      pending.json = async () => {
        const parsed: unknown = await readBody();
        select(session, next);
        return parsed;
      };
      await denied(await POST(pending));
    }
  }
});

test("actual POST stays denied without the dedicated active synthetic grant or in hosted mode", async (t) => {
  localMode(t);
  const session = await ordinarySession();
  select(session, assignment);
  assert.equal((await POST(request(session))).status, 200);
  for (const invalid of [
    { ...assignment, permission: "notifications.read" },
    { ...assignment, activeMembership: false },
    { ...assignment, source: "ordinary" },
    { ...assignment, role: "factory" },
    { ...assignment, tenant: "" },
  ]) {
    select(session, assignment);
    assert.equal(select(session, invalid), false);
    await denied(await POST(request(session)));
    await denied(await POST(request(session, stock)));
  }
  select(session, assignment);
  process.env.SOUQAK_LOCAL_CONVERSATIONS = "0";
  await denied(await POST(request(session)));
  process.env.SOUQAK_LOCAL_CONVERSATIONS = "1";
  changeEnv(t, "RENDER", "true");
  await denied(await POST(request(session)));
  await denied(await POST(request(session, stock)));
});

test("actual POST handles framework loopback normalization and rejects mismatched forwarding", async (t) => {
  localMode(t);
  const session = await ordinarySession();
  select(session, assignment);
  const nextHeaders = new Headers(session);
  nextHeaders.set("X-Forwarded-Host", "127.0.0.1:3189");
  nextHeaders.set("X-Forwarded-Port", "3189");
  nextHeaders.set("X-Forwarded-Proto", "http");
  nextHeaders.set("X-Forwarded-For", "127.0.0.1");
  const nextUrl = "http://localhost:3189" + endpoint;
  assert.equal((await POST(request(nextHeaders, list, nextUrl))).status, 200);
  await denied(await POST(request(session, list, nextUrl)));
  nextHeaders.set("X-Forwarded-For", "192.0.2.8");
  await denied(await POST(request(nextHeaders, list, nextUrl)));
  await denied(await POST(request(nextHeaders)));
});

test("dashboard scope rotation clears the prior conversation selection in either request order", async (t) => {
  localMode(t);

  for (const conversationFirst of [true, false]) {
    const session = await ordinarySession();
    const previous = session.get("X-Session-Instance");
    assert.equal(select(session, assignment), true);
    assert.equal((await POST(request(session))).status, 200);

    const cookie = session.get("Cookie");
    assert.ok(cookie);
    const records: Map<string, { fixture: DashboardFixture }> = Reflect.get(globalThis, "souqakLocalDashboards");
    const record = records.get(cookie.slice(cookie.indexOf("=") + 1));
    assert.ok(record);
    const fixture = record.fixture;
    const selection = fixture.selection();
    assert.ok(selection.membership);
    const membership = { ...selection.membership };
    record.fixture = { ...fixture, selection: () => ({ ...selection, membership }) };

    if (conversationFirst) await denied(await POST(request(session)));
    const discovery = request(session, { action: "supplier.factories.read" }, origin + "/api/dashboard");
    assert.equal((await dashboard.command(discovery)).status, 403);
    if (!conversationFirst) await denied(await POST(request(session)));

    const rotated = dashboard.checkSession(new Request(origin + "/api/dashboard/session", { headers: session }));
    const current = rotated.headers.get("X-Session-Instance");
    assert.equal(rotated.status, 204);
    assert.ok(current);
    assert.notEqual(current, previous);
    session.set("X-Session-Instance", current);
    await denied(await POST(request(session)));
    assert.equal(dashboard.readLocalConversationAuthority(request(session)), null);
    assert.equal(select(session, assignment), true);
    assert.equal((await POST(request(session))).status, 200);
  }
});
