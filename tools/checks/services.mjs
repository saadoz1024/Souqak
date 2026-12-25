// The services of a vendor, their lists and the commission page, in a real browser.
//   node tools/app-local.mjs 3150 tools/checks/services.mjs          (after a build)
// SOUQAK_SHOTS=<folder> keeps pictures of what failed. SOUQAK_STEPS=<pattern> runs only such cases. The switches are set here, for
// this process only. Every person, store, model and company is invented.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { launch, settle } from "../frames/gallery.mjs";

export const flip = (names, on) => { for (const name of names) if (on) process.env[name] = "1"; else delete process.env[name]; };

/** What the two checks of this task share: stores, one sign-in for each person, windows, and four windows at a time. */
export async function kit({ origin, people, as, addPerson }) {
  const out = process.env.SOUQAK_SHOTS, wanted = new RegExp(process.env.SOUQAK_STEPS ?? ""), browser = await launch();
  const sessions = new Map(), failures = [];
  let passed = 0;
  if (out) mkdirSync(out, { recursive: true });

  async function shop(name, without = []) {
    await as(null, "INSERT INTO souqak.stores VALUES ($1,true)", [name]);
    const { accountId } = await addPerson(name, { [name]: "all" });
    for (const right of without) await as(null, "UPDATE souqak.memberships SET permissions=array_remove(permissions,$2) WHERE user_id=$1", [accountId, right]);
  }
  async function enter(name) {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + "/vendor/services");
    await page.waitForURL(url => url.pathname === "/sign-in" && url.searchParams.get("next")?.startsWith("/vendor/services"), { timeout: 60_000 });
    await settle(page);
    await page.fill("#email", people[name].email);
    await page.fill("#password", people[name].password);
    await page.press("#password", "Enter");
    await page.waitForURL(url => url.pathname === "/vendor/services" && url.searchParams.get("store") === name, { timeout: 60_000 });
    const cookies = await context.cookies();
    await context.close();
    return cookies;
  }
  const session = name => { if (!sessions.has(name)) sessions.set(name, enter(name)); return sessions.get(name); };

  /** One case in a window of its own. `who` null: nobody is signed in. */
  const visit = (name, who, path, steps, { lang = "en", width = 1440 } = {}) => async () => {
    if (!wanted.test(name)) return;
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" }), errors = [];
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    try {
      await context.addCookies([...who ? await session(who) : [], { name: "souqak-lang", value: lang, url: origin }]);
      await page.goto(origin + path, { timeout: 60_000 });
      await settle(page);
      await steps(page);
      assert.deepEqual(errors, [], "errors on the page");
      passed++;
    } catch (error) {
      failures.push(`${name}: ${error.message.split("\n").slice(0, 5).join(" | ")}`);
      if (out) await page.screenshot({ path: `${out}/${name}.png`, fullPage: true }).catch(() => {});
    } finally { await context.close(); }
  };
  /** The right direction, nothing sideways, and nothing for axe to say. */
  async function sound(page, lang) {
    assert.equal(await page.locator("html").getAttribute("dir"), lang === "ar" ? "rtl" : "ltr");
    assert.equal(await page.locator("h1").count(), 1);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the page scrolls sideways");
    const { violations } = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(violations.map(({ id, nodes }) => id + " " + nodes[0]?.html.slice(0, 120)), []);
  }
  const looks = (name, who, path, ready) => ["ar", "en"].flatMap(lang => [1440, 390].map(width => visit(`look-${name}-${lang}-${width}`, who, path, async page => {
    await page.locator(ready).first().waitFor();
    await sound(page, lang);
  }, { lang, width })));
  const all = async cases => { const rest = [...cases]; await Promise.all(Array.from({ length: 4 }, async () => { for (let one; (one = rest.shift());) await one(); })); };
  async function end() {
    await browser.close();
    console.log(`${passed} passed, ${failures.length} failed`);
    if (failures.length) throw Error(failures.join("\n"));
    assert.ok(passed, "no case ran");
  }
  return { shop, visit, looks, all, end };
}
export const sees = (page, text) => page.getByText(text).first().waitFor({ timeout: 15_000 });

const switches = ["SOUQAK_SERVICES", "SOUQAK_AFFILIATES", "SOUQAK_BOOKING"], start = "/vendor/services", at = "?store=svc-own";
export const provider = (as, id, kind, name, more = {}) => {
  const row = { id, kind, name: { ar: "تجربة " + name, en: "Test " + name }, summary: { ar: "وصف مخترع", en: "Invented summary" }, listed: true, ...more }, names = Object.keys(row);
  return as(null, `INSERT INTO souqak.service_providers (${names}) VALUES (${names.map((_, index) => "$" + (index + 1))})`, Object.values(row).map(value => typeof value === "object" ? JSON.stringify(value) : value));
};

