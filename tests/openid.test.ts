// Signing in with a company, against the test company of tools/test-sign-in-company.mjs. The database is a small
// stand-in here; tests/openid-accounts.mjs runs the same way on PostgreSQL.
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, mock, test } from "node:test";
import { guarded } from "../lib/server/account.ts";
import { createMemoryAccountStore } from "../lib/server/account-store.ts";
import { createStoredAuth, hashPassword } from "../lib/server/auth.ts";
import type { OpenId } from "../lib/server/integrations.ts";
import { createOpenIdClient, createOpenIdDoor, openIdLimits, type OpenIdStore } from "../lib/server/openid.ts";
import type { Accounts } from "../lib/server/request.ts";
import { deviceCookie, sessionCookie } from "../lib/server/session-cookie.ts";

const origin = "http://127.0.0.1:3000";
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const { startSignInCompany, answers, testClients } = await import(new URL("../tools/test-sign-in-company.mjs", import.meta.url).href);

let time = Date.now();
const clock = () => time;
const company = await startSignInCompany({ app: origin, clock });
after(() => company.close());
const signInWith = (name: OpenId["name"]): OpenId => ({ name, issuer: `${company.url}/${name}`, clientId: testClients[name].id,
  clientSecret: testClients[name].secret, scopes: ["openid", "email", name === "apple" ? "name" : "profile"] });
const companies = [signInWith("google"), signInWith("apple")];

const logged = mock.method(console, "error", () => {});
const lastLog = () => logged.mock.calls.at(-1)?.arguments.join(" ");

/** The rules of the migration in a few lines, over the in-memory accounts. */
function shop({ registration = true, mailbox = true } = {}) {
  const accounts = createMemoryAccountStore();
  const asks = new Map<string, { company: string; next: string; expiresAt: number }>();
  const links = new Map<string, string>();
  const tickets = new Map<string, { company: OpenId["name"]; subject: string; emailKey: string; next: string; ends: number }>();
  const emails = new Map<string, string>();
  const kept: string[] = [];
  const store: OpenIdStore = {
    throttle: accounts.throttle,
    async ask(state, company, next, expiresAt) { asks.set(state, { company, next, expiresAt }); },
    async take(state, company, now) {
      const found = asks.get(state);
      if (!found || found.company !== company || found.expiresAt <= now) return undefined;
      asks.delete(state);
      return found.next;
    },
    async signIn(r) {
      let id = links.get(r.company + r.subject);
      if (!id) {
        if (!r.emailKey) return { outcome: "email" };
        if (await accounts.byEmail(r.emailKey, r.time)) {
          tickets.set(r.ticket, { ...r, emailKey: r.emailKey, ends: r.ticketEnds });
          return { outcome: "join" };
        }
        if (!r.open) return { outcome: "closed" };
        await accounts.claim(r.emailKey, r.id, { salt: r.salt, hash: r.hash, n: 32768, r: 8, p: 1 },
          { digest: r.session, expiresAt: r.sessionEnds }, r.time);
        await accounts.confirm(r.session, r.time);
        links.set(r.company + r.subject, id = r.id);
        emails.set(id, r.emailKey);
      }
      assert.equal(await accounts.createSession(r.session, id, 0, r.sessionEnds), true);
      return { outcome: "done", accountId: id };
    },
    async waiting(ticket, now) {
      const found = tickets.get(ticket);
      return found && found.ends > now ? found : undefined;
    },
    async join(ticket, session, _ends, now) {
      const found = tickets.get(ticket), owner = await accounts.owner(session, now);
      if (!found || found.ends <= now || !owner || emails.get(owner.id) !== found.emailKey) return "missing";
      links.set(found.company + found.subject, owner.id);
      tickets.delete(ticket);
      return "done";
    },
    // Only on PostgreSQL, where the password is confirmed in the same transaction.
    async links() { return null; },
    async unlink() { throw new Error("See tests/openid-accounts.mjs"); },
  };
  const auth = createStoredAuth(clock, () => {}, accounts);
  const parts = {
    origin, cookie: sessionCookie(origin), device: deviceCookie(origin), authFor: () => auth,
    address: (headers: Headers) => headers.get("x-caller") ?? undefined, mail: mailbox ? { ready: async () => true } : null,
    async keepEmail(_id: string, email: string) { kept.push(email); },
  } as unknown as Accounts;
  const door = createOpenIdDoor(companies, { store, clock, registration: () => registration });
  return {
    parts, door, auth, links, kept, asks,
    /** A person who registered with a password. */
    async registered(email: string, password: string) {
      const id = randomUUID(), code = digest(id);
      await accounts.claim(digest(email), id, await hashPassword(password), { digest: code, expiresAt: time + 1000 }, time);
      assert.equal(await accounts.confirm(code, time), true);
      emails.set(id, digest(email));
      return id;
    },
  };
}
type Shop = ReturnType<typeof shop>;

