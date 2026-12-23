// What the vendor's first page reads, for every state of a real application on the embedded database.
// Run with: node --test tests/vendor-start.mjs
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { POST as signIn } from "../app/api/account/sign-in/route.ts";
import { decideApplication } from "../lib/server/staff.ts";
import { changePlan, readPlan } from "../lib/server/plans.ts";
import { createProduct, listProducts } from "../lib/server/products.ts";
import { chooseTemplate, readSitePage } from "../lib/server/site.ts";
import { siteTemplates } from "../lib/site-templates.ts";
import { startScreen } from "../lib/server/vendor-start.ts";
import { stepStates } from "../lib/vendor-start.ts";
import { openTestPeople } from "./fixtures/test-people.mjs";
import { addApplicants, applicants, reasons } from "./fixtures/vendor-applicants.mjs";

const origin = "http://127.0.0.1:3000", host = "127.0.0.1:3000";
let made, added;
const cookies = new Map();
/** The headers of a page request by this person. */
async function as(name) {
  if (!cookies.has(name)) {
    const { email, password } = made.people[name];
    const response = await signIn(new Request(origin + "/api/account/sign-in", { method: "POST",
      headers: { host, origin, "content-type": "application/json" }, body: JSON.stringify({ email, password }) }));
    assert.equal(response.status, 200, name);
    cookies.set(name, response.headers.get("set-cookie").split(";")[0]);
  }
  return new Headers({ host, cookie: cookies.get(name) });
}
const screen = async (name, store = "") => startScreen(await as(name), store);

before(async () => { made = await openTestPeople({ origin }); added = await addApplicants(made); });
after(() => made?.close());

test("each state of the application gives its own page", async () => {
  const seen = {};
  for (const name of Object.keys(applicants)) {
    const found = await screen(name);
    assert.equal(found.kind, "open", name);
    const { phase, reason, store, registered, products } = found.start;
    seen[name] = [phase, reason, store, registered, products, stepStates(found.start).filter(state => state === "done").length];
  }
  assert.deepEqual(seen, {
    applicantNew: ["draft", null, null, false, 0, 0],
    applicantDraft: ["draft", null, null, true, 0, 1],
    applicantChecking: ["checking", null, null, true, 0, 1],
    applicantMore: ["correction", reasons.more, null, true, 0, 1],
    applicantRefused: ["refused", reasons.refused, null, true, 0, 1],
    applicantApproved: ["approved", null, "wood-approve", true, 0, 2],
  });
});

test("nobody reads the application or the store of somebody else", async () => {
  assert.deepEqual(await startScreen(new Headers({ host }), ""), { kind: "signed_out" });
  assert.deepEqual(await screen("shopper"), { kind: "none" });
  for (const name of ["shopper", "applicantChecking", "vendor"])
    assert.deepEqual(await screen(name, "wood-approve"), { kind: "denied" }, name);
  assert.deepEqual(await screen("applicantApproved", "test-one"), { kind: "denied" });
  assert.deepEqual(await screen("closedStore"), { kind: "shut", name: (await screen("closedStore")).name });
});

test("before the approval the server refuses products, the website and the plan", async () => {
  const [{ all }] = await made.as(null, "SELECT array_agg(name) AS all FROM souqak.permissions WHERE kind='business' AND name LIKE 'vendor.%'");
  for (const name of ["applicantNew", "applicantDraft", "applicantChecking", "applicantMore", "applicantRefused"]) {
    const { accountId } = made.people[name];
    for (const store of ["wood-approve", "wood-submitted"]) {
      // As the server makes a member: with the rights that the database really holds, which are none.
      const rows = await made.as(null, "SELECT permissions FROM souqak.memberships WHERE user_id=$1", [accountId]);
      assert.deepEqual(rows, [], name);
      const honest = { ...added.reach(accountId), merchantId: store, memberships: [],
        query: (sql, values) => made.database.query({ personId: accountId, businessId: store }, sql, values) };
      // And one that lies about its rights: the database must refuse it by itself.
      const liar = { ...honest, memberships: [{ userId: accountId, merchantId: store, active: true,
        permissions: all }] };
      for (const member of [honest, liar]) {
        const tried = {
          products: await listProducts(member, {}),
          create: await createProduct(member, { nameAr: "كوب", nameEn: "Cup", descriptionAr: "كوب", descriptionEn: "Cup", priceMinor: 1200, currency: "SAR" }, crypto.randomUUID()),
          site: await readSitePage(member, "home"), save: await chooseTemplate(member, "home", "0", siteTemplates.find(({ page }) => page === "home").id),
          plan: await readPlan(member), choose: await changePlan(member, { action: "choose", revision: "0", key: crypto.randomUUID(), planId: "basic", period: "month" }),
        };
        for (const [what, result] of Object.entries(tried)) assert.equal(result.code, "denied", `${name} ${store} ${what} ${JSON.stringify(result)}`);
      }
    }
  }
  assert.equal((await made.as(null, "SELECT count(*)::int AS n FROM souqak.products WHERE merchant_id LIKE 'wood-%'"))[0].n, 0);
});

test("a decision shows on the next reading", async () => {
  const { accountId } = made.people.applicantChecking;
  const mine = await added.read(accountId);
  const decided = await decideApplication(added.staff, mine.id, mine.revision, "approve");
  assert.ok(decided.ok);
  const found = await screen("applicantChecking");
  assert.deepEqual([found.kind, found.start.phase, found.start.store], ["open", "approved", "wood-submitted"]);
});
