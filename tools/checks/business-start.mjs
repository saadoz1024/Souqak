// /supplier/start, /factory/start and /investor/start in a real browser: how an application stands, its documents, applying again.
// After `next build`:
//   SOUQAK_TEST_UPLOADS=1 node tools/app-local.mjs 3171 tools/checks/business-start.mjs
// Without SOUQAK_TEST_UPLOADS=1 no document is sent. The other settings stand in supplier-browser.mjs.
// The registering steps belong to tools/checks/vendor-register.mjs: here only their address is waited for. A database that does not
// answer is in tests/business-start.test.ts.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { startTitle } from "../../lib/business-start.ts";
import { saveApplication, sendApplication, startApplication } from "../../lib/server/applications.ts";
import { decideApplication } from "../../lib/server/staff.ts";
import { pdf } from "../../tests/file-samples.ts";
import { openBrowser, widths } from "./supplier-browser.mjs";

const kinds = ["supplier", "factory", "investor"], reasons = { ask: "المستند غير واضح. أرسل نسخة أوضح.", refuse: "لا ندعم هذا النشاط حاليًا." };
const steps = {
  person: { fullName: "Invented Applicant", phone: "+966500000000", language: "en" }, activities: ["home"],
  store: { name: "ورشة مخترعة", description: "وصف مخترع" },
  address: { country: "sa", postalCode: "12345", city: "Riyadh", buildingType: "office", fullAddress: "Example street 1" },
};
/** What the page says first in each state. */
const says = {
  none: { supplier: ["لم تقدّم طلبًا كمورّد بعد", "You have not applied as a supplier yet"], factory: ["لم تقدّم طلبًا كمصنع بعد", "You have not applied as a factory yet"], investor: ["لم تقدّم طلبًا كمستثمر بعد", "You have not applied as an investor yet"] },
  started: ["أكمل التسجيل", "Finish registering"], half: ["أكمل التسجيل", "Finish registering"],
  ready: ["أضف المستندات المطلوبة لإتمام مراجعة طلبك", "Add the documents required to review your application."],
  checking: ["تم إرسال طلبك", "Your request has been sent"], ask: ["طلبت سوقك تصحيحًا", "Souqak asked for a correction"],
  refuse: ["سبب عدم الموافقة على الطلب السابق", "Why the last application was not approved"], approve: ["وافقت سوقك على طلبك", "Souqak approved your application"],
};
const begins = { supplier: ["سجّل كمورّد", "Register as a supplier"], factory: ["سجّل كمصنع", "Register as a factory"], investor: ["سجّل كمستثمر", "Register as an investor"] };
const activity = "/vendor/register/activity", store = "/vendor/register/store", address = "/vendor/register/address";
/** Which of the four details are links, in the order of the page. */
const links = { started: kind => ["/vendor/register/account?kind=" + kind, null, null, null], half: () => [null, activity, store, null], ready: () => [null, activity, store, address], ask: () => [null, activity, store, address] };
const done = { started: 0, half: 2, ready: 4, checking: 4, ask: 4, refuse: 4, approve: 5 };

const good = result => { if (!result.ok) throw Error("Test application: " + JSON.stringify(result)); return result.value; };
/** One document, as the server saves it once the content is stored. There is no content here, only the file's name. */
async function addDocument({ query }) {
  const keys = [randomUUID(), randomUUID()], place = [null, "application-document", null];
  const ask = async (sql, values) => { const { answer } = (await query(sql, values)).rows[0]; assert.equal(answer.outcome, "ok", JSON.stringify(answer)); return answer; };
  await ask("SELECT souqak.begin_upload($1,$2,$3,$4,$5,1000) AS answer", [...keys, ...place]);
  return (await ask("SELECT souqak.finish_upload($1,$2,$3,$4,$5,$6,$7::jsonb) AS answer", [...keys, ...place, "f-" + randomUUID(),
    JSON.stringify({ name: "licence.pdf", mediaType: "application/pdf", width: null, height: null, bytes: 1000, sha256: "a".repeat(64) })])).file.id;
}

