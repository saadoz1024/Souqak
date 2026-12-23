// Home from the approval to the open store, on the embedded database. Run with: node --test tests/vendor-opening.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { POST as signIn } from "../app/api/account/sign-in/route.ts";
import { POST as open } from "../app/api/vendor/opening/[store]/route.ts";
import { saveApplication } from "../lib/server/applications.ts";
import { changePlan } from "../lib/server/plans.ts";
import { startScreen } from "../lib/server/vendor-start.ts";
import { stepStates } from "../lib/vendor-start.ts";
import { readyStore } from "./fixtures/ready-store.mjs";
import { openTestPeople } from "./fixtures/test-people.mjs";
import { addApplicants } from "./fixtures/vendor-applicants.mjs";

const origin = "http://127.0.0.1:3000", host = "127.0.0.1:3000", cookies = new Map(), store = "wood-approve";
let made, added;
async function cookie(name) {
  if (!cookies.has(name)) {
    const { email, password } = made.people[name];
    const response = await signIn(new Request(origin + "/api/account/sign-in", { method: "POST", headers: { host, origin, "content-type": "application/json" }, body: JSON.stringify({ email, password }) }));
    cookies.set(name, response.headers.get("set-cookie").split(";")[0]);
  }
  return cookies.get(name);
}
const start = async name => { const found = await startScreen(new Headers({ host, cookie: await cookie(name) }), ""); assert.equal(found.kind, "open"); return found.start; };
const press = async (name, account = made.people[name].accountId) => {
  const response = await open(new Request(`${origin}/api/vendor/opening/${store}`, { method: "POST", body: JSON.stringify({ action: "open" }),
    headers: { host, origin, cookie: await cookie(name), "content-type": "application/json", "x-souqak-account": account } }), { params: Promise.resolve({ store }) });
  return [response.status, (await response.json()).error];
};
const seen = async () => (await made.as(null, "SELECT count(*)::int AS n FROM souqak.open_shops WHERE id=$1", [store]))[0].n;

before(async () => { made = await openTestPeople({ origin }); added = await addApplicants(made); });
after(() => made?.close());

test("a plan chosen before the approval counts as a step that is done", async () => {
  const person = added.reach(made.people.applicantDraft.accountId), mine = await added.read(person.accountId);
  assert.ok((await saveApplication(person, mine.id, mine.revision, "plan", { planId: "vendor-plus", period: "year" })).ok);
  const { plan, opening } = await start("applicantDraft");
  assert.deepEqual([plan, opening], [{ state: "done", name: { ar: "المتقدمة", en: "Plus" } }, null]);
});

test("each step is named until nothing is missing, and only then the store opens, once", async () => {
  const me = "applicantApproved", { accountId } = made.people[me], make = await readyStore(made, accountId, store);
  const missing = async () => (await start(me)).opening.missing;
  assert.deepEqual((await start(me)).opening, { open: false, missing: ["website", "product", "shipping", "plan"], may: true, account: accountId });
  await make.website();
  await make.draft();
  const drafted = await start(me);
  assert.deepEqual([drafted.product, drafted.products, drafted.opening.missing[0]], ["open", 1, "product"], "a draft is counted and does not finish the step");
  await make.publish();
  await make.shipping();
  assert.deepEqual(await missing(), ["plan"]);
  assert.deepEqual(await press(me), [409, "not_ready"]);
  const row = [{ userId: accountId, merchantId: store, active: true, permissions: ["business.plan.manage"] }];
  const query = (sql, values) => made.database.query({ personId: accountId, businessId: store }, sql, values);
  assert.ok((await changePlan({ accountId, merchantId: store, memberships: row, query }, { action: "choose", revision: "0", key: randomUUID(), planId: "vendor-basic", period: "month" })).ok);
  assert.deepEqual([await missing(), stepStates(await start(me)).every(state => state === "done")], [[], true], "Home and the opening agree");
  assert.equal(await seen(), 0, "shoppers see nothing before the opening");

  assert.deepEqual([await press("applicantMore"), await press("shopper")].map(([status]) => status), [403, 403]);
  assert.deepEqual(await press(me, made.people.shopper.accountId), [409, "other_account"]);
  assert.equal(await seen(), 0);
  assert.deepEqual((await Promise.all([press(me), press(me)])).map(([status]) => status), [200, 200]);
  assert.deepEqual([await seen(), (await start(me)).opening.open], [1, true]);
  assert.equal((await made.as(null, "SELECT count(*)::int AS n FROM souqak.setting_history WHERE subject='opening' AND merchant_id=$1", [store]))[0].n, 1);
});

test("without the right to open, Home says so and the server refuses", async () => {
  const { accountId } = made.people.applicantApproved;
  await made.as(null, "UPDATE souqak.stores SET is_open=false WHERE id=$1", [store]);
  await made.as(null, "UPDATE souqak.memberships SET permissions=array_remove(permissions,'vendor.store.open') WHERE user_id=$1", [accountId]);
  assert.deepEqual([(await start("applicantApproved")).opening.may, await press("applicantApproved"), await seen()], [false, [403, "denied"], 0]);
});

test("who works in a store still learns that the own application needs a correction", async () => {
  const { accountId } = made.people.applicantMore;
  assert.equal((await start("applicantApproved")).ownCorrection, false);
  await made.as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,'{vendor.setup.read}')", [accountId, store]);
  const found = await start("applicantMore");
  assert.deepEqual([found.store, found.ownCorrection, found.reason], [store, true, null], "only that it is so: the reason stays on its own page");
});
