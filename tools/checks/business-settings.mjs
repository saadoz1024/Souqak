// /factory/settings and /investor/settings with their three tabs, and the Notifications tab of /supplier/settings, in a real browser.
// After `next build`:
//   node tools/app-local.mjs 3172 tools/checks/business-settings.mjs
// The settings of the check stand in supplier-browser.mjs. What a supplier writes about itself is in tools/checks/supplier-tabs.mjs.
import assert from "node:assert/strict";
import { readProfile } from "../../lib/server/business-profile.ts";
import { addFactories } from "../../tests/fixtures/factory-people.mjs";
import { openBrowser, widths } from "./supplier-browser.mjs";

const all = ["factory.profile.read", "factory.profile.write", "factory.profile.list"];
/** Every page that is drawn: who opens it, its name in the tab, and its heading. */
const screens = {
  factory: ["maker", "/factory/settings?store=fab-one", ["إعدادات المصنع", "Factory settings"], ["إعدادات المصنع", "Factory settings"]],
  "factory-notices": ["maker", "/factory/settings?store=fab-one&tab=notifications", ["إعدادات المصنع", "Factory settings"], ["الإشعارات", "Notifications"]],
  "factory-security": ["maker", "/factory/settings?store=fab-one&tab=security", ["إعدادات المصنع", "Factory settings"], null],
  "supplier-notices": ["buyer", "/supplier/settings?store=ask-one&tab=notifications", ["إعدادات المتجر", "Store settings"], ["الإشعارات", "Notifications"]],
  investor: ["fund", "/investor/settings?store=fund-check", ["الإعدادات", "Settings"], ["بياناتك", "Your details"]],
  "investor-notices": ["fund", "/investor/settings?store=fund-check&tab=notifications", ["الإعدادات", "Settings"], ["الإشعارات", "Notifications"]],
  "investor-security": ["fund", "/investor/settings?store=fund-check&tab=security", ["الإعدادات", "Settings"], null],
};