/** Keeps cookies as a browser does. A POST from another site brings none of them. */
function browser({ door, parts, auth }: Shop) {
  const cookies = new Map<string, string>();
  async function send(method: "GET" | "POST", address: string, { body, from = "127.0.0.1", foreign = false }:
    { body?: string | URLSearchParams; from?: string; foreign?: boolean } = {}) {
    const { pathname } = new URL(address, origin);
    const [, name = "", step] = /^\/api\/account\/openid\/([a-z]+)(\/callback)?$/.exec(pathname) ?? [];
    const request = new Request(new URL(address, origin), { method, body, headers: { host: "127.0.0.1:3000", "x-caller": from,
      ...(method === "POST" && { origin: foreign ? company.url : origin }), ...(typeof body === "string" && { "content-type": "application/json" }),
      ...(!foreign && cookies.size && { cookie: [...cookies].map(pair => pair.join("=")).join("; ") }) } });
    const response = foreign ? await door.forward(parts, request, name)
      : await guarded(parts, method, (own, sent) => name === "join" ? (method === "GET" ? door.waiting(own, sent) : door.join(own, sent))
        : step ? door.callback(own, sent, name) : door.start(own, sent, name))(request);
    for (const line of response.headers.getSetCookie()) {
      assert.match(line, /; Path=\/; .*HttpOnly; Secure; SameSite=Lax$/);
      const [, key, value] = /^([^=]+)=([^;]*)/.exec(line)!;
      if (value) cookies.set(key!, value); else cookies.delete(key!);
    }
    return response;
  }
  return {
    cookies, send,
    who: async () => (await auth.resolve(cookies.get("souqak-session-3000") ?? ""))?.accountId,
    /** Our button. Answers the address of the company's page. */
    async start(name = "google", next = "/basket?x=1") {
      const response = await send("POST", `/api/account/openid/${name}?` + new URLSearchParams({ next }));
      assert.equal(response.status, 303);
      return response.headers.get("location")!;
    },
    /** The person's press on the company's page, up to where it sends the browser. */
    async press(page: string, person: Partial<{ answer: string; subject: string; email: string; verified: string }> = {}) {
      const shown = await fetch(page);
      assert.equal(shown.status, 200, await shown.text());
      const form = new URLSearchParams({ ...Object.fromEntries(new URL(page).searchParams),
        subject: "person-1", email: "person-1@example.invalid", verified: "1", answer: "right", ...person });
      const pressed = await fetch(page.replace(/\/authorize.*/, "/decide"), { method: "POST", body: form, redirect: "manual" });
      if (pressed.status === 303) return pressed.headers.get("location")!;
      const text = await pressed.text();
      const sent = new URLSearchParams([...text.matchAll(/name="(\w+)" value="([^"]*)"/g)].map(([, key, value]) => [key!, value!]));
      const forwarded = await send("POST", /action="([^"]+)"/.exec(text)![1]!, { body: sent, foreign: true });
      assert.equal(forwarded.status, 303);
      assert.deepEqual(forwarded.headers.getSetCookie(), []);
      return forwarded.headers.get("location")!;
    },
    async whole(name = "google", person: Parameters<typeof this.press>[1] = {}, next?: string) {
      const response = await send("GET", await this.press(await this.start(name, next), person));
      assert.equal(response.status, 303);
      return response.headers.get("location")!;
    },
  };
}
const said = (location: string) => new URL(location, origin).searchParams.get("answer");

for (const { name } of companies) test(`a new person signs in with ${name}, and the next time it is the same account`, async () => {
  const open = shop(), first = browser(open);
  assert.equal(await first.whole(name), "/basket?x=1");
  const id = await first.who();
  assert.ok(id);
  assert.deepEqual(open.kept, ["person-1@example.invalid"]);
  assert.equal([...first.cookies.keys()].some(key => key.includes("openid")), false, "the secret is gone");
  const other = browser(open);
  // The subject counts, not the address, even when the company does not vouch for that.
  assert.equal(await other.whole(name, { email: "moved@example.invalid", verified: "" }), "/basket?x=1");
  assert.equal(await other.who(), id);
});

