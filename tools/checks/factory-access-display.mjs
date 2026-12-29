// What the connected Factory pages show while access is checked again, and after it ends.
// After a build or with --dev, run through tools/app-local.mjs on an unused loopback port.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { createCases, within } from "./cases.mjs";

const name = { ar: "منتج محمي تجريبي", en: "Protected sample product" };
const needs = "Synthetic protected requirement";
const factory = "Protected sample factory";
const draftNotes = "Synthetic protected draft";
const failed = { ar: "تعذّر تحميل طلبات التصنيع.", en: "Couldn’t load manufacturing requests." };
const denied = { ar: "لا يمكنك عرض طلبات هذا المصنع.", en: "You can’t view requests for this factory." };

/** Runs in the page: names what of the factory's data can be seen. */
function factoryTraces([factory, product, needs, draftNotes]) {
  const text = document.body.innerText, any = selector => document.querySelector(selector) !== null;
  const typed = [...document.querySelectorAll("input:not([type=hidden]), textarea")].map(field => field.value).join(" ");
  return Object.entries({
    name: text.includes(factory), product: text.includes(product), table: any("main table"),
    pages: any("main nav a[href]"), counts: any("main dl") && !any("#factory-request-specifications"),
    details: any("#factory-request-specifications, #factory-request-timeline") || text.includes(needs),
    notices: any("main ul") && !any("#factory-request-specifications"), older: any("main a[href*='before=']"),
    draft: any("main textarea, main [data-factory-protected]") || (text + typed).includes(draftNotes) || (text + typed).includes("78.25"),
  }).filter(([, seen]) => seen).map(([part]) => part);
}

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
  // Older ones, for a second page of the list with both page links, and of the notices.
  await as(null, `WITH made AS (INSERT INTO manufacturing.requests
      (merchant_id, status, sent_at, factories, category, product_type, quantity, speed, packaging, requirements)
      SELECT merchant_id, status, sent_at, factories, category, product_type, quantity, speed, packaging, requirements
      FROM manufacturing.requests, generate_series(1, 25) WHERE id=$1 RETURNING id)
    INSERT INTO manufacturing.offers (request_id, factory_id, factory, status, sent_at)
    SELECT id, 'test-one', '{}', 'new', timestamptz '2026-11-30T09:00:00Z' - row_number() OVER () * interval '1 hour' FROM made`, [request]);
  await as(null, "UPDATE souqak.stores SET label=$1 WHERE id='test-one'", [factory]);
  const home = "/factory/home?view=protected&store=test-one&tab=";
  // Each page with something that only a person with access may see on it.
  const pages = {
    request: [`${home}requests&request=${opened}`, "#factory-request-specifications, #factory-request-timeline, main table"],
    list: [`${home}requests`, "main table"],
    overview: [`${home}home`, "main dl"],
    notices: [`${home}notifications`, "main ul"],
  };
  // The same pages with everything on them that comes from the data.
  const filled = {
    request: [`${home}requests&page=2&request=${opened}`, ["name", "product", "table", "pages", "details"]],
    list: [`${home}requests&page=2`, ["name", "product", "table", "pages"]],
    overview: [`${home}home`, ["name", "counts"]],
    notices: [`${home}notifications`, ["name", "notices", "older"]],
  };
  /** What a first load needs from the database, the heading it keeps without that, and what comes back with it. */
  const loads = {
    request: [pages.request[0], "manufacturing.read_offer(text,uuid)", { ar: "طلبات التصنيع", en: "Manufacturing requests" },
      failed, "#factory-request-specifications"],
    list: [pages.list[0], "manufacturing.list_offers(text,jsonb)", { ar: "طلبات التصنيع", en: "Manufacturing requests" }, failed, "main table"],
    overview: [pages.overview[0], "manufacturing.list_offers(text,jsonb)", { ar: "لوحة المصنع", en: "Factory overview" }, failed, "main dl"],
    notices: [pages.notices[0], "souqak.list_notifications(text,text,text,timestamptz,uuid,integer)", { ar: "الإشعارات", en: "Notifications" },
      { ar: "تعذّر تحميل الإشعارات.", en: "Couldn’t load notifications." }, "main ul"],
  };
  const browser = await chromium.launch();
  const cases = createCases();
  const shots = process.env.SOUQAK_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });

  async function run(lang, width) {
    const person = await addPerson(`factoryDisplay${lang}${width}`);
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,'test-one',true,$2)",
      [person.accountId, ["factory.request.read", "factory.request.quote"]]);
    await as(null, `SELECT souqak.notify('factory.request.new', id::text,
      business => 'test-one', permission => 'factory.request.read', vals => '{"number":"1002"}')
      FROM manufacturing.offers WHERE factory_id='test-one' AND id<>$1`, [opened]);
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
    let reported = () => {};
    await page.exposeBinding("reportTraces", (_, seen) => reported(seen));
    await page.addInitScript(`window.factoryTraces = ${factoryTraces}`);
    page.setDefaultTimeout(30_000);
    page.setDefaultNavigationTimeout(150_000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (["error", "warning"].includes(message.type()) && /hydrat/i.test(message.text())) errors.push(message.text());
    });
    // The recheck is the only POST of these pages: let it pass, wait or fail.
    let answer = "pass";
    // The page load that follows an ended right can wait too, so that the old page can be looked at.
    let holding = false, held = () => {};
    const waiting = new Set();
    /** Holds a request until release(), and never longer than this. */
    const hold = what => within(20, what, new Promise(done => { waiting.add(done); }))
      .catch(error => cases.fail(`${lang} ${width} ${error.message}, nobody released it`));
    const release = () => { for (const done of waiting) done(); waiting.clear(); };
    await page.route("**/factory/home**", async route => {
      if (route.request().method() === "POST") {
        if (answer === "fail") return route.abort();
        if (answer === "hold") await hold("a held recheck");
        if (answer === "fail") return route.abort();
      } else if (holding && route.request().isNavigationRequest()) {
        const released = hold("a held page load");
        held();
        await released;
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

    /** The next case needs a page that answers, so nothing more runs here after one that hung. */
    let stopped = false;
    async function test(title, work) {
      if (stopped) return;
      stopped = !await cases.run(`${lang} ${width} ${title}`, work, {
        release() { release(); answer = "pass"; holding = false; }, abandon: () => context.close(),
      });
      if (stopped) cases.fail(`${lang} ${width}: the cases after "${title}" did not run`);
    }
    const shoot = async state => {
      if (shots) await page.screenshot({ caret: "initial", path: `${shots}/${state}-${lang}-${width}.png` });
    };
    /** Sends one event and answers what is still there right after it. */
    const left = (event, selector) => page.evaluate(([event, selector]) => {
      window.dispatchEvent(event === "pagehide" ? new PageTransitionEvent(event, { persisted: true }) : new Event(event));
      return [...document.querySelectorAll(selector)].map(element => element.id || element.tagName);
    }, [event, selector]);

    const retry = main.getByRole("button", { name: lang === "ar" ? "إعادة المحاولة" : "Retry", exact: true });
    /** Names what of the factory's data can be seen, right after the event when there is one. */
    const known = [factory, name[lang], needs, draftNotes];
    const traces = event => page.evaluate(([event, known]) => {
      if (event) window.dispatchEvent(new Event(event));
      return window.factoryTraces(known);
    }, [event, known]);
    /** Looks at the page after its access ended, while the load that replaces it waits. Chrome answers nothing that is
     * asked from here during that wait, so the old page looks at itself and reports. */
    async function ended() {
      const loading = new Promise(done => { held = done; });
      let next = () => {};
      reported = seen => next(seen);
      holding = true;
      try {
        // In one call, because the load can begin right after the event.
        const during = await page.evaluate(known => {
          setInterval(() => window.reportTraces(window.factoryTraces(known)), 50);
          window.dispatchEvent(new Event("focus"));
          return window.factoryTraces(known);
        }, known);
        await within(20, "the page load after the right ended", loading);
        // The third report from now on, so that none is from before the load.
        let reports = 0;
        const after = await within(5, "the old page while its load waits", new Promise(done => { next = seen => { if (++reports === 3) done(seen); }; }));
        return [...during, ...after];
      } finally {
        holding = false;
        reported = () => {};
        release();
      }
    }

    for (const [view, [address, parts]] of Object.entries(filled)) await test(`${view}: nothing of the factory outside the gate`, async () => {
      await page.goto(origin + address);
      await expect(main.getByText(factory, { exact: true })).toBeVisible();
      const seen = await traces();
      assert.deepEqual(parts.filter(part => !seen.includes(part)), [], "the page does not show what this looks for");
      if (parts.includes("pages")) assert.equal(await main.locator("nav a[href*='tab=requests']:not([rel])").count(), 2);
      const found = {};
      answer = "hold";
      found.checking = await traces("focus");
      answer = "fail"; release();
      await expect(retry).toBeVisible();
      found.failed = await traces();
      await member("permissions='{factory.request.quote}'");
      try {
        answer = "pass";
        found.ended = await ended();
        await expect(main.getByRole("alert")).toHaveText(denied[lang]);
        found.refused = await traces();
      } finally { await member("permissions='{factory.request.read,factory.request.quote}'"); }
      const left = Object.entries(found).filter(([, some]) => some.length).map(([state, some]) => `${state}: ${[...new Set(some)].join(", ")}`);
      assert.deepEqual(left, [], `still visible: ${left.join("; ")}`);
    });

    for (const [right, rest] of [["read", "factory.request.quote"], ["quote", "factory.request.read"]]) {
      await test(`request: a filled draft when the ${right} right ends`, async () => {
        await page.goto(origin + pages.request[0]);
        const start = page.getByTestId("factory-quote-start"), t = (ar, en) => lang === "ar" ? ar : en;
        await start.click();
        await page.getByLabel(t("إجمالي العرض (ر.س)", "Total quote amount (SAR)"), { exact: true }).fill("78.25");
        await page.getByLabel(t("الكمية بالقطع", "Quantity in units"), { exact: true }).fill("12");
        await page.getByLabel(t("ملاحظات (اختياري)", "Notes (optional)"), { exact: true }).fill(draftNotes);
        assert.ok((await traces()).includes("draft"));
        await member(`permissions='{${rest}}'`);
        try {
          const left = await ended();
          assert.deepEqual(left, [], `still visible: ${left.join(", ")}`);
          if (right === "read") await expect(main.getByRole("alert")).toHaveText(denied[lang]);
          else await expect(page.locator("#factory-request-specifications")).toBeVisible();
          await expect(start).toHaveCount(0);
          assert.equal((await traces()).includes("draft"), false);
        } finally { await member("permissions='{factory.request.read,factory.request.quote}'"); }
      });
    }

    for (const [view, [address, needed, heading, says, selector]] of Object.entries(loads)) await test(`${view}: first load fails`, async () => {
      const [schema, bare, types] = needed.match(/^(\w+)\.(\w+)(.*)$/).slice(1);
      await as(null, `ALTER FUNCTION ${needed} RENAME TO ${bare}_off`);
      let off = true;
      const mend = async () => { if (off) await as(null, `ALTER FUNCTION ${schema}.${bare}_off${types} RENAME TO ${bare}`); off = false; };
      try {
        await page.goto(origin + address);
        const url = page.url();
        const fails = async () => {
          await expect(main.getByRole("alert")).toHaveText(says[lang]);
          await expect(page.locator("main h1")).toHaveText(heading[lang]);
          await expect(page.locator(selector)).toHaveCount(0);
          await expect(retry).toHaveCount(1);
        };
        await fails();
        const size = await retry.boundingBox();
        assert.ok(size.height >= 44 && size.width >= 44, "Retry is too small to tap");
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        // The way back is in line with the title there, not at the edge of the screen.
        if (view === "notices") assert.deepEqual(await page.locator("main h1, main a").evaluateAll((all, right) => all.map(one => {
          const range = document.createRange();
          range.selectNodeContents(one);
          return Math.round(right ? innerWidth - range.getBoundingClientRect().right : range.getBoundingClientRect().left);
        }), lang === "ar"), Array(2).fill(width === 390 ? 13 : 18));
        await shoot(`${view}-first-failed`);
        // Still failing: the page stays as it is. A Retry must load the page, so wait for that.
        await Promise.all([page.waitForEvent("load"), retry.click()]);
        await fails();
        await mend();
        await Promise.all([page.waitForEvent("load"), retry.click()]);
        await expect(page.locator(selector).first()).toBeVisible();
        await expect(retry).toHaveCount(0);
        assert.equal(page.url(), url);
      } finally { await mend(); }
    });
    await test("notices: opening one fails", async () => {
      const [{ id }] = await as(null, "SELECT id FROM souqak.notifications WHERE person_id=$1 AND subject_id=$2", [person.accountId, opened]);
      await as(null, "ALTER FUNCTION souqak.open_notification(uuid,text) RENAME TO open_notification_off");
      try {
        await page.goto(`${origin}${pages.notices[0]}&notice=${id}`);
        await expect(main.getByRole("alert")).toHaveText(loads.notices[3][lang]);
        await expect(retry).toBeVisible();
      } finally { await as(null, "ALTER FUNCTION souqak.open_notification_off(uuid,text) RENAME TO open_notification"); }
      await retry.click();
      await expect(page.locator("#factory-request-specifications")).toBeVisible();
    });
    await test("overview: in line with the list title", async () => {
      await page.goto(origin + pages.overview[0]);
      await expect(page.locator("main dl")).toBeVisible();
      const starts = await main.evaluate(main => {
        const right = getComputedStyle(main.querySelector("h1")).direction === "rtl", range = document.createRange();
        return [...main.querySelectorAll("h1, h1 + p, dt:first-of-type, a:first-of-type")].map(one => {
          range.selectNodeContents(one);
          const { left, right: end } = range.getBoundingClientRect();
          return Math.round(right ? innerWidth - end : left);
        });
      });
      assert.equal(starts.length, 7);
      assert.deepEqual(starts, starts.map(() => width === 390 ? 13 : 18));
    });
    await test("notices: older ones under the list, in line with the title", async () => {
      await page.goto(origin + pages.notices[0]);
      const older = main.getByRole("link", { name: lang === "ar" ? "الإشعارات الأقدم" : "Older notifications", exact: true });
      await expect(older).toBeVisible();
      const [title, link] = await Promise.all([main.locator("h1"), older].map(one => one.evaluate(one => {
        const range = document.createRange(), right = getComputedStyle(one).direction === "rtl";
        range.selectNodeContents(one);
        const { left, right: end } = range.getBoundingClientRect();
        return Math.round(right ? innerWidth - end : left);
      })));
      assert.deepEqual([title, link], Array(2).fill(width === 390 ? 13 : 18));
      const list = await main.locator("ul").boundingBox(), place = await older.boundingBox();
      assert.ok(place.y >= list.y + list.height, "The link to older notifications is not under the list");
      assert.ok(place.height >= 44, "The link to older notifications is too small to tap");
    });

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
          await expect(retry).toHaveCount(0);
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
    if (errors.length) cases.fail(`${lang} ${width} page errors: ${errors.join(" | ")}`);
    await context.close();
    console.log(`Finished Factory access display · ${lang} · ${width}`);
  }

  try {
    // One after another, because closing the store reaches every open page of it.
    for (const lang of ["ar", "en"]) for (const width of [1366, 390]) await run(lang, width);
  } finally {
    await browser.close();
  }
  cases.end();
}
