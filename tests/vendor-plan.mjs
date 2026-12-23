// The page where a vendor chooses a plan, on the embedded database. Run with: node --test tests/vendor-plan.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { POST as signIn } from "../app/api/account/sign-in/route.ts";
import { POST as application } from "../app/api/applications/[application]/route.ts";
import { POST as storePlan } from "../app/api/business/plan/[store]/route.ts";
import { decideApplication } from "../lib/server/staff.ts";
import { planScreen } from "../lib/server/vendor-plan.ts";
import { choosePlan } from "../lib/vendor-plan.ts";
import { openTestPeople } from "./fixtures/test-people.mjs";
import { addApplicants } from "./fixtures/vendor-applicants.mjs";

const origin = "http://127.0.0.1:3000", host = "127.0.0.1:3000", cookies = new Map();
let made, added;
async function cookie(name) {
  if (!cookies.has(name)) {
    const { email, password } = made.people[name];
    const response = await signIn(new Request(origin + "/api/account/sign-in", { method: "POST", headers: { host, origin, "content-type": "application/json" }, body: JSON.stringify({ email, password }) }));
    cookies.set(name, response.headers.get("set-cookie").split(";")[0]);
  }
  return cookies.get(name);
}
const screen = async (name, store = "") => planScreen(new Headers({ host, cookie: await cookie(name) }), store);
/** Sends what the page sends, as the browser of this person. */
const browser = name => async (address, init) => {
  const request = new Request(origin + address, { ...init, headers: { ...init.headers, host, origin, cookie: await cookie(name) } }), last = address.split("/").at(-1);
  return address.startsWith("/api/applications/") ? application(request, { params: Promise.resolve({ application: last }) }) : storePlan(request, { params: Promise.resolve({ store: last }) });
};
const choose = (name, { account, of, revision }, planId, period = "month", key = randomUUID(), as = name) => choosePlan(account, of, revision, key, planId, period, browser(as));

before(async () => { made = await openTestPeople({ origin }); added = await addApplicants(made); });
after(() => made?.close());

test("who sees the page, and for what", async () => {
  assert.deepEqual(await planScreen(new Headers({ host }), ""), { kind: "signed_out" });
  for (const name of ["shopper", "applicantRefused", "closedStore"]) assert.deepEqual(await screen(name), { kind: "home" }, name);
  assert.deepEqual(await screen("twoStores"), { kind: "denied" }, "works in a store without the right to its plan");
  for (const name of ["applicantNew", "applicantDraft", "applicantChecking", "applicantMore"]) {
    const found = await screen(name);
    assert.deepEqual([found.kind, "application" in found.of, found.chosen, found.plans.map(({ id }) => id)], ["open", true, null, ["vendor-basic", "vendor-plus"]], name);
  }
  assert.deepEqual((await screen("applicantApproved")).of, { store: "wood-approve" });
  for (const name of ["shopper", "applicantChecking"]) assert.deepEqual(await screen(name, "wood-approve"), { kind: "denied" });
});

test("a plan chosen while waiting starts with the approval", async () => {
  const name = "applicantChecking", first = await screen(name);
  assert.equal((await choose(name, first, "supplier-basic")).code, "invalid");
  assert.ok((await choose(name, first, "vendor-plus", "year")).ok);
  assert.equal((await choose(name, first, "vendor-basic")).code, "stale", "a page from before the change");
  assert.deepEqual((await screen(name)).chosen, { planId: "vendor-plus", period: "year", endsOn: null, next: null });
  const mine = await added.read(first.account);
  assert.equal(mine.status, "submitted");
  assert.ok((await decideApplication(added.staff, mine.id, mine.revision, "approve")).ok);
  const later = await screen(name);
  assert.deepEqual([later.of, later.chosen.planId, later.chosen.period], [{ store: "wood-submitted" }, "vendor-plus", "year"]);
});

test("a store chooses once, and a change waits until the time is over", async () => {
  const name = "applicantApproved", first = await screen(name), key = randomUUID();
  const both = await Promise.all([choose(name, first, "vendor-basic", "month", key), choose(name, first, "vendor-basic", "month", key)]);
  assert.ok(both.every(({ ok }) => ok), JSON.stringify(both));
  assert.equal((await made.as(null, "SELECT count(*)::int AS n FROM money.invoices WHERE merchant_id='wood-approve'"))[0].n, 1);
  const now = await screen(name);
  assert.equal(now.chosen.next, null);
  assert.ok((await choose(name, now, "vendor-plus")).ok);
  const { chosen } = await screen(name);
  assert.deepEqual([chosen.planId, chosen.next.planId], ["vendor-basic", "vendor-plus"]);
  assert.match(chosen.next.from, /^\d{4}-\d\d-\d\d$/);
});

test("nobody chooses for somebody else", async () => {
  const store = await screen("applicantApproved"), draft = await screen("applicantDraft"), before = await added.read(draft.account);
  assert.equal((await choose("applicantApproved", store, "vendor-plus", "month", randomUUID(), "applicantDraft")).code, "other_account");
  const me = (await screen("applicantMore")).account;
  assert.equal((await choose("applicantMore", { ...store, account: me }, "vendor-plus")).ok, false);
  assert.equal((await choose("applicantMore", { ...draft, account: me }, "vendor-plus")).code, "missing");
  assert.deepEqual(await added.read(draft.account), before);
});
