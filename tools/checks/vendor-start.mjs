// The vendor's first page in a real browser, signed in, for each state of a real application.
//   node tools/app-local.mjs 3150 tools/checks/vendor-start.mjs          (after a build, or with --dev)
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_STEPS=<pattern> runs only the cases with such a name, so that
// several of these can share the work: "-ar-" and "-en-" are the two halves.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { applicants, reasons } from "../../tests/fixtures/vendor-applicants.mjs";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
const widths = [1440, 1280, 1024, 768, 390, 360];
const titles = {
  applicantNew: ["أكمل التسجيل", "Finish registering"], applicantDraft: ["أرسل مستنداتك", "Send your documents"],
  applicantChecking: ["سوقك تراجع مستنداتك", "Souqak is checking your documents"],
  applicantMore: ["مستنداتك تحتاج إلى تصحيح", "Your documents need a correction"],
  applicantRefused: ["لم توافق سوقك على طلبك", "Souqak did not approve your application"],
  applicantApproved: ["ابنِ موقعك", "Build your website"],
};
// Who sees a notice in place of the page.
const notices = {
  shopper: ["لا يوجد متجر لهذا الحساب", "This account has no store"], twoStores: ["ابنِ موقعك", "Build your website"],
  closedStore: ["متجرك مغلق حاليًا", "Your store is closed at the moment"],
};
const failedTitle = ["تعذّر تحميل لوحة متجرك", "Your dashboard did not load"];

