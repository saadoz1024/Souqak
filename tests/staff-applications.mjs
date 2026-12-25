// The team page for store applications: who gets in, and what a decision does, on the embedded database.
// Two people at the very same moment need two connections: tests/staff-applications-native.mjs.
// Run with: node --test tests/staff-applications.mjs
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { POST as signIn } from "../app/api/account/sign-in/route.ts";
import { GET as readDocument } from "../app/api/staff/applications/[application]/documents/[document]/route.ts";
import { GET as readRoute, POST as decideRoute } from "../app/api/staff/applications/[application]/route.ts";
import { GET as listRoute } from "../app/api/staff/applications/route.ts";
import { mayDecide, mayRead, readList, readOne, staffVisitor } from "../lib/server/staff-page.ts";
import { startScreen } from "../lib/server/vendor-start.ts";
import { forAccount } from "../lib/for-account.ts";
import { decide, nextRows, openDocument, pageSize } from "../lib/staff-applications.ts";
import { addTeam } from "./fixtures/staff-people.mjs";
import { openTestPeople } from "./fixtures/test-people.mjs";

const origin = "http://127.0.0.1:3000", host = "127.0.0.1:3000";
let made, team;
const cookies = new Map();
async function as(name) {
  if (name === "guest") return new Headers({ host });
  if (!cookies.has(name)) {
    const { email, password } = made.people[name];
    const response = await signIn(new Request(origin + "/api/account/sign-in", { method: "POST",
      headers: { host, origin, "content-type": "application/json" }, body: JSON.stringify({ email, password }) }));
    assert.equal(response.status, 200, name);
    cookies.set(name, response.headers.get("set-cookie").split(";")[0]);
  }
  return new Headers({ host, cookie: cookies.get(name) });
}
/** The app's own routes in place of the network, for the calls that the page makes. */
const browser = name => async (address, init = {}) => {
  const headers = new Headers(init.headers);
  for (const [key, value] of await as(name)) headers.set(key, value);
  if (init.method === "POST") headers.set("origin", origin);
  const request = new Request(origin + address, { ...init, headers });
  const [, application, document] = new URL(request.url).pathname.match(/applications(?:\/([^/]+)(?:\/documents\/([^/]+))?)?$/);
  const params = Promise.resolve({ application, document });
  if (!application) return listRoute(request);
  if (document) return readDocument(request, { params });
  return (init.method === "POST" ? decideRoute : readRoute)(request, { params });
};
const home = async name => (await startScreen(await as(name), "")).start;
const decided = (name, one, action, reason = "", revision = one.revision) => decide(one.id, revision, action, reason, made.people[name].accountId, browser(name));

before(async () => { made = await openTestPeople({ origin }); team = await addTeam(made); });
after(() => made?.close());

test("only the team gets in, and nobody else learns anything", async () => {
  const one = await team.apply("gateShop");
  for (const name of ["guest", "shopper", "vendor", "gateShop"]) {
    assert.equal(await staffVisitor(await as(name)), null, name);
    const send = browser(name), at = "/api/staff/applications";
    const sent = { method: "POST", headers: { "content-type": "application/json", ...forAccount(made.people[name]?.accountId ?? "guest") },
      body: JSON.stringify({ action: "approve", revision: one.revision }) };
    for (const [address, init] of [[at], [`${at}/${one.id}`], [`${at}/${one.id}/documents/${one.steps.documents[0].id}`], [`${at}/${one.id}`, sent]]) {
      const response = await send(address, init), text = await response.text();
      assert.ok([401, 403, 404].includes(response.status), `${name} ${address}: ${response.status}`);
      assert.ok(!text.includes("ركن") && !text.includes("ليان") && !text.includes(one.link), `${name} ${address}`);
    }
  }
  assert.deepEqual([(await team.own(one)).status, await team.stores(one.link), (await team.lines(one.id, "look")).length], ["submitted", 0, 0]);
  const failing = async () => { throw Error("database away"); };
  await assert.rejects(staffVisitor(await as("shopper"), failing), /database away/, "a failure is not told as 'does not exist'");
});

