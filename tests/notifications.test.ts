import assert from "node:assert/strict";
import { test } from "node:test";
import { changeSettings, createNotifications, listNotices, markNotices, openNotice, subjectChecks,
  type CanSee } from "../lib/server/notifications.ts";
import type { Member, Person } from "../lib/server/request.ts";
import * as bell from "../app/api/notifications/route.ts";
import * as count from "../app/api/notifications/unread/route.ts";
import * as read from "../app/api/notifications/read/route.ts";
import * as settings from "../app/api/notifications/settings/route.ts";
import * as one from "../app/api/notifications/[id]/route.ts";

const origin = "http://127.0.0.1:3000";
const id = "11111111-2222-4333-8444-555555555555";

function open(answer: unknown = { outcome: "ok" }, signedIn = true) {
  const calls: { sql: string; values: unknown[] }[] = [];
  const person: Person = {
    accountId: "person-1",
    query: async (sql, values = []) => {
      calls.push({ sql, values });
      return { rows: [{ answer }], rowCount: 1 };
    },
    transaction: async () => { throw Error("not used"); },
  };
  const member: Member = { ...person, merchantId: "shop-a", memberships: [] };
  const who = {
    person: async () => signedIn ? person : null,
    member: async (_headers: Headers, store: string) => signedIn ? { ...member, merchantId: store } : null,
  };
  return { calls, person, member, who };
}

