// Unsaved website work and what can happen to it, in Chrome on the real app: reload, closed tab, crash, two tabs, another person.
//   node tools/app-local.mjs 3168 tests/site-unsaved-browser.mjs     SOUQAK_SHOTS=<folder> keeps pictures there.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const shots = process.env.SOUQAK_SHOTS, ask = "هل تكمل عملك الذي لم يُحفظ؟";

export default async function check({ origin, people, as }) {
  const browser = await chromium.launch({ channel: "chrome" }), problems = [], step = name => console.log("ok", name);
  const heading = (value, id = "one") => ({ type: "Heading", props: { id, value, level: "h2" } });
  const stored = async store => (await as(null, "SELECT revision::text, data FROM appearance_private.site_drafts WHERE merchant_id=$1", [store]))[0];
  const text = async store => { const value = (await stored(store)).data.content[0].props.value; return value.ar ?? value; };
  const signIn = async (context, { email, password }) => assert.ok((await context.request.post(origin + "/api/account/sign-in", { headers: { origin }, data: { email, password } })).ok());
  const put = async (context, { accountId }, store, value) => assert.ok((await context.request.post(`${origin}/api/vendor/site/${store}/home`, { headers: { origin, "x-souqak-account": accountId },
    data: { action: "save", revision: (await stored(store))?.revision ?? "0", data: { root: { props: {} }, content: [heading(value)] } } })).ok());
  const start = async (store, { more = [], lang, init } = {}) => {
    await as(null, "INSERT INTO souqak.stores VALUES ($1,true)", [store]);
    for (const one of [people.vendor, ...more]) await as(null, "INSERT INTO souqak.memberships SELECT $1, $2, true, permissions FROM souqak.memberships WHERE merchant_id='test-one' AND user_id=$3", [one.accountId, store, people.vendor.accountId]);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    context.setDefaultTimeout(20_000);
    if (init) await context.addInitScript(init);
    if (lang) await context.addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
    context.on("weberror", error => problems.push(String(error.error()).slice(0, 300)));
    await signIn(context, people.vendor);
    await put(context, people.vendor, store, "محفوظ");
    return context;
  };
  const open = async (context, store, page) => {
    page ??= await context.newPage();
    page.on("dialog", one => one.accept());
    await page.goto(`${origin}/vendor/site/edit?store=${store}`);
    const shop = page.frameLocator("#preview-frame");
    await shop.locator(".shop h2").first().waitFor();
    return { page, shop, question: page.getByRole("dialog", { name: /هل تكمل عملك|Continue your unsaved work/ }) };
  };
  const type = async ({ page, shop }, value) => {
    await shop.locator(".shop h2").first().click();
    await page.getByRole("textbox", { name: "النص" }).filter({ visible: true }).first().fill(value);
    await shop.getByRole("heading", { name: value }).waitFor();
    await page.waitForTimeout(700); // the copy is written 0.4 seconds after the last change
  };
  // A question takes no press in its first moment (components/store/question.ts).
  const answer = async ({ page, question }, name) => { await question.waitFor(); await page.waitForTimeout(1000); await question.getByRole("button", { name }).click(); await question.waitFor({ state: "hidden" }); };
  const copies = page => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("souqak.unsaved/")).length);
  const save = async page => { await page.getByRole("button", { name: "حفظ", exact: true }).click(); await page.getByText(/^حُفظ/).waitFor(); };
  const quiet = async one => { await one.page.waitForTimeout(2500); assert.equal(await one.question.count() && await one.question.isVisible(), false, "nothing is offered"); };

  const parts = {
    async reload() {
      const store = "test-reload", context = await start(store), one = await open(context, store);
      await type(one, "بعد التحديث");
      await one.page.reload();
      await one.question.waitFor();
      if (shots) { await one.page.waitForTimeout(400); await one.page.screenshot({ path: join(shots, "continue-1440.png") }); }
      await answer(one, "أكمل عملي");
      await one.shop.getByRole("heading", { name: "بعد التحديث" }).waitFor();
      assert.equal(await text(store), "محفوظ", "nothing was saved by itself");
      await one.page.reload(); // once more, before anything was saved
      await answer(one, "أكمل عملي");
      await save(one.page);
      assert.equal(await text(store), "بعد التحديث");
      assert.equal(await copies(one.page), 0, "saved, so the copy is gone");
      await one.page.reload();
      await quiet(one);
      await type(one, "لا أريده");
      await one.page.reload();
      await answer(one, "تخلّص منه");
      assert.equal(await copies(one.page), 0);
      await one.page.reload();
      await quiet(one);
      step("a reload: offered, continued, saved, thrown away");
    },
    async closed() {
      const store = "test-closed-tab", context = await start(store), one = await open(context, store);
      await type(one, "تبويب مغلق");
      await one.page.close();
      const two = await open(context, store);
      await answer(two, "ليس الآن، أبقه جانبًا");
      const kept = two.page.locator('[class*="aside"] li');
      assert.equal(await kept.count(), 1);
      await kept.getByRole("button", { name: "أظهر نسختي" }).click();
      await two.shop.getByRole("heading", { name: "تبويب مغلق" }).waitFor();
      step("a closed tab: kept aside, and shown again");
    },
    async crash() {
      const store = "test-crash", context = await start(store), one = await open(context, store);
      await type(one, "قبل الانهيار");
      const crashed = one.page.waitForEvent("crash");
      void (await context.newCDPSession(one.page)).send("Page.crash").catch(() => {});
      await crashed;
      const two = await open(context, store);
      await answer(two, "أكمل عملي");
      await two.shop.getByRole("heading", { name: "قبل الانهيار" }).waitFor();
      step("a crash");
    },
    async tabs() {
      const store = "test-two-tabs", context = await start(store), one = await open(context, store);
      await type(one, "التبويب الأول");
      const two = await open(context, store);
      await quiet(two); // the first one is still open, so its work is not lost
      await type(two, "التبويب الثاني");
      await type(one, "التبويب الأول أيضًا");
      assert.equal(await copies(one.page), 2, "neither writes over the other");
      await save(two.page);
      await one.page.close();
      await two.page.close();
      const three = await open(context, store);
      await three.question.getByText("حُفظت نسخة أحدث بعد ذلك").waitFor();
      if (shots) { await three.page.waitForTimeout(400); await three.page.screenshot({ path: join(shots, "newer-draft-1440.png") }); }
      await answer(three, "أكمل عملي");
      await three.shop.getByRole("heading", { name: "التبويب الأول أيضًا" }).waitFor();
      await three.page.locator('[class*="aside"] li').getByRole("button", { name: "أظهر النسخة الأخرى" }).waitFor();
      await three.page.getByRole("button", { name: "حفظ", exact: true }).click();
      const clash = three.page.getByRole("dialog", { name: "حفظ شخص آخر هذه الصفحة قبلك" });
      await clash.waitFor();
      assert.equal(await text(store), "التبويب الثاني", "the newer draft is not replaced without asking");
      await three.page.waitForTimeout(1000);
      await clash.getByRole("button", { name: "احفظ نسختي مكانها" }).click();
      await three.page.getByText(/^حُفظ/).waitFor();
      assert.equal(await text(store), "التبويب الأول أيضًا");
      const versions = await as(null, "SELECT data FROM appearance_private.site_versions WHERE merchant_id=$1", [store]);
      assert.ok(versions.some(({ data }) => JSON.stringify(data).includes("التبويب الثاني")), "and stays among the versions on the server");
      step("two tabs, and a newer draft on the server");
    },
    async person() {
      const store = "test-shared", other = people.twoStores, context = await start(store, { more: [other] }), one = await open(context, store);
      await type(one, "عمل الأول");
      await one.page.close();
      await signIn(context, other);
      const two = await open(context, store);
      await quiet(two);
      assert.ok(!(await two.page.locator("body").innerText()).includes("عمل الأول"));
      await signIn(context, people.vendor);
      const back = await open(context, store);
      await answer(back, "أكمل عملي");
      await back.shop.getByRole("heading", { name: "عمل الأول" }).waitFor();
      // Signing out in another tab takes the copy away, and the open editor keeps no new one.
      const menu = await context.newPage();
      await menu.goto(`${origin}/vendor/site?store=${store}`);
      await menu.getByRole("button", { name: "تسجيل الخروج" }).filter({ visible: true }).first().click();
      await menu.waitForURL(/sign-in/);
      assert.equal(await copies(menu), 0, "signing out takes the copies away");
      await type(back, "بعد الخروج");
      assert.equal(await copies(menu), 0);
      await back.page.getByText("لا يحتفظ هذا المتصفح بنسخة من عملك").waitFor();
      await signIn(context, people.vendor);
      await save(back.page);
      assert.equal(await text(store), "بعد الخروج", "the open page itself lost nothing");
      step("another person on the same computer, and signing out");
    },
    async refused() {
      // Chrome with storage switched off throws at the first touch.
      const store = "test-no-storage", context = await start(store, { lang: "en", init: () => { Object.defineProperty(window, "localStorage", { get() { throw new DOMException("denied", "SecurityError"); } }); } }), one = await open(context, store);
      await one.page.getByRole("button", { name: "English", exact: true }).click();
      await one.shop.locator(".shop h2").first().click();
      await one.page.getByRole("textbox", { name: "Text" }).filter({ visible: true }).first().fill("No storage");
      await one.page.getByText("This browser keeps no copy of your work. Save before you close the page.").waitFor();
      if (shots) await one.page.screenshot({ path: join(shots, "no-copy-en-1440.png") });
      await one.page.getByRole("button", { name: "Save", exact: true }).click();
      await one.page.getByText(/^Saved/).waitFor();
      assert.equal((await stored(store)).data.content[0].props.value.en, "No storage");
      step("a browser that keeps nothing: said calmly, and saving works");
    },
    async phone() {
      const store = "test-phone", context = await start(store, { lang: "en" }), one = await open(context, store);
      await one.page.getByRole("button", { name: "English", exact: true }).click();
      await one.shop.locator(".shop h2").first().click();
      await one.page.getByRole("textbox", { name: "Text" }).filter({ visible: true }).first().fill("On the phone");
      await one.page.waitForTimeout(700);
      await one.page.setViewportSize({ width: 390, height: 844 });
      await one.page.reload();
      await one.question.waitFor();
      await one.page.waitForTimeout(1000);
      const wide = await one.page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll("dialog[open] button")].map(button => button.getBoundingClientRect().height)]);
      assert.ok(wide[0] <= 0 && wide.slice(1).every(height => height >= 44), "fits a phone: " + wide);
      assert.equal(await one.page.evaluate(() => document.activeElement?.textContent), "Not now, keep it aside", "the keyboard starts at the safe answer");
      if (shots) await one.page.screenshot({ path: join(shots, "continue-en-390.png") });
      step("the question in English at 390");
    },
  };
  try {
    const done = await Promise.allSettled(Object.entries(parts).map(async ([name, part]) => { try { await part(); } catch (error) { console.log("FAILED", name, String(error?.stack ?? error).slice(0, 1200)); throw error; } }));
    if (shots && done.some(({ status }) => status === "rejected")) for (const [n, one] of browser.contexts().flatMap(context => context.pages()).entries()) await one.screenshot({ path: join(shots, `failed-${n}.png`), timeout: 4000 }).catch(() => {});
    console.log("problems:", problems.slice(0, 8));
    assert.ok(done.every(({ status }) => status === "fulfilled"), "a part failed");
    assert.deepEqual(problems, [], "no errors in the browser");
  } finally {
    await browser.close();
  }
}