export default async function check(app) {
  const { as } = app, { shop, visit, looks, all, end } = await kit(app);
  await shop("svc-own");
  await shop("svc-none", ["vendor.service.read", "vendor.affiliate.read"]);
  await shop("svc-look", ["vendor.affiliate.write", "vendor.coupon.write"]);

  flip(switches, false);
  await all([
    visit("off-start", "svc-own", start + at, async page => assert.equal(await page.getByText("Not open yet", { exact: true }).count(), 4)),
    ...["/model", "/affiliate", "/bookings"].map(path => visit("off" + path.replace("/", "-"), "svc-own", start + path + at, page => sees(page, "This service is not open yet."))),
  ]);
  flip(switches, true);
  await all([
    visit("empty-start", "svc-own", start + at, async page => { await sees(page, "No company, model or influencer has been added yet."); assert.equal(await page.getByText("Nobody yet").count(), 3); }),
    ...["company", "model", "influencer"].map(kind => visit("empty-" + kind, "svc-own", `${start}/${kind}${at}`, async page => {
      await sees(page, `No ${kind === "company" ? "marketing company" : kind} has been added yet.`);
      assert.equal(await page.locator("#service-search").count(), 0);
    })),
  ]);

  for (let number = 1; number <= 13; number++) await provider(as, "svc-model-" + number, "model", `Model ${String(number).padStart(2, "0")}`);
  await provider(as, "svc-hidden", "model", "Hidden", { listed: false });
  await provider(as, "svc-company", "company", "Company", { featured: true, city: { ar: "الرياض", en: "Riyadh" }, experience_years: 2 });
  await provider(as, "svc-influencer", "influencer", "Influencer", { links: { youtube: "https://www.youtube.com/@invented-channel" } });
  const cards = page => page.locator("main li h3");
  await all([
    visit("out", null, start + "/model" + at, page => page.waitForURL(url => url.pathname === "/sign-in" && url.searchParams.get("next") === start + "/model" + at)),
    visit("denied", "svc-none", start + "?store=svc-none", page => sees(page, "does not have permission to open this page")),
    visit("other-store", "svc-none", start + at, page => sees(page, "does not have permission to open this page")),
    visit("featured", "svc-own", start + at, async page => { await sees(page, "13 listed"); await page.getByRole("link", { name: "View details: Test Company" }).click(); await page.waitForURL("**/company/svc-company**"); await sees(page, "2 years"); }),
    visit("paging", "svc-own", start + "/model" + at, async page => {
      assert.equal(await cards(page).count(), 12);
      await page.getByRole("link", { name: "Next" }).click();
      await sees(page, "Page 2 of 2");
      assert.equal(await cards(page).count(), 1);
    }),
    visit("beyond", "svc-own", start + "/model" + at + "&page=99", page => sees(page, "Nobody is on this page.")),
    visit("search", "svc-own", start + "/model" + at, async page => {
      await page.fill("#service-search", "Model 07");
      await page.press("#service-search", "Enter");
      await sees(page, "Results: 1");
      assert.deepEqual(await cards(page).allTextContents(), ["Test Model 07"]);
      await page.goto(page.url().replace(/search=[^&]*/, "search=Hidden"));
      await sees(page, "Nothing matches your search.");
    }),
    ...["model/svc-hidden", "model/svc-company", "models"].map(path => visit("missing-" + path.replace("/", "-"), "svc-own", `${start}/${path}${at}`, page => sees(page, "There is no such page"))),
    visit("rate-look", "svc-look", start + "/affiliate?store=svc-look", async page => { await sees(page, "You can only look at the percentage."); assert.equal(await page.locator("#rate, #coupon-code").count(), 0); }),
    visit("rate", "svc-own", start + "/affiliate" + at, async page => {
      const save = page.getByRole("button", { name: "Save the commission" }), other = await page.context().newPage();
      await sees(page, "Nothing is counted yet.");
      await page.fill("#rate", "4"); await save.click(); await sees(page, "Write a whole number from 5 to 30.");
      await page.fill("#rate", "15"); await save.click(); await sees(page, "The commission is saved.");
      await other.goto(page.url()); await sees(other, "Saved percentage: 15%");
      await other.fill("#rate", "10"); await other.getByRole("button", { name: "Save the commission" }).click(); await sees(other, "Saved percentage: 10%");
      await page.fill("#rate", "20"); await save.click(); await sees(page, "Someone else changed this"); await sees(page, "Saved percentage: 10%");
      assert.equal(await page.inputValue("#rate"), "20");
    }),
    visit("code", "svc-own", start + "/affiliate" + at, async page => {
      const make = page.getByRole("button", { name: "Create the discount code" }), day = new Date(Date.now() + 864e5 * 3).toISOString().slice(0, 10);
      await make.click(); assert.equal(await page.locator("[id^=coupon-][id$=-wrong]").count(), 5);
      for (const [name, value] of Object.entries({ name: "Invented", code: "TESTCODE1", value: "20", startsOn: day, endsOn: day })) await page.fill("#coupon-" + name, value);
      await make.dblclick(); await sees(page, "is saved as a draft");
      const kept = () => as(null, "SELECT state FROM souqak.coupons WHERE merchant_id='svc-own'", []);
      assert.deepEqual((await kept()).map(({ state }) => state), ["draft"]);
      await page.waitForTimeout(900); // A press right after the double click belongs to it.
      await page.getByRole("button", { name: "Start the code" }).click(); await sees(page, "is started and works");
      assert.deepEqual((await kept()).map(({ state }) => state), ["active"]);
    }),
    ...looks("start", "svc-own", start + at, "#featured"), ...looks("list", "svc-own", start + "/model" + at, "#service-search"),
    ...looks("commission", "svc-own", start + "/affiliate" + at, "#link"), ...looks("company", "svc-own", start + "/company/svc-company" + at, "#facts"),
  ]);
  await end();
}