export default async function check({ origin, as, addPerson, database }) {
  const world = await addFactories({ as, database });
  let made = 0;
  /** A new person with a business of their own. Nothing is written about it yet. */
  async function owner(kind, rights, id = `${kind}-${++made}`, name = id) {
    const person = world.people[name] = await addPerson(name);
    await as(null, "INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,$2,'Invented Works')", [id, kind]);
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [person.accountId, id, rights]);
    return name;
  }
  await owner("investor", ["investor.store.read"], "fund-check", "fund");
  /** What is stored, read with the app's own function. */
  const stored = async (name, id = name) => {
    const { accountId } = world.people[name], identity = { personId: accountId, businessId: id };
    const answer = await readProfile({ accountId, merchantId: id, memberships: [{ userId: accountId, merchantId: id, active: true, permissions: all }],
      query: (sql, values) => database.query(identity, sql, values), transaction: work => database.transaction(identity, work) }, "factory");
    assert.ok(answer.ok, JSON.stringify(answer));
    return { ...answer.value.fields, listed: answer.value.listed };
  };

  const { open, rest, sound, shot, run } = await openBrowser({ origin, world });
  const cases = {}, main = at => at.page.getByRole("main"), press = (at, name) => main(at).getByRole("button", { name, exact: true });
  const says = (at, words) => main(at).getByText(words, { exact: true }).first().waitFor(), box = (at, id) => at.page.locator("#business-" + id);
  const field = (at, id) => box(at, id).evaluate(input => (input.getAttribute("aria-describedby") ?? "").split(" ").map(id => document.getElementById(id)?.textContent ?? "").join(" "));
  const saved = at => main(at).getByRole("status").filter({ hasText: /^(Saved|تم الحفظ)$/ }).waitFor();
  /** Counts what the page sends to change something. */
  const writes = ({ page }, path) => { const sent = []; page.on("request", request => request.method() !== "GET" && request.url().includes(path) && sent.push(request.method())); return sent; };
  /** `arrives`: the server saves it and only the answer is lost. */
  const lose = ({ page }, path, arrives) => {
    let first = true;
    return page.route(url => url.pathname.includes(path), async route => {
      if (!first || route.request().method() === "GET") return route.continue();
      first = false;
      if (arrives) await route.fetch();
      await route.abort();
    });
  };
  const expected = ({ errors }) => { assert.ok(errors.splice(0).every(line => /Failed to load resource/.test(line)), "only the lost request"); };

  for (const [screen, [name, address, tab, heading]] of Object.entries(screens)) for (const width of widths) for (const [l, lang] of ["ar", "en"].entries())
    cases[`look-${screen}-${lang}-${width}`] = async () => {
      const at = await open(name, lang, width), { page } = at;
      await at.go(address);
      assert.equal(await page.locator("html").getAttribute("dir"), lang === "ar" ? "rtl" : "ltr");
      assert.equal(await page.title(), (lang === "ar" ? "سوقك | " : "Souqak | ") + tab[l]);
      if (heading) await main(at).getByRole("heading", { level: 1, name: heading[l], exact: true }).waitFor();
      // The open tab is marked, and each tab keeps the business.
      const tabs = page.getByRole("navigation", { name: ["أقسام الإعدادات", "Parts of the settings"][l] }).getByRole("link");
      const base = address.split("&")[0];
      assert.deepEqual(await tabs.evaluateAll(links => links.map(link => link.getAttribute("href"))), [base, base + "&tab=notifications", base + "&tab=security"]);
      assert.equal(await tabs.and(page.locator('[aria-current="page"]')).getAttribute("href"), address);
      if (screen.endsWith("notices")) {
        const cards = await main(at).locator('section:has(h2[id^="about-"])').evaluateAll(cards => cards.map(card => card.querySelectorAll('[role="switch"]').length));
        assert.ok(cards.length > 0 && cards.every(count => count > 0), "no empty card of notices: " + cards);
      }
      // Each side sets its alerts in its own settings, never in the vendor's.
      if (screen.endsWith("security")) assert.equal(await main(at).getByRole("link", { name: ["إعدادات التنبيهات", "Alert settings"][l], exact: true }).getAttribute("href"), base + "&tab=notifications");
      assert.equal(await main(at).getByText(/NaN|undefined|null|\[object/).count(), 0);
      await shot(page, `settings-${screen}-${lang}-${width}`, true);
      await sound(page, width, "main");
      return at;
    };

  // ---- What a factory tells others. Presses are double clicks: the second one must not reach the opposite button.
  cases["factory-one-language"] = async () => {
    const name = await owner("factory", all), at = await open(name, "en"), { page } = at, sent = writes(at, "/profile/");
    await at.go(`/factory/settings?store=${name}`);
    const agree = press(at, "Agree to be listed"), why = page.locator("#visible-why");
    assert.ok(await agree.isDisabled());
    for (const part of ["City", "Capabilities", "Production time", "Minimum order"]) assert.ok((await why.innerText()).includes(part), part);
    await box(at, "nameAr").fill("");
    await box(at, "nameEn").fill("Invented Works Two");
    await box(at, "city").fill("Riyadh");
    await box(at, "minimum").fill("54");
    await box(at, "leadDays").fill("20");
    await box(at, "capabilities").fill("Invented sewing");
    await box(at, "capabilities").press("Enter");
    // Still in the box when it is saved: it counts as well.
    await box(at, "products").fill("Invented bags");
    assert.equal(await why.innerText(), "Save your changes first, then agree to be listed.");
    assert.ok(await agree.isDisabled(), "not before it is saved");
    await press(at, "Save changes").dblclick();
    await saved(at);
    assert.equal(sent.length, 1, "saved once");
    const both = words => ({ ar: words, en: words });
    let now = await stored(name);
    assert.deepEqual([now.name, now.city, now.leadDays, now.minimumUnits, now.capabilities, now.products, now.listed],
      [both("Invented Works Two"), { ar: "الرياض", en: "Riyadh" }, 20, 54, [both("Invented sewing")], [both("Invented bags")], false]);

    await agree.dblclick();
    await says(at, "Your factory is in the list now, and suppliers can find it.");
    await rest(page);
    assert.equal((await stored(name)).listed, true, "the second press did not stop it");
    // A listed factory that changes something is out of the list, and is told so.
    await box(at, "city").fill("Jeddah");
    await press(at, "Save changes").click();
    await main(at).getByText(/Your changes are saved and your factory is no longer in the list\./).waitFor();
    now = await stored(name);
    assert.deepEqual([now.city, now.listed], [{ ar: "جدة", en: "Jeddah" }, false]);
    await agree.click();
    await says(at, "Your factory is in the list now, and suppliers can find it.");
    await rest(page);
    await press(at, "Stop being listed").dblclick();
    await says(at, "Your factory is not in the list now.");
    await rest(page);
    assert.equal((await stored(name)).listed, false, "the second press did not list it again");
    return at;
  };
  cases["factory-wrong"] = async () => {
    const name = await owner("factory", all), at = await open(name, "en"), { page } = at, sent = writes(at, "/profile/");
    await at.go(`/factory/settings?store=${name}`);
    await box(at, "minimum").fill("1.5");
    await box(at, "leadDays").fill("400");
    await press(at, "Save changes").click();
    await says(at, "Enter a whole number from 1 to 10,000,000.");
    assert.match(await field(at, "leadDays"), /Enter a number of days from 1 to 365\./);
    await page.waitForFunction(() => document.activeElement?.id === "business-minimum");
    assert.equal(sent.length, 0, "nothing is sent");
    await sound(page, 1440, "main");
    return at;
  };
  for (const arrives of [true, false]) cases["factory-lost-" + (arrives ? "answer" : "request")] = async () => {
    const name = await owner("factory", all), at = await open(name, "en"), sent = writes(at, "/profile/");
    await at.go(`/factory/settings?store=${name}`);
    await lose(at, "/profile/", arrives);
    await box(at, "city").fill("Riyadh");
    await press(at, "Save changes").click();
    if (!arrives) {
      await main(at).getByRole("alert").filter({ hasText: /connection was lost/ }).waitFor();
      assert.equal(await box(at, "city").inputValue(), "Riyadh", "what was typed stays");
      await press(at, "Save changes").click();
    }
    await saved(at);
    expected(at);
    assert.equal(sent.length, arrives ? 1 : 2);
    assert.deepEqual((await stored(name)).city, { ar: "الرياض", en: "Riyadh" });
    return at;
  };
  cases["factory-reads-only"] = async () => {
    const name = await owner("factory", ["factory.profile.read"]), at = await open(name, "en");
    await at.go(`/factory/settings?store=${name}`);
    await says(at, "You can only read this. Ask the factory's owner for the right to change it.");
    await says(at, "Only the factory's owner, or someone they give the right to, can agree to be listed.");
    assert.ok(await box(at, "nameEn").isDisabled());
    // A button that never works is still read out by a screen reader.
    assert.deepEqual(await main(at).getByRole("button").allInnerTexts(), [], "nothing to press");
    return at;
  };

  // ---- Who may not come in
  for (const [side, right, who] of [["factory", "factory.request.read", "factory"], ["investor", "investor.compare", "investor account"]]) cases["denied-" + side] = async () => {
    const name = await owner(side, [right]), at = await open(name, "en");
    for (const tab of ["", "&tab=notifications", "&tab=security"]) {
      await at.go(`/${side}/settings?store=${name}${tab}`);
      await says(at, `You do not have the right to open this page. Ask the owner of the ${who} for it.`);
      assert.equal(await main(at).locator("form").count(), 0);
    }
    return at;
  };
  for (const side of ["factory", "investor"]) cases["guest-" + side] = async () => {
    const at = await open(null), { page } = at, address = `/${side}/settings?store=not-mine&tab=security`;
    await page.goto(origin + address);
    await page.waitForURL(url => url.pathname === "/sign-in");
    assert.equal(new URL(page.url()).searchParams.get("next"), address);
    return at;
  };

  // ---- The investor's own details
  cases["investor-person"] = async () => {
    const name = await owner("investor", ["investor.store.read"]), at = await open(name, "en"), { page } = at, sent = writes(at, "/api/account/profile"), part = id => page.locator("#person-" + id);
    await at.go(`/investor/settings?store=${name}`);
    await part("fullName").fill("Invented Investor");
    await part("country").selectOption("SA").catch(() => part("country").selectOption("sa"));
    await part("language").selectOption("en");
    await part("day").fill("29"); await part("month").selectOption({ label: "February" }); await part("year").fill("2001");
    await press(at, "Save changes").click();
    await page.locator("#person-birth-error").waitFor();
    assert.equal(sent.length, 0, "2001 had no 29 February, so nothing is sent");
    await part("year").fill("2000");
    await press(at, "Save changes").dblclick();
    await saved(at);
    assert.equal(sent.length, 1, "saved once");
    await page.reload();
    await at.ready();
    assert.deepEqual([await part("fullName").inputValue(), await part("language").inputValue(), await part("day").inputValue(), await part("year").inputValue()], ["Invented Investor", "en", "29", "2000"]);
    return at;
  };

  // ---- The notices: the same tab on all three sides
  for (const [side, rights, l] of [["supplier", ["supplier.profile.read"], 0], ["factory", ["factory.profile.read"], 1], ["investor", ["investor.store.read"], 0]]) cases["notices-" + side] = async () => {
    const name = await owner(side, rights), at = await open(name, ["ar", "en"][l]), { page } = at, sent = writes(at, "/api/notifications/settings"), save = main(at).locator("button[type=submit]");
    await at.go(`/${side}/settings?store=${name}&tab=notifications`);
    const first = main(at).locator('section:has(h2[id^="about-"]) [role="switch"]:enabled').first(), id = await first.getAttribute("id"), same = page.locator(`[id="${id}"]`);
    // What Souqak always sends cannot be switched off.
    for (const fixed of await main(at).locator('section:has(h2[id^="about-"]) [role="switch"]:disabled').all()) assert.ok(await fixed.isChecked());
    assert.ok(await same.isChecked());
    await same.uncheck();
    const row = main(at).locator("tbody tr").filter({ hasText: ["متوقف من الأعلى", "Switched off above"][l] });
    assert.equal(await row.count(), 1);
    assert.equal(await row.locator("input:enabled").count(), 0);
    // The same time twice is no pause. Nothing is sent.
    await page.locator("#quiet-on").check();
    await page.locator("#quiet-from").fill("22:00"); await page.locator("#quiet-to").fill("22:00");
    await save.click();
    await says(at, ["اختر وقتًا غير وقت البداية.", "Choose a time other than the start."][l]);
    assert.equal(sent.length, 0);
    await page.locator("#quiet-to").fill("07:00");
    // Its answer is lost. The page reads again and finds it saved.
    await lose(at, "/api/notifications/settings", true);
    await save.click();
    await saved(at);
    expected(at);
    assert.equal(sent.length, 1);
    await page.reload();
    await at.ready();
    assert.deepEqual([await same.isChecked(), await page.locator("#quiet-from").inputValue(), await page.locator("#quiet-to").inputValue()], [false, "22:00", "07:00"]);
    return at;
  };

  await run(cases);
}
