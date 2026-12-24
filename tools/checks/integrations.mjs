// The whole way from a new account to a paid order, through the server addresses of the system that
// `node tools/start.mjs up` started. It opens no pages. Every person, store and thing in it is invented.
//
//   node tools/checks/integrations.mjs [--name second]
//
// It proves the places for integrations: a code arrives by mail, an upload opens only after the virus scan, a
// notice with a wrong signature changes nothing, the right one pays the order, the worker finds a payment that
// nobody told us about, and it sends the notices by mail. It takes about five minutes, because the worker first
// asks about a payment after two. Run it again as often as you like: each run makes new people and a new store.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs, parseEnv } from "node:util";
import { pdf, png } from "../../tests/file-samples.ts";
import { cleanEnv } from "../start.mjs";

const seconds = 1_000;

/** Looks again and again, because the mailbox, the scanner and the worker need a moment. */
async function until(what, limitMs, look) {
  const end = Date.now() + limitMs;
  for (;;) {
    const found = await look();
    if (found) return found;
    assert.ok(Date.now() < end, `Waited ${limitMs / seconds} seconds for this: ${what}`);
    await pause(500);
  }
}

/** One person's browser, without pages: it keeps the cookies and says for whom it asks. */
function browser(origin) {
  const cookies = new Map();
  let account;
  async function ask(method, path, body, headers) {
    const raw = body instanceof Uint8Array;
    const response = await fetch(origin + path, {
      method, redirect: "manual", signal: AbortSignal.timeout(30 * seconds),
      headers: {
        // As a browser does it: only a write says where it comes from.
        ...(method !== "GET" && { Origin: origin }),
        ...(cookies.size && { Cookie: [...cookies].map(pair => pair.join("=")).join("; ") }),
        ...(account && { "x-souqak-account": account }),
        ...(body && !raw && { "Content-Type": "application/json" }),
        ...headers,
      },
      body: body && !raw ? JSON.stringify(body) : body,
    });
    for (const line of response.headers.getSetCookie()) {
      const [, name, value] = line.match(/^([^=]+)=([^;]*)/);
      if (value) cookies.set(name, value);
      else cookies.delete(name);
    }
    const text = await response.text();
    let answer;
    try { answer = JSON.parse(text); } catch { /* A file, or no body. */ }
    return { status: response.status, answer };
  }
  async function good(...request) {
    const { status, answer } = await ask(...request);
    assert.ok(status >= 200 && status < 300, `${request[0]} ${request[1]} answered ${status} ${JSON.stringify(answer)}`);
    return answer?.result;
  }
  return {
    ask,
    get: path => good("GET", path),
    post: (path, body, headers) => good("POST", path, body, headers),
    async signIn(email, password) {
      await good("POST", "/api/account/sign-in", { email, password });
      account = (await good("GET", "/api/account")).accountId;
    },
  };
}

