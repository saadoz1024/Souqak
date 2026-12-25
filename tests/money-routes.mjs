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
import { nameOwners } from "./fixtures/team-people.mjs";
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
  await nameOwners((sql, values) => as(null, sql, values), { "shop-a": [owner.id] });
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
    const body = { key: randomUUID(), amountMinor: 400, password: owner.password, seen: null };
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

  await t.test("staff see a payment that came too late, and that it went back", async () => {
    const id = "ord-260101-00000001";
    await as(null, `INSERT INTO souqak.shopper_orders (id, account_id, request_key, request_digest, basket_revision,
        status, held_until, delivery, ship_to, bill_to, items_minor, savings_minor, discount_minor, shipping_minor,
        tax_minor, total_minor)
      VALUES ($1,$2,$3,'d',1,'expired',now(),'standard','{"name":"x","city":"Riyadh"}','{}',700,0,0,0,0,700)`,
    [id, owner.id, randomUUID()]);
    await as(null, "INSERT INTO souqak.late_payments VALUES ($1,'expired','card',700,'SAR')", [id]);
    const path = "/api/staff/money/late";
    const list = async (search = "", who = stranger) => read(await staffMoney(request(path + search, { cookie: who.cookie }), "late"));
    const give = async (body, who = stranger) =>
      read(await staffMoney(request(path, { cookie: who.cookie, id: who.id, body }), "late"));
    for (const answer of [await list("", owner), await give({ orderId: id, revision: "1" }, owner)])
      assert.equal(answer.status, 403);
    const { payments: [payment], total, simulated } = (await list("?state=to_return")).result;
    assert.deepEqual([total, simulated, payment.orderId, payment.orderStatus, payment.amountMinor, payment.state, payment.returnedAt],
      [1, true, id, "expired", 700, "to_return", null]);
    assert.ok(!JSON.stringify(payment).includes(owner.id), "nothing about the buyer");
    assert.equal((await list("?state=paid")).status, 400);
    assert.equal((await give({ orderId: id })).status, 400);
    assert.equal((await give({ orderId: "ord-260101-00000002", revision: "1" })).status, 404);
    assert.equal((await give({ orderId: id, revision: "2" })).status, 409);

    // Who may only read changes nothing, in the database too.
    await as(null, "UPDATE souqak.staff SET permissions = ARRAY['staff.money.read'] WHERE user_id = $1", [stranger.id]);
    assert.equal((await list()).status, 200);
    assert.equal((await give({ orderId: id, revision: "1" })).status, 403);
    await as(null, "UPDATE souqak.staff SET permissions = ARRAY['staff.money.read','staff.money.manage'] WHERE user_id = $1", [stranger.id]);

    const back = await give({ orderId: id, revision: payment.revision });
    assert.deepEqual([back.status, back.result.state, back.result.revision], [200, "returned", "2"]);
    assert.deepEqual((await give({ orderId: id, revision: payment.revision })).result, back.result, "a double click");
    assert.equal((await list("?state=to_return")).result.total, 0);
    assert.equal((await list("?state=returned")).result.total, 1);
    assert.deepEqual(await as(null, "SELECT returned_by FROM souqak.late_payments"), [{ returned_by: stranger.id }]);
  });
});

// The page keeps the balance that it read. Two tabs, or a request that was thought lost, asked for the same money twice.
test("a page that shows an old balance takes nothing", async t => {
  const owner = await signedIn(), store = "shop-b", path = "/api/vendor/money/" + store;
  await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,ARRAY['vendor.money.read','vendor.money.withdraw'])", [owner.id, store]);
  await nameOwners((sql, values) => as(null, sql, values), { [store]: [owner.id] });
  await as(null, "INSERT INTO money.destinations VALUES ($1,'Main','Example Bank','4821',1)", [store]);
  await as(null, `WITH made AS (INSERT INTO money.events (key,kind,merchant_id,withdrawal_id,gross_minor,occurred_at,actor)
      VALUES ('test-' || $1,'withdrawal_cancelled',$1,gen_random_uuid(),1000,now(),'test') RETURNING id)
    INSERT INTO money.entries SELECT id, l.account, l.amount FROM made,
      (VALUES ('store',1000),('bank',-1000)) l(account, amount)`, [store]);

  const wallet = async () => (await read(await money(request(path, { cookie: owner.cookie }), store, ["withdrawals"]))).result;
  /** What a page that opens now sends back later. */
  const opened = async () => (await wallet()).withdrawals[0]?.id ?? null;
  const ask = async (seen, key = randomUUID()) => read(await money(request(path, { cookie: owner.cookie, id: owner.id,
    body: { key, amountMinor: 100, password: owner.password, seen } }), store, ["withdrawals"]));
  const left = async () => { const { availableMinor, withdrawals } = await wallet(); return [availableMinor, withdrawals.length]; };
  const old = { status: 409, error: "stale" };

  await t.test("two pages before the first withdrawal: one takes the money, the other one reads again", async () => {
    const [one, two] = [await opened(), await opened()];
    assert.deepEqual([one, two], [null, null]);
    const made = await ask(one);
    assert.equal(made.status, 200);
    assert.deepEqual(await ask(two), old);
    assert.deepEqual(await left(), [900, 1]);
    assert.equal(await opened(), made.result.id);
    assert.equal((await ask(await opened())).status, 200, "with the balance of now it is a new request");
    assert.deepEqual(await left(), [800, 2]);
  });

  await t.test("a request that comes after the one of a newer page takes nothing", async () => {
    const lost = [await opened(), randomUUID()];
    assert.equal((await ask(await opened())).status, 200, "the page that was opened while the first one was on its way");
    assert.deepEqual(await ask(...lost), old);
    assert.deepEqual(await left(), [700, 3]);
  });

  await t.test("the same request again is the same withdrawal, whatever was taken since", async () => {
    const mine = [await opened(), randomUUID()], made = await ask(...mine);
    assert.equal(made.status, 200);
    assert.equal((await ask(await opened())).status, 200);
    assert.deepEqual(await ask(...mine), made);
    assert.deepEqual(await left(), [500, 5]);
  });

  await t.test("only the newest withdrawal of this store counts as seen", async () => {
    const [, older] = (await wallet()).withdrawals, [other] = await as(null, "SELECT id FROM money.withdrawals WHERE merchant_id = 'shop-a'");
    for (const seen of [null, older.id, other.id, randomUUID()]) assert.deepEqual(await ask(seen), old);
    for (const [seen, why] of [[undefined, "required"], ["", "invalid"], [5, "invalid"]]) {
      assert.deepEqual(await ask(seen), { status: 400, error: "invalid", fields: { seen: why } });
    }
    assert.deepEqual(await left(), [500, 5]);
    const ways = await as(null, "SELECT oid::regprocedure::text AS name FROM pg_proc WHERE proname = 'money_withdraw'");
    assert.deepEqual(ways, [{ name: "souqak.money_withdraw(uuid,bigint,uuid)" }], "the older one that asked for nothing is gone");
  });
});
