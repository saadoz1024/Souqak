// The money routes with a real stored session and the real password step, on embedded PostgreSQL.
// Run with: node --test tests/money-routes.mjs
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { signIn } from "../lib/server/account.ts";
import { createMoney, createStaffMoney } from "../lib/server/ledger.ts";
import { createPlans } from "../lib/server/plans.ts";
import { createAccounts } from "../lib/server/request.ts";
import { createAccountSecurity } from "../lib/server/security.ts";
import { openSecurityDatabase } from "./fixtures/security-database.mjs";

const origin = "https://shop.example";
const opened = await openSecurityDatabase();
const { database, as } = opened;
after(() => opened.close());

const sent = [];
const shop = createAccounts(database, { origin, addressHeader: "x-caller" }, {
  security: createAccountSecurity({ database, key: randomBytes(32),
    deliver: (_to, _purpose, code) => { sent.push(code); }, contactInbox: (_to, code) => { sent.push(code); } }),
});
const auth = shop.authFor(new Headers());
const money = createMoney(shop);
const plans = createPlans(shop);
const staffMoney = createStaffMoney(shop);

function request(path, { cookie, id, body, from = origin, method = body ? "POST" : "GET" } = {}) {
  return new Request(origin + path, {
    method, body: body && JSON.stringify(body),
    headers: { host: "shop.example", "x-caller": "198.51.100.7", ...(cookie && { cookie }), ...(id && { "x-souqak-account": id }),
      ...(method === "POST" && { origin: from, "content-type": "application/json" }) },
  });
}
const read = async response => ({ status: response.status, ...(await response.json()) });

async function signedIn() {
  const known = { email: randomBytes(8).toString("hex") + "@example.invalid", password: randomBytes(12).toString("hex") };
  assert.ok((await auth.register(known.email, known.password)).ok);
  assert.ok((await auth.confirm(sent.at(-1), known.password)).ok);
  const response = await signIn(shop, request("/api/account/sign-in", { body: known }));
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie").split(";")[0];
  const { accountId } = await shop.who.person(new Headers({ cookie }));
  return { ...known, cookie, id: accountId };
}

