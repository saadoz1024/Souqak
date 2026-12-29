// INV-015: the investor adapter against the real account and message routes, on embedded PostgreSQL.
// Nothing is mocked: real sign-in, session cookie, route files and stored rows.
// Run with: node --test tests/investor-messages.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createInvestorConversationReader } from "../components/conversations/investor-reader.ts";
import { GET as account } from "../app/api/account/route.ts";
import { POST as signIn } from "../app/api/account/sign-in/route.ts";
import { GET as list, POST as start } from "../app/api/messages/route.ts";
import { GET as detail, PATCH as mark, POST as send } from "../app/api/messages/[conversation]/route.ts";
import { openTestPeople } from "./fixtures/test-people.mjs";

const origin = "http://127.0.0.1:3000";
const label = (ar, en) => ({ ar, en });

test("INV-015 list cursors stay with the current query, filter and account", async () => {
  let accountId = "first-fixture";
  let before;
  let fail = false;
  let secondFund = false;
  let messageRequests = 0;
  const permissions = ["business.message.read", "investor.fixture"];
  const reader = createInvestorConversationReader(() => {}, async (path, { headers }) => {
    const url = new URL(path, origin);
    if (url.pathname === "/api/account") {
      const businesses = [{ id: "fixture-fund", active: true, permissions }];
      if (secondFund) businesses.push({ id: "other-fund", active: true, permissions });
      return Response.json({ result: { accountId, businesses } });
    }
    messageRequests += 1;
    before = url.searchParams.get("before");
    if (url.searchParams.get("find") === "rejected")
      return Response.json({ error: "invalid", fields: { find: "invalid" } }, { status: 400 });
    if (headers.get("X-Souqak-Account") !== accountId)
      return Response.json({ error: "other_account" }, { status: 409 });
    if (fail) return Response.json({}, { status: 500 });
    return Response.json({ result: { conversations: [], next: before ? null : "100" } });
  });
  const read = command => reader.read({ action: "list", ...command });
  const next = { before: "100" };
  try {
    await read({ before: "999" });
    assert.equal(before, null);
    fail = true;
    assert.deepEqual(await read(next), { kind: "failed" });
    fail = false;
    await read(next);
    assert.equal(before, "100", "Retry retains the authorized page");
    await read(next);
    assert.equal(before, "100", "Refresh retains the current page");
    await read({ ...next, find: "fixture" });
    assert.equal(before, null);
    await read({ ...next, find: "fixture", show: "unread" });
    assert.equal(before, null);
    accountId = "second-fixture";
    const unread = { ...next, find: "fixture", show: "unread" };
    assert.deepEqual(await read(unread), { kind: "denied" });
    await read(unread);
    assert.equal(before, null);
    assert.deepEqual(await read({ find: "rejected" }), { kind: "invalidSearch" });
    const previousRequests = messageRequests;
    secondFund = true;
    assert.deepEqual(await read({}), { kind: "denied" });
    assert.equal(messageRequests, previousRequests, "No message request for an ambiguous fund");
  } finally {
    reader.dispose();
  }
});

