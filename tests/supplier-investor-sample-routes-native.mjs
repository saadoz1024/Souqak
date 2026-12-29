// With the accounts' database nobody gets the sample dashboards of a supplier or an investor: /supplier leads to the
// stored home, /investor and /investor/home say that there is none yet. Without it the samples stay as they are.
// The built app over HTTP, with invented people, on the PostgreSQL 17 of SOUQAK_PG_BIN or else on the embedded one.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, test } from "node:test";
import { addInvestors } from "./fixtures/investor-people.mjs";
import { openTestPeople } from "./fixtures/test-people.mjs";

let handle;
const server = createServer((request, response) => handle(request, response));
await new Promise((done, failed) => server.once("error", failed).listen(0, "127.0.0.1", done));
const { port } = server.address(), origin = `http://127.0.0.1:${port}`;
Object.assign(process.env, { NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", SOUQAK_LOCAL_CONVERSATIONS: "1", SOUQAK_DASHBOARD_ORIGIN: origin, SOUQAK_MESSAGES: "1" });
const { people, as, addPerson, close } = await openTestPeople({ origin, native: process.env.SOUQAK_PG_BIN });
await addInvestors(as, addPerson);
const { default: next } = await import("next");
const app = next({ dev: false, hostname: "127.0.0.1", port });
await app.prepare();
handle = app.getRequestHandler();
after(async () => { server.closeAllConnections(); server.close(); await app.close(); await close(); });

/** One sign-in for each person: more of them would be refused as too many. */
const cookies = { nobody: "" };
for (const name of ["reader", "withoutMessages", "twoFunds", "vendor", "mill"]) {
  const { email, password } = people[name];
  const answer = await fetch(origin + "/api/account/sign-in", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  assert.equal(answer.status, 200, name);
  cookies[name] = answer.headers.getSetCookie().map(line => line.split(";")[0]).join("; ");
}

// What only the sample pages draw. The demo test below shows that each address has one of them there.
const samples = ["جارٍ تحميل حالة الطلب", "جارٍ تحميل عدد الطلبات", "جارٍ تحميل البيانات", "بيانات تجريبية", "Sample data", "Illustrative data", 'data-testid="nav-', 'data-testid="order-art"',
  "متجر الورق الملوّن", "Colour Paper Shop", "متجر أحواض الشرفات", "Balcony Planters"];
const get = async (who, address, lang) => {
  const answer = await fetch(origin + address, { redirect: "manual", headers: { Cookie: `souqak-lang=${lang}; ${cookies[who]}` } });
  const html = await answer.text();
  return { status: answer.status, to: answer.headers.get("location"), html, main: html.match(/<main[\s\S]*<\/main>/)?.[0] ?? "" };
};
const clean = (html, where) => { for (const sample of samples) assert.ok(!html.includes(sample), `${where} gets the sample ${sample}`); };
const words = {
  ar: { closed: "لوحة التحكم غير متاحة هنا بعد.", messages: "الرسائل", home: "العودة إلى الصفحة الرئيسية", direction: "rtl" },
  en: { closed: "The dashboard is not available here yet.", messages: "Messages", home: "Back to the home page", direction: "ltr" },
};
const refused = { ar: "ليست لديك صلاحية لفتح هذه الصفحة.", en: "You do not have the right to open this page." };
const investorPages = ["/investor", "/investor/home", "/investor/home?tab=compare", "/investor/home?period=14d", "/investor/home?period=7d&tab=stores"];
/** The notice, drawn at once and in the right language. `link`: whether it leads to the messages. */
async function notice(who, address, cookie, lang, link) {
  const { status, html, main } = await get(who, address, cookie), where = `${who} at ${address} (${cookie})`;
  assert.equal(status, 200, where);
  clean(html, where);
  assert.ok(main.includes(`lang="${lang}" dir="${words[lang].direction}"`) && main.includes(words[lang].closed), where + main);
  assert.ok(main.includes(`<a href="/">${words[lang].home}</a>`), where);
  assert.equal(main.includes(`<a href="/investor/conversations?lang=${lang}">${words[lang].messages}</a>`), link, where + ": the link");
  assert.equal(html.includes("/investor/conversations"), link, where + ": named nowhere else");
}

for (const lang of ["ar", "en"]) {
  test(`/supplier leads to the stored home and keeps the store (${lang})`, async () => {
    for (const [query, kept] of [["", ""], ["?store=paper-mill", "?store=paper-mill"], ["?store=no-such-store&tab=orders&period=7d", "?store=no-such-store"],
      ["?store=", ""], ["?store=paper-mill&store=paper-mill", "?store=paper-mill&store=paper-mill"], ["?store=%21%26x", "?store=%21%26x"]]) for (const who of ["nobody", "mill", "reader"]) {
      const first = await get(who, "/supplier" + query, lang);
      assert.deepEqual([first.status, first.to], [307, "/supplier/overview" + kept], who + query);
      clean(first.html, who + query);
      assert.deepEqual((await get(who, "/supplier/home" + query, lang)).to, first.to, "the same as the other address");
      const home = await get(who, first.to, lang);
      clean(home.html, first.to);
      // The stored home itself answers: it sends a stranger to sign in, opens for its supplier, and refuses the rest.
      const repeated = kept.includes("&store"), where = `${who} at ${first.to}`;
      assert.ok(home.status === 200 || home.status === 307, `${where}: ${home.status}`);
      if (who === "nobody" && !repeated) assert.ok((home.to ?? home.html).includes("/sign-in?next="), where + " is still asked to sign in");
      else assert.equal(home.html.includes(refused[lang]), repeated || who === "reader" || !["", "?store=paper-mill"].includes(kept), where);
    }
  });

  test(`/investor and /investor/home say that there is no home yet, with the messages only for who may read them (${lang})`, async () => {
    for (const address of investorPages) for (const [who, link] of [["nobody", false], ["reader", true], ["withoutMessages", false], ["twoFunds", false], ["vendor", false]])
      await notice(who, address, lang, lang, link);
    // The language of the address wins over the cookie, and one that is no language does not count.
    const other = lang === "ar" ? "en" : "ar";
    for (const path of ["/investor", "/investor/home"]) {
      await notice("reader", `${path}?lang=${lang}`, other, lang, true);
      await notice("reader", `${path}?lang=xx`, lang, lang, true);
      await notice("reader", `${path}?lang=${other}&lang=${other}`, lang, lang, true);
    }
  });
}

test("the right to read messages is asked at every visit", async t => {
  const set = change => as(null, `UPDATE souqak.memberships SET permissions=${change} WHERE user_id=$1`, [people.reader.accountId]);
  t.after(() => set("array_append(array_remove(permissions,'business.message.read'),'business.message.read')"));
  await set("array_remove(permissions,'business.message.read')");
  await notice("reader", "/investor/home", "en", "en", false);
});

test("with messages switched off nobody is led to them", async t => {
  delete process.env.SOUQAK_MESSAGES;
  t.after(() => { process.env.SOUQAK_MESSAGES = "1"; });
  for (const address of ["/investor", "/investor/home"]) await notice("reader", address, "en", "en", false);
});

test("a database that does not answer brings no samples either", async t => {
  const working = globalThis.souqakDatabase;
  t.after(() => { globalThis.souqakDatabase = working; });
  globalThis.souqakDatabase = Promise.reject(Error("no answer"));
  globalThis.souqakDatabase.catch(() => {});
  for (const address of ["/investor", "/investor/home"]) await notice("reader", address, "en", "en", false);
  assert.equal((await get("mill", "/supplier?store=paper-mill", "en")).to, "/supplier/overview?store=paper-mill");
});

const readOrder = { action: "supplier.order.read", id: "o1" };
const invented = [readOrder, { action: "vendor.catalog.read", id: "p1" }, { action: "vendor.catalog.publish", id: "p1" }, { action: "investor.metrics.read" },
  { action: "factory.request.read", id: "r1" }, { action: "supplier.document.read", id: "d1", parentId: "o1" }, { action: "factory.attachment.read", id: "f1", parentId: "r1" },
  ...["vendor", "supplier", "factory", "investor"].map(area => ({ action: `${area}.home.read`, period: "7d" })),
  { action: "vendor.suppliers.read" }, { action: "supplier.factories.read" }, { action: "investor.compare.read", period: "7d" }];
const post = (path, body, more = {}) => fetch(origin + path, { method: "POST", body, headers: { Origin: origin, "Content-Type": "application/json", ...more } });
const demoSession = async () => {
  const opened = await post("/api/dashboard/session");
  assert.equal(opened.status, 204);
  return { cookie: opened.headers.getSetCookie()[0].split(";")[0], "X-Session-Instance": opened.headers.get("x-session-instance") };
};

test("the sample commands answer nobody, whoever asks and whatever for", async () => {
  const session = await demoSession();
  const askers = [session, {}, { ...session, cookie: `${session.cookie}; ${cookies.mill}` }, { cookie: cookies.reader }];
  for (const more of askers) for (const body of [...invented.map(command => JSON.stringify(command)), "{", ""]) {
    const answer = await post("/api/dashboard", body, more);
    assert.deepEqual([answer.status, await answer.json()], [404, { error: "unavailable" }], body);
    assert.deepEqual(answer.headers.getSetCookie(), [], "no session is opened");
  }
});

const notes = {
  stored: { ar: "يعتمد ما يظهر لك على صلاحيات حسابك. لا يغيّر اختيار اللوحة صلاحياتك.", en: "What you see depends on your account’s permissions. Opening a dashboard does not change your permissions." },
  sample: { ar: "بيانات تجريبية للمعاينة فقط. لا يغيّر اختيار اللوحة صلاحياتك.", en: "Sample data only. Opening a dashboard does not change your permissions." },
};
test("the list of dashboards does not speak of samples", async () => {
  for (const who of ["nobody", "mill"]) {
    const { status, main } = await get(who, "/dashboards", "ar");
    assert.equal(status, 200);
    assert.ok(main.includes(notes.stored.ar) && !main.includes("تجريبية"), who);
  }
});

test("without a database the samples stay as they are", async t => {
  const { SOUQAK_DATABASE_URL: url } = process.env, working = globalThis.souqakDatabase;
  t.after(() => { process.env.SOUQAK_DATABASE_URL = url; globalThis.souqakDatabase = working; });
  delete process.env.SOUQAK_DATABASE_URL;
  delete globalThis.souqakDatabase;
  for (const address of ["/supplier", "/supplier/home", "/investor", "/investor/home", "/investor/home?tab=compare&lang=en"]) {
    const { status, html } = await get("nobody", address, "ar");
    assert.equal(status, 200, address);
    assert.ok(html.includes('id="workspace"') && samples.some(sample => html.includes(sample)), address);
    assert.ok(!html.includes(words.ar.closed) && !html.includes(words.en.closed), address);
  }
  assert.equal((await get("nobody", "/investor/home?period=14d&tab=compare", "ar")).to, "/investor/home?tab=compare");
  assert.ok((await get("nobody", "/dashboards", "ar")).main.includes(notes.sample.ar));
  const session = await demoSession();
  for (const command of invented) assert.equal((await post("/api/dashboard", JSON.stringify(command), session)).status, 200, command.action);
  assert.equal((await post("/api/dashboard", JSON.stringify(readOrder))).status, 403, "still asks for the session of the demo");
});
