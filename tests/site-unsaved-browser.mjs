// Unsaved website work and what can happen to it, in Chrome on the real app: reload, closed tab, crash, two tabs, another person.
//   node tools/app-local.mjs 3168 tests/site-unsaved-browser.mjs     SOUQAK_SHOTS=<folder> keeps pictures there.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { editorTools, runParts } from "./fixtures/site-editor-page.mjs";

const shots = process.env.SOUQAK_SHOTS, ask = "هل تكمل عملك الذي لم يُحفظ؟";

export default async function check({ origin, people, as }) {
  const browser = await chromium.launch({ channel: "chrome" }), problems = [], step = name => console.log("ok", name);
  const { stored, text, signIn, start, open, type } = editorTools({ browser, origin, people, as, problems });
  // A question takes no press in its first moment (components/store/question.ts).
  const answer = async ({ page, question }, name) => { await question.waitFor(); await page.waitForTimeout(1000); await question.getByRole("button", { name }).click(); await question.waitFor({ state: "hidden" }); };
  // Nor does the page in the moment after it closed.
  const free = ({ page }) => page.waitForFunction(() => !("hold" in document.documentElement.dataset));
  const copies = page => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("souqak.unsaved/")).length);
  const save = async page => { await page.getByRole("button", { name: "حفظ", exact: true }).click(); await page.getByText(/^حُفظ/).waitFor(); };
  const quiet = async one => { await one.page.waitForTimeout(2500); assert.equal(await one.question.isVisible(), false, "nothing is offered"); };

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
      await context.clearCookies(); // signing in ends the session before it, and the other parts still use that one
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
      await free(back); // Signing out can be faster than that moment.
      await type(back, "بعد الخروج");
      assert.equal(await copies(menu), 0);
      await back.page.getByText("لا يحتفظ هذا المتصفح بنسخة من عملك").waitFor();
      await signIn(context, people.vendor);
      await save(back.page);
      assert.equal(await text(store), "بعد الخروج", "the open page itself lost nothing");
      step("another person on the same computer, and signing out");
    },
    async late() {
      // The preview may be ready just when the question opens. Here it always is: its load event waits for the question. That event
      // reaches the document, never the window.
      const store = "test-late-preview", context = await start(store), one = await open(context, store);
      await type(one, "قبل السؤال");
      await one.page.close();
      const page = await context.newPage();
      await page.addInitScript(() => document.addEventListener("load", event => {
        const frame = event.target, html = document.documentElement;
        if (frame.id !== "preview-frame" || (window.together = "hold" in html.dataset)) return;
        event.stopImmediatePropagation();
        new MutationObserver((_, watch) => { watch.disconnect(); frame.dispatchEvent(new Event("load")); }).observe(html, { attributeFilter: ["data-hold"] });
      }, true));
      const two = await open(context, store, page);
      assert.ok(await page.evaluate(() => window.together), "the preview was ready in the first moment of the question");
      await answer(two, "أكمل عملي");
      await free(two);
      await type(two, "بعد السؤال");
      step("a preview that is ready just when the question opens: it takes presses afterwards");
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
  await runParts(parts, { browser, problems, shots });
}
