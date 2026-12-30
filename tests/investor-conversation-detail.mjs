import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { GET as account } from "../app/api/account/route.ts";
import { POST as signIn } from "../app/api/account/sign-in/route.ts";
import { GET as detail, PATCH as mark, POST as send } from "../app/api/messages/[conversation]/route.ts";
import { POST as start } from "../app/api/messages/route.ts";
import { GET as notices } from "../app/api/notifications/unread/route.ts";
import { createInvestorConversationReader } from "../components/conversations/investor-reader.ts";
import { addInvestors } from "./fixtures/investor-people.mjs";
import { openTestPeople } from "./fixtures/test-people.mjs";

const origin = "http://127.0.0.1:3000";
const host = new URL(origin).host;

test("INV-016 stored detail requires message permission and the selected participant", async t => {
  const { people, as, addPerson, close } = await openTestPeople({ origin });
  const previous = process.env.SOUQAK_MESSAGES;
  t.after(async () => {
    if (previous === undefined) delete process.env.SOUQAK_MESSAGES;
    else process.env.SOUQAK_MESSAGES = previous;
    await close();
  });
  process.env.SOUQAK_MESSAGES = "1";
  await addInvestors(as, addPerson);

  const outsider = await addPerson("rival-reader");
  await as(null, `INSERT INTO souqak.memberships
    SELECT $1, 'rival', true, permissions FROM souqak.memberships WHERE user_id=$2 AND merchant_id='fund'`,
    [outsider.accountId, people.reader.accountId]);
  await as(null, `INSERT INTO directory.profiles (merchant_id, kind, profile, active)
    VALUES ('paper-mill','supplier',$1,true)`, [{
    id: "listed-paper-mill", name: { ar: "مصنع الورق", en: "Paper Mill" }, city: { ar: "الرياض", en: "Riyadh" },
    products: [], category: { ar: "مواد", en: "Goods" }, rating: 4, minimumHalalas: 100,
  }]);
  await as(null, "UPDATE directory.profiles SET listed=true, approved_revision=revision WHERE merchant_id='paper-mill'");

  async function session(person) {
    const signedIn = await signIn(new Request(`${origin}/api/account/sign-in`, {
      method: "POST", headers: { host, origin, "content-type": "application/json" },
      body: JSON.stringify({ email: person.email, password: person.password }),
    }));
    assert.equal(signedIn.status, 200);
    const cookie = signedIn.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
    return (path, options = {}) => {
      const headers = new Headers(options.headers);
      headers.set("host", host);
      headers.set("cookie", cookie);
      headers.set("x-souqak-account", person.accountId);
      if (options.method && options.method !== "GET") headers.set("origin", origin);
      return new Request(origin + path, { ...options, headers });
    };
  }

  const reader = await session(people.reader);
  const mill = await session(people.mill);
  const bell = await session(people.withoutMessages);
  const rival = await session(outsider);
  const post = body => ({
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ key: randomUUID(), ...body }),
  });
  const started = await start(reader("/api/messages?business=fund", post({
    subject: { kind: "directory", id: "listed-paper-mill" }, text: "Paper sample request",
  })));
  assert.equal(started.status, 201);
  const id = (await started.json()).result.conversation;
  const context = { params: Promise.resolve({ conversation: id }) };
  const path = `/api/messages/${id}`;
  const detailPath = `${path}?business=fund`;
  const command = { action: "detail", id };

  await t.test("selected participant can read stored messages", async () => {
    const response = await detail(reader(detailPath), context);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).result.messages.map(message => message.text), ["Paper sample request"]);
  });

  await t.test("a different investor business cannot read by conversation ID", async () => {
    const response = await detail(rival(`${path}?business=rival`), context);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "missing" });
  });

  await t.test("notification-only access refuses direct entry for the same business", async () => {
    assert.equal((await notices(bell("/api/notifications/unread"))).status, 200);
    const response = await detail(bell(detailPath), context);
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "denied" });

    const paths = [];
    const views = [];
    const page = createInvestorConversationReader(view => views.push(view), async (path, options) => {
      paths.push(path);
      assert.equal(path, "/api/account");
      return account(bell(path, options));
    });
    try {
      assert.deepEqual(await page.read(command), { kind: "denied" });
      assert.deepEqual(paths, ["/api/account"]);
      assert.deepEqual(views, [{ kind: "checking" }, { kind: "denied" }]);
    } finally {
      page.dispose();
    }
  });

  await t.test("a participant change before the receipt prevents publishing fetched messages", async () => {
    const reply = await send(mill(`${path}?business=paper-mill`, post({ text: "Paper sample is ready" })), context);
    assert.equal(reply.status, 201);
    const views = [];
    const page = createInvestorConversationReader(view => views.push(view), async (path, options) => {
      const request = reader(path, options);
      if (path === "/api/account") return account(request);
      if (options.method === "GET") {
        const response = await detail(request, context);
        assert.equal(response.status, 200);
        assert.equal((await response.clone().json()).result.conversation.unread, 1);
        return response;
      }
      assert.equal(options.method, "PATCH");
      await as(null, "UPDATE messaging.conversations SET asker_business='rival' WHERE id=$1", [id]);
      const response = await mark(request, context);
      assert.equal(response.status, 404);
      assert.deepEqual(await response.clone().json(), { error: "missing" });
      return response;
    });
    try {
      assert.deepEqual(await page.read(command), { kind: "unavailable" });
      assert.deepEqual(views, [{ kind: "checking" }, { kind: "unavailable" }]);
    } finally {
      page.dispose();
    }
  });
});