export default async function check({ origin, people, as, addPerson, applicants, uploads }) {
  const world = { people: { ...people } };
  let made = 0;
  /** A new invented person whose application stands at `state`. Answers their name. */
  async function applicant(kind, state) {
    const n = ++made, name = `${kind}-${state}-${n}`, person = world.people[name] = await addPerson(name), reach = applicants.reach(person.accountId);
    if (state === "none") return name;
    let mine = good(await startApplication(reach, kind));
    const save = async (step, value) => { mine = good(await saveApplication(reach, mine.id, mine.revision, step, value)); };
    const entered = Object.entries({ ...steps, store: { ...steps.store, link: "invented-" + n } }).slice(0, state === "started" ? 0 : state === "half" ? 2 : 4);
    for (const [step, value] of entered) await save(step, value);
    if (["started", "half", "ready"].includes(state)) return name;
    await save("documents", [await addDocument(reach)]);
    mine = good(await sendApplication(reach, mine.id, mine.revision));
    if (state !== "checking") good(await decideApplication(applicants.staff, mine.id, mine.revision, state, reasons[state]));
    return name;
  }
  /** Those who are only looked at. A case that changes something makes a person of its own. */
  const cast = {};
  for (const kind of kinds) for (const state of Object.keys(says)) cast[kind + state] = await applicant(kind, state);
  const account = name => world.people[name].accountId;
  const saved = name => as(null, "SELECT kind, status, steps FROM service_private.applications WHERE person = $1 ORDER BY status", [account(name)]);
  const shops = name => as(null, "SELECT merchant_id AS id, permissions FROM souqak.memberships WHERE user_id = $1", [account(name)]);

  const { open, sound, shot, firstBytes, run, sessions } = await openBrowser({ origin, world });
  const cases = {}, main = at => at.page.getByRole("main"), press = (at, name) => main(at).getByRole("button", { name, exact: true });
  const hrefs = at => main(at).locator("ol > li").evaluateAll(rows => rows.map(row => row.querySelector("a")?.getAttribute("href") ?? null));
  const text = (at, words) => main(at).getByText(words, { exact: true }).first().waitFor();
  const here = page => { const { pathname, search } = new URL(page.url()); return pathname + search; };
  /** An answer that did not arrive, or a refusal, is also an error in the browser's own list. Nothing else may stand there. */
  const expected = ({ errors }) => { assert.ok(errors.splice(0).every(line => /Failed to load resource/.test(line)), "only the refused request"); };

  Object.keys(says).forEach((state, s) => widths.forEach((width, w) => ["ar", "en"].forEach((lang, l) => {
    // The page is the same for all three, so each kind stands in a third of the pictures.
    const kind = kinds[(s + w + l) % 3];
    cases[`look-${state}-${lang}-${width}`] = async () => {
      const at = await open(cast[kind + state], lang, width), { page } = at;
      await at.go(`/${kind}/start`);
      assert.equal(await page.locator("html").getAttribute("dir"), lang === "ar" ? "rtl" : "ltr");
      assert.equal(await page.title(), (lang === "ar" ? "سوقك | " : "Souqak | ") + startTitle[kind][lang]);
      await text(at, (says[state][kind] ?? says[state])[l]);
      if (reasons[state]) await text(at, reasons[state]);
      if (state !== "none") {
        const rows = await hrefs(at), all = kind === "investor" ? 5 : 6;
        assert.deepEqual(rows.slice(0, 4), links[state]?.(kind) ?? [null, null, null, null]);
        assert.equal(rows.length, all);
        await text(at, lang === "ar" ? `تمت ${done[state]} من ${all}` : `${done[state]} of ${all} done`);
      }
      assert.equal(await main(at).getByText(/NaN|undefined|null/).count(), 0);
      if (state === "checking") assert.match(await main(at).getByText(["أُرسل في", "Sent on"][l]).innerText(), [/ \d{4}، \d\d:\d\d [صم]$/, / \d{4}, \d\d:\d\d [AP]M$/][l], "the comma of the language");
      const sides = await main(at).locator("section").evaluateAll(all => all.map(one => { const { left, right } = one.getBoundingClientRect(); return [Math.round(left), Math.round(right)]; }));
      for (const one of sides) assert.deepEqual(one, sides[0], "the cards stand one above the other, all as wide");
      await shot(page, `start-${state}-${kind}-${lang}-${width}`, true);
      await sound(page, width, "main");
      return at;
    };
  })));

  for (const [n, kind] of kinds.entries()) {
    const own = `/${kind}/start`, other = kinds[(n + 1) % 3], lang = n % 2 ? "en" : "ar", l = n % 2;
    cases["door-" + kind] = async () => {
      const at = await open(null, lang), { page } = at;
      await page.goto(origin + own + "?store=not-mine");
      await page.waitForURL(url => url.pathname === "/sign-in");
      assert.equal(here(page), "/sign-in?next=" + encodeURIComponent(own + "?store=not-mine"));
      return at;
    };
    // Two presses, once with the keyboard: one application. The page of another kind then names it.
    cases["begin-" + kind] = async () => {
      const name = await applicant(kind, "none"), at = await open(name, lang), { page } = at;
      await at.go(own);
      const button = press(at, begins[kind][l]), arrived = page.waitForURL(url => url.pathname + url.search === "/vendor/register/account?kind=" + kind, { waitUntil: "commit" });
      if (n === 2) { await button.focus(); await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); } else await button.dblclick();
      await arrived;
      assert.deepEqual((await saved(name)).map(({ kind, status }) => [kind, status]), [[kind, "draft"]]);
      await at.go(`/${other}/start`);
      await text(at, ["لديك طلب مفتوح من نوع آخر", "You have an open application of another kind"][l]);
      await main(at).getByRole("link", { name: ["افتح ذلك الطلب", "Open that application"][l] }).click();
      await page.waitForURL(url => url.pathname === own);
      await text(at, says.started[l]);
      return at;
    };
    // The refused person: the reason was looked at above. One new application, with the same details, on the same page.
    cases["again-" + kind] = async () => {
      const name = await applicant(kind, "refuse"), at = await open(name, lang);
      await at.go(own);
      await press(at, ["ابدأ طلبًا جديدًا", "Start a new application"][l]).dblclick();
      await text(at, says.ready[l]);
      assert.equal(here(at.page), own);
      const [draft, refused, ...more] = await saved(name);
      assert.deepEqual([draft.kind, draft.status, refused.kind, refused.status, more.length], [kind, "draft", kind, "refused", 0]);
      assert.deepEqual([draft.steps.activities, draft.steps.address, draft.steps.store.name], [refused.steps.activities, refused.steps.address, refused.steps.store.name]);
      assert.equal(draft.steps.documents, undefined);
      return at;
    };
    if (uploads) cases["send-" + kind] = async () => {
      const name = await applicant(kind, "ready"), at = await open(name, lang), { page } = at, visited = [];
      await at.go(own);
      page.on("framenavigated", frame => frame === page.mainFrame() && visited.push(new URL(frame.url()).pathname));
      const file = main(at).locator("ul > li").filter({ hasText: "invented-licence.pdf" });
      await main(at).locator("input[type=file]").setInputFiles([{ name: "invented-licence.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdf("invented-licence.pdf")) }]);
      await file.getByRole("button").first().waitFor();
      await uploads.scan();
      await page.reload();
      await file.waitFor();
      await press(at, ["إرسال الطلب", "Send request"][l]).dblclick();
      await text(at, says.checking[l]);
      assert.deepEqual([...new Set(visited)], [own], "never through a page of the vendor");
      assert.deepEqual((await saved(name)).map(({ status }) => status), ["submitted"]);
      return at;
    };
    cases["approved-" + kind] = async () => {
      const name = cast[kind + "approve"], at = await open(name, lang), [{ id, permissions }] = await shops(name), shop = "?store=" + encodeURIComponent(id);
      await at.go(own);
      assert.equal(await main(at).getByRole("link", { name: ["افتح لوحة التحكم", "Open your dashboard"][l] }).getAttribute("href"), `/${kind}/home${shop}`);
      const listing = (await hrefs(at))[5];
      if (kind === "investor") assert.equal(listing, undefined, "nobody looks for an investor");
      else {
        assert.ok(permissions.includes(kind + ".profile.read"), "the approval gives the right to the public profile");
        assert.equal(listing, `/${kind}/settings${shop}`);
        await text(at, ["أكمل ملفك العام، ثم وافق على الظهور.", "Complete your public profile, then agree to be listed."][l]);
      }
      // A business of somebody else says nothing about itself.
      const [{ id: foreign }] = await shops(cast[other + "approve"]);
      await at.go(`${own}?store=${encodeURIComponent(foreign)}`);
      await text(at, ["ليس لديك إذن لرؤية هذه الصفحة", "You do not have permission for this page"][l]);
      assert.ok(!(await main(at).innerText()).includes(foreign));
      return at;
    };
  }

  cases["begin-lost"] = async () => {
    const name = await applicant("supplier", "none"), at = await open(name, "en"), { page } = at;
    await at.go("/supplier/start");
    // The server saves it, and its answer never arrives.
    await page.route("**/api/applications", async route => { await route.fetch(); await route.abort(); }, { times: 1 });
    await press(at, begins.supplier[1]).click();
    await page.getByRole("alert").filter({ hasText: "The connection broke. Press again. It never makes two applications." }).waitFor();
    expected(at);
    await press(at, begins.supplier[1]).click();
    await page.waitForURL(url => url.pathname === "/vendor/register/account", { waitUntil: "commit" });
    assert.equal((await saved(name)).length, 1);
    return at;
  };
  cases["begin-ended"] = async () => {
    const name = await applicant("factory", "none"), at = await open(name, "en"), { page } = at;
    await at.go("/factory/start");
    await at.context.clearCookies({ name: /souqak-session/ });
    await press(at, begins.factory[1]).click();
    await page.waitForURL(url => url.pathname + url.search === "/sign-in?next=" + encodeURIComponent("/factory/start"));
    expected(at);
    assert.equal((await saved(name)).length, 0);
    return at;
  };
  cases["begin-other-account"] = async () => {
    const name = await applicant("investor", "none"), second = await applicant("investor", "none"), at = await open(name), { page } = at;
    await (await open(second)).context.close();
    await at.go("/investor/start");
    await at.context.addCookies(sessions.get(second));
    await press(at, begins.investor[0]).click();
    await page.getByRole("alert").filter({ hasText: "سُجّل الدخول الآن بحساب آخر في هذا المتصفح. حدّث الصفحة." }).waitFor();
    expected(at);
    assert.deepEqual([(await saved(name)).length, (await saved(second)).length], [0, 0]);
    return at;
  };
  // Two factories, and one that is closed. The right to the public profile is missing, so nothing is said about being listed.
  cases.businesses = async () => {
    const name = await applicant("factory", "none"), at = await open(name, "en"), { page } = at;
    for (const [id, active] of [["choice-one", true], ["choice-two", false]]) {
      await as(null, "INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,$2,'factory',$1)", [id, active]);
      await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [account(name), id, ["factory.request.read"]]);
    }
    await at.go("/factory/start");
    await text(at, "Choose the account");
    await main(at).getByRole("link", { name: "choice-one" }).click();
    await page.waitForURL(url => url.search === "?store=choice-one");
    await text(at, says.approve[1]);
    assert.equal((await hrefs(at)).length, 5);
    await at.go("/factory/start?store=choice-two");
    await text(at, "Your business is closed at the moment");
    return at;
  };
  cases["first-bytes"] = async () => {
    const at = await open(cast.factorychecking);
    assert.match(await firstBytes(at.context, "/factory/start"), /طلبك كمصنع/, "the heading comes before the database has answered");
    return at;
  };

  if (!uploads) console.log("not run: send-supplier, send-factory, send-investor (they need SOUQAK_TEST_UPLOADS=1)");
  await run(cases);
}
