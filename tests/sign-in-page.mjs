// The sign-in page's own calls through the real routes, on the embedded database.
// Run with: node --test tests/sign-in-page.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { POST as signInRoute } from "../app/api/account/sign-in/route.ts";
import { POST as signOutRoute } from "../app/api/account/sign-out/route.ts";
import { limits } from "../lib/server/auth.ts";
import { signIn, signInWords, signOut } from "../lib/sign-in.ts";
import { visitor } from "../lib/visitor.ts";
import { openTestPeople } from "./fixtures/test-people.mjs";

const origin = "http://127.0.0.1:3998";
const routes = { "/api/account/sign-in": signInRoute, "/api/account/sign-out": signOutRoute };

/** What a browser adds to the page's call: our origin, and the cookies it was given. */
function browser() {
  const jar = new Map();
  const cookies = () => [...jar].map(pair => pair.join("=")).join("; ");
  return {
    /** The cookie of the session alone. `souqak-device` stays after signing out. */
    get session() { return [...jar].find(([name]) => name.startsWith("souqak-session"))?.join("=") ?? ""; },
    async send(path, init) {
      const response = await routes[path](new Request(origin + path, { ...init,
        headers: { ...init.headers, host: "127.0.0.1:3998", origin, ...(jar.size && { cookie: cookies() }) } }));
      for (const set of response.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(set);
        if (/Max-Age=0(?:;|$)/.test(set)) jar.delete(name);
        else jar.set(name, value);
      }
      return response;
    },
    visitor: (cookie = cookies()) => visitor(new Headers(cookie ? { cookie } : {})),
  };
}

test("signing in and out as the page does it", async t => {
  assert.equal(await browser().visitor(), "closed");
  assert.deepEqual(await signIn("a@example.test", "x", browser().send), { kind: "closed" });

  const { people: { shopper, vendor, twoStores }, close } = await openTestPeople({ origin });
  t.after(close);

  await t.test("right password, then signed out", async () => {
    const tab = browser();
    assert.equal(await tab.visitor(), "out");
    assert.deepEqual(await signIn(shopper.email, shopper.password, tab.send), { kind: "done" });
    assert.equal(await tab.visitor(), "in");
    const old = tab.session;
    assert.ok(old);
    assert.equal(await signOut(tab.send), true);
    assert.deepEqual([tab.session, await tab.visitor()], ["", "out"]);
    assert.equal(await tab.visitor(old), "out", "a kept copy of the cookie opens nothing");
  });

  await t.test("wrong password and unknown address get the same answer", async () => {
    const tab = browser();
    const wrong = await signIn(vendor.email, vendor.password + "x", tab.send);
    const unknown = await signIn("nobody@example.test", vendor.password, tab.send);
    assert.deepEqual(wrong, { kind: "refused" });
    assert.deepEqual(unknown, wrong);
    assert.deepEqual([tab.session, await tab.visitor()], ["", "out"]);
    assert.deepEqual(await signIn(vendor.email, "x".repeat(5000), tab.send), wrong, "far too long");
  });

  await t.test("too many tries lock even the right password, for this address only", async () => {
    const tab = browser();
    // openTestPeople has signed each person in once already, which counts as a try.
    for (let i = 1; i < limits.attempts; i++)
      assert.equal((await signIn(twoStores.email, "wrong", tab.send)).kind, "refused");
    const locked = await signIn(twoStores.email, twoStores.password, tab.send);
    assert.equal(locked.kind, "wait");
    assert.ok(locked.ms > 0 && locked.ms <= limits.windowMs);
    assert.match(signInWords(locked, "en"), /^Too many tries\. Wait \d+ seconds?, then try again\.$/);
    assert.equal(await tab.visitor(), "out");
    assert.equal((await signIn(shopper.email, shopper.password, tab.send)).kind, "done");
  });

  await t.test("a lost database is not a wrong password", async () => {
    const working = globalThis.souqakDatabase;
    globalThis.souqakDatabase = Promise.reject(Error("connection lost"));
    globalThis.souqakDatabase.catch(() => {});
    try {
      const said = await signIn(shopper.email, shopper.password, (path, init) => browser().send(path, init));
      assert.equal(said.kind, "failed");
      assert.equal(await browser().visitor(), "out");
    } finally {
      globalThis.souqakDatabase = working;
    }
  });
});