test("INV-015 stored investor conversations", async t => {
  const site = await openTestPeople({ origin });
  t.after(async () => {
    delete process.env.SOUQAK_MESSAGES;
    await site.close();
  });
  const { people, as } = site;
  const sql = (text, values) => as(null, text, values);
  const { shopper: investor, twoStores: colleague, vendor: outsider, closedStore: supplier } = people;

  // The same rights that an approved application gives (service_private.create_business).
  const rightsOf = async kind => (await sql(`SELECT array_agg(name) AS rights FROM souqak.permissions
    WHERE kind='business' AND split_part(name,'.',1) IN ($1,'business')`, [kind]))[0].rights;
  const [rights, supplierRights] = [await rightsOf("investor"), await rightsOf("supplier")];
  const stores = [["fund", "investor"], ["rival", "investor"], ["paper-mill", "supplier"], ["clay-mill", "supplier"]];
  for (const [id, kind] of stores)
    await sql("INSERT INTO souqak.stores (id, active, kind) VALUES ($1,true,$2)", [id, kind]);
  const join = (person, store, granted = rights) =>
    sql("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [person.accountId, store, granted]);
  const setRights = (person, store, wanted) => sql(
    "UPDATE souqak.memberships SET permissions=$3 WHERE user_id=$1 AND merchant_id=$2", [person.accountId, store, wanted]);
  await join(investor, "fund");
  await join(colleague, "fund");
  await join(outsider, "rival");
  await join(supplier, "paper-mill", supplierRights);
  await join(supplier, "clay-mill", supplierRights);
  for (const [id, ar, en] of [["paper-mill", "مصنع الورق", "Paper Mill"], ["clay-mill", "مصنع الطين", "Clay Mill"]])
    await sql("INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ($1,'supplier',$2,true)",
      [id, { id: `listed-${id}`, name: label(ar, en), city: label("الرياض", "Riyadh"), products: [], category: label("مواد", "Goods"),
        rating: 4, minimumHalalas: 100 }]);
  await sql("UPDATE directory.profiles SET listed=true, approved_revision=revision");

  /** What a browser of this person adds to every request, on the way to the route files. */
  async function browser(person) {
    const signedIn = await signIn(new Request(`${origin}/api/account/sign-in`, {
      method: "POST", headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json" },
      body: JSON.stringify({ email: person.email, password: person.password }),
    }));
    assert.equal(signedIn.status, 200);
    const cookie = signedIn.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
    const asked = [];
    const jar = { cookie };
    async function fetcher(path, options = {}) {
      const { method = "GET" } = options;
      const headers = new Headers(options.headers);
      headers.set("host", "127.0.0.1:3000");
      headers.set("cookie", jar.cookie);
      if (method !== "GET") headers.set("origin", origin);
      const request = new Request(origin + path, { method, headers, body: options.body });
      const { pathname } = new URL(request.url);
      asked.push(`${method} ${pathname}`);
      if (pathname === "/api/account") return account(request);
      if (pathname === "/api/messages") return (method === "GET" ? list : start)(request);
      const params = Promise.resolve({ conversation: pathname.split("/")[3] });
      return { GET: detail, POST: send, PATCH: mark }[method](request, { params });
    }
    return { fetcher, asked, jar };
  }
  /** A new page: nothing is kept from the one before. */
  function open({ fetcher }) {
    const views = [];
    return Object.assign(createInvestorConversationReader(view => views.push(view), fetcher), { views });
  }
  async function write(who, person, path, body) {
    const response = await who.fetcher(path, { method: "POST", body: JSON.stringify({ key: randomUUID(), ...body }),
      headers: { "content-type": "application/json", "x-souqak-account": person.accountId } });
    const { result, error } = await response.json();
    assert.equal(response.status, 201, error);
    return result.conversation;
  }
  const names = view => view.items.map(item => item.counterparty.en);
  const all = { action: "list" };

  const [mine, theirs, other, mill] =
    [await browser(investor), await browser(colleague), await browser(outsider), await browser(supplier)];

  await t.test("messages stay closed until the server's own setting opens them", async () => {
    delete process.env.SOUQAK_MESSAGES;
    assert.deepEqual(await open(mine).read(all), { kind: "unavailable" });
    process.env.SOUQAK_MESSAGES = "1";
    assert.deepEqual(await open(mine).read(all), { kind: "list", items: [], next: null });
  });

  const about = (id, text) => ({ subject: { kind: "directory", id }, text });
  const paper = await write(mine, investor, "/api/messages?business=fund", about("listed-paper-mill", "Hello paper"));
  const clay = await write(mine, investor, "/api/messages?business=fund", about("listed-clay-mill", "Hello clay"));
  await write(mill, supplier, `/api/messages/${paper}?business=paper-mill`, { text: "التقرير جاهز" });
  const secret = await write(other, outsider, "/api/messages?business=rival", about("listed-paper-mill", "Rival words"));

  await t.test("the list holds the stored conversations of this business only", async () => {
    const page = open(mine);
    const view = await page.read(all);
    assert.deepEqual(view, { kind: "list", next: null, items: [
      { id: paper, subject: label("محادثة", "Conversation"), counterparty: label("مصنع الورق", "Paper Mill"),
        unread: true, favorite: false },
      { id: clay, subject: label("محادثة", "Conversation"), counterparty: label("مصنع الطين", "Clay Mill"),
        unread: false, favorite: false },
    ] });
    assert.deepEqual(page.views, [{ kind: "checking" }, view]);
    assert.deepEqual((await open(other).read(all)).items.map(item => item.id), [secret]);
  });

  await t.test("search finds names and last messages in the database, never another business's", async () => {
    const page = open(mine);
    const find = async text => names(await page.read({ action: "list", find: text }));
    assert.deepEqual(await find("CLAY"), ["Clay Mill"]);
    assert.deepEqual(await find("الورق"), ["Paper Mill"]);
    assert.deepEqual(await find("التقرير"), ["Paper Mill"]);
    assert.deepEqual(await find("Rival"), []);
    assert.deepEqual(await find("  "), ["Paper Mill", "Clay Mill"]);
    assert.deepEqual(names(await page.read({ action: "list", show: "unread" })), ["Paper Mill"]);
  });

  await t.test("opening saves the read state, and a new page and a new sign-in still see it", async () => {
    assert.deepEqual(await open(mine).read({ action: "detail", id: paper }), { kind: "detail", more: false, item: {
      id: paper, subject: label("محادثة", "Conversation"), counterparty: label("مصنع الورق", "Paper Mill"),
      unread: false, favorite: false, messages: [
        { id: "1", direction: "outgoing", text: label("Hello paper", "Hello paper") },
        { id: "2", direction: "incoming", text: label("التقرير جاهز", "التقرير جاهز") },
      ] } });
    assert.deepEqual(await sql("SELECT person, by_asker, read_number FROM messaging.readers WHERE conversation_id=$1", [paper]),
      [{ person: investor.accountId, by_asker: true, read_number: 2 }]);
    const unread = async who => (await open(who).read(all)).items.filter(item => item.unread).map(item => item.id);
    assert.deepEqual(await unread(mine), []);
    assert.deepEqual(await unread(await browser(investor)), []);
    assert.deepEqual(await unread(theirs), [paper], "A colleague has not read it");

    await write(mill, supplier, `/api/messages/${paper}?business=paper-mill`, { text: "One more" });
    assert.deepEqual(await unread(mine), [paper]);
    assert.equal((await open(mine).read({ action: "detail", id: paper })).item.messages.length, 3);
    assert.deepEqual(await unread(mine), []);
  });

  await t.test("a read that cannot be saved stays unread", async () => {
    await write(mill, supplier, `/api/messages/${clay}?business=clay-mill`, { text: "Clay answer" });
    const broken = { fetcher: (path, options) => options.method === "PATCH"
      ? Promise.reject(Error("Connection lost")) : mine.fetcher(path, options) };
    const view = await open(broken).read({ action: "detail", id: clay });
    assert.deepEqual([view.kind, view.item.unread], ["detail", true]);
    assert.equal((await open(mine).read({ action: "list", find: "clay" })).items[0].unread, true);
  });

  await t.test("a conversation of somebody else looks like one that does not exist", async () => {
    for (const id of [secret, randomUUID(), "../account"])
      assert.deepEqual(await open(mine).read({ action: "detail", id }), { kind: "unavailable" });
    assert.deepEqual(await open(other).read({ action: "detail", id: paper }), { kind: "unavailable" });
    assert.equal((await sql("SELECT FROM messaging.readers WHERE person=$1 AND conversation_id=$2",
      [outsider.accountId, paper])).length, 0);
  });

  await t.test("a withdrawn right stops an open page, and a new one asks no message route", async () => {
    const page = open(mine);
    assert.equal((await page.read(all)).kind, "list");
    await setRights(investor, "fund", rights.filter(name => name !== "business.message.read"));
    assert.deepEqual(await page.read({ action: "detail", id: paper }), { kind: "denied" });
    mine.asked.length = 0;
    assert.deepEqual(await open(mine).read(all), { kind: "denied" });
    assert.deepEqual(mine.asked, ["GET /api/account"]);
    await setRights(investor, "fund", rights);
    assert.equal((await page.read(all)).kind, "list");

    // The right goes after the messages were read and before the read state is saved.
    const between = { fetcher: async (path, options) => {
      if (options.method === "PATCH") await setRights(investor, "fund", []);
      return mine.fetcher(path, options);
    } };
    await write(mill, supplier, `/api/messages/${paper}?business=paper-mill`, { text: "Last words" });
    assert.deepEqual(await open(between).read({ action: "detail", id: paper }), { kind: "denied" });
    await setRights(investor, "fund", rights);
  });

  await t.test("no investor business, or more than one, is refused without a guess", async () => {
    const clayMember = active => sql("UPDATE souqak.memberships SET active=$2 WHERE user_id=$1 AND merchant_id='clay-mill'",
      [supplier.accountId, active]);
    // One business only, so that nothing but its kind of rights can refuse it.
    await clayMember(false);
    mill.asked.length = 0;
    assert.deepEqual(await open(mill).read(all), { kind: "denied" }, "a supplier with message rights");
    assert.deepEqual(mill.asked, ["GET /api/account"]);
    await clayMember(true);
    await join(investor, "rival");
    assert.deepEqual(await open(mine).read(all), { kind: "denied" }, "two investor businesses");
    await sql("DELETE FROM souqak.memberships WHERE user_id=$1 AND merchant_id='rival'", [investor.accountId]);
  });

  await t.test("an open page shows nothing once somebody else signs in, or signs out", async () => {
    const tab = await browser(investor);
    const page = open(tab);
    assert.equal((await page.read(all)).kind, "list");
    const { cookie } = tab.jar;
    // A colleague of the same business: only the account differs.
    tab.jar.cookie = theirs.jar.cookie;
    assert.deepEqual(await page.read({ action: "detail", id: paper }), { kind: "denied" });
    tab.jar.cookie = cookie;
    assert.equal((await page.read(all)).kind, "list");
    tab.jar.cookie = "";
    assert.deepEqual(await page.read(all), { kind: "denied" });
  });

  await t.test("only the newest question is shown, and nothing after the page is gone", async () => {
    const page = open(mine);
    const [old, latest] = await Promise.all([page.read({ action: "list", find: "clay" }), page.read({ action: "list", find: "paper" })]);
    assert.equal(old, undefined);
    assert.deepEqual(names(latest), ["Paper Mill"]);
    assert.deepEqual(page.views.map(view => view.kind), ["checking", "checking", "list"]);
    const late = page.read(all);
    page.dispose();
    assert.equal(await late, undefined);
    assert.equal(page.views.at(-1).kind, "checking");
  });

  await t.test("a cursor from outside the current list starts at the first page", async () => {
    const page = open(mine);
    const first = await page.read(all);
    assert.deepEqual(await page.read({ ...all, before: "1" }), first);
  });

  await t.test("an answer of another form is not shown", async () => {
    const answering = change => ({ fetcher: async (path, options) => {
      const response = await mine.fetcher(path, options);
      if (path === "/api/account") return response;
      const body = await response.json();
      change(body.result);
      return Response.json(body);
    } });
    const wrong = (change, command) => open(answering(change)).read(command);
    assert.deepEqual(await wrong(result => { result.conversations[0].unread = "1"; }, all), { kind: "failed" });
    assert.deepEqual(await wrong(result => { result.conversations.push(result.conversations[0]); }, all), { kind: "failed" });
    assert.deepEqual(await wrong(result => { result.conversation.id = clay; }, { action: "detail", id: paper }), { kind: "failed" });
  });

  await t.test("the gap that needs a decision: an investor business and a store have no subject yet", async () => {
    for (const subject of [{ kind: "store", id: "test-one" }, { kind: "product", id: "test-one-product-1" }]) {
      const response = await mine.fetcher("/api/messages?business=fund", { method: "POST",
        headers: { "content-type": "application/json", "x-souqak-account": investor.accountId },
        body: JSON.stringify({ key: randomUUID(), text: "Hello store", subject }) });
      assert.deepEqual([response.status, await response.json()], [404, { error: "missing" }]);
    }
  });
});
