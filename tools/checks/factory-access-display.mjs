// What the connected Factory pages show while access is checked again, and after it ends.
// After a build or with --dev, run through tools/app-local.mjs on an unused loopback port.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const name = { ar: "منتج محمي تجريبي", en: "Protected sample product" };
const needs = "Synthetic protected requirement";
const denied = { ar: "لا يمكنك عرض طلبات هذا المصنع.", en: "You can’t view requests for this factory." };

export default async function check({ origin, as, addPerson }) {
  const [{ id: request }] = await as(null, `INSERT INTO manufacturing.requests
    (merchant_id, status, sent_at, factories, category, product_type, quantity, speed, packaging, requirements)
    VALUES ('test-three','sent',now(),ARRAY['test-one'],$1,$1,12,'normal','basic',$2) RETURNING id`, [name, needs]);
  const offers = [];
  for (let day = 1; day <= 20; day++) {
    // One request can be offered to a factory once, so the others are copies.
    const [{ id }] = day === 1 ? [{ id: request }] : await as(null, `INSERT INTO manufacturing.requests
      (merchant_id, status, sent_at, factories, category, product_type, quantity, speed, packaging, requirements)
      SELECT merchant_id, status, sent_at, factories, category, product_type, quantity, speed, packaging, requirements
      FROM manufacturing.requests WHERE id=$1 RETURNING id`, [request]);
    const [offer] = await as(null, `INSERT INTO manufacturing.offers (request_id, factory_id, factory, status, sent_at)
      VALUES ($1,'test-one','{}','new',$2) RETURNING id`, [id, `2026-12-${String(day).padStart(2, "0")}T09:00:00Z`]);
    offers.push(offer.id);
  }
  const [opened] = offers;
  const home = "/factory/home?view=protected&store=test-one&tab=";
  // Each page with something that only a person with access may see on it.
  const pages = {
    request: [`${home}requests&request=${opened}`, "#factory-request-specifications, #factory-request-timeline, main table"],
    list: [`${home}requests`, "main table"],
    overview: [`${home}home`, "main dl"],
    notices: [`${home}notifications`, "main ul"],
  };
  const browser = await chromium.launch();
  const failures = [];
  const shots = process.env.SOUQAK_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });

  async function run(lang, width) {
    const person = await addPerson(`factoryDisplay${lang}${width}`);
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,'test-one',true,$2)",
      [person.accountId, ["factory.request.read", "factory.request.quote"]]);
    await as(null, `SELECT souqak.notify('factory.request.new', $1,
      business => 'test-one', permission => 'factory.request.read', vals => '{"number":"1001"}')`, [opened]);
    const member = change => as(null, `UPDATE souqak.memberships SET ${change} WHERE user_id=$1`, [person.accountId]);
    const store = active => as(null, "UPDATE souqak.stores SET active=$1 WHERE id='test-one'", [active]);
    const refusals = {
      "ended membership": [() => member("active=false"), () => member("active=true")],
      "ended read right": [() => member("permissions='{factory.request.quote}'"),
        () => member("permissions='{factory.request.read,factory.request.quote}'")],
      "closed store": [() => store(false), () => store(true)],
    };

    const context = await browser.newContext({
      viewport: { width, height: width === 1366 ? 900 : 844 }, isMobile: width === 390, hasTouch: width === 390,
    });
    await context.addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    page.setDefaultNavigationTimeout(150_000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (["error", "warning"].includes(message.type()) && /hydrat/i.test(message.text())) errors.push(message.text());
    });
    // The recheck is the only POST of these pages: let it pass, wait or fail.
    let answer = "pass", release = () => {};
    await page.route("**/factory/home**", async route => {
      if (route.request().method() === "POST") {
        if (answer === "fail") return route.abort();
        if (answer === "hold") await new Promise(done => { release = done; });
      }
      await route.continue().catch(() => {});
    });
    const main = page.locator("main");
    const checking = main.getByText(lang === "ar" ? "جارٍ التحقق من الجلسة…" : "Checking session…", { exact: true });

    await page.goto(origin + pages.list[0]);
    await page.locator("#email").fill(person.email);
    await page.locator("#password").fill(person.password);
    await page.locator("#password").press("Enter");
    await expect(page).toHaveURL(url => url.pathname === "/factory/home", { timeout: 90_000 });

    async function test(title, work) {
      try { await work(); }
      catch (error) { failures.push(`${lang} ${width} ${title}: ${String(error.message).split("\n")[0]}`); }
      release(); release = () => {}; answer = "pass";
    }
    const shoot = async state => {
      if (shots) await page.screenshot({ caret: "initial", path: `${shots}/${state}-${lang}-${width}.png` });
    };
    /** Sends one event and answers what is still there right after it. */
    const left = (event, selector) => page.evaluate(([event, selector]) => {
      window.dispatchEvent(event === "pagehide" ? new PageTransitionEvent(event, { persisted: true }) : new Event(event));
      return [...document.querySelectorAll(selector)].map(element => element.id || element.tagName);
    }, [event, selector]);

    for (const [view, [address, selector]] of Object.entries(pages)) {
      const content = page.locator(selector).first();
      async function open() {
        await page.goto(origin + address);
        await expect(content).toBeVisible();
      }
      await test(`${view}: valid return`, async () => {
        await open();
        const before = await content.innerText();
        answer = "hold";
        assert.deepEqual(await left("focus", selector), [], "protected content stayed during the recheck");
        await expect(checking).toHaveCount(1);
        await shoot(`${view}-checking`);
        answer = "pass"; release();
        await expect(content).toBeVisible();
        assert.equal(await content.innerText(), before);
        await shoot(`${view}-ready`);
        await expect(checking).toHaveCount(0);
      });
      await test(`${view}: failed recheck and retry`, async () => {
        await open();
        answer = "fail";
        await left("focus", selector);
        await expect(main.getByRole("alert")).toBeVisible();
        await expect(page.locator(selector)).toHaveCount(0);
        await shoot(`${view}-failed`);
        answer = "pass";
        const retry = main.getByRole("button", { name: lang === "ar" ? "إعادة المحاولة" : "Retry", exact: true });
        assert.ok((await retry.boundingBox()).height >= 44, "Retry is too small to tap");
        await retry.click();
        await expect(content).toBeVisible();
      });
      for (const [reason, [end, restore]] of Object.entries(refusals)) await test(`${view}: ${reason}`, async () => {
        await open();
        await end();
        try {
          answer = "hold";
          assert.deepEqual(await left("focus", selector), [], "protected content stayed during the recheck");
          answer = "pass"; release();
          await expect(main.getByRole("alert")).toHaveText(denied[lang], { timeout: 15_000 });
          await expect(page.locator(selector)).toHaveCount(0);
          await expect(main).not.toContainText(name[lang]);
          await expect(main).not.toContainText(needs);
          if (reason === "closed store") await shoot(`${view}-refused`);
        } finally { await restore(); }
      });
      await test(`${view}: leaving`, async () => {
        await open();
        assert.deepEqual(await left("pagehide", selector), [], "protected content stayed for a history snapshot");
      });
    }

    await test("list: the place is kept", async () => {
      await page.goto(origin + pages.list[0]);
      const row = page.locator(`#factory-request-row-${offers[2]}`);
      await row.focus();
      await row.scrollIntoViewIfNeeded();
      const top = await page.evaluate(() => scrollY);
      await left("focus", "main table");
      await expect(row).toBeFocused();
      assert.equal(await page.evaluate(() => scrollY), top);
    });
    await test("request: a draft keeps its text and focus", async () => {
      await page.goto(origin + pages.request[0]);
      await page.getByTestId("factory-quote-start").click();
      const total = page.getByLabel(lang === "ar" ? "إجمالي العرض (ر.س)" : "Total quote amount (SAR)", { exact: true });
      await total.fill("78.25");
      await left("focus", "main table");
      await expect(total).toHaveValue("78.25");
      await expect(total).toBeFocused();
    });
    await test("list: closed store without a return to the window", async () => {
      await page.clock.install();
      await page.goto(origin + pages.list[0]);
      await expect(page.locator("main table")).toBeVisible();
      await store(false);
      try {
        await page.clock.fastForward(61_000);
        await expect(main.getByRole("alert")).toHaveText(denied[lang], { timeout: 15_000 });
        await expect(page.locator("main table")).toHaveCount(0);
      } finally { await store(true); }
    });
    if (errors.length) failures.push(`${lang} ${width} page errors: ${errors.join(" | ")}`);
    await context.close();
    console.log(`Finished Factory access display · ${lang} · ${width}`);
  }

  try {
    // One after another, because closing the store reaches every open page of it.
    for (const lang of ["ar", "en"]) for (const width of [1366, 390]) await run(lang, width);
  } finally {
    await browser.close();
  }
  assert.deepEqual(failures, []);
}