const ask = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request(origin + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { host: "127.0.0.1:3000", ...(body !== undefined && { origin, "content-type": "application/json" }),
      ...headers },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
const result = async (response: Response) => ({ status: response.status, body: await response.json() });

test("the business in the address chooses the bell and who is asking", async () => {
  const { calls, who } = open({ outcome: "ok", items: [], next: null, unread: 0 });
  const handle = createNotifications(who, origin);
  assert.deepEqual(await result(await handle(ask("/api/notifications"), "list")),
    { status: 200, body: { result: { items: [], next: null, unread: 0 } } });
  await handle(ask("/api/notifications?business=shop-a&state=unread&size=5"), "list");
  assert.deepEqual(calls.map(call => call.values),
    [[null, null, null, null, null, "20"], ["shop-a", null, "unread", null, null, "5"]]);
});

test("wrong input is named per field and never reaches the database", async () => {
  const { calls, person, who } = open();
  const handle = createNotifications(who, origin);
  for (const [path, route, fields] of [
    ["?size=51", "list", { size: "invalid" }], ["?size=1&size=2", "list", { size: "invalid" }],
    ["?topic=weather&before=1&sort=x", "list", { topic: "invalid", before: "invalid", sort: "not_supported" }],
    ["?since=2026-02-30", "list", { since: "invalid" }], ["?business=Shop%20A", "list", { business: "invalid" }],
    ["?page=2", "unread", { page: "not_supported" }],
  ] as const)
    assert.deepEqual(await result(await handle(ask("/api/notifications" + path), route)),
      { status: 400, body: { error: "invalid", fields } }, path);
  for (const [input, errors] of [
    [{}, { ids: "required" }], [{ ids: [] }, { ids: "invalid" }], [{ ids: ["x"] }, { ids: "invalid" }],
    [{ ids: [id], through: id }, { ids: "not_supported" }], [{ ids: [id], topic: "orders" }, { topic: "invalid" }],
  ] as const)
    assert.deepEqual(await markNotices(person, input), { ok: false, code: "invalid", errors }, JSON.stringify(input));
  assert.deepEqual(await changeSettings(person, undefined, { quietFrom: "7:00", choices: { a: 1 }, extra: 1 }),
    { ok: false, code: "invalid",
      errors: { quietFrom: "invalid", choices: "invalid", extra: "not_supported", revision: "required" } });
  assert.equal(calls.length, 0);
  assert.equal((await listNotices(person, { since: "2026-12-23T10:00:00.000Z" })).ok, true);
});

test("a conflict, a locked choice and a failing database keep their codes", async () => {
  const stale = createNotifications(open({ outcome: "stale", revision: "3" }).who, origin);
  assert.deepEqual(await result(await stale(ask("/api/notifications/settings", { revision: "2" }), "settings")),
    { status: 409, body: { error: "stale", revision: "3" } });
  const errors = { "choices.account.password.changed.on": "locked" };
  assert.deepEqual(await changeSettings(open({ outcome: "invalid", errors }).person, "0", {}),
    { ok: false, code: "invalid", errors });
  const broken: Person = { ...open().person,
    query: async () => { throw Object.assign(Error("unknown"), { code: "COMMIT_UNKNOWN" }); } };
  assert.deepEqual(await markNotices(broken, { ids: [id] }), { ok: false, code: "unconfirmed" });
  assert.deepEqual(await listNotices(open({ outcome: "surprise" }).person), { ok: false, code: "unavailable" });
});

test("opening asks the piece that owns the subject, and everything else is missing", async () => {
  const subject = { type: "order", id: "ord-1" };
  const { person } = open({ outcome: "ok", subject });
  const missing = { ok: false, code: "missing" };
  const asked: string[] = [];
  const may = (yes: boolean): CanSee => ({ order: async (_actor, at) => { asked.push(at); return yes; } });
  assert.deepEqual(await openNotice(person, id, may(true)), { ok: true, value: subject });
  assert.deepEqual(await openNotice(person, id, may(false)), missing);
  assert.deepEqual(await openNotice(person, id, {}), missing);
  for (const type of ["conversation", "constructor"])
    assert.deepEqual(await openNotice(open({ outcome: "ok", subject: { type, id: "x" } }).person, id), missing, type);
  assert.deepEqual(await openNotice(person, "not-an-id", may(true)), missing);
  assert.deepEqual(asked, ["ord-1", "ord-1"]);
});

test("the checks of the built pieces answer for this person only", async () => {
  const { person, member } = open({ outcome: "missing" });
  assert.equal(await subjectChecks.account!(person, "person-1"), true);
  assert.equal(await subjectChecks.account!(person, "person-2"), false);
  assert.equal(await subjectChecks.order!(person, "ord-261223-abcdefgh"), false);
  assert.equal(await subjectChecks.product!(person, "a-product"), false);
  assert.equal(await subjectChecks["support-request"]!(member, "case-1"), false);
  const application = open({ outcome: "ok", application: { id: "app-1" } }).person;
  assert.equal(await subjectChecks.application!(application, "app-1"), true);
  assert.equal(await subjectChecks.application!(application, "app-2"), false);
  const down = open({ outcome: "surprise" }).person;
  await assert.rejects(subjectChecks.application!(down, "app-1"), /could not be checked/);
});

test("a manufacturing notice must resolve an offer for the checked factory", async () => {
  const subject = { type: "manufacturing", id };
  const { member, person } = open({ outcome: "ok", subject });
  const calls: unknown[][] = [];
  const factory: Member = {
    ...member,
    memberships: [{ userId: member.accountId, merchantId: member.merchantId, active: true, permissions: ["factory.request.read"] }],
    async query(sql, values = []) {
      if (sql.includes("open_notification")) return { rows: [{ answer: { outcome: "ok", subject } }], rowCount: 1 };
      assert.match(sql, /manufacturing\.read_offer/);
      calls.push(values);
      const answer = values[0] === member.merchantId ? { outcome: "ok", request: { id } } : { outcome: "missing" };
      return { rows: [{ answer }], rowCount: 1 };
    },
  };
  assert.deepEqual(await openNotice(factory, id), { ok: true, value: subject });
  assert.deepEqual(await openNotice({ ...factory, memberships: [] }, id), { ok: false, code: "missing" });
  assert.deepEqual(await openNotice({
    ...factory, merchantId: "shop-b", memberships: factory.memberships.map(right => ({ ...right, merchantId: "shop-b" })),
  }, id), { ok: false, code: "missing" });
  assert.deepEqual(await openNotice(person, id), { ok: false, code: "missing" });
  assert.deepEqual(calls, [[member.merchantId, id], ["shop-b", id]]);
});

test("another site, no session and no database", async () => {
  const { who, calls } = open();
  const handle = createNotifications(who, origin);
  const foreign = ask("/api/notifications/read", { ids: [id] }, { origin: "https://other.example" });
  assert.equal((await handle(foreign, "read")).status, 403);
  assert.equal((await handle(ask("/api/notifications", {}), "list")).status, 405);
  assert.equal((await createNotifications(open({}, false).who, origin)(ask("/api/notifications"), "list")).status, 401);
  assert.equal(calls.length, 0);
  for (const response of [bell.GET(ask("/api/notifications")), count.GET(ask("/api/notifications/unread")),
    read.POST(ask("/api/notifications/read", {})), settings.GET(ask("/api/notifications/settings")),
    one.GET(ask(`/api/notifications/${id}`), { params: Promise.resolve({ id }) })])
    assert.equal((await response).status, 404);
});