test("reading and deciding are two rights", async () => {
  const seen = {};
  for (const name of ["teamOne", "teamReads", "teamOther"]) {
    const staff = await staffVisitor(await as(name));
    seen[name] = [mayRead(staff), mayDecide(staff)];
  }
  assert.deepEqual(seen, { teamOne: [true, true], teamReads: [true, false], teamOther: [false, false] });

  const one = await team.apply("readShop", { documents: ["a.pdf", "b.pdf"] });
  const reader = await staffVisitor(await as("teamReads")), found = await readOne(reader, one.id);
  assert.equal(found.kind, "open");
  assert.equal(found.application.steps.documents, 2, "only their number");
  assert.ok(!JSON.stringify(found).includes("a.pdf"));
  for (const action of ["approve", "ask", "refuse"])
    assert.deepEqual(await decided("teamReads", one, action, action === "approve" ? "" : "x"), { ok: false, trouble: "denied" });
  const file = one.steps.documents[0].id;
  assert.deepEqual(await openDocument(one.id, file, reader.accountId, browser("teamReads")), { recordedAt: null, trouble: "denied" });
  assert.equal((await team.lines(one.id, "look")).filter(line => line.note).length, 0);

  const other = await staffVisitor(await as("teamOther"));
  assert.equal(await readList(other, "submitted"), null);
  assert.deepEqual(await readOne(other, one.id), { kind: "denied" });

  await team.setRights("teamTwo", ["staff.application.read"]);
  try { assert.deepEqual(await decided("teamTwo", one, "approve"), { ok: false, trouble: "denied" }, "a right taken away counts at once"); }
  finally { await team.setRights("teamTwo", ["staff.application.read", "staff.application.review"]); }
  assert.deepEqual([(await team.own(one)).status, await team.stores(one.link)], ["submitted", 0]);
});

test("opening a document leaves the person and the time first", async () => {
  const one = await team.apply("documentShop"), file = one.steps.documents[0].id, me = made.people.teamOne.accountId;
  const began = Date.now(), calls = [];
  const send = async (address, init) => {
    calls.push(address);
    if (!address.startsWith("/api/files/")) return browser("teamOne")(address, init);
    assert.equal((await team.lines(one.id, "look")).filter(line => line.note === file).length, 1, "the line is there before the content is asked for");
    return new Response("%PDF-1.7");
  };
  const opened = await openDocument(one.id, file, me, send);
  assert.equal(await opened.content.text(), "%PDF-1.7");
  assert.deepEqual(calls, [`/api/staff/applications/${one.id}/documents/${file}`, `/api/files/${file}`]);
  const [line] = await team.lines(one.id, "look");
  assert.deepEqual([line.actor, line.note], [me, file]);
  assert.ok(Math.abs(new Date(line.at) - began) < 60_000);

  const strange = await team.apply("strangeShop");
  assert.deepEqual(await openDocument(one.id, strange.steps.documents[0].id, me, browser("teamOne")), { recordedAt: null, trouble: "gone" }, "not through another application");
});

test("accepting creates the store once, with two presses and with two people", async () => {
  const twice = await team.apply("twiceShop");
  const answers = await Promise.all([decided("teamOne", twice, "approve"), decided("teamOne", twice, "approve")]);
  assert.deepEqual(answers.map(answer => [answer.ok, answer.status]), [[true, "approved"], [true, "approved"]]);
  const both = await team.apply("bothShop");
  const race = await Promise.all([decided("teamOne", both, "approve"), decided("teamTwo", both, "approve")]);
  assert.equal(race.filter(answer => answer.ok).length, 1);
  assert.deepEqual(race.find(answer => !answer.ok), { ok: false, trouble: "changed" });
  for (const [name, one] of [["twiceShop", twice], ["bothShop", both]]) {
    assert.deepEqual([await team.stores(one.link), (await team.lines(one.id, "approve")).length], [1, 1], name);
    const { phase, store } = await home(name);
    assert.deepEqual([phase, store], ["approved", one.link]);
  }
});

