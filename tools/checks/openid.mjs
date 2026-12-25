// Signing in with Google and Apple, against the test company: over plain HTTP, and then in Chrome.
//   npm run build && node tools/app-local.mjs 3150 tools/checks/openid.mjs
// SOUQAK_STEPS=<pattern> runs only the cases with such a name, such as ^http or ^chrome.
//
// It starts the test company on http://localhost:<port + 1000>, which is another SITE than 127.0.0.1, and hands the app
// its settings. With SOUQAK_OIDC_*_ISSUER in the environment it uses the company that runs there already.
// What the server really receives is read from the requests themselves, not from what a browser says about them.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { subscribe } from "node:diagnostics_channel";
import { request as call } from "node:http";
import { launch } from "../frames/gallery.mjs";
import { answers, startSignInCompany } from "../test-sign-in-company.mjs";
import { appCode } from "../../lib/server/two-step.ts";

const names = ["google", "apple"];
const fresh = () => randomBytes(12).toString("hex");
const digest = value => createHash("sha256").update(value).digest("hex");
const newcomer = () => ({ subject: fresh(), email: fresh() + "@example.invalid" });
const pathOf = company => `/api/account/openid/${company}`;

export default async function check({ origin, people, as }) {
  const { env } = process;
  let company;
  if (!env.SOUQAK_OIDC_GOOGLE_ISSUER) {
    // The secrets are made here and end with this process.
    const clients = Object.fromEntries(names.map(name => [name, { id: `souqak-${name}-test`, secret: fresh() }]));
    const port = Number(new URL(origin).port) + 1000;
    company = await startSignInCompany({ port, address: `http://localhost:${port}`, app: origin, clients });
    for (const name of names) {
      const prefix = `SOUQAK_OIDC_${name.toUpperCase()}_`;
      env[prefix + "ISSUER"] = `${company.url}/${name}`;
      env[prefix + "CLIENT_ID"] = clients[name].id;
      env[prefix + "CLIENT_SECRET"] = clients[name].secret;
    }
  }
  const companyOrigin = new URL(env.SOUQAK_OIDC_GOOGLE_ISSUER).origin;
  const otherSite = new URL(companyOrigin).hostname !== new URL(origin).hostname;
  env.SOUQAK_REGISTRATION = "1";
  env.SOUQAK_TWO_STEP_KEY ??= randomBytes(32).toString("hex");

  const failures = [], wanted = new RegExp(env.SOUQAK_STEPS ?? "");
  let ran = 0;
  async function step(name, work) {
    if (!wanted.test(name)) return;
    ran++;
    // Here no request names its network address, so all of them share the five sign-ins that a person has in a minute.
    // Every case begins with a new minute, alone or after others. The limit has its own tests.
    await as(null, "DELETE FROM auth_private.budgets");
    try { await work(); console.log("ok   " + name); } catch (error) {
      failures.push(name);
      console.log(`FAIL ${name}\n     ${error.message.split("\n").slice(0, 14).join("\n     ")}\n     ${error.stack.match(/openid\.mjs:\d+/g)?.join(" ")}`);
    }
  }

  // Every request that reaches the app, with the names of its cookies and never their values.
  const arrived = [];
  subscribe("http.server.request.start", ({ request: { method, url, headers } }) => {
    if (headers.host !== new URL(origin).host) return;
    arrived.push({ method, path: url.split("?")[0], said: new URL(url, origin).searchParams.get("answer"), cookies: (headers.cookie ?? "").split("; ").filter(Boolean).map(pair => pair.split("=")[0]).sort(),
      origin: headers.origin ?? "none", site: headers["sec-fetch-site"] ?? "none", referer: headers.referer ?? "none" });
  });
  // What the server writes to its log.
  const log = [], write = console.error;
  console.error = (...words) => { log.push(words.join(" ")); write(...words); };

  // ---------------------------------------------------------------- What the database holds
  const count = async table => Number((await as(null, `SELECT count(*) AS n FROM auth_private.${table}`))[0].n);
  const linkOf = async (name, subject) => (await as(null,
    "SELECT account_id FROM auth_private.openid_links WHERE company = $1 AND subject = $2", [name, digest(`${name}:${subject}`)]))[0]?.account_id;
  const linesOf = async id => (await as(null, "SELECT event, detail FROM auth_private.history WHERE account_id = $1 ORDER BY id", [id]))
    .map(({ event, detail }) => [event, detail].filter(Boolean).join(" "));

  // ---------------------------------------------------------------- A visitor over plain HTTP
  function send(address, { method = "GET", headers = {}, body } = {}) {
    return new Promise((done, failed) => {
      call(address, { method, headers: { ...headers, ...(body !== undefined && { "Content-Length": Buffer.byteLength(body) }) } }, response => {
        const parts = [];
        response.on("data", part => parts.push(part)).on("error", failed).on("end", () => {
          const text = Buffer.concat(parts).toString("utf8");
          let json;
          try { json = JSON.parse(text); } catch { /* A page. */ }
          done({ status: response.statusCode, headers: response.headers, cookies: response.headers["set-cookie"] ?? [], to: response.headers.location, text, json });
        });
      }).on("error", failed).end(body);
    });
  }
  const form = values => ({ headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(values).toString() });

  function visitor(jar = new Map()) {
    const own = {
      jar,
      get cookie() { return [...jar].map(pair => pair.join("=")).join("; "); },
      /** To the app, as a browser on one of its own pages. */
      async app(path, { method = "GET", headers, body } = {}) {
        const answered = await send(origin + path, { method, body,
          headers: { ...(jar.size && { Cookie: own.cookie }), ...(method === "POST" && { Origin: origin }), ...headers } });
        for (const line of answered.cookies) {
          const [, key, value] = /^([^=]+)=([^;]*)/.exec(line);
          if (value) jar.set(key, value); else jar.delete(key);
        }
        return answered;
      },
      async post(path, values) {
        const who = (await own.app("/api/account")).json?.result?.accountId;
        const { status, json } = await own.app("/api/account/" + path, { method: "POST", body: JSON.stringify(values),
          headers: { "Content-Type": "application/json", ...(who && { "x-souqak-account": who }) } });
        return [status, json];
      },
      who: async () => (await own.app("/api/account")).json?.result?.accountId,
      /** From our button to the address that the company sends the browser back to. */
      async ask(name, person, { next = "/basket", press = "right", verified = true } = {}) {
        const started = await own.app(`${pathOf(name)}?${new URLSearchParams({ next })}`, { method: "POST" });
        assert.equal(started.status, 303);
        assert.ok(started.to.startsWith(`${companyOrigin}/${name}/authorize?`), started.to);
        const page = await send(started.to);
        assert.equal(page.status, 200, page.text);
        const hidden = [...page.text.matchAll(/type="hidden" name="([^"]+)" value="([^"]*)"/g)]
          .map(([, key, value]) => [key, value.replace(/&#(\d+);/g, (_, code) => String.fromCharCode(code))]);
        const decided = await send(`${companyOrigin}/${name}/decide`, { method: "POST",
          ...form([...hidden, ...Object.entries(person), ...(verified ? [["verified", "1"]] : []), ["answer", press]]) });
        if (name === "google") {
          assert.equal(decided.status, 303);
          return decided.to.slice(origin.length);
        }
        // Apple's page sends a form. A browser sends no Lax cookie with it, so nothing of ours comes along here.
        const sent = [...decided.text.matchAll(/type="hidden" name="([^"]+)" value="([^"]*)"/g)].map(([, key, value]) => [key, value]);
        const { headers, body } = form(sent);
        const turned = await send(/action="([^"]+)"/.exec(decided.text)[1], { method: "POST", body, headers: { ...headers, Origin: companyOrigin } });
        assert.deepEqual([turned.status, turned.cookies], [303, []]);
        assert.ok(turned.to.startsWith(pathOf(name) + "/callback?"), turned.to);
        return turned.to;
      },
      /** Where the person ends: a page, or what the sign-in page is told. */
      async comeBack(path) {
        const back = await own.app(path);
        assert.equal(back.status, 303, back.text);
        assert.ok(back.to.startsWith("/") && !back.to.startsWith("//"), back.to);
        return new URL(back.to, origin).searchParams.get("answer") ?? back.to;
      },
      enter: async (name, person, how) => own.comeBack(await own.ask(name, person, how)),
    };
    return own;
  }
  /** Turns two-step on for one of the test people. Answers what the authenticator app shows, once for each 30 seconds. */
  async function withTwoStep({ email, password }) {
    const own = visitor();
    assert.deepEqual(await own.post("sign-in", { email, password }), [200, { result: { next: "done" } }]);
    const [status, { result: { secret } }] = await own.post("security/two-step", { password });
    assert.equal(status, 200);
    const bits = [...secret].map(letter => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(letter).toString(2).padStart(5, "0")).join("");
    const bytes = Buffer.from(bits.match(/.{8}/g).map(byte => parseInt(byte, 2)));
    const [confirmed, { result: { recoveryCodes } }] = await own.post("security/two-step/confirm", { code: appCode(bytes, Math.floor(Date.now() / 30_000)) });
    assert.equal(confirmed, 200);
    return recoveryCodes;
  }

  // ---------------------------------------------------------------- Plain HTTP
  for (const name of names) {
    await step(`http ${name}: a new person gets an account, is signed in, and finds it again`, async () => {
      const person = newcomer(), own = visitor(), before = await count("accounts");
      const started = await own.app(`${pathOf(name)}?next=/basket`, { method: "POST" });
      assert.match(started.cookies.join(), /^souqak-openid-\d+=[a-f0-9]{64}; Path=\/; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/);
      assert.deepEqual([started.headers["cache-control"], started.headers["referrer-policy"]], ["no-store", "no-referrer"]);
      assert.equal(await own.enter(name, person), "/basket");
      const id = await own.who();
      assert.ok(id);
      assert.equal(await count("accounts"), before + 1);
      assert.equal(await linkOf(name, person.subject), id);
      assert.deepEqual(await linesOf(id), [`company_linked ${name}`, "signed_in"]);
      assert.equal((await as(null, "SELECT email FROM souqak.shopper_profiles WHERE account_id = $1", [id]))[0].email, person.email);
      assert.ok(!own.jar.has("souqak-openid-" + new URL(origin).port), "the secret is gone");
      // Another browser, and by now another address at the company.
      const later = visitor();
      assert.equal(await later.enter(name, { ...person, email: newcomer().email }), "/basket");
      assert.deepEqual([await later.who(), await count("accounts")], [id, before + 1]);
    });
    await step(`http ${name}: an address with an account asks for its password`, async () => {
      const { email, password, accountId } = people[name === "google" ? "shopper" : "twoStores"], own = visitor(), subject = fresh();
      const before = await count("accounts");
      assert.equal(await own.enter(name, { subject, email }, { next: "/account" }), "join");
      assert.equal(await own.who(), undefined);
      assert.equal(await linkOf(name, subject), undefined);
      assert.deepEqual((await own.app("/api/account/openid/join")).json, { result: { company: name, email, next: "/account", recovery: false } });
      assert.deepEqual(await own.post("openid/join", { password: fresh() }), [401, { error: "refused" }]);
      assert.equal(await linkOf(name, subject), undefined);
      assert.deepEqual(await own.post("openid/join", { password }), [200, { result: { next: "done" } }]);
      assert.deepEqual([await own.who(), await linkOf(name, subject), await count("accounts")], [accountId, accountId, before]);
      assert.deepEqual(await own.post("openid/join", { password }), [409, { error: "expired" }]);
      const later = visitor();
      assert.equal(await later.enter(name, { subject, email }), "/basket");
      assert.equal(await later.who(), accountId);
    });
    await step(`http ${name}: a state counts once, and only in the browser that asked`, async () => {
      const own = visitor(), path = await own.ask(name, newcomer());
      const stranger = visitor();
      assert.equal(await stranger.comeBack(path), "again");
      assert.equal(await stranger.who(), undefined);
      const twin = visitor(new Map(own.jar));
      assert.equal(await own.comeBack(path), "/basket");
      assert.equal(await twin.comeBack(path), "again");
      assert.equal(await twin.who(), undefined);
    });
    await step(`http ${name}: every wrong answer of the company opens nothing`, async () => {
      const words = { "wrong-nonce": "nonce", "wrong-audience": "audience", "wrong-issuer": "issuer", "wrong-key": "signature",
        "no-signature": "algorithm", expired: "time", "wrong-code": "status_400" };
      const said = { "wrong-state": "again", cancelled: "cancelled" }, before = [await count("accounts"), await count("openid_links")];
      for (const press of Object.keys(answers).filter(one => one !== "right")) {
        const own = visitor(), from = log.length;
        assert.equal(await own.enter(name, newcomer(), { press }), said[press] ?? "failed", press);
        assert.equal(await own.who(), undefined, press);
        assert.deepEqual(log.slice(from), words[press] ? [`Sign-in with ${name} failed: ${words[press]}`] : [], press);
      }
      assert.deepEqual([await count("accounts"), await count("openid_links")], before);
    });
  }
  await step("http: with two-step on, the company's way in is joined and opened only after the code", async () => {
    const { email, password, accountId } = people.closedStore, codes = await withTwoStep(people.closedStore), subject = fresh();
    const own = visitor();
    assert.equal(await own.enter("apple", { subject, email }), "join");
    assert.deepEqual(await own.post("openid/join", { password }), [200, { result: { next: "code" } }]);
    assert.deepEqual([await own.who(), await linkOf("apple", subject)], [undefined, undefined]);
    assert.equal((await own.post("security/code", { code: "ZZZZZZZZZZ" }))[0], 403);
    assert.equal(await linkOf("apple", subject), undefined);
    assert.equal((await own.post("security/code", { code: codes[0] }))[0], 200);
    assert.deepEqual([await own.who(), await linkOf("apple", subject)], [accountId, accountId]);
    const later = visitor();
    assert.equal(await later.enter("apple", { subject, email }), "code");
    assert.equal(await later.who(), undefined);
    assert.equal((await later.post("security/code", { code: codes[0] }))[0], 403, "a recovery code works once");
    assert.equal((await later.post("security/code", { code: codes[1] }))[0], 200);
    assert.equal(await later.who(), accountId);
  });
  await step("http: the person sees the companies and removes one with the password", async () => {
    const { email, password, accountId } = people.shopper, person = { subject: fresh(), email }, own = visitor(), other = visitor();
    const companies = async () => { const { status, json } = await own.app("/api/account/openid/links"); return [status, json.result?.links.map(link => link.company) ?? json.error]; };
    const remove = typed => own.post("openid/links", { company: "google", password: typed });
    assert.deepEqual([await companies(), await remove(password)], [[401, "signed_out"], [401, { error: "signed_out" }]]);
    assert.equal(await own.enter("google", person), "join");
    assert.deepEqual(await own.post("openid/join", { password }), [200, { result: { next: "done" } }]);
    assert.equal(await other.enter("google", person), "/basket");
    assert.ok((await companies())[1].includes("google"));
    assert.deepEqual(await remove(fresh()), [403, { error: "wrong", field: "password" }]);
    assert.deepEqual([await linkOf("google", person.subject), await other.who()], [accountId, accountId]);
    assert.deepEqual(await remove(password), [200, { result: { next: "done" } }]);
    assert.ok(!(await companies())[1].includes("google"));
    assert.deepEqual([await linkOf("google", person.subject), await own.who(), await other.who()], [undefined, accountId, undefined]);
    assert.equal(await other.enter("google", person), "join");
  });
  await step("http: somebody else who is signed in here is signed out for good", async () => {
    const { email, password, accountId } = people.vendor, own = visitor(), person = newcomer();
    assert.deepEqual(await own.post("sign-in", { email, password }), [200, { result: { next: "done" } }]);
    const earlier = visitor(new Map(own.jar));
    assert.equal(await earlier.who(), accountId);
    assert.equal(await own.enter("apple", person), "/basket");
    assert.equal(await own.who(), await linkOf("apple", person.subject));
    assert.equal(await earlier.who(), undefined, "the server has ended the earlier session");
  });
  await step("http: a page of another site never becomes the page afterwards", async () => {
    for (const next of ["https://evil.example/", "//evil.example", "/\\evil.example", "\\\\evil.example", "javascript:alert(1)", "/\n/evil.example",
      "/\t\\evil.example", "/x/..//evil.example", "/api/account/sign-out", "/sign-in", origin + ".evil.example/", "/" + "a".repeat(1000), ""])
      assert.equal(await visitor().enter("google", newcomer(), { next }), "/", next);
    assert.equal(await visitor().enter("google", newcomer(), { next: "/basket?a=1&b=2" }), "/basket?a=1&b=2");
  });
  await step("http: only our own page starts, and only the company's form is turned", async () => {
    const start = pathOf("google"), back = pathOf("apple") + "/callback", state = { state: "x", code: "y" };
    const from = async (path, more) => (await send(origin + path, { method: "POST", ...more, headers: { ...more.headers } })).status;
    assert.equal(await from(start, {}), 403, "without an Origin");
    assert.equal(await from(start, { headers: { Origin: companyOrigin } }), 403, "from another site");
    assert.equal(await from(start, { headers: { Origin: "null" } }), 403);
    assert.equal((await send(origin + start)).status, 405, "typed into the address bar");
    assert.equal(await from(pathOf("facebook"), { headers: { Origin: origin } }), 404);
    assert.equal(await from(back, form(state)), 303);
    assert.equal(await from(back, { headers: { "Content-Type": "application/json" }, body: "{}" }), 415);
    assert.equal(await from(back, form({ state: "x".repeat(20_000) })), 413);
    assert.equal(await from(back, { ...form(state), headers: { ...form(state).headers, Host: "evil.example" } }), 403);
    // What the company sends beside state, code, error and iss never reaches our address.
    const turned = await send(origin + back, { method: "POST", ...form({ ...state, id_token: "t", user: '{"name":"n"}', next: "//evil.example" }) });
    assert.equal(turned.to, `${back}?state=x&code=y`);
  });
  await step("http: no new account without a checked address or while registration is closed", async () => {
    const person = newcomer(), before = await count("accounts");
    assert.equal(await visitor().enter("google", person, { verified: false }), "email");
    delete env.SOUQAK_REGISTRATION;
    try { assert.equal(await visitor().enter("google", person), "closed"); } finally { env.SOUQAK_REGISTRATION = "1"; }
    assert.equal(await count("accounts"), before);
    assert.equal(await visitor().enter("google", person), "/basket");
    delete env.SOUQAK_REGISTRATION;
    try { assert.equal(await visitor().enter("google", person, { verified: false }), "/basket"); } finally { env.SOUQAK_REGISTRATION = "1"; }
  });
  await step("http: the server's log names no person, no state and no code", async () => {
    assert.deepEqual(log.filter(line => !/^Sign-in with (google|apple) failed: [a-z_0-9]+$/.test(line)), []);
  });

  // ---------------------------------------------------------------- Chrome
  if (names.some(name => wanted.test("chrome " + name)) || wanted.test("chrome:")) {
    const browser = await launch();
    console.log(`Chrome ${browser.version()}, app ${origin}, company ${companyOrigin}: ${otherSite ? "another site" : "THE SAME SITE"}`);
    async function device() {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
      context.setDefaultTimeout(10_000);
      const page = await context.newPage();
      const own = {
        context, page,
        /** As the later button will do it: a form of our own page. With `stay` it is the page that is open now. */
        async start(name, next = "/basket", tab = page, stay = false) {
          if (!stay) await tab.goto(origin + "/sign-in", { waitUntil: "load" });
          await Promise.all([tab.waitForURL(url => url.origin === companyOrigin), tab.evaluate(address => {
            const button = document.createElement("form");
            Object.assign(button, { method: "post", action: address });
            document.body.append(button);
            button.submit();
          }, `${pathOf(name)}?${new URLSearchParams({ next })}`)]);
        },
        /** At the company. Answers where the person ends. */
        async decide(person, { press = "right", verified = true } = {}, tab = page) {
          await tab.fill("[name=subject]", person.subject);
          await tab.fill("[name=email]", person.email);
          await tab.setChecked("[name=verified]", verified);
          // The address may be on our side for a moment only, so wait for the page that stays.
          await Promise.all([tab.waitForURL(url => url.origin === origin && !url.pathname.startsWith("/api/")), tab.click(`button[value="${press}"]`)]);
          return own.end(tab);
        },
        end(tab = page) {
          const { pathname, search, searchParams } = new URL(tab.url());
          return searchParams.get("answer") ?? pathname + search;
        },
        async enter(name, person, how = {}) {
          await own.start(name, how.next);
          return own.decide(person, how);
        },
        /** From the open page, as its own code will ask. */
        ask: (path, body, account) => page.evaluate(async ([path, body, account]) => {
          const response = await fetch("/api/account" + path, body && { method: "POST", body: JSON.stringify(body),
            headers: { "Content-Type": "application/json", ...(account && { "x-souqak-account": account }) } });
          return [response.status, await response.json()];
        }, [path, body, account]),
        who: async () => (await own.ask(""))[1].result?.accountId,
      };
      return own;
    }
    const cookie = kind => `souqak-${kind}-${new URL(origin).port}`;
    const callbacks = (name, from) => arrived.slice(from).filter(({ path }) => path === pathOf(name) + "/callback");

    for (const name of names) {
      await step(`chrome ${name}: a new person gets an account and is signed in`, async () => {
        const own = await device(), person = newcomer(), before = await count("accounts"), from = arrived.length;
        assert.equal(await own.enter(name, person), "/basket");
        const id = await own.who();
        assert.ok(id);
        assert.deepEqual([await linkOf(name, person.subject), await count("accounts")], [id, before + 1]);
        const found = callbacks(name, from);
        for (const { method, cookies, origin: sender, site, referer } of found)
          console.log(`     ${name} ${method} callback: cookies [${cookies}], Origin ${sender}, Sec-Fetch-Site ${site}, Referer ${referer}`);
        const way = { method: "GET", cookies: [cookie("openid")], origin: "none", site: otherSite ? "cross-site" : "same-site" };
        const seen = found.map(({ method, cookies, origin: sender, site }) => ({ method, cookies, origin: sender, site }));
        assert.deepEqual(seen, name === "google" ? [way]
          : [{ ...way, method: "POST", cookies: otherSite ? [] : [cookie("openid")], origin: companyOrigin }, way]);
        // The address with the code goes nowhere else, and does not stay in the browser's history.
        assert.deepEqual(arrived.slice(from).filter(({ referer }) => /[?&](code|state)=/.test(referer)), []);
        const kept = (await own.context.cookies(origin)).map(({ name: key, httpOnly, secure, sameSite }) => [key, httpOnly, secure, sameSite]);
        assert.deepEqual(kept.filter(([key]) => key.startsWith("souqak-openid") || key.startsWith("souqak-session")), [[cookie("session"), true, true, "Lax"]]);
        // Back leads to the company's page, and pressing there again uses the same question a second time.
        await own.page.goBack({ waitUntil: "load" });
        assert.equal(new URL(own.page.url()).origin, companyOrigin);
        const later = arrived.length;
        // The server says "again". The sign-in page sends a person who is still signed in on to the shop.
        assert.equal(await own.decide(person), "/");
        assert.deepEqual(arrived.slice(later).filter(({ path }) => path === "/sign-in").map(({ said }) => said), ["again"]);
        assert.deepEqual([await own.who(), await count("accounts")], [id, before + 1]);
        await own.context.close();
      });
      await step(`chrome ${name}: an address with an account asks for its password`, async () => {
        const { email, password, accountId } = people[name === "google" ? "vendor" : "shopper"], own = await device(), subject = fresh();
        assert.equal(await own.enter(name, { subject, email }, { next: "/account" }), "join");
        assert.equal(await own.who(), undefined);
        assert.deepEqual(await own.ask("/openid/join"), [200, { result: { company: name, email, next: "/account", recovery: false } }]);
        assert.deepEqual(await own.ask("/openid/join", { password: fresh() }), [401, { error: "refused" }]);
        assert.equal(await linkOf(name, subject), undefined);
        assert.deepEqual(await own.ask("/openid/join", { password }), [200, { result: { next: "done" } }]);
        assert.deepEqual([await own.who(), await linkOf(name, subject)], [accountId, accountId]);
        await own.context.close();
        const later = await device();
        assert.equal(await later.enter(name, { subject, email }), "/basket");
        assert.equal(await later.who(), accountId);
        await later.context.close();
      });
      await step(`chrome ${name}: wrong answers, and a page of another site`, async () => {
        const own = await device(), before = await count("accounts");
        for (const [press, said] of [["wrong-nonce", "failed"], ["wrong-audience", "failed"], ["wrong-state", "again"], ["cancelled", "cancelled"]]) {
          assert.equal(await own.enter(name, newcomer(), { press }), said, press);
          assert.equal(await own.who(), undefined, press);
        }
        assert.equal(await count("accounts"), before);
        // Pressed again on the page that says "cancelled". It came through our redirect without a referrer, and the
        // browser must still name our own page as the sender.
        await own.start(name, "https://evil.example/", own.page, true);
        assert.equal(await own.decide(newcomer()), "/");
        assert.ok(await own.who());
        assert.equal(new URL(own.page.url()).origin, origin);
        await own.context.close();
      });
    }
    await step("chrome: with two-step on, joined and signed in only after the code", async () => {
      const { email, password, accountId } = people.twoStores, codes = await withTwoStep(people.twoStores), subject = fresh(), own = await device();
      assert.equal(await own.enter("apple", { subject, email }), "join");
      assert.deepEqual(await own.ask("/openid/join", { password }), [200, { result: { next: "code" } }]);
      assert.deepEqual([await own.who(), await linkOf("apple", subject)], [undefined, undefined]);
      assert.equal((await own.ask("/security/code", { code: codes[0] }))[0], 200);
      assert.deepEqual([await own.who(), await linkOf("apple", subject)], [accountId, accountId]);
      await own.context.close();
      const later = await device();
      assert.equal(await later.enter("apple", { subject, email }), "code");
      assert.equal(await later.who(), undefined);
      assert.equal((await later.ask("/security/code", { code: codes[1] }))[0], 200);
      assert.equal(await later.who(), accountId);
      await later.context.close();
    });
    await step("chrome: a callback without a cookie, and two tabs at once", async () => {
      const own = await device(), other = await device(), second = await own.context.newPage(), person = newcomer();
      // The first tab's question is over as soon as the second one asks: one browser has one secret.
      await own.start("apple");
      const address = own.page.url();
      await own.start("google", "/basket", second);
      assert.equal(await own.decide(newcomer()), "again");
      assert.equal(await own.decide(person, {}, second), "/basket");
      assert.ok(await own.who());
      // The company's page of one browser, opened in another one.
      await other.page.goto(address);
      assert.equal(await other.decide(newcomer()), "again");
      assert.equal(await other.who(), undefined);
      await own.context.close();
      await other.context.close();
    });
    await step("chrome: a Lax cookie comes with the POST of our own site and not with one of another", async () => {
      // Shows that the check above could notice a cookie. Both pages send the same form.
      const own = await device(), { port } = new URL(companyOrigin);
      const send = async host => {
        await own.start("apple");
        const from = arrived.length;
        await own.page.goto(`http://${host}:${port}/health`);
        await Promise.all([own.page.waitForURL(url => url.origin === origin), own.page.evaluate(address => {
          const same = document.createElement("form");
          Object.assign(same, { method: "post", action: address });
          document.body.append(same);
          same.submit();
        }, `${origin}${pathOf("apple")}/callback`)]);
        return callbacks("apple", from).map(({ method, cookies, site }) => [method, site, cookies.includes(cookie("openid"))]);
      };
      assert.deepEqual(await send("localhost"), [["POST", "cross-site", false], ["GET", "cross-site", true]]);
      assert.deepEqual(await send("127.0.0.1"), [["POST", "same-site", true], ["GET", "same-site", true]]);
      await own.context.close();
    });
    await browser.close();
  }

  console.error = write;
  await company?.close();
  console.log(`${ran - failures.length} of ${ran} cases`);
  assert.deepEqual(failures, []);
  assert.ok(ran, "no case has such a name");
}
