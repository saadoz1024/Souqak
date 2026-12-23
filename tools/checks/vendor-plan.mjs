// Choosing a plan and opening the store, in a real browser.
//   node tools/app-local.mjs 3150 tools/checks/vendor-plan.mjs          (after a build)
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_STEPS=<pattern> runs only such cases. The two journeys change the same
// people, so each needs an app of its own: "^journey-ar", "^journey-en" and "^(plan|denied|failed)".
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { readyStore } from "../../tests/fixtures/ready-store.mjs";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
const words = {
  title: ["اختر باقتك", "Choose your plan"], basic: ["اختر الأساسية", "Choose Basic"], plus: ["اختر المتقدمة", "Choose Plus"], mine: ["هذه باقتك", "This is your plan"],
  year: ["سنوي", "Yearly"], none: ["السعر لم يُحدَّد بعد", "Price not set yet"], open: ["افتح المتجر", "Open the store"], ready: ["متجرك جاهز للافتتاح", "Your store is ready to open"],
  yes: ["نعم، افتح المتجر", "Yes, open the store"], no: ["ليس الآن", "Not now"], opened: ["متجرك مفتوح للمتسوقين.", "Your store is open to shoppers."],
  denied: ["ليس لديك إذن لرؤية هذه الصفحة", "You do not have permission for this page"], publish: ["انشر أول منتج", "Publish your first product"],
  lost: ["انقطع الاتصال", "The connection broke"], unsure: ["لم نستطع التأكد", "We could not confirm"], comes: ["اخترتها", "Already chosen"], stay: ["ابقَ على الأساسية", "Stay on Basic"], moved: ["تنتقل إلى باقة", "You move to the"],
};

