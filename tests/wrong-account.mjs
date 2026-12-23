// A page of person A stays open while B signs in in another tab. No route may then change anything for B.
// This suite finds the routes by itself: a new one that writes is asked too, and fails here until it is safe.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { isDeepStrictEqual } from "node:util";
import { openTestPeople } from "./fixtures/test-people.mjs";

const origin = "http://127.0.0.1:3000";
const writes = ["POST", "PUT", "PATCH", "DELETE"];

// Routes that act for nobody signed in here. Each needs its reason.
const others = {
  "account/security/code": "the second step of signing in, nobody is signed in yet",
  "account/sign-in": "nobody is signed in yet",
  "account/sign-out": "ends whichever session the browser has",
  "customer-test/[action]": "old local demo with its own session",
  "dashboard": "old local demo with its own session",
  "dashboard/session": "old local demo with its own session",
  "local-cart/estimate": "old local demo, saves nothing",
  "local-conversations": "old local demo with its own session",
  "local-shopper/checkout-outcome/[id]": "old local demo, refuses every write",
  "local-shopper/orders": "old local demo, refuses every write",
  "local-shopper/orders/[id]": "old local demo, refuses every write",
  "supplier/quote-preview": "old local demo, saves nothing",
  "vendor/appearance/[store]": "old store editor with its own session",
  "vendor/appearance/[store]/draft": "old store editor with its own session",
  "vendor/appearance/[store]/publish": "old store editor with its own session",
  "vendor/handover/[store]": "closed: nothing connects it",
  "vendor/handover/[store]/invitations": "closed: nothing connects it",
  "vendor/inventory": "old stock page with its own session",
};

const root = new URL("../app/api/", import.meta.url);
const uuid = "00000000-0000-4000-8000-000000000001";
// Some routes check the address or the body before they ask who is there. These pass that check.
const store = "test-one";
const right = {
  "files/[id]": { id: "f-" + uuid },
  "files/mine/[purpose]/[[...record]]": { purpose: "return-picture", record: [uuid] },
  "files/of/[store]/[purpose]/[[...record]]": { purpose: "store-document", record: ["one"] },
  "staff/content/[[...path]]": { path: ["items"] },
  "vendor/store/[store]/[[...path]]": { path: [] },
};
const bodies = {
  "vendor/products/[store]": { key: uuid, product: { nameAr: "كوب", nameEn: "Cup", descriptionAr: "كوب قهوة",
    descriptionEn: "Coffee cup", priceMinor: 4500, currency: "SAR" } },
  "catalog/visits": { kind: "product", name: "test-one-product-1" },
};

/** The names in an address. A store is one of the person who is signed in. */
const paramsOf = route => ({
  ...Object.fromEntries([...route.matchAll(/\[+(?:\.\.\.)?([a-z]+)\]+/g)].map(([part, name]) =>
    [name, name === "store" ? store : part.startsWith("[[") ? [] : name === "kind" ? "support" : uuid])),
  ...right[route],
});

test("a page opened for one account never writes for another", async t => {
  // Closed switches answer before anybody is identified. Open, the routes have to ask.
  const switches = ["SOUQAK_PUBLIC_STORES", "SOUQAK_PUBLIC_SALES", "SOUQAK_CUSTOMER_LISTS", "SOUQAK_MESSAGES",
    "SOUQAK_SIMULATED_PAYMENT", "SOUQAK_INVESTOR_FIGURES", "SOUQAK_RETURN_PHOTOS", "SOUQAK_SUPPLIER_PICTURES"];
  for (const name of switches) process.env[name] = "1";
  t.after(() => { for (const name of switches) delete process.env[name]; });
  const { people, as, close } = await openTestPeople({ origin });
  t.after(close);
  const { POST: signIn } = await import(new URL("account/sign-in/route.ts", root));
  const headers = { host: "127.0.0.1:3000", origin, "content-type": "application/json" };
  const entered = await signIn(new Request(origin, { method: "POST", headers,
    body: JSON.stringify({ email: people.vendor.email, password: people.vendor.password }) }));
  const cookie = entered.headers.get("set-cookie").split(";")[0];
  // Every statement that changes something takes a number, also one that is rolled back.
  const changes = async () => (await as(null, "SELECT pg_snapshot_xmax(pg_current_snapshot())::text AS n"))[0].n;

  const routes = readdirSync(root, { recursive: true }).map(file => file.replaceAll("\\", "/"))
    .filter(file => file.endsWith("/route.ts")).map(file => file.slice(0, -"/route.ts".length)).sort();
  const found = {};
  let noticed = false;
  for (const route of routes) {
    const file = new URL(route.replaceAll("[", "%5B").replaceAll("]", "%5D") + "/route.ts", root);
    const text = readFileSync(file, "utf8");
    const mayWrite = /\b(POST|PUT|PATCH|DELETE)\b|export \*/.test(text);
    // The old demo is only read, because it cannot be loaded without Next.
    if (Object.hasOwn(others, route)) {
      assert.ok(mayWrite, `${route} no longer writes: take it out of the list`);
      assert.ok(route.startsWith("account/") || !text.includes("server/request.ts"),
        `${route} asks request.ts who is there, so it belongs in this test`);
      continue;
    }
    if (!mayWrite) continue;
    const module = await import(file);
    const methods = writes.filter(method => module[method]);
    for (const method of methods) {
      const params = paramsOf(route);
      const address = route.replace(/\[+(?:\.\.\.)?([a-z]+)\]+/g, (_, name) => [params[name]].flat().join("/"));
      const send = async account => {
        const before = await changes();
        const response = await module[method](new Request(`${origin}/api/${address}`, { method, body: JSON.stringify(bodies[route] ?? {}),
          headers: { ...headers, cookie, ...(account && { "x-souqak-account": account }) } }),
          { params: Promise.resolve(params) });
        const body = await response.json().catch(() => null);
        return { status: response.status, body, changed: await changes() !== before };
      };
      const name = `${method} ${route}`;
      const own = await send(people.vendor.accountId);
      noticed ||= own.changed;
      found[name] = [await send(people.shopper.accountId), await send(),
        own.body?.error !== "other_account" && own.body?.fields?.account === undefined];
    }
  }
  assert.ok(noticed, "this test must be able to notice a change");
  // Opened for another account, without an account, and for the person who is signed in.
  assert.deepEqual(Object.keys(others).filter(route => !routes.includes(route)), [], "routes that are gone");
  const safe = [{ status: 409, body: { error: "other_account" }, changed: false },
    { status: 400, body: { error: "invalid", fields: { account: "required" } }, changed: false }, true];
  const unsafe = Object.keys(found).filter(name => !isDeepStrictEqual(found[name], safe));
  assert.deepEqual(unsafe.map(name => [name, ...found[name].map(one => JSON.stringify(one))]), []);
  console.log(`${Object.keys(found).length} writing methods asked, ${Object.keys(others).length} routes left out with a reason`);
});