test("what the company sees: PKCE, state and nonce, and no secret of ours", async () => {
  const own = browser(shop());
  const page = new URL(await own.start("apple"));
  assert.deepEqual([...page.searchParams.keys()].sort(), ["client_id", "code_challenge", "code_challenge_method", "nonce",
    "redirect_uri", "response_mode", "response_type", "scope", "state"]);
  assert.equal(page.searchParams.get("redirect_uri"), origin + "/api/account/openid/apple/callback");
  const secret = own.cookies.get("souqak-openid-3000")!;
  assert.equal(page.href.includes(secret) || page.href.includes(testClients.apple.secret), false);
  const second = new URL(await browser(shop()).start("apple"));
  for (const once of ["state", "nonce", "code_challenge"])
    assert.notEqual(page.searchParams.get(once), second.searchParams.get(once));
});

// Each answer of the test company that must open nothing, with the reason in our log.
const refusals: Record<string, [said: string, log?: string]> = {
  "wrong-nonce": ["failed", "nonce"], "wrong-audience": ["failed", "audience"], "wrong-issuer": ["failed", "issuer"],
  "wrong-key": ["failed", "signature"], "no-signature": ["failed", "algorithm"], expired: ["failed", "time"],
  "wrong-code": ["failed", "status_400"], "wrong-state": ["again"], cancelled: ["cancelled"],
};
test("every wrong answer of the test company has a case here", () =>
  assert.deepEqual(["right", ...Object.keys(refusals)].sort(), Object.keys(answers).sort()));

for (const { name } of companies) for (const [wrong, [word, log]] of Object.entries(refusals)) test(`${name}, ${wrong}: nobody is signed in`, async () => {
  const open = shop(), own = browser(open);
  logged.mock.resetCalls();
  assert.equal(said(await own.whole(name, { answer: wrong })), word);
  assert.equal(await own.who(), undefined);
  assert.equal(open.links.size, 0);
  assert.equal(lastLog(), log && `Sign-in with ${name} failed: ${log}`);
});

test("a state counts once, in its own browser, for its own company and for ten minutes", async () => {
  const open = shop(), own = browser(open);
  const secretOf = () => own.cookies.get("souqak-openid-3000")!;
  const address = await own.press(await own.start());
  const secret = secretOf();
  // Sent to another person: their browser has no secret, or its own one.
  const victim = browser(open);
  assert.equal(said((await victim.send("GET", address)).headers.get("location")!), "again");
  await victim.start();
  assert.equal(said((await victim.send("GET", address)).headers.get("location")!), "again");
  assert.equal(await victim.who(), undefined);
  assert.equal((await own.send("GET", address)).headers.get("location"), "/basket?x=1", "the owner's state was not used up");
  own.cookies.clear();
  own.cookies.set("souqak-openid-3000", secret);
  assert.equal(said((await own.send("GET", address)).headers.get("location")!), "again", "used");
  assert.equal(await own.who(), undefined);

  const forGoogle = await own.press(await own.start());
  assert.equal(said((await own.send("GET", forGoogle.replace("/google/", "/apple/"))).headers.get("location")!), "again");

  const late = await own.press(await own.start());
  time += openIdLimits.askMs;
  assert.equal(said((await own.send("GET", late)).headers.get("location")!), "again", "too late");
});

test("an address that has an account opens it only with its password", async () => {
  const open = shop(), thief = browser(open), owner = browser(open);
  const email = "owner@example.invalid", password = randomBytes(12).toString("hex");
  const id = await open.registered(email, password);

  // A foreign email: the company says that the thief has the owner's address.
  assert.equal(said(await thief.whole("google", { subject: "thief", email })), "join");
  assert.equal(await thief.who(), undefined);
  assert.equal(open.links.size, 0);
  const shown = await thief.send("GET", "/api/account/openid/join");
  assert.deepEqual(await shown.json(), { result: { company: "google", email, next: "/basket?x=1", recovery: true } });
  const wrong = await thief.send("POST", "/api/account/openid/join", { body: JSON.stringify({ password: "x".repeat(12) }) });
  assert.deepEqual([wrong.status, await wrong.json()], [401, { error: "refused" }]);
  assert.equal(await thief.who(), undefined);
  assert.equal(open.links.size, 0);
  // Somebody changes the address in the cookie to one whose password they know.
  await open.registered("thief@example.invalid", "y".repeat(12));
  const ticket = thief.cookies.get("souqak-openid-3000")!.split(".")[0];
  thief.cookies.set("souqak-openid-3000", ticket + "." + Buffer.from("thief@example.invalid").toString("base64url"));
  assert.equal((await thief.send("GET", "/api/account/openid/join")).status, 409);
  assert.equal((await thief.send("POST", "/api/account/openid/join", { body: JSON.stringify({ password: "y".repeat(12) }) })).status, 409);
  assert.equal(open.links.size, 0);

  assert.equal(said(await owner.whole("google", { subject: "owner", email })), "join");
  const joined = await owner.send("POST", "/api/account/openid/join", { body: JSON.stringify({ password }) });
  assert.deepEqual([joined.status, await joined.json()], [200, { result: { next: "done" } }]);
  assert.equal(await owner.who(), id);
  const later = browser(open);
  assert.equal(await later.whole("google", { subject: "owner", email }), "/basket?x=1");
  assert.equal(await later.who(), id);
  // The same subject at the other company is somebody else.
  assert.equal(said(await browser(open).whole("apple", { subject: "owner", email })), "join");
});

