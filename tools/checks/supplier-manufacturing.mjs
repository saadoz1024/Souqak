// SUP-017 in a real browser, signed in, on an invented supplier and factories. After `next build`:
//   node tools/app-local.mjs 3217 tools/checks/supplier-manufacturing.mjs
// The settings stand in supplier-browser.mjs.
import assert from "node:assert/strict";
import { addManufacturing, factoryWork, noWork, shop } from "../../tests/fixtures/manufacturing-stores.mjs";
import { openBrowser } from "./supplier-browser.mjs";

const start = `/supplier/manufacturing?store=${shop}&factory=sand-loom`;
const typed = { "category-ar": "ملابس", "category-en": "Clothing", "productType-ar": "هودي", "productType-en": "Hoodie", sku: "HD-500", quantity: "500",
  "color-ar": "كحلي", "color-en": "Navy", sizes: "S 100, M 200, L 200", "print-ar": "تطريز على الصدر", "print-en": "Embroidery on the chest",
  "fabric-ar": "قطن ثقيل", "fabric-en": "Heavy cotton", notes: "الشعار بخيط أبيض\nInner label with the size" };

export default async function check({ origin, people, addPerson, as }) {
  const admin = (sql, values) => as(null, sql, values);
  const { join } = await addManufacturing(admin);
  const world = { people };
  const { open, rest, sound, shot, run } = await openBrowser({ origin, world });
  const cases = {};
  for (const lang of ["ar", "en"]) for (const width of [1366, 390]) {
    const name = `maker-${lang}-${width}`, t = (ar, en) => lang === "ar" ? ar : en;
    await join((await addPerson(name)).accountId);
    cases[`needs-${lang}-${width}`] = async () => {
      const at = await open(name, lang, width), { page } = at, posts = [];
      page.on("request", request => request.method() === "POST" && request.url().includes("/api/supplier/manufacturing/") && posts.push(request.postDataJSON()));
      const button = text => page.getByRole("button", { name: text, exact: true });
      const look = async state => { await rest(page); await shot(page, `needs-${state}-${lang}-${width}`, true); await sound(page, width, "main"); };
      const values = async () => Object.fromEntries(await Promise.all(Object.keys(typed).map(async id => [id, await page.locator("#draft-" + id).inputValue()])));
      await at.go(start);
      await look("1-empty");
      for (const [id, value] of Object.entries(typed)) await page.fill("#draft-" + id, value);
      await look("2-filled");
      await page.fill("#draft-quantity", "12.5"); await page.fill("#draft-color-en", "");
      await button(t("حفظ كمسودة", "Save as a draft")).click();
      await page.getByRole("alert").getByText(t("لم يُحفظ شيء", "Nothing was saved")).waitFor();
      assert.deepEqual([posts.length, await values()], [0, { ...typed, quantity: "12.5", "color-en": "" }], "nothing is sent and everything typed stays");
      await look("3-errors");
      await page.fill("#draft-quantity", typed.quantity); await page.fill("#draft-color-en", typed["color-en"]);
      await button(t("التالي", "Next")).click();
      await page.getByRole("heading", { name: t("المراجعة", "Review"), exact: true }).waitFor();
      await look("4-review");
      const banner = page.locator("main p[class*=unsent]"), before = t("لا يُحفظ شيء قبل", "Nothing is stored until"), review = page.locator("section[aria-labelledby=step-review]");
      assert.match(await banner.innerText(), RegExp(before));
      await button(t("حفظ كمسودة", "Save as a draft")).click();
      await page.getByText(t("تم حفظ المسودة.", "Draft saved."), { exact: true }).waitFor();
      assert.equal(posts.length, 1);
      // Saved: no words from before the save are left.
      const whole = async () => { assert.equal(await banner.getAttribute("data-saved"), "whole"); assert.match(await banner.innerText(), RegExp(t("^المسودة محفوظة", "^The draft is saved"))); };
      await whole();
      assert.doesNotMatch(await page.locator("main").innerText(), RegExp(before));
      assert.doesNotMatch(await review.innerText(), RegExp(t("قبل", "before")));
      // The steps stand in the middle, and on a phone the message begins where the buttons begin.
      const middle = await page.locator("main ol b").evaluateAll(all => { const at = e => { const { left, right } = e.getBoundingClientRect(); return (left + right) / 2; }; return Math.abs(at(all[0]) + at(all.at(-1)) - 2 * at(all[0].closest("ol"))); });
      assert.ok(middle < 2, "the steps are off the middle by " + middle);
      if (width === 390) assert.equal(await page.locator("main p[class*=said]").evaluate(e => getComputedStyle(e).textAlign), "start");
      await look("5-saved");
      // A change after the save is seen at once, in every step, and taking it back is no change.
      await button(t("العودة", "Back")).click(); await rest(page);
      await page.fill("#draft-quantity", "750");
      assert.equal(await banner.getAttribute("data-saved"), "changed");
      await look("6-changed");
      await button(t("التالي", "Next")).click(); await rest(page);
      assert.match(await review.innerText(), RegExp(t("راجع تعديلاتك قبل حفظها", "Check your changes before you save them")));
      await look("7-changed-review");
      await button(t("العودة", "Back")).click(); await rest(page);
      await page.fill("#draft-quantity", typed.quantity);
      await whole();
      await page.reload(); await at.ready();
      await whole();
      assert.deepEqual(await values(), typed, "loaded again as it was saved");
      // Signing in tells the person so. Those notices belong to the account; one about a factory's work would belong to a store.
      const [{ offers, batches, steps }] = await admin(factoryWork);
      assert.deepEqual([offers, batches, steps], [noWork.offers, noWork.batches, noWork.steps]);
      assert.deepEqual(await admin("SELECT kind FROM souqak.notifications WHERE merchant_id IS NOT NULL"), []);
      return at;
    };
  }
  await run(cases);
}