test("a correction and a refusal need a reason, and the vendor's Home shows it", async () => {
  for (const [name, action, phase, reason] of [["askShop", "ask", "correction", "السجل التجاري غير واضح."], ["refuseShop", "refuse", "refused", "النشاط غير مدعوم حاليًا."]]) {
    const one = await team.apply(name);
    for (const empty of ["", "   ", "\n"]) assert.deepEqual(await decided("teamOne", one, action, empty), { ok: false, trouble: "reason" });
    assert.deepEqual(await decided("teamOne", one, action, "x".repeat(2001)), { ok: false, trouble: "reason" });
    assert.equal((await home(name)).phase, "checking", "nothing was saved");
    assert.equal((await decided("teamOne", one, action, reason)).ok, true);
    const start = await home(name);
    assert.deepEqual([start.phase, start.reason, start.store, await team.stores(one.link)], [phase, reason, null, 0]);
    assert.deepEqual((await team.lines(one.id, action)).map(line => [line.actor, line.note]), [[made.people.teamOne.accountId, reason]]);
  }
});

test("a change in between stops a decision that was made on the old state", async () => {
  const one = await team.apply("changeShop");
  assert.equal((await decided("teamTwo", one, "ask", "صحّح النشاط.")).ok, true);
  assert.deepEqual(await decided("teamOne", one, "approve"), { ok: false, trouble: "changed" }, "somebody else was faster");
  const again = await team.resend(one);
  for (const action of ["approve", "ask", "refuse"])
    assert.deepEqual(await decided("teamOne", one, action, action === "approve" ? "" : "قديم"), { ok: false, trouble: "changed" }, "the applicant sent it again");
  assert.deepEqual([(await team.own(one)).status, await team.stores(one.link)], ["submitted", 0]);
  assert.equal((await decided("teamOne", again, "approve")).ok, true);
  assert.equal(await team.stores(one.link), 1);
});

test("nobody decides on their own application", async () => {
  const one = await team.apply("ownShop", { by: "teamTwo" });
  for (const action of ["approve", "ask", "refuse"])
    assert.deepEqual(await decided("teamTwo", one, action, action === "approve" ? "" : "x"), { ok: false, trouble: "own" });
  assert.deepEqual([(await team.own(one)).status, await team.stores(one.link)], ["submitted", 0]);
});

test("the oldest comes first, and the second page follows without a gap", async () => {
  const staff = await staffVisitor(await as("teamOne"));
  const all = async () => (await made.as(null, "SELECT id FROM service_private.applications WHERE status='submitted' ORDER BY sent_at, id")).map(row => row.id);
  await team.fill(pageSize + 3 - (await all()).length, "submitted");
  const first = await readList(staff, "submitted");
  assert.deepEqual([first.rows.length, first.more], [pageSize, true]);
  const next = await nextRows("submitted", first.rows.at(-1), staff.accountId, browser("teamOne"));
  assert.deepEqual([next.ok, next.rows.length, next.more], [true, 3, false]);
  assert.deepEqual([...first.rows, ...next.rows].map(row => row.id), await all());
  assert.ok(!JSON.stringify(first).includes("+966"), "no personal data in the list"); // Without the plus a random id can match.
});

test("a refused second page says why, because each reason has another way on", async () => {
  const last = { id: "a-last", sentAt: "2026-12-25T00:00:00.000Z" };
  for (const [opened, now, trouble] of [["teamOne", "guest", "signed_out"], ["teamOne", "teamTwo", "other_account"], ["teamOther", "teamOther", "denied"]])
    assert.deepEqual(await nextRows("submitted", last, made.people[opened].accountId, browser(now)), { ok: false, trouble }, now);
});
