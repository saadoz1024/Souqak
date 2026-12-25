// The shipping settings (V043) and the shipping companies (V037 to V042) of a store, in a real browser.
//   node tools/app-local.mjs 3150 tools/checks/shipping.mjs          (after a build)
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_STEPS=<pattern> runs only such cases. Every journey has a store of its own.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { addSetting, readSettings, saveSetting, simulatedCarrierCheck, testCarrier } from "../../lib/server/store-settings.ts";
import { launch, settle } from "../frames/gallery.mjs";
import { smallPresses } from "./supplier-browser.mjs";

const out = process.env.SOUQAK_SHOTS, wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
const settings = "/vendor/settings/shipping", companies = settings + "/companies";
const words = {
  needsZone: ["يحتاج متجرك إلى منطقة نشطة واحدة على الأقل قبل افتتاحه.", "Your store needs at least one active zone before it opens."], notSet: ["غير محددة", "Not set"], days: ["3 - 5 أيام", "3 - 5 days"],
  save: ["حفظ إعدادات الشحن", "Save shipping settings"], saved: ["حُفظت إعدادات الشحن.", "The shipping settings are saved."], nothing: ["لا توجد تغييرات لحفظها.", "There is nothing new to save."],
  wrongDays: ["اكتب عددًا من 0 إلى 90، لا يقل عن الأول.", "Write a number from 0 to 90, not below the first."], stale: ["غيّرها شخص آخر قبل أن تحفظ.", "Someone else changed this before you saved."],
  newZone: ["منطقة جديدة", "New zone"], saveZone: ["حفظ المنطقة", "Save the zone"], zoneSaved: ["حُفظت المنطقة: ", "The zone is saved: "], zoneGone: ["حُذفت المنطقة: ", "The zone is deleted: "], editZone: ["تعديل المنطقة: ", "Edit the zone: "],
  noCity: ["اختر المدينة أو اكتبها.", "Choose or type a city."], twice: ["توصل إلى هذا المكان بالفعل.", "You deliver to this place already."], rest: ["بقية المدن", "All other cities"], riyadh: ["الرياض", "Riyadh"],
  deleteZone: ["حذف المنطقة", "Delete the zone"], yesZone: ["نعم، احذف المنطقة", "Yes, delete the zone"], keep: ["لا، أبقها", "No, keep it"], last: ["هذه آخر منطقة نشطة.", "This is your last active zone."],
  active: ["نشطة", "Active"], inactive: ["غير نشطة", "Inactive"], setup: ["تحتاج إعداد", "Needs setup"], allZones: ["عرض جميع المناطق (6)", "View all zones (6)"],
  look: ["يمكنك الاطلاع فقط.", "You can only look at this."], denied: ["ليس لديك إذن لرؤية الشحن في هذا المتجر.", "You do not have permission to see the shipping of this store."], choose: ["اختر المتجر", "Choose the store"],
  failed: ["تعذّر تحميل إعدادات الشحن الآن.", "The shipping settings could not be loaded just now."], again: ["حاول مرة أخرى", "Try again"],
  apart: ["سوقك غير مربوط بأي شركة شحن بعد.", "Souqak is not connected to any shipping company yet."], none: ["لم تضف شركة شحن بعد.", "You have not added a shipping company yet."],
  add: ["إضافة شركة شحن", "Add a company"], next: ["التالي", "Next"], saveCompany: ["حفظ الشركة", "Save the company"], dhl: ["دي إتش إل", "DHL"], custom: ["شركة أخرى", "Another company"], taken: ["أضفتها من قبل", "Added already"],
  number: ["اكتب رقم الحساب: من 4 إلى 60", "Write the account number: 4 to 60"], honest: ["لم نتصل بالشركة", "we did not contact the company"], back: ["العودة إلى الشركات", "Back to the companies"], name: ["اكتب اسم الشركة.", "Write the name of the company."],
  flat: ["سعر ثابت", "Flat price"], price: ["18 ر.س", "18 SAR"], added: ["أُضيفت الشركة إلى متجرك.", "The company is added to your store."], use: ["تفعيل الشركة: ", "Use the company: "], off: ["أُوقفت الشركة: ", "The company is turned off: "],
  noMatch: ["لا توجد شركات مطابقة.", "No matching companies."], editCompany: ["تعديل الشركة: ", "Edit the company: "], deleteCompany: ["حذف الشركة", "Delete the company"], yesCompany: ["نعم، احذف الشركة", "Yes, delete the company"], companyGone: ["حُذفت الشركة: ", "The company is deleted: "],
};
const good = result => { if (!result.ok) throw Error("Test shipping: " + JSON.stringify(result)); return result.value; };

