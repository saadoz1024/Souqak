// The coupons of a store in a real browser, signed in: the two lists, adding, leaving with something typed, starting, stopping, and after a lost answer.
//   node tools/app-local.mjs 3150 tools/checks/coupons.mjs          (after a build, or with --dev)
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_STEPS=<pattern> runs only the cases with such a name: "-ar-" and "-en-" are the two halves.
import assert from "node:assert/strict";
import { apart, focused, lose, mine, start, widths } from "./settings.mjs";

const path = "/vendor/coupons", title = ["الكوبونات", "Coupons"];
const states = { draft: ["مسودة", "Draft"], running: ["فعّال", "Running"], stopped: ["متوقف", "Stopped"] };

export default async function check({ origin, people, as }) {
  const kit = await start({ origin, people, paths: [path] });
  for (const [id, code, kind, value, state] of [["made-up-running", "MADEUP10", "percent", 10, "active"], ["made-up-draft", "MADEUP-DRAFT", "amount", 2550, "draft"]])
    await as(null, `INSERT INTO souqak.coupons (id, merchant_id, name, code, kind, value, currency, every_product, starts_on, ends_on, state)
      VALUES ($1,$2,$3,$4,$5,$6,'SAR',true,current_date - 1,current_date + 30,$7)`, [id, mine, "كوبون مختلق " + code, code, kind, value, state]);
  const stored = code => as(null, "SELECT name, state, revision::text FROM souqak.coupons WHERE merchant_id=$1 AND code=$2", [mine, code]);

  for (const lang of ["ar", "en"]) {
    for (const width of widths) {
      kit.drawn("coupons", "vendor", `${path}?store=${mine}`, title, lang, width, async ({ main, n }) => {
        await main.getByRole("row").filter({ hasText: "MADEUP10" }).getByText(states.running[n], { exact: true }).waitFor();
        await main.getByRole("row").filter({ hasText: "MADEUP-DRAFT" }).getByText(["25.50 ر.س", "SAR 25.50"][n]).waitFor();
      });
      kit.drawn("coupons-uses", "vendor", `${path}?store=${mine}&view=uses`, title, lang, width, ({ main, n }) => main.getByText(["لم يستخدم أي طلب كوبوناً بعد.", "No order has used a coupon yet."][n]).waitFor());
      kit.drawn("coupons-nothing", "vendor", `${path}?store=${mine}&search=made-up-nothing`, title, lang, width, ({ main, n }) => main.getByText(["لا توجد نتائج مطابقة.", "Nothing matches."][n]).waitFor());
    }
    kit.denied("coupons", path, lang);

    for (const width of [1440, 390]) kit.alone(`coupons-work-${lang}-${width}`, () => kit.visit("vendor", `${path}?store=${mine}`, lang, width, async ({ page, errors, main, n, sent, status, alert }) => {
      const code = `MADEUP-${lang}-${width}`.toUpperCase(), button = (place, words) => place.getByRole("button", { name: words[n], exact: true });
      const dialog = page.getByRole("dialog"), add = button(main, ["إضافة كوبون", "Add coupon"]), save = button(dialog, ["حفظ الكوبون", "Save coupon"]), row = main.getByRole("row").filter({ hasText: code });
      const end = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

      // The dialog takes the keyboard, and Escape gives it back to the button.
      await add.focus();
      await page.keyboard.press("Enter");
      await dialog.waitFor();
      assert.ok(await dialog.evaluate(node => node.contains(document.activeElement)), "the keyboard is in the dialog");
      await kit.shot(page, `coupons-dialog-${lang}-${width}`);
      await kit.healthy(page, errors, width);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      assert.ok(await add.evaluate(node => node === document.activeElement), "the keyboard is back on the button");

      // With something typed, Escape and X ask first. Twice, because Chrome asks the page only once when nothing is pressed in between.
      const question = page.getByRole("dialog", { name: ["تغلق النافذة دون حفظ؟", "Close without saving?"][n] }), unsaved = "كوبون مختلق لم يُحفظ";
      await add.click();
      await page.fill("#coupon-name", unsaved);
      for (let time = 0; time < 2; time++) {
        await page.keyboard.press("Escape");
        await question.waitFor();
        await page.keyboard.press("Escape");
        await question.waitFor({ state: "hidden" });
        assert.equal(await page.inputValue("#coupon-name"), unsaved);
      }
      await button(dialog, ["إغلاق", "Close"]).click();
      await question.waitFor();
      await kit.shot(page, `coupons-leave-${lang}-${width}`);
      await kit.healthy(page, errors, width);
      await button(question, ["نعم، أغلق دون حفظ", "Yes, close without saving"]).click();
      await dialog.waitFor({ state: "detached" });
      assert.ok(await add.evaluate(node => node === document.activeElement), "the keyboard is back on the button after the question too");

      await add.click();
      await save.click();
      await focused(page, "coupon-name");
      assert.equal(await page.getAttribute("#coupon-code", "aria-invalid"), "true");
      await kit.shot(page, `coupons-mistakes-${lang}-${width}`);
      assert.equal(sent("/" + mine), 0, "a form with mistakes is not sent");

      // The answer gets lost. The page asks again with the same key, so there is one coupon and not two.
      await page.fill("#coupon-name", "كوبون مختلق " + code);
      await page.fill("#coupon-code", code.toLowerCase());
      await page.fill("#coupon-value", "15");
      await page.fill("#coupon-endsOn", end);
      await lose(page, "**/api/vendor/coupons/*");
      await save.dblclick();
      await status(code);
      await dialog.waitFor({ state: "detached" });
      assert.equal(sent("/" + mine), 2, "once lost, once answered");
      assert.deepEqual((await stored(code)).map(one => one.state), ["draft"]);
      errors.length = 0;

      for (const [press, state] of [[["تشغيل ", "Start "], "running"], [["إيقاف ", "Stop "], "stopped"]]) {
        await button(main, press.map(word => word + code)).click();
        await row.getByText(states[state][n], { exact: true }).waitFor();
        // On a phone too: nobody finds what lies beside the screen.
        const beside = await row.locator("[data-state], button").evaluateAll(all => all.filter(node => { const { left, right } = node.getBoundingClientRect(); return left < 0 || right > innerWidth; }).length);
        assert.equal(beside, 0, "the state and the buttons are inside the screen");
        await status(code);
      }
      assert.deepEqual((await stored(code)).map(one => one.state), ["stopped"]);

      // Somebody else changes it while it is open here. What was typed stays.
      await button(main, ["تعديل " + code, "Edit " + code]).click();
      await page.fill("#coupon-name", "اسم مختلق آخر");
      await as(null, "UPDATE souqak.coupons SET revision = revision + 1 WHERE merchant_id=$1 AND code=$2", [mine, code]);
      await save.click();
      await alert(["غيّر شخص آخر هذا الكوبون قبل حفظك", "Somebody changed this coupon before you saved"][n]);
      assert.equal(await page.inputValue("#coupon-name"), "اسم مختلق آخر");
      assert.equal((await stored(code))[0].name, "كوبون مختلق " + code, "nothing was saved over the other change");
    }));

    // A coupon with terms that this form does not have says so in a line of its own.
    for (const width of [1440, 390]) kit.alone(`coupons-terms-${lang}-${width}`, () => kit.visit("vendor", `${path}?store=${mine}`, lang, width, async ({ page, errors, main, n }) => {
      await as(null, "UPDATE souqak.coupons SET minimum_minor=5000 WHERE merchant_id=$1 AND code='MADEUP-DRAFT'", [mine]);
      await page.reload();
      await main.getByRole("button", { name: ["تعديل ", "Edit "][n] + "MADEUP-DRAFT", exact: true }).click();
      await page.getByRole("dialog").waitFor();
      await apart(page.getByRole("dialog"), 1);
      await kit.shot(page, `coupons-terms-${lang}-${width}`);
      await kit.healthy(page, errors, width);
    }));
  }
  await kit.finish();
}