export default async function check({ origin, people, as, database }) {
  if (out) mkdirSync(out, { recursive: true });
  await Promise.all(["/vendor/plan", "/vendor/start", "/sign-in", "/api/account/sign-in"].map(path => fetch(origin + path, { redirect: "manual" }).then(answer => answer.text())));
  const browser = await launch(), sessions = new Map(), failures = [], cases = [];
  let passed = 0;
  async function enter(name) {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + "/vendor/plan");
    await page.waitForURL(url => url.pathname === "/sign-in" && url.search === "?next=%2Fvendor%2Fplan", { timeout: 60_000 });
    await settle(page);
    await page.fill("#email", people[name].email);
    await page.fill("#password", people[name].password);
    await page.press("#password", "Enter");
    await page.waitForURL(url => url.pathname.startsWith("/vendor/"), { timeout: 60_000 });
    const cookies = await context.cookies();
    await context.close();
    return cookies;
  }
  const session = name => { if (!sessions.has(name)) sessions.set(name, enter(name)); return sessions.get(name); };
  async function open(name, lang, width, address = "/vendor/plan") {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...(await session(name)).filter(one => one.name !== "souqak-lang"), { name: "souqak-lang", value: lang, url: origin }]);
    const page = await context.newPage(), errors = [], sent = [], n = lang === "ar" ? 0 : 1, main = page.locator("main");
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    page.on("request", request => request.method() !== "GET" && sent.push(new URL(request.url()).pathname.replace(/a-[0-9a-f-]{36}$/, "…")));
    await page.goto(origin + address);
    return { context, page, errors, sent, main, n, button: key => main.getByRole("button", { name: words[key][n], exact: true }), says: key => main.getByText(words[key][n]).first().waitFor() };
  }
  const shot = (page, name) => out && page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  async function healthy(page, errors, width) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main section, main li, main section > div")].flatMap(box => {
      const edge = box.getBoundingClientRect();
      return [...box.querySelectorAll("*")].filter(e => e.checkVisibility() && !e.closest(".spoken, figure, dialog") && (e.getBoundingClientRect().left < edge.left - 1 || e.getBoundingClientRect().right > edge.right + 1)).map(e => e.textContent || e.tagName);
    })), [], "nothing reaches out of its box");
    if (width < 500) assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main a, main button, main label")].filter(e => e.checkVisibility() && (e.getBoundingClientRect().height < 43.5 || e.getBoundingClientRect().width < 43.5)).map(e => e.textContent)), [], "at least 44 px");
    assert.deepEqual((await new AxeBuilder({ page }).include("main").analyze()).violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 140)), []);
    assert.deepEqual(errors, []);
  }
  const add = (id, work) => wanted.test(id) && cases.push([id, work]);

  for (const lang of ["ar", "en"]) {
    for (const width of [1440, 1280, 1024, 768, 390, 360]) add(`plan-${lang}-${width}`, async () => {
      const { context, page, errors, main, says, n } = await open("applicantDraft", lang, width);
      await says("title");
      await settle(page);
      await shot(page, `plan-${lang}-${width}`);
      assert.equal(await main.getByText(words.none[n]).count(), 2, "no price is invented, and none is called free");
      assert.equal(await page.locator("html").getAttribute("dir"), n ? "ltr" : "rtl");
      await healthy(page, errors, width);
      await context.close();
    });
    add(`denied-${lang}`, async () => {
      const { context, page, errors, says } = await open("applicantMore", lang, 390, "/vendor/plan?store=wood-approve");
      await says("denied");
      await healthy(page, errors, 390);
      await context.close();
    });
  }

  for (const [lang, width] of [["ar", 1440], ["en", 390]]) add(`journey-${lang}-${width}`, async () => {
    const plansOf = async store => (await as(null, "SELECT count(*)::int AS n FROM money.invoices WHERE merchant_id=$1", [store]))[0].n;
    {
      // Before the approval, from Home and back.
      const { context, page, errors, sent, main, button, n } = await open("applicantDraft", lang, width, "/vendor/start");
      await main.locator('a[href="/vendor/plan"]').click();
      await page.waitForURL("**/vendor/plan");
      await main.getByText(words.year[n]).click();
      await settle(page);
      await button("plus").dblclick();
      await page.waitForURL("**/vendor/start");
      assert.deepEqual(sent, ["/api/applications/…"], "two quick presses choose once");
      const row = main.locator('a[href="/vendor/plan"]');
      await row.waitFor();
      assert.match(await row.innerText(), [/المتقدمة[\s\S]*تمت/, /Plus[\s\S]*Done/][n]);
      await row.click();
      await button("mine").waitFor();
      assert.ok(await button("mine").isDisabled() && await main.getByRole("radio", { name: words.year[n] }).isChecked());
      await settle(page);
      await shot(page, `plan-chosen-${lang}-${width}`);
      await healthy(page, errors, width);
      await context.close();
    }
    const store = "wood-approve", home = "/vendor/start?store=" + store, me = "applicantApproved", make = await readyStore({ as, database }, people[me].accountId, store);
    await make.website();
    await make.draft();
    const { context, page, errors, sent, main, button, says, n } = await open(me, lang, width, home);
    await main.getByRole("heading", { name: words.publish[n], exact: true }).waitFor();
    assert.ok(await button("open").isDisabled(), "a draft does not open a store");
    await make.publish();
    await make.shipping();

    // The answer gets lost on its way back. After reloading, the page shows what was saved.
    await page.goto(origin + "/vendor/plan?store=" + store);
    await page.route("**/api/business/plan/*", async route => { await route.fetch(); await route.abort(); }, { times: 1 });
    await button("basic").focus();
    await page.keyboard.press("Enter");
    await says("lost");
    await shot(page, `plan-lost-${lang}-${width}`);
    errors.length = 0;
    await main.getByRole("alert").getByRole("button").click();
    await button("mine").waitFor();
    assert.equal(await plansOf(store), 1);
    // Another plan waits until the time of this one is over.
    await button("plus").click();
    await page.waitForURL("**" + home);
    await page.goto(origin + "/vendor/plan?store=" + store);
    await says("moved");
    assert.ok(await button("comes").isDisabled() && await button("stay").isEnabled(), "what comes is not offered again, and the way back is");
    await settle(page);
    await shot(page, `plan-moves-${lang}-${width}`);
    await healthy(page, errors, width);
    assert.equal(await plansOf(store), 1, "a change makes no second invoice today");
    await button("stay").click();
    await page.waitForURL("**" + home);
    await page.goto(origin + "/vendor/plan?store=" + store);
    await button("mine").waitFor();
    assert.equal(await main.getByText(words.moved[n]).count(), 0, "the change is taken back");

    // Every step is done. Opening asks first.
    await page.goto(origin + home);
    await says("ready");
    await settle(page);
    await shot(page, `open-ready-${lang}-${width}`);
    await healthy(page, errors, width);
    const visible = async () => (await as(null, "SELECT count(*)::int AS n FROM souqak.open_shops WHERE id=$1", [store]))[0].n, dialog = page.getByRole("dialog");
    sent.length = 0;
    await button("open").focus();
    await page.keyboard.press("Enter");
    await dialog.waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.textContent), words.no[n], "the safe answer has the keyboard's place");
    await shot(page, `open-asking-${lang}-${width}`);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await page.evaluate(() => document.activeElement.textContent), words.open[n], "the keyboard goes back");
    await page.waitForTimeout(1000);
    await button("open").dblclick();
    await page.waitForTimeout(1000);
    assert.ok(await dialog.isVisible(), "a double click only asks");
    await dialog.getByRole("button", { name: words.no[n] }).click();
    await page.waitForTimeout(1000);
    assert.deepEqual([sent, await visible()], [[], 0], "nothing was sent yet");

    // The connection breaks before the server hears of it: the page does not say that it is open.
    await page.route("**/api/vendor/opening/*", route => route.abort(), { times: 1 });
    await button("open").click();
    await page.waitForTimeout(1000);
    await dialog.getByRole("button", { name: words.yes[n] }).click();
    await says("unsure");
    assert.equal(await visible(), 0);
    errors.length = sent.length = 0;
    await page.waitForTimeout(1000);
    await button("open").click();
    await page.waitForTimeout(1000);
    await dialog.getByRole("button", { name: words.yes[n] }).dblclick();
    await says("opened");
    assert.deepEqual([sent, await visible()], [["/api/vendor/opening/" + store], 1], "opened once");
    await settle(page);
    await shot(page, `open-done-${lang}-${width}`);
    assert.equal(await button("open").count(), 0);
    await healthy(page, errors, width);
    await context.close();
  });
  assert.ok(cases.length, "no case has such a name");

  async function run([id, work]) {
    try { await work(); passed++; console.log("ok   " + id); } catch (error) { failures.push(id); console.log("FAIL " + id + "\n     " + error.message.split("\n").slice(0, 9).join("\n     ") + "\n     " + error.stack.match(/vendor-plan\.mjs:\d+/g)?.[0]); }
  }
  const last = cases.filter(([id]) => id.startsWith("journey")), first = cases.filter(one => !last.includes(one));
  try {
    await Promise.all([1, 2, 3].map(async () => { for (let one; (one = first.shift());) await run(one); }));
    for (const one of last) await run(one);
  } finally { await browser.close(); }
  console.log(`${passed} of ${passed + failures.length} passed`);
  assert.deepEqual(failures, []);
}