export default async function check({ origin, people, as, addPerson, database }) {
  if (out) mkdirSync(out, { recursive: true });
  await Promise.all([settings, companies, "/sign-in", "/api/account/sign-in", "/api/vendor/store/none/zones"].map(path => fetch(origin + path, { redirect: "manual" }).then(answer => answer.text())));
  const browser = await launch(), sessions = new Map(), failures = [], together = [], alone = [];
  let passed = 0;

  /** A store of our own with its owner, who has the same name. `write` false: this person may only look. */
  async function shop(name, { zones = [], rules, carriers = [], write = true } = {}) {
    await as(null, "INSERT INTO souqak.stores VALUES ($1,true)", [name]);
    const { accountId } = await addPerson(name, { [name]: "all" });
    const [{ permissions }] = await as(null, "SELECT permissions FROM souqak.memberships WHERE user_id=$1 AND merchant_id=$2", [accountId, name]);
    const owner = { accountId, merchantId: name, memberships: [{ userId: accountId, merchantId: name, active: true, permissions }],
      query: (sql, values) => database.query({ personId: accountId, businessId: name }, sql, values), transaction: work => database.transaction({ personId: accountId, businessId: name }, work) };
    for (const zone of zones) good(await addSetting(owner, "zone", randomUUID(), { country: "SA", ...zone }));
    if (rules) good(await saveSetting(owner, "shipping", name, "0", rules));
    for (const { checked, ...carrier } of carriers) {
      const row = good(await addSetting(owner, "carrier", randomUUID(), carrier));
      if (checked) good(await testCarrier(owner, row.id, row.revision, simulatedCarrierCheck));
    }
    if (!write) await as(null, "UPDATE souqak.memberships SET permissions=array_remove(permissions,'vendor.shipping.write') WHERE user_id=$1", [accountId]);
    return { accountId, read: async kind => good(await readSettings(owner, kind)).rows };
  }
  const full = {
    zones: [["Riyadh", 2500], ["جدة", 3000], ["Dammam", 0], ["Abha", 4550], ["Tabuk", 5000, false], [null, 6000]].map(([city, priceMinor, active = true]) => ({ city, priceMinor, active })),
    rules: { freeFromMinor: 20000, maxGrams: 2500, daysFrom: 3, daysTo: 5, confirmFirst: true, notifyCustomer: false },
    carriers: [{ company: "dhl", active: true, accountNumber: "ACC-12345", checked: true }, { company: "smsa", active: true, accountNumber: "12" }, { company: "custom", nameAr: "توصيل الحي", nameEn: "Local delivery", phone: "+966501234567", pricing: "flat", flatMinor: 1800, active: false }],
  };
  await shop("ship-none");
  await shop("ship-full", full);
  const looker = await shop("ship-look", { zones: full.zones.slice(0, 1), carriers: full.carriers.slice(0, 1), write: false });
  for (const store of ["ship-two-a", "ship-two-b"]) await as(null, "INSERT INTO souqak.stores VALUES ($1,true)", [store]);
  await addPerson("ship-two", { "ship-two-a": "all", "ship-two-b": "all" });

  async function enter(name) {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + settings);
    await page.waitForURL(url => url.pathname === "/sign-in" && url.search === "?next=" + encodeURIComponent(settings), { timeout: 60_000 });
    await settle(page);
    await page.fill("#email", people[name].email);
    await page.fill("#password", people[name].password);
    await page.press("#password", "Enter");
    await page.waitForURL(url => url.pathname === settings, { timeout: 60_000 });
    const cookies = await context.cookies();
    await context.close();
    return cookies;
  }
  /** Sign in once for each person: five tries a minute are allowed. */
  const session = name => { if (!sessions.has(name)) sessions.set(name, enter(name)); return sessions.get(name); };
  async function open(name, lang, width, address) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...(await session(name)).filter(one => one.name !== "souqak-lang"), { name: "souqak-lang", value: lang, url: origin }]);
    const page = await context.newPage(), errors = [], sent = [], n = lang === "ar" ? 0 : 1, main = page.locator("main"), dialog = page.getByRole("dialog");
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    page.on("request", request => { if (request.method() === "POST" && request.url().includes("/api/vendor/store/")) sent.push(new URL(request.url()).pathname.split("/")[5] + " " + (request.postDataJSON()?.action ?? "save")); });
    await page.goto(origin + address);
    const say = (key, more = "") => words[key][n] + more, button = (key, more) => page.getByRole("button", { name: say(key, more), exact: true });
    return { context, page, errors, sent, main, dialog, n, say, button, says: (key, more) => page.getByText(say(key, more)).first().waitFor(), focus: id => page.waitForFunction(id => document.activeElement?.id === id, id),
      holds: (id, value) => page.waitForFunction(([id, value]) => document.getElementById(id)?.value === value, [id, value]),
      // For a moment after a window opens or closes, a press on what comes to lie there does not count.
      press: async (key, more) => { await page.waitForTimeout(1000); await button(key, more).click(); } };
  }
  const shot = (page, name) => out && page.screenshot({ path: `${out}/${name}.png`, fullPage: true });

  /** Nothing may say that a company is connected, except the sentence that says that none is. */
  const honest = async (page, n) => assert.doesNotMatch((await page.locator("main").innerText()).replaceAll(words.apart[n], ""), /connected|متصل|مربوط/i);
  async function healthy(page, errors, width) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main section, main li, main dialog[open] form")].flatMap(box => {
      const edge = box.getBoundingClientRect();
      return [...box.querySelectorAll("*")].filter(e => e.checkVisibility() && !e.closest("[class*=spoken], input") && (e.getBoundingClientRect().left < edge.left - 1 || e.getBoundingClientRect().right > edge.right + 1)).map(e => e.textContent || e.tagName);
    })), [], "nothing reaches out of its box");
    if (width < 1100) {
      // For a moment after a window opens or closes no press gets through (components/store/question.ts), and an open window lies over the page.
      await page.waitForFunction(() => !document.documentElement.hasAttribute("data-hold"));
      assert.deepEqual(await page.evaluate(smallPresses, await page.locator("main dialog[open]").count() ? "main dialog[open]" : "main"), [], "a press lands on at least 44 x 44 px");
    }
    assert.deepEqual((await new AxeBuilder({ page }).include("main").analyze()).violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 140)), []);
    assert.deepEqual(errors, []);
  }
  const add = (list, id, work) => wanted.test(id) && list.push([id, work]);

  for (const lang of ["ar", "en"]) {
    for (const width of [1440, 1280, 1024, 768, 390, 360]) for (const name of ["ship-none", "ship-full"]) add(together, `${name.slice(5)}-${lang}-${width}`, async () => {
      const filled = name === "ship-full";
      for (const address of [settings, companies]) {
        const { context, page, errors, main, dialog, n, says, button, holds } = await open(name, lang, width, address), label = `${name}-${address === settings ? "settings" : "companies"}-${lang}-${width}`;
        // A person with one store is taken to it.
        await page.waitForURL(origin + address + "?store=" + name);
        await settle(page);
        await shot(page, label);
        assert.equal(await page.locator("html").getAttribute("dir"), n ? "ltr" : "rtl");
        // The box above the companies has the three colours of a notice (docs/DESIGN-SYSTEM.md).
        if (address === companies) assert.deepEqual(await main.locator("[class*=facts]").evaluateAll(all => all.map(one => getComputedStyle(one)).map(({ color, backgroundColor, borderTopColor }) => [color, backgroundColor, borderTopColor])),
          [["rgb(107, 83, 16)", "rgb(254, 252, 232)", "rgb(236, 217, 160)"]], "the box has the colours of a notice");
        if (address === settings) {
          assert.equal(await main.getByText(words.needsZone[n]).count(), filled ? 0 : 1, "a store without an active zone hears it");
          await says(filled ? "days" : "notSet");
          if (filled) {
            for (const pair of [["free-from", "200"], ["weight", "2.5"], ["days-from", "3"], ["days-to", "5"]]) await holds(...pair);
            assert.equal(await main.locator("#zone-list li").count(), 5);
            await button("allZones").click();
            assert.equal(await main.locator("#zone-list li").count(), 6);
            // The box is narrow beside the settings. A country in two or three lines makes the rows jump.
            assert.deepEqual(await main.locator("#zone-list li div > span").evaluateAll(all => all.filter(one => one.offsetHeight > 1.5 * parseFloat(getComputedStyle(one).lineHeight)).map(one => `${one.textContent}: ${one.offsetHeight} px high`)), [], "every country on one line");
            assert.ok((await main.locator("#zone-list li").last().innerText()).includes(words.rest[n]), "the other cities stand last");
          }
        } else {
          await says("apart");
          if (!filled) await says("none");
          else for (const [row, state] of [["dhl", "active"], [null, "inactive"], [null, "setup"]]) assert.equal(await main.getByRole("row").filter({ hasText: row ? words[row][n] : "" }).getByText(words[state][n], { exact: true }).count(), 1, state);
        }
        await honest(page, n);
        await healthy(page, errors, width);
        await button(address === settings ? "newZone" : "add").click();
        await dialog.waitFor();
        await settle(page);
        await shot(page, label + "-window");
        await healthy(page, errors, width);
        await context.close();
      }
    });

    for (const width of [1440, 390]) {
      add(together, `looking-${lang}-${width}`, async () => {
        for (const address of [settings, companies]) {
          const { context, page, errors, main, says } = await open("ship-look", lang, width, address + "?store=ship-look");
          await says("look");
          await settle(page);
          assert.equal(await main.getByRole("button").count() + await main.getByRole("switch").count(), 0, "nothing to change with");
          if (address === settings) assert.equal(await main.locator("input:not([readonly])").count(), 0);
          await healthy(page, errors, width);
          // The server refuses by itself, whatever the page shows.
          const answer = await page.evaluate(async account => { const back = await fetch("/api/vendor/store/ship-look/zones", { method: "POST", headers: { "Content-Type": "application/json", "X-Souqak-Account": account }, body: JSON.stringify({ key: crypto.randomUUID(), zone: { country: "SA", city: "Jeddah", priceMinor: 100, active: true } }) }); return [back.status, (await back.json()).error]; }, looker.accountId);
          assert.deepEqual([answer, (await looker.read("zone")).length], [[403, "denied"], 1]);
          await context.close();
        }
      });

      add(together, `settings-${lang}-${width}`, async () => {
        const me = `ship-settings-${lang}-${width}`, { read } = await shop(me), address = settings + "?store=" + me;
        const { context, page, errors, sent, main, dialog, n, say, button, says, focus, holds, press } = await open(me, lang, width, address), zones = main.locator("#zone-list li");
        await says("needsZone");
        await settle(page);
        await page.fill("#days-from", "5");
        await page.fill("#days-to", "3");
        await button("save").click();
        await says("wrongDays");
        await focus("days-to");
        assert.deepEqual(sent, [], "wrong days are not sent");
        for (const [id, value] of [["free-from", "٢٠٠"], ["weight", "2.5"], ["days-from", "3"], ["days-to", "5"]]) await page.fill("#" + id, value);
        await says("days");
        const other = await open(me, lang, 1440, address);
        await settle(other.page);
        await button("save").dblclick();
        await says("saved");
        assert.deepEqual(sent, ["shipping save"], "two quick presses save once");
        await page.reload();
        for (const pair of [["free-from", "200"], ["weight", "2.5"], ["days-from", "3"], ["days-to", "5"]]) await holds(...pair);
        await settle(page);
        await button("save").click();
        await says("nothing");
        assert.equal(sent.length, 1);
        // The other window still has the empty form. It hears of the change, and sees it.
        await other.page.fill("#weight", "4");
        await other.button("save").click();
        await other.says("stale");
        await other.holds("free-from", "200");
        await other.context.close();
        const [rules] = await read("shipping");
        assert.deepEqual([rules.freeFromMinor, rules.maxGrams, rules.daysFrom, rules.daysTo, rules.confirmFirst, rules.notifyCustomer], [20000, 2500, 3, 5, false, true]);

        // A zone. The answer to the first one gets lost, so the page looks it up.
        sent.length = 0;
        await press("newZone");
        await dialog.waitFor();
        await press("saveZone");
        await says("noCity");
        await focus("zone-city");
        const city = page.locator("#zone-city");
        await city.pressSequentially(["ريا", "riy"][n]);
        await dialog.getByRole("option").first().waitFor();
        await city.press("ArrowDown");
        await city.press("Enter");
        await holds("zone-city", say("riyadh"));
        await page.fill("#zone-price", "25");
        await page.route("**/api/vendor/store/*/zones", async route => { await route.fetch(); await route.abort(); }, { times: 1 });
        await button("saveZone").dblclick();
        await says("zoneSaved", say("riyadh"));
        errors.length = 0;
        assert.deepEqual([sent, (await read("zone")).length, await zones.count()], [["zones save"], 1, 1], "one zone, although the answer was lost");
        assert.equal(await main.getByText(say("needsZone")).count(), 0);
        // The same city in the other language is the same place.
        await press("newZone");
        await city.fill(words.riyadh[1 - n]);
        await city.press("Escape");
        assert.ok(await dialog.isVisible(), "Escape closes the list and not the window");
        await page.fill("#zone-price", "30");
        await press("saveZone");
        await says("twice");
        await focus("zone-city");
        assert.equal(sent.length, 1, "it is not sent");
        await dialog.locator("label", { hasText: say("rest") }).click();
        await page.fill("#zone-price", "40");
        await press("saveZone");
        await says("zoneSaved", say("rest"));
        // Change it, switch it off and on, then delete it with its question.
        for (const [price, state] of [["30", "inactive"], ["35.50", "active"]]) {
          await press("editZone", say("riyadh"));
          await page.fill("#zone-price", price);
          await dialog.getByRole("switch").click();
          await press("saveZone");
          await zones.first().getByText(say(state), { exact: true }).waitFor();
          assert.ok((await zones.first().innerText()).includes(price));
        }
        await press("editZone", say("riyadh"));
        await press("deleteZone");
        const question = page.locator("dialog[open]").last();
        await question.getByText(["40 ر.س", "40 SAR"][n]).waitFor();
        assert.equal(await page.evaluate(() => document.activeElement.textContent), say("keep"), "the safe answer has the keyboard's place");
        await shot(page, `ship-zone-delete-${lang}-${width}`);
        await press("yesZone");
        await says("zoneGone", say("riyadh"));
        assert.deepEqual((await read("zone")).map(({ city, priceMinor }) => [city, priceMinor]), [[null, 4000]]);
        await press("editZone", say("rest"));
        await press("deleteZone");
        await says("last");
        await press("keep");
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        assert.equal((await read("zone")).length, 1, "nothing goes without a yes");
        await healthy(page, errors, width);
        await context.close();
      });

      add(together, `companies-${lang}-${width}`, async () => {
        const me = `ship-companies-${lang}-${width}`, own = "توصيل النور", { read } = await shop(me);
        const { context, page, errors, sent, main, dialog, n, say, button, says, focus, press } = await open(me, lang, width, companies + "?store=" + me);
        const row = name => main.getByRole("row").filter({ hasText: name }), choice = key => dialog.locator("label", { hasText: say(key) });
        await says("none");
        await settle(page);
        await press("add");
        await choice("dhl").click();
        await press("next");
        await page.fill("#account-number", "12");
        await press("saveCompany");
        await says("number");
        await focus("account-number");
        assert.deepEqual(sent, [], "a number that cannot be one is not sent");
        await page.fill("#account-number", "ACC-12345");
        await button("saveCompany").dblclick();
        await says("honest");
        assert.deepEqual(sent, ["carriers save", "carriers test"]);
        await honest(page, n);
        await shot(page, `ship-company-saved-${lang}-${width}`);
        await healthy(page, errors, width);
        await press("back");
        await row(say("dhl")).getByText(say("active"), { exact: true }).waitFor();
        // A company of the store's own, with one price for every zone.
        await press("add");
        assert.ok(await choice("dhl").locator("input").isDisabled(), "a company is added once");
        await says("taken");
        await choice("custom").click();
        await press("next");
        await press("saveCompany");
        await says("name");
        await page.fill("#company-name", own);
        await page.fill("#company-phone", "050 123 4567");
        await choice("flat").click();
        await page.fill("#company-amount", "18");
        await press("saveCompany");
        await says("added");
        await press("back");
        await row(own).getByText(say("price")).waitFor();
        await page.waitForTimeout(1000);
        await main.getByRole("switch", { name: say("use", own) }).click();
        await says("off", own);
        await page.reload();
        await row(own).getByText(say("inactive"), { exact: true }).waitFor();
        await settle(page);
        await main.getByRole("button", { name: say("inactive", " (1)"), exact: true }).click();
        assert.deepEqual([await row(own).count(), await row(say("dhl")).count()], [1, 0]);
        await main.getByRole("searchbox").fill("zzz");
        await says("noMatch");
        await main.getByRole("searchbox").fill("");
        await honest(page, n);
        await healthy(page, errors, width);
        const saved = (await read("carrier")).find(({ company }) => company === "custom");
        assert.deepEqual([saved.nameAr, saved.phone, saved.pricing, saved.flatMinor, saved.active, saved.chosenBy], [own, "+966501234567", "flat", 1800, false, "customer"]);
        await press("editCompany", own);
        await press("deleteCompany");
        await press("yesCompany");
        await says("companyGone", own);
        assert.deepEqual((await read("carrier")).map(({ company }) => company), ["dhl"]);
        await context.close();
      });
    }

    add(together, `notices-${lang}`, async () => {
      // No store, the store of somebody else, and two stores.
      for (const [name, address, key] of [["shopper", settings, "denied"], ["vendor", companies + "?store=ship-full", "denied"], ["ship-two", companies, "choose"]]) {
        const { context, page, errors, main, says } = await open(name, lang, 390, address);
        await says(key);
        await settle(page);
        if (key === "choose") assert.deepEqual(await main.locator("li a").evaluateAll(all => all.map(one => one.getAttribute("href")).sort()), ["ship-two-a", "ship-two-b"].map(store => companies + "?store=" + store));
        assert.equal(await main.locator("input").count(), 0);
        await healthy(page, errors, 390);
        await context.close();
      }
    });
    // This stops the settings for everybody, so nothing else runs beside it.
    add(alone, `failed-${lang}`, async () => {
      await session("ship-full");
      await as(null, "ALTER FUNCTION souqak.read_settings RENAME TO read_settings_away");
      let opened;
      try {
        opened = await open("ship-full", lang, 390, settings + "?store=ship-full");
        await opened.says("failed");
      } finally { await as(null, "ALTER FUNCTION souqak.read_settings_away RENAME TO read_settings"); }
      await opened.main.getByRole("link", { name: opened.say("again") }).click();
      await opened.holds("free-from", "200");
      await opened.context.close();
    });
  }
  assert.ok(together.length + alone.length, "no case has such a name");

  async function run([id, work]) {
    try { await work(); passed++; console.log("ok   " + id); } catch (error) { failures.push(id); console.log("FAIL " + id + "\n     " + error.message.split("\n").slice(0, 9).join("\n     ") + "\n     " + error.stack.match(/shipping\.mjs:\d+/g)?.[0]); }
  }
  try {
    await Promise.all([1, 2, 3].map(async () => { for (let one; (one = together.shift());) await run(one); }));
    for (const one of alone) await run(one);
  } finally { await browser.close(); }
  console.log(`${passed} of ${passed + failures.length} passed`);
  assert.deepEqual(failures, []);
}