/** `system`: the addresses of the app and the mailbox, and a way to make somebody staff. `say` gets each result. */
export async function checkIntegrations({ app, mail, makeStaff }, say) {
  const run = randomBytes(4).toString("hex");

  async function mailsTo(email) {
    const response = await fetch(`${mail}/api/v1/search?${new URLSearchParams({ query: `to:${email}` })}`);
    assert.equal(response.status, 200, "The mailbox does not answer");
    return (await response.json()).messages;
  }
  async function textOf({ ID }) {
    const response = await fetch(`${mail}/api/v1/message/${ID}`);
    assert.equal(response.status, 200, "The mailbox does not show a mail");
    return (await response.json()).Text;
  }

  /** The worker sends the notices. The texts may change, but the number of the order stays in them. */
  const noticeTo = ({ email }, order) => until(`the mail to ${email} about ${order}`, 60 * seconds, async () =>
    (await Promise.all((await mailsTo(email)).map(textOf))).some(text => text.includes(order)));

  /** Somebody new, who registered with the code from the mailbox and has signed in. */
  async function newPerson(name) {
    const email = `${name}-${run}@example.com`, password = `${randomBytes(18).toString("base64url")}-Aa1`;
    const person = browser(app);
    const { ticket } = await person.post("/api/account/register", { email, password });
    const [first] = await until(`the code for the ${name}`, 30 * seconds, async () => {
      const found = await mailsTo(email);
      return found.length && found;
    });
    const code = (await textOf(first)).match(/\b\d{8}\b/)?.[0];
    assert.ok(code, "The mail holds no code of 8 digits");
    await person.post("/api/account/register/confirm", { code, password, ticket });
    await person.signIn(email, password);
    return { ...person, email };
  }

  /** Uploads, and waits until the worker had it scanned. Before that nobody may open it. `as`: "?as=" and the store. */
  async function upload(person, path, name, content, as = "") {
    const { id } = await person.post(path, content, { "x-file-name": name, "x-upload-key": randomUUID() });
    const look = async () => (await person.ask("GET", `/api/files/${id}${as}`)).status;
    const first = await look();
    assert.ok([200, 409].includes(first), `A new file answered ${first}`);
    await until(`the scan of ${name}`, 60 * seconds, async () => await look() === 200);
    return { id, waited: first === 409 };
  }

  const [vendor, reviewer, shopper] = [await newPerson("vendor"), await newPerson("reviewer"), await newPerson("shopper")];
  say("Three people registered with the code from the mailbox and signed in");

  // ---------------------------------------------------------------- A store
  const document = await upload(vendor, "/api/files/mine/application-document", "licence.pdf", pdf(run));
  say(`An upload opened after the virus scan${document.waited ? ", and not before" : " (the scan was faster than the first look)"}`);

  const store = `check-${run}`;
  let application = await vendor.post("/api/applications", { kind: "vendor" });
  const steps = {
    person: { fullName: "Test Vendor", phone: "+966500000000", language: "en" },
    activities: ["home"],
    store: { name: store, link: store, description: "Invented by a check" },
    address: { country: "sa", postalCode: "12345", city: "Riyadh", buildingType: "house", fullAddress: "Example street 1" },
    documents: [document.id],
  };
  for (const [step, value] of Object.entries(steps)) {
    application = await vendor.post(`/api/applications/${application.id}`,
      { action: "save", revision: application.revision, step, value });
  }
  await vendor.post(`/api/applications/${application.id}`, { action: "send", revision: application.revision });
  const review = `/api/staff/applications/${application.id}`;
  assert.notEqual((await reviewer.ask("GET", review)).status, 200, "Somebody without rights read an application");
  await makeStaff(reviewer.email, ["staff.application.read", "staff.application.review"]);
  await reviewer.post(review, { action: "approve", revision: (await reviewer.get(review)).application.revision });
  say("An application was sent, and staff approved it");

  const page = await vendor.get(`/api/vendor/store/${store}`);
  await vendor.post(`/api/vendor/store/${store}`,
    { action: "save", revision: page.revision, page: { profile: { handle: store, name: { ar: "", en: store } } } });
  const site = `/api/vendor/site/${store}/home`;
  const data = { root: { props: { accent: "#674096" } }, content: [{ type: "Heading", props: { id: "t", value: "Hello" } }] };
  const { revision } = await vendor.post(site, { action: "save", revision: "0", data });
  await vendor.post(site, { action: "publish", revision, storeRevision: (await vendor.get(site)).store.revision });
  await vendor.post(`/api/vendor/store/${store}/zones`, { key: randomUUID(), zone: { country: "SA", priceMinor: 1500 } });
  const plan = `/api/business/plan/${store}`;
  const { plans } = await vendor.get(plan);
  await vendor.post(plan, { action: "choose", revision: "0", key: randomUUID(), planId: plans[0].id, period: "month" });

  const products = `/api/vendor/products/${store}`;
  const product = await vendor.post(products, { key: randomUUID(), product: { nameAr: "كوب", nameEn: "Cup",
    descriptionAr: "كوب للتجربة", descriptionEn: "A cup for a check", priceMinor: 1200, currency: "SAR" } });
  await vendor.post(`/api/vendor/product-options/${store}/${product.id}`,
    { action: "stock", fields: [{ onHand: 5, stockRevision: "0" }] });
  await upload(vendor, `/api/files/of/${store}/product-picture/${product.id}`, "cup.png", png(600, 600), `?as=${store}`);
  await vendor.post(`${products}/${product.id}`, { action: "publish", revision: product.revision });
  await vendor.post(`/api/vendor/opening/${store}`, { action: "open" });
  say("The store opened with a website, shipping, a plan and one product with stock and a scanned picture");

  // ---------------------------------------------------------------- Two orders
  const { addresses: [address] } = await shopper.post("/api/account/addresses", { key: randomUUID(), address: {
    country: "SA", firstName: "Test", lastName: "Shopper", region: "riyadh", city: "Riyadh", district: null, building: "1",
    buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" } });

  /** An order that waits for its payment, and the pay page of the test company. */
  async function order() {
    const { revision: basket } = await shopper.get("/api/shopper/basket");
    await shopper.post("/api/shopper/basket", { revision: basket, change: { type: "quantity", slug: product.slug, quantity: 1 } });
    const choice = { delivery: "standard", address: { id: address.id, revision: address.revision }, method: "card" };
    const { review: seen } = await shopper.post("/api/shopper/checkout", choice);
    const { id } = await shopper.post("/api/shopper/orders", { ...choice, key: randomUUID(), review: seen });
    const { url } = await shopper.post(`/api/shopper/orders/${id}/payment/start`, {});
    return { id, url };
  }
  const stateOf = async id => (await shopper.get(`/api/shopper/orders/${id}`)).payment.status;
  const press = async (url, action) => {
    const response = await fetch(url, { method: "POST", redirect: "manual", body: new URLSearchParams({ action }) });
    return { status: response.status, page: await response.text() };
  };

  const told = await order();
  const before = await stateOf(told.id);
  assert.notEqual(before, "succeeded");
  const wrong = await press(told.url, "wrong-signature");
  assert.match(wrong.page, /401/, "The app took a notice with a wrong signature");
  assert.equal((await browser(app).ask("POST", "/api/payments/test/notice", {})).status, 401, "The app took a notice without a signature");
  assert.equal(await stateOf(told.id), before);
  say("A notice with a wrong signature, and one without any, changed nothing");

  assert.equal((await press(told.url, "paid")).status, 303);
  await until("the paid order", 30 * seconds, async () => await stateOf(told.id) === "succeeded");
  say("The right notice of the test company paid the order");
  await noticeTo(shopper, told.id);
  await noticeTo(vendor, told.id);
  say("The worker wrote to the shopper and to the store about it");

  const untold = await order();
  assert.equal((await press(untold.url, "no-notice")).status, 303);
  assert.notEqual(await stateOf(untold.id), "succeeded");
  await until("the payment that nobody told us about", 300 * seconds, async () => await stateOf(untold.id) === "succeeded");
  say("The worker asked the company about the other payment, and the order is paid");
}

/** The addresses stand in the settings that tools/start.mjs wrote. */
function startedSystem(name) {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const production = join(root, "deploy", "production");
  const file = join(production, "local", name, "system.env");
  const system = parseEnv(readFileSync(file, "utf8"));
  const here = port => `http://127.0.0.1:${system[`SYSTEM_${port}_PORT`]}`;
  return {
    app: here("APP"), mail: here("MAIL"),
    // There is no address for this on purpose: only the owner of the database gives the first rights.
    makeStaff(email, rights) {
      const { status } = spawnSync("docker", ["compose", "--project-name", `souqak-system-${name}`, "--env-file", file,
        "--file", join(production, "compose.yaml"), "run", "--rm", "migrate", "node", "tools/make-staff.mjs", email, ...rights],
      { cwd: root, env: cleanEnv(process.env), stdio: ["ignore", "ignore", "inherit"] });
      assert.equal(status, 0, "tools/make-staff.mjs failed");
    },
  };
}

if (import.meta.main) {
  const { values: { name } } = parseArgs({ options: { name: { type: "string", default: "main" } } });
  const began = Date.now();
  await checkIntegrations(startedSystem(name), text => console.log(`ok  ${text}`));
  console.log(`Everything passed in ${Math.round((Date.now() - began) / seconds)} seconds.`);
}