test("forgot password is offered only where it works", async () => {
  for (const [registration, mailbox] of [[true, true], [true, false], [false, true]] as const) {
    const open = shop({ registration, mailbox }), own = browser(open), email = "forgot@example.invalid";
    await open.registered(email, "w".repeat(12));
    await own.whole("google", { subject: "forgot", email });
    const { result } = await (await own.send("GET", "/api/account/openid/join")).json();
    assert.equal(result.recovery, registration && mailbox);
  }
});

test("the password must come within ten minutes", async () => {
  const open = shop(), own = browser(open);
  await open.registered("slow@example.invalid", "z".repeat(12));
  await own.whole("google", { subject: "slow", email: "slow@example.invalid" });
  time += openIdLimits.joinMs;
  const late = await own.send("POST", "/api/account/openid/join", { body: JSON.stringify({ password: "z".repeat(12) }) });
  assert.deepEqual([late.status, await late.json()], [409, { error: "expired" }]);
  assert.equal((await own.send("GET", "/api/account/openid/join")).status, 409);
});

test("no new account without a checked address or while registration is closed", async () => {
  for (const { name } of companies) {
    assert.equal(said(await browser(shop()).whole(name, { verified: "" })), "email", "not checked by the company");
    assert.equal(said(await browser(shop()).whole(name, { email: "" })), "email", "none given");
  }
  assert.equal(said(await browser(shop({ registration: false })).whole()), "closed");
});

test("signing in ends the session that the browser had", async () => {
  const open = shop(), own = browser(open);
  await own.whole();
  const before = own.cookies.get("souqak-session-3000")!;
  await own.whole("google", { subject: "person-2", email: "person-2@example.invalid" });
  assert.equal(await open.auth.resolve(before), null);
  assert.ok(await own.who());
});

test("afterwards only a page of this app opens", async () => {
  for (const next of ["https://evil.example/", "//evil.example", "/\\evil.example", "/api/account", "/" + "x".repeat(1000)])
    assert.equal(await browser(shop()).whole("google", {}, next), "/", next.slice(0, 30));
});

test("one network address may not try without end", async () => {
  const own = browser(shop());
  for (let i = 0; i < 30; i++) await own.start();
  assert.equal(said(await own.start()), "wait");
  time += 60_000;
  assert.equal(said(await own.start()), null);
});

test("an unknown company, a foreign button and a wrong body are refused", async () => {
  const { door, parts } = shop();
  const start = (name: string, headers: Record<string, string>) => guarded(parts, "POST", (own, sent) => door.start(own, sent, name))(
    new Request(origin + "/api/account/openid/" + name, { method: "POST", headers: { host: "127.0.0.1:3000", ...headers } }));
  assert.equal((await start("facebook", { origin })).status, 404);
  assert.equal((await start("google", { origin: "https://evil.example" })).status, 403);
  assert.equal((await start("google", {})).status, 403);
  const forward = (headers: Record<string, string>, body: string) => door.forward(parts,
    new Request(origin + "/api/account/openid/apple/callback", { method: "POST", headers: { host: "127.0.0.1:3000", ...headers }, body }), "apple");
  const form = { "content-type": "application/x-www-form-urlencoded" };
  assert.equal((await forward({ "content-type": "application/json" }, "{}")).status, 415);
  assert.equal((await forward({ ...form, host: "evil.example" }, "state=a")).status, 403);
  assert.equal((await forward(form, "state=" + "a".repeat(20_000))).status, 413);
  assert.equal((await forward(form, "state=a&code=b%26c&user=%7B%7D&id_token=x")).headers.get("location"),
    "/api/account/openid/apple/callback?state=a&code=b%26c");
});