export default async function check({ origin, people, as, applicants: { reach } }) {
  if (out) mkdirSync(out, { recursive: true });
  // With --dev the first visit of a page compiles it, which can take longer than a browser waits.
  await Promise.all(["/vendor/start", "/sign-in", "/api/account/sign-in"].map(path => fetch(origin + path, { redirect: "manual" }).then(answer => answer.text())));
  const browser = await launch(), sessions = new Map(), failures = [];
  let passed = 0;

  async function enter(name) {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + "/vendor/start", { waitUntil: "load" });
    // The loading page comes first and then leads a guest to the sign-in.
    await page.waitForURL(url => url.pathname === "/sign-in" && url.search === "?next=%2Fvendor%2Fstart", { timeout: 60_000 });
    await settle(page);
    await page.fill("#email", people[name].email);
    await page.fill("#password", people[name].password);
    await page.press("#password", "Enter");
    await page.waitForURL(url => url.pathname === "/vendor/start", { timeout: 60_000 });
    const cookies = await context.cookies();
    await context.close();
    return cookies;
  }
  /** Sign in once for each person: five tries a minute are allowed. */
  const session = name => { if (!sessions.has(name)) sessions.set(name, enter(name)); return sessions.get(name); };

  async function open(name, lang, width, { cookies, wait = "load" } = {}) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...(cookies ?? await session(name)).filter(one => one.name !== "souqak-lang"), { name: "souqak-lang", value: lang, url: origin }]);
    const page = await context.newPage(), errors = [], sent = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    page.on("request", request => request.method() !== "GET" && sent.push(request.method() + " " + new URL(request.url()).pathname));
    await page.goto(origin + "/vendor/start", { waitUntil: wait });
    return { context, page, errors, sent, main: page.locator("main"), n: lang === "ar" ? 0 : 1 };
  }
  const shows = (main, title) => main.getByRole("heading", { level: 2, name: title, exact: true }).first().waitFor();
  const shot = (page, name) => out && page.screenshot({ path: `${out}/${name}.png`, fullPage: true });

  async function healthy(page, errors, width) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    assert.deepEqual(await page.evaluate(() => [...document.images].filter(i => i.complete && !i.naturalWidth).map(i => i.src)), [], "no broken picture");
    if (width < 500) assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main a, main button, nav[aria-labelledby] button")].filter(e => e.checkVisibility() && (e.getBoundingClientRect().height < 43.5 || e.getBoundingClientRect().width < 43.5)).map(e => e.textContent)), [], "at least 44 px");
    // Text that is cut: its box is smaller than its words.
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main *")].filter(e => e.childElementCount === 0 && e.textContent.trim() && !e.closest(".spoken,[aria-hidden=true]") && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible").map(e => e.textContent)), [], "no cut words");
    const { violations } = await new AxeBuilder({ page }).include("main").include("nav[aria-labelledby]").analyze();
    assert.deepEqual(violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 120)), []);
    assert.deepEqual(errors, []);
  }

  const together = [], alone = [];
  const add = (list, id, work) => wanted.test(id) && list.push([id, work]);

  for (const lang of ["ar", "en"]) for (const width of widths) {
    for (const name of Object.keys(applicants)) add(together, `${name}-${lang}-${width}`, async () => {
      const { context, page, errors, main, n } = await open(name, lang, width);
      try {
        await shows(main, titles[name][n]);
        await settle(page);
        await shot(page, `${name}-${lang}-${width}`);
        assert.equal(await page.locator("html").getAttribute("dir"), n ? "ltr" : "rtl");
        const words = await main.innerText();
        for (const [who, reason] of [["applicantMore", reasons.more], ["applicantRefused", reasons.refused]])
          assert.equal(words.includes(reason), name === who, "the reason is shown to its own person only");
        assert.equal(await main.locator("ol > li").count(), 6, "six steps");
        assert.equal(await main.locator('a[href*="?store="]').count() > 0, name === "applicantApproved", "links into the store only after approval");
        assert.ok(await main.getByRole("button", { name: ["افتح المتجر", "Open the store"][n] }).isDisabled(), "the store cannot be opened yet");
        await healthy(page, errors, width);
      } finally { await context.close(); }
    });
  }
  for (const lang of ["ar", "en"]) for (const width of [1440, 390]) {
    add(together, `notices-${lang}-${width}`, async () => {
      for (const [name, title] of Object.entries(notices)) {
        const { context, page, errors, main, n } = await open(name, lang, width);
        await shows(main, title[n]);
        await settle(page);
        await shot(page, `${name}-${lang}-${width}`);
        await healthy(page, errors, width).catch(error => { throw Error(name + ": " + error.message); });
        await context.close();
      }
    });
    add(together, `keyboard-${lang}-${width}`, async () => {
      const { context, page, main, n } = await open("applicantApproved", lang, width);
      await shows(main, titles.applicantApproved[n]);
      await settle(page);
      if (width === 390) {
        const toggle = page.locator("nav[aria-labelledby] button[aria-controls]");
        await toggle.focus();
        for (const open of ["true", "false", "true"]) { await page.keyboard.press("Enter"); assert.equal(await toggle.getAttribute("aria-expanded"), open, "Enter opens and closes the menu"); }
        // Back to the top: Tab goes on from the last place that had the focus.
        await page.locator("header a").first().focus();
      }
      const all = await page.evaluate(() => [...document.querySelectorAll("nav[aria-labelledby] a, nav[aria-labelledby] button, main a, main button")].filter(e => e.checkVisibility() && !e.disabled).map((e, i) => (e.dataset.stop = i, e.textContent.trim())));
      // Four places in the menu, logging out, the large button and three steps. On a phone the menu's own button too.
      assert.equal(all.length, width === 390 ? 10 : 9, all.join(" | "));
      assert.ok(all.every(Boolean), "every stop has a name");
      const seen = [];
      for (let press = 0; press < 80 && seen.length < all.length; press++) {
        await page.keyboard.press("Tab");
        const at = await page.evaluate(() => {
          const e = document.activeElement, s = getComputedStyle(e), b = e.getBoundingClientRect();
          return e.dataset.stop === undefined ? null : { stop: +e.dataset.stop, ring: s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0 || s.boxShadow !== "none", inView: b.bottom > 0 && b.top < innerHeight };
        });
        if (at) { assert.ok(at.ring, "a visible ring on " + all[at.stop]); assert.ok(at.inView, "in view: " + all[at.stop]); seen.push(at.stop); }
      }
      assert.deepEqual(seen, all.map((_, i) => i), "every stop once, in page order");
      await context.close();
    });
    add(together, `presses-${lang}-${width}`, async () => {
      // A button that is not possible yet sends nothing, however often it is pressed.
      const { context, page, main, sent, n } = await open("applicantDraft", lang, width);
      await shows(main, titles.applicantDraft[n]);
      await settle(page);
      const before = sent.length, dead = main.locator("button:disabled");
      assert.equal(await dead.count(), 1);
      for (const button of await dead.all()) { await button.dblclick({ force: true }); await button.press("Enter", { timeout: 1000 }).catch(() => {}); }
      assert.deepEqual([sent.slice(before), new URL(page.url()).pathname], [[], "/vendor/start"]);
      await context.close();
      // Logging out twice sends one request. In a session of its own, and with another person in each case: five sign-ins
      // a minute are allowed, and the first page and the setup already took one each.
      const leaver = { ar: { 1440: "applicantNew", 390: "applicantMore" }, en: { 1440: "applicantRefused", 390: "applicantApproved" } }[lang][width];
      for (const how of ["double click", "Enter twice"]) {
        const { context, page, sent, main } = await open(leaver, lang, width, { cookies: await enter(leaver) });
        await shows(main, titles[leaver][n]);
        await settle(page);
        if (width === 390) await page.locator("nav[aria-labelledby] button[aria-controls]").click();
        const leave = page.getByRole("button", { name: ["تسجيل الخروج", "Log out"][n], exact: true }).last();
        if (how === "double click") await leave.dblclick(); else { await leave.focus(); await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); }
        await page.waitForURL(url => url.pathname === "/sign-in");
        assert.deepEqual(sent.filter(one => one.endsWith("/sign-out")), ["POST /api/account/sign-out"], how);
        await context.close();
      }
    });
    // These stop the database for everybody, so nothing else runs beside them.
    add(alone, `loading-${lang}-${width}`, async () => {
      const cookies = await session("applicantChecking");
      // An open transaction: every other question waits behind it, and the server itself goes on. pg_sleep would stop both,
      // because this database lives inside the same process.
      let free;
      const slow = reach(people.applicantChecking.accountId).transaction(async query => { await query("SELECT 1", []); await new Promise(done => { free = done; }); });
      const { context, page, errors, main, n } = await open("applicantChecking", lang, width, { cookies, wait: "commit" });
      try { await main.getByRole("status").getByText(["جارٍ التحميل", "Loading"][n]).waitFor({ state: "attached", timeout: 15_000 }); }
      catch (error) { free(); throw error; }
      await shot(page, `loading-${lang}-${width}`);
      free();
      await slow;
      await shows(main, titles.applicantChecking[n]);
      assert.deepEqual(errors, []);
      await context.close();
    });
    add(alone, `failed-${lang}-${width}`, async () => {
      const cookies = await session("applicantChecking");
      await as(null, "ALTER FUNCTION service_private.own_application() RENAME TO own_application_away");
      let opened;
      try {
        opened = await open("applicantChecking", lang, width, { cookies });
        await shows(opened.main, failedTitle[opened.n]);
        await settle(opened.page);
        await shot(opened.page, `failed-${lang}-${width}`);
        await healthy(opened.page, opened.errors, width);
      } finally { await as(null, "ALTER FUNCTION service_private.own_application_away() RENAME TO own_application"); }
      await opened.main.getByRole("link", { name: ["حاول مرة أخرى", "Try again"][opened.n] }).click();
      await shows(opened.main, titles.applicantChecking[opened.n]);
      await opened.context.close();
    });
  }
  assert.ok(together.length + alone.length, "no case has such a name");

  async function run([id, work]) {
    try { await work(); passed++; console.log("ok   " + id); } catch (error) { failures.push(id); console.log("FAIL " + id + "\n     " + error.message.split("\n").slice(0, 9).join("\n     ")); }
  }
  try {
    await Promise.all([1, 2, 3].map(async () => { for (let one; (one = together.shift());) await run(one); }));
    for (const one of alone) await run(one);
  } finally { await browser.close(); }
  console.log(`${passed} of ${passed + failures.length} passed`);
  assert.deepEqual(failures, []);
}
