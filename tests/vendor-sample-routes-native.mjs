// With the accounts' database a vendor never gets the sample dashboard or the sample chats: /vendor leads to the stored
// home, and /vendor/conversations says so when messages are switched off. Without it both samples stay as they are.
// The built app over HTTP, with invented people, on the PostgreSQL 17 of SOUQAK_PG_BIN or else on the embedded one.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, test } from "node:test";
import { supplierProfiles } from "../lib/demo-directory.ts";
import { vendorTabs } from "../lib/demo-vendor.ts";
import { openTestPeople } from "./fixtures/test-people.mjs";

let handle;
const server = createServer((request, response) => handle(request, response));
await new Promise((done, failed) => server.once("error", failed).listen(0, "127.0.0.1", done));
const { port } = server.address(), origin = `http://127.0.0.1:${port}`;
Object.assign(process.env, { NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", SOUQAK_LOCAL_CONVERSATIONS: "1", SOUQAK_DASHBOARD_ORIGIN: origin });
delete process.env.SOUQAK_MESSAGES;
const { people, as, addPerson, close } = await openTestPeople({ origin, native: process.env.SOUQAK_PG_BIN });
const { default: next } = await import("next");
const app = next({ dev: false, hostname: "127.0.0.1", port });
await app.prepare();
handle = app.getRequestHandler();
after(async () => { server.closeAllConnections(); server.close(); await app.close(); await close(); });

const store = "test-one", other = "test-two", unknown = "no-such-store";
await addPerson("bothStores", { [store]: "all", [other]: "all" });
await addPerson("withoutOrders", { [store]: "read" });
await as(null, "UPDATE souqak.memberships SET permissions=permissions || '{business.message.read}' WHERE user_id=$1", [people.vendor.accountId]);

/** One sign-in for each person: more of them would be refused as too many. */
const cookies = { nobody: "" };
for (const name of ["vendor", "bothStores", "withoutOrders", "shopper"]) {
  const { email, password } = people[name];
  const answer = await fetch(origin + "/api/account/sign-in", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  assert.equal(answer.status, 200, name);
  cookies[name] = answer.headers.getSetCookie().map(line => line.split(";")[0]).join("; ");
}

// The frame of each sample page, and what stands in it: orders, products, notices, suppliers and chats.
const frames = { dashboard: 'id="workspace"', chats: "conversations_page" };
const samples = [...Object.values(frames), ...vendorTabs.flatMap(({ items }) => items.flatMap(({ title }) => [title.ar, title.en])),
  ...supplierProfiles.flatMap(({ name }) => [name.ar, name.en]), "مورّد تجريبي", "Demo supplier", "تحديث المخزون", "Stock update", "موعد التسليم", "Delivery schedule"];
assert.ok(samples.length > 20);

/** Every answer from the address to the page it ends on. None of them may hold a sample. */
async function visit(who, address, lang = "ar") {
  const hops = [];
  for (let at = address; at;) {
    assert.ok(hops.length < 5, "a loop: " + hops.map(({ at }) => at).join(" > "));
    const answer = await fetch(origin + at, { redirect: "manual", headers: { Cookie: `souqak-lang=${lang}; ${cookies[who]}` } });
    const html = await answer.text(), to = answer.headers.get("location");
    for (const sample of samples) assert.ok(!html.includes(sample), `${who} at ${at} gets the sample ${sample}`);
    hops.push({ at, status: answer.status, html });
    if (to) assert.equal(new URL(to, origin).origin, origin, "no way out of the app");
    at = to && new URL(to, origin).href.slice(origin.length);
  }
  const { at, status, html } = hops.at(-1);
  assert.equal(status, 200, at);
  assert.ok(hops.slice(1).every(hop => new URL(hop.at, origin).pathname !== "/vendor"), "the way never leads back to /vendor");
  return { hops, at, html, main: html.match(/<main[\s\S]*<\/main>/)?.[0] ?? "" };
}
const refused = { ar: "لا يمكنك عرض هذه اللوحة.", en: "You can’t view this dashboard." };
const closed = { ar: "الرسائل غير متاحة هنا بعد.", en: "Messages are not available here yet." };
/** The home sends its numbers for the browser to show once it has asked again who is there, and only then. */
const opened = main => /جارٍ التحقق من الجلسة…|Checking session…/.test(main);
const back = { ar: "العودة إلى اللوحة", en: "Back to dashboard" };

for (const lang of ["ar", "en"]) {
  test(`/vendor leads to the stored home, which keeps its own checks (${lang})`, async () => {
    const first = async (who, query) => {
      const found = await visit(who, "/vendor" + query, lang);
      assert.deepEqual([found.hops[0].status, found.hops[1].at], [307, "/vendor/home" + query]);
      return found;
    };
    for (const query of ["", `?store=${store}`, `?store=${store}&lang=${lang}`]) {
      const { at, main } = await first("vendor", query);
      assert.equal(new URL(at, origin).searchParams.get("store"), store);
      assert.ok(opened(main), "the stored home: " + main);
    }
    const { main } = await first("bothStores", "");
    for (const id of [store, other]) assert.ok(main.includes(`href="/vendor/home?tab=home&amp;store=${id}"`), "the choice of " + id);
    const chosen = (await first("bothStores", `?store=${other}&lang=${lang}`)).main;
    assert.ok(opened(chosen), chosen);

    // A store that does not exist, one of somebody else, and what is no store at all: never another store instead.
    for (const [who, query] of [["vendor", `?store=${unknown}`], ["vendor", `?store=${other}`], ["vendor", "?store=%21"], ["vendor", `?store=${store}&store=${store}`],
      ["withoutOrders", ""], ["withoutOrders", `?store=${store}`], ["shopper", ""], ["shopper", `?store=${store}`], ["shopper", `?store=${unknown}`]]) {
      const page = await first(who, query);
      assert.ok(page.main.includes(refused[lang]) && !opened(page.main), who + query);
    }
    for (const id of [store, unknown]) {
      const { at } = await first("nobody", "?store=" + id), page = new URL(at, origin);
      assert.deepEqual([page.pathname, page.searchParams.get("next")], ["/sign-in", `/vendor/home?tab=home&store=${id}`]);
    }
  });

  test(`with messages switched off everybody reads the same words, and a way back to the stored home (${lang})`, async () => {
    for (const [query, home] of [["", ""], [`?lang=${lang}`, `?lang=${lang}`], [`?lang=${lang}&store=${store}&chat=c-1`, `?store=${store}&lang=${lang}`],
      [`?store=${unknown}`, `?store=${unknown}`]]) {
      const pages = [];
      for (const who of Object.keys(cookies)) {
        const { hops, main } = await visit(who, "/vendor/conversations" + query, lang);
        assert.equal(hops.length, 1);
        pages.push(main);
      }
      assert.ok(pages[0].includes(`lang="${lang}"`) && pages[0].includes(closed[lang]));
      assert.ok(pages[0].includes(`<a href="/vendor/home${home.replaceAll("&", "&amp;")}">${back[lang]}</a>`), pages[0]);
      assert.equal(new Set(pages).size, 1, "nobody learns more than a stranger");
    }
    await visit("vendor", `/vendor/home?store=${store}&lang=${lang}`, lang);
  });
}

test("with messages switched on the stored inbox opens", async t => {
  process.env.SOUQAK_MESSAGES = "1";
  t.after(() => { delete process.env.SOUQAK_MESSAGES; });
  const { main } = await visit("vendor", `/vendor/conversations?store=${store}&lang=en`);
  const list = 'aria-label="List of chats"';
  assert.ok(main.includes(list));
  for (const [who, words] of [["nobody", "Your session has ended."], ["shopper", "You do not have the right to do this."], ["withoutOrders", "You do not have the right to do this."]]) {
    const page = await visit(who, `/vendor/conversations?store=${store}&lang=en`);
    assert.ok(page.main.includes(words) && !page.main.includes(list), who);
  }
});

test("a database that does not answer brings no samples either", async t => {
  const working = globalThis.souqakDatabase;
  t.after(() => { globalThis.souqakDatabase = working; delete process.env.SOUQAK_MESSAGES; });
  globalThis.souqakDatabase = Promise.reject(Error("no answer"));
  globalThis.souqakDatabase.catch(() => {});
  for (const on of [false, true]) {
    if (on) process.env.SOUQAK_MESSAGES = "1";
    await visit("vendor", "/vendor");
    assert.ok((await visit("vendor", "/vendor/conversations?lang=en")).main.includes(on ? "This did not work just now" : closed.en));
  }
});

test("chats that answer closed although the database is set bring no samples", async t => {
  const working = globalThis.souqakDatabase;
  t.after(() => { globalThis.souqakDatabase = working; delete process.env.SOUQAK_MESSAGES; });
  globalThis.souqakDatabase = Promise.resolve(null);
  process.env.SOUQAK_MESSAGES = "1";
  assert.ok((await visit("vendor", "/vendor/conversations?lang=en")).main.includes(closed.en));
});

test("without a database both samples stay as they are, whatever the switch says", async t => {
  const { SOUQAK_DATABASE_URL: url } = process.env, working = globalThis.souqakDatabase;
  t.after(() => { process.env.SOUQAK_DATABASE_URL = url; globalThis.souqakDatabase = working; delete process.env.SOUQAK_MESSAGES; });
  delete process.env.SOUQAK_DATABASE_URL;
  delete globalThis.souqakDatabase;
  for (const on of [false, true]) {
    if (on) process.env.SOUQAK_MESSAGES = "1";
    for (const [address, frame] of [[`/vendor?store=${store}&lang=en`, frames.dashboard], [`/vendor/conversations?store=${store}&lang=en`, frames.chats]]) {
      const answer = await fetch(origin + address, { redirect: "manual" });
      assert.equal(answer.status, 200);
      assert.ok((await answer.text()).includes(frame), address);
    }
  }
});