test("without a company nothing is offered", async () => {
  const { parts } = shop();
  const door = createOpenIdDoor([], { clock });
  assert.equal((await door.start(parts, new Request(origin), "google")).status, 404);
  assert.equal((await door.callback(parts, new Request(origin), "google")).status, 404);
});

const back = origin + "/api/account/openid/google/callback";
async function tradeWith(client: ReturnType<typeof createOpenIdClient>, change: Partial<OpenId> = {}) {
  const google = { ...companies[0]!, ...change }, secret = randomBytes(32).toString("hex");
  const page = await client.address(companies[0]!, back, secret);
  const location = await browser(shop()).press(page);
  return client.trade(google, back, secret, new URL(location).searchParams.get("code")!);
}

test("new keys of the company are found, but unknown ones do not make us ask again and again", async () => {
  let asked = 0;
  const client = createOpenIdClient({ clock, fetch: (address, init) => { if (address.endsWith("/keys")) asked++; return fetch(address, init); } });
  await tradeWith(client);
  await tradeWith(client);
  assert.equal(asked, 1, "kept");
  company.changeKeys();
  await assert.rejects(tradeWith(client), { code: "key" });
  assert.equal(asked, 1, "too soon");
  time += openIdLimits.keysAgainMs;
  assert.equal((await tradeWith(client)).subject, "person-1");
  assert.equal(asked, 2);
});

test("a wrong client secret, another issuer and an unsafe address stop it", async () => {
  await assert.rejects(tradeWith(createOpenIdClient({ clock }), { clientSecret: "wrong" }), { code: "status_401" });
  const telling = (change: Record<string, string>, issuer = "https://company.example") => createOpenIdClient({ clock, fetch: async () =>
    Response.json({ issuer, authorization_endpoint: issuer + "/a", token_endpoint: issuer + "/t", jwks_uri: issuer + "/k", ...change }) });
  const real = { ...companies[0]!, issuer: "https://company.example" };
  assert.match(await telling({}).address(real, back, "s"), /^https:\/\/company\.example\/a\?/);
  await assert.rejects(telling({ issuer: "https://other.example" }).address(real, back, "s"), { code: "other_issuer" });
  for (const unsafe of ["http://company.example/a", "http://127.0.0.1/a", "javascript:alert(1)", "/a", ""])
    await assert.rejects(telling({ authorization_endpoint: unsafe }).address(real, back, "s"), { code: "endpoint" }, unsafe);
  // Only the test company may name addresses without encryption, and only on this computer or beside the app.
  const named = (address: string) =>
    telling({ authorization_endpoint: address }, companies[0]!.issuer).address(companies[0]!, back, "s");
  assert.match(await named("http://sign-in:4100/a"), /^http:\/\/sign-in:4100\/a\?/);
  for (const far of ["http://[2001:db8::1]/a", "http://company.example/a"]) await assert.rejects(named(far), { code: "endpoint" }, far);
  // The test company, where anybody can be anybody, never works for an app that others can reach.
  await assert.rejects(createOpenIdClient({ clock }).address(companies[0]!, "https://shop.example/callback", "s"), { code: "test_company" });
});

test("a company that does not answer costs the person only a message", async () => {
  const { parts } = shop();
  const door = createOpenIdDoor(companies, { clock, store: { throttle: () => undefined } as unknown as OpenIdStore,
    fetch: async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }); } });
  const answer = await door.start(parts, new Request(origin + "/?next=/basket"), "google");
  assert.equal(answer.headers.get("location"), "/sign-in?company=google&answer=failed&next=%2Fbasket");
  assert.equal(lastLog(), "Sign-in with google failed: ECONNREFUSED");
});

test("a company that never ends its answer is given up after 8 seconds", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  // It begins to answer, and the call does not hear its signal: Node's fetch can lose it (within() in integrations.ts).
  let heard: AbortSignal | null | undefined;
  const client = createOpenIdClient({ clock, fetch: async (_, { signal }) => {
    heard = signal;
    return new Response(new ReadableStream());
  } });
  let ended = "still waiting";
  client.address(companies[0]!, back, "s").then(() => { ended = "answered"; }, (error: Error) => { ended = error.name; });
  const after = async (ms: number) => {
    t.mock.timers.tick(ms);
    await new Promise(resolve => { setImmediate(resolve); });
    return ended;
  };
  assert.equal(await after(0), "still waiting");
  assert.equal(await after(openIdLimits.callMs - 1), "still waiting");
  assert.equal(await after(1), "TimeoutError");
  assert.equal(heard?.aborted, true, "the connection can close");
});