test("money routes", async t => {
  const owner = await signedIn();
  const stranger = await signedIn();
  await as(null, `INSERT INTO souqak.memberships VALUES ($1,'shop-a',true,
    ARRAY['vendor.money.read','vendor.money.withdraw','business.plan.manage'])`, [owner.id]);
  // Money that may be withdrawn, without an order behind it.
  await as(null, `WITH made AS (INSERT INTO money.events (key,kind,merchant_id,withdrawal_id,gross_minor,occurred_at,actor)
      VALUES ('test','withdrawal_cancelled','shop-a',$1,1000,now(),'test') RETURNING id)
    INSERT INTO money.entries SELECT id, l.account, l.amount FROM made,
      (VALUES ('store',1000),('bank',-1000)) l(account, amount)`, [randomUUID()]);

  const get = async (path, search = "", who = owner, store = "shop-a") =>
    read(await money(request("/api/vendor/money/" + store + search, { cookie: who.cookie }), store, path));
  const post = async (path, body, who = owner, from) =>
    read(await money(request("/api/vendor/money/shop-a", { cookie: who.cookie, id: who.id, body, from }), "shop-a", path));
  const bank = { revision: "0", label: "Main", bankName: "Example Bank", lastFour: "4821" };

  await t.test("only a signed-in member from our own page", async () => {
    assert.deepEqual(await get([], "", { cookie: "" }), { status: 401, error: "signed_out" });
    assert.deepEqual(await get([], "", stranger), { status: 403, error: "denied" });
    assert.deepEqual(await get([], "", owner, "shop-b"), { status: 403, error: "denied" });
    assert.equal((await post(["destination"], { ...bank, password: owner.password }, owner, "https://other.example")).status, 403);
    assert.equal((await get(["nothing"])).status, 404);
    const overview = await get([]);
    assert.deepEqual([overview.status, overview.result.availableMinor, overview.result.simulated], [200, 1000, true]);
  });

  await t.test("changing the account and withdrawing need the password again", async () => {
    assert.deepEqual(await post(["destination"], { ...bank, password: randomBytes(12).toString("hex") }),
      { status: 403, error: "wrong", field: "password" });
    assert.deepEqual(await post(["destination"], bank), { status: 400, error: "invalid", fields: { password: "required" } });
    const saved = await post(["destination"], { ...bank, password: owner.password });
    assert.deepEqual([saved.status, saved.result.lastFour], [200, "4821"]);
    assert.equal((await get(["destination"])).result.destination.revision, "1");

    assert.equal((await get(["withdrawals"], "?amount=1001")).error, "invalid");
    assert.equal((await get(["withdrawals"], "?amount=400")).result.receiveMinor, 400);
    const body = { key: randomUUID(), amountMinor: 400, password: owner.password };
    assert.equal((await post(["withdrawals"], { ...body, password: "x".repeat(12) })).status, 403);
    const [first, again] = [await post(["withdrawals"], body), await post(["withdrawals"], body)];
    assert.equal(first.status, 200);
    assert.deepEqual(again, first);
    assert.equal((await get([])).result.availableMinor, 600);
    assert.equal((await get(["withdrawals"])).result.withdrawals.length, 1);
    const lines = (await get(["transactions"])).result;
    assert.equal((await get(["transactions", lines.lines[0].id])).result.withdrawal.lastFour, "4821");
  });

  await t.test("a whole account number is refused and written nowhere", async () => {
    const number = "SA4420000001234567891234";
    for (const body of [{ ...bank, lastFour: number }, { ...bank, label: number }, { ...bank, iban: number }]) {
      const refused = await post(["destination"], { ...body, revision: "1", password: owner.password });
      assert.equal(refused.status, 400);
      assert.ok(!JSON.stringify(refused).includes("567891"));
    }
    const tables = await as(null, `SELECT coalesce(string_agg(t::text, ''), '') AS all FROM (
      SELECT d::text FROM money.destinations d UNION ALL SELECT h::text FROM money.destination_history h
      UNION ALL SELECT w::text FROM money.withdrawals w UNION ALL SELECT a::text FROM auth_private.history a) t`);
    assert.ok(!tables[0].all.includes("567891"));
  });

  await t.test("the statement is a file that says simulated", async () => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format();
    const response = await money(request(`/api/vendor/money/shop-a?from=${today}&to=${today}`, { cookie: owner.cookie }),
      "shop-a", ["statement"]);
    assert.equal(response.headers.get("content-type"), "text/csv; charset=utf-8");
    assert.match(response.headers.get("content-disposition"), /^attachment; filename="simulated-statement-/);
    assert.equal((await response.text()).trim().split("\r\n").length, 3);
  });

  await t.test("plans", async () => {
    const path = "/api/business/plan/shop-a";
    const page = await read(await plans(request(path, { cookie: owner.cookie }), "shop-a"));
    assert.deepEqual([page.status, page.result.current], [200, null]);
    const chosen = await read(await plans(request(path, { cookie: owner.cookie, id: owner.id,
      body: { action: "choose", revision: "0", key: randomUUID(), planId: "vendor-basic", period: "month" } }), "shop-a"));
    assert.deepEqual([chosen.status, chosen.result.current.planId], [200, "vendor-basic"]);
    assert.equal((await read(await plans(request(path, { cookie: stranger.cookie }), "shop-a"))).status, 403);
  });

  await t.test("staff close a request", async () => {
    const list = () => request("/api/staff/money", { cookie: stranger.cookie });
    assert.equal((await read(await staffMoney(list(), "requests"))).status, 403);
    await as(null, "INSERT INTO souqak.staff VALUES ($1,true,ARRAY['staff.money.read','staff.money.manage'])", [stranger.id]);
    const found = await read(await staffMoney(list(), "requests"));
    const [{ id, revision }] = found.result.withdrawals;
    const closed = await read(await staffMoney(request("/api/staff/money",
      { cookie: stranger.cookie, id: stranger.id, body: { id, revision, state: "cancelled" } }), "requests"));
    assert.deepEqual([closed.status, closed.result.state], [200, "cancelled"]);
    assert.equal((await get([])).result.availableMinor, 1000);
    const check = await read(await staffMoney(request("/api/staff/money/differences", { cookie: stranger.cookie }), "differences"));
    assert.equal(check.status, 200);
  });
});
