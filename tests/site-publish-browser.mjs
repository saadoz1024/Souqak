// Publishing the website and its versions, in Chrome on the real app: what shoppers get is read from the public address.
//   node tools/app-local.mjs 3169 tests/site-publish-browser.mjs     SOUQAK_SHOTS=<folder> keeps pictures there.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { editorTools, runParts } from "./fixtures/site-editor-page.mjs";

const shots = process.env.SOUQAK_SHOTS;
process.env.SOUQAK_PUBLIC_STORES = "1"; // this process is the app too

export default async function check({ origin, people, as }) {
  const browser = await chromium.launch({ channel: "chrome" }), problems = [], step = name => console.log("ok", name);
  const { stored, text, put, start, open, type, press } = editorTools({ browser, origin, people, as, problems });
  // What the approval of an application writes (2026-12-24-13-applications.sql).
  const approved = (store, profile = {}) => as(null, "INSERT INTO appearance_private.drafts (merchant_id, revision, layout) VALUES ($1, 1, $2::jsonb)", [store, JSON.stringify({ profile: { handle: store, name: { ar: "متجر ركن الورق", en: "" }, ...profile } })]);
  /** The heading that a shopper gets, or the refusal. */
  const shopper = async link => {
    const answer = await fetch(`${origin}/api/stores/${link}/pages/home`), body = await answer.json();
    if (!answer.ok) return answer.status;
    const { value } = body.result.data.content[0].props;
    return value.ar ?? value;
  };
  const ask = (page, name) => page.getByRole("dialog", { name });
  const publish = page => page.getByRole("button", { name: "نشر", exact: true }).click();
  const publishNow = async page => { await publish(page); await press(page, ask(page, "هل تنشر موقعك؟"), "انشر الآن"); await page.getByText(/نُشر موقعك/).waitFor(); };
  const versions = async page => { await page.getByRole("button", { name: "نسخ موقعك", exact: true }).click(); const list = ask(page, "نسخ موقعك"); await list.waitFor(); return list; };
  const shot = async (page, name) => { if (shots) { await page.waitForTimeout(400); await page.screenshot({ path: join(shots, name + ".png") }); } };
  const state = async (context, store) => { const page = await context.newPage(); await page.goto(`${origin}/vendor/site?store=${store}`); const words = await page.locator("main").innerText().catch(() => page.locator("body").innerText()); await page.close(); return words; };

  await runParts({
    async first() {
      const store = "rukn-alwaraq", context = await start(store), one = await open(context, store), { page } = one;
      await as(null, "UPDATE souqak.stores SET is_open=false WHERE id=$1", [store]);
      await approved(store, { contact: { phone: "+966500000001", whatsapp: null, email: null } });
      await type(one, "أهلًا بكم");
      await publish(page);
      const question = ask(page, "هل تنشر موقعك؟");
      await question.waitFor();
      assert.equal(await text(store), "أهلًا بكم", "saved before the question, so that is what goes out");
      const words = await question.innerText();
      for (const part of ["متجر ركن الورق", "rukn-alwaraq", "+966500000001", "متجرك غير مفتوح الآن"]) assert.ok(words.includes(part), part);
      assert.equal(await question.getByRole("textbox").count(), 0, "what the approval gave is only confirmed");
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), "ليس الآن", "the keyboard starts at the safe answer");
      await shot(page, "question-1440");
      await press(page, question, "ليس الآن");
      assert.equal((await as(null, "SELECT count(*)::int AS n FROM appearance_private.site_live WHERE merchant_id=$1", [store]))[0].n, 0, "nothing went out");
      await publishNow(page);
      await page.getByText("ولا يراه المتسوقون بعد لأن متجرك غير مفتوح").waitFor();
      assert.equal(await shopper(store), 404, "a store that is not open stays closed");
      assert.ok((await state(context, store)).includes("منشور، ولا يظهر بعد"));
      await as(null, "UPDATE souqak.stores SET is_open=true WHERE id=$1", [store]);
      assert.equal(await shopper(store), "أهلًا بكم");
      assert.ok(!(await state(context, store)).includes("ولا يظهر بعد"));
      await publish(page);
      await press(page, ask(page, "لا جديد للنشر"), "حسنًا");
      step("the first publication: confirmed, and a store that is not open stays closed");
    },
    async versions() {
      const store = "test-versions", context = await start(store), one = await open(context, store), { page, shop } = one;
      await approved(store);
      await type(one, "الأولى");
      await publishNow(page);
      await type(one, "الثانية");
      await publishNow(page);
      assert.equal(await shopper(store), "الثانية");
      await type(one, "عمل لم يُحفظ");
      let list = await versions(page);
      assert.equal(await list.getByRole("listitem").count(), 2);
      await shot(page, "versions-1440");
      await press(page, list.getByRole("listitem").nth(1), /إلى المحرر/);
      await shop.getByRole("heading", { name: "الأولى", exact: true }).waitFor();
      await page.getByText("لا يراها المتسوقون قبل أن تنشرها").waitFor();
      assert.deepEqual([await text(store), await shopper(store)], ["الأولى", "الثانية"], "in the editor, and shoppers see no change");
      await page.locator('[class*="aside"] li').getByRole("button", { name: "أظهر نسختي" }).waitFor(); // unsaved work went aside
      await shot(page, "brought-back-1440");
      await publishNow(page);
      assert.equal(await shopper(store), "الأولى", "published again");
      list = await versions(page);
      const second = list.getByRole("listitem").filter({ hasNot: page.locator("[data-live]") }).first();
      await press(page, second, /للمتسوقين/);
      await press(page, ask(page, "هل تعرض هذه النسخة للمتسوقين؟"), "اعرضها الآن");
      await page.getByText(/يرى المتسوقون الآن نسخة/).waitFor();
      assert.deepEqual([await shopper(store), await text(store)], ["الثانية", "الأولى"], "shown at once, and the draft is as it was");
      step("versions: brought back into the editor, published, and an earlier one shown at once");
    },
    async older() {
      const store = "test-older", context = await start(store), { page } = await open(context, store);
      await as(null, "INSERT INTO souqak.stores VALUES ('test-taken',true)");
      await publish(page);
      const form = ask(page, "أكمل بيانات متجرك أولًا"), link = form.getByLabel("رابط المتجر"), name = form.getByLabel("اسم المتجر");
      await form.waitFor();
      await name.fill("متجر قديم");
      await link.fill("a b");
      await press(page, form, "احفظ وتابع");
      await form.getByText("اكتب من 3 إلى 40 حرفًا").waitFor();
      await link.fill("test-taken");
      await press(page, form, "احفظ وتابع");
      await form.getByText("هذا الرابط مأخوذ").waitFor();
      assert.equal(await name.inputValue(), "متجر قديم", "nothing typed is lost");
      await shot(page, "older-store-1440");
      await link.fill("Matjar-Qadim");
      await press(page, form, "احفظ وتابع");
      const question = ask(page, "هل تنشر موقعك؟");
      await question.getByText("matjar-qadim").waitFor();
      await press(page, question, "انشر الآن");
      await page.getByText(/نُشر موقعك/).waitFor();
      assert.equal(await shopper("matjar-qadim"), "محفوظ");
      step("an older store without a name and a link: two fields, then the question");
    },
    async between() {
      const store = "test-between", context = await start(store), { page } = await open(context, store);
      await approved(store);
      const question = ask(page, "هل تنشر موقعك؟");
      await publish(page);
      await question.waitFor();
      await as(null, `UPDATE appearance_private.drafts SET revision=2, layout=jsonb_set(layout,'{profile,name,ar}','"اسم جديد"') WHERE merchant_id=$1`, [store]);
      await press(page, question, "انشر الآن");
      await question.getByText("تغيّرت بيانات المتجر قبل قليل").waitFor();
      await question.getByText("اسم جديد").waitFor();
      assert.equal(await shopper(store), 404, "nothing went out unseen");
      // The connection breaks: said, and a second press works.
      await page.route("**/api/vendor/site/**", route => route.abort());
      await press(page, question, "انشر الآن");
      await question.getByText("انقطع الاتصال").waitFor();
      await page.unroute("**/api/vendor/site/**");
      await put(context, people.vendor, store, "من زميل");
      await press(page, question, "انشر الآن");
      await press(page, ask(page, "حفظ شخص آخر هذه الصفحة قبلك"), "أظهر النسخة الأخرى");
      assert.equal(await shopper(store), 404);
      await publishNow(page);
      assert.equal(await shopper(store), "من زميل");
      // Without the right there is no button.
      await as(null, "UPDATE souqak.memberships SET permissions = array_remove(permissions, 'vendor.store.publish') WHERE merchant_id=$1", [store]);
      const two = await open(context, store);
      assert.equal(await two.page.getByRole("button", { name: "نشر", exact: true }).count(), 0);
      const list = await versions(two.page);
      assert.equal(await list.getByRole("button", { name: /للمتسوقين/ }).count(), 0);
      step("changes in between, a broken connection, and a person without the right");
    },
    async third() {
      const store = "test-third", context = await start(store), one = await open(context, store), { page } = one;
      await type(one, "عملي");
      await put(context, people.vendor, store, "الزميل الأول");
      await page.getByRole("button", { name: "حفظ", exact: true }).click();
      const clash = ask(page, "حفظ شخص آخر هذه الصفحة قبلك");
      await clash.waitFor();
      // The save arrives, its answer is lost, and a third person saves before the look-up.
      await page.route("**/api/vendor/site/**", async route => {
        if (route.request().method() !== "POST") return route.continue();
        await route.fetch();
        await put(context, people.vendor, store, "الشخص الثالث");
        await route.abort();
      });
      await press(page, clash, "احفظ نسختي مكانها");
      await page.waitForTimeout(1500);
      await clash.waitFor();
      assert.equal(await text(store), "الشخص الثالث");
      await page.unroute("**/api/vendor/site/**");
      await press(page, clash, "ارجع إلى عملي دون حفظ");
      await page.locator('[class*="aside"] li').getByRole("button", { name: "أظهر النسخة الأخرى" }).click();
      await one.shop.getByRole("heading", { name: "الزميل الأول" }).waitFor();
      step("a lost answer and a third person: the first colleague's version stays at hand");
    },
    async phone() {
      const store = "test-publish-phone", context = await start(store, { lang: "en" });
      await approved(store, { name: { ar: "", en: "A store with quite a long name for a phone" }, contact: { phone: "+966500000001", whatsapp: "+966500000002", email: "store@example.test" },
        hours: { sun: [{ from: "09:00", to: "17:00" }], mon: [{ from: "09:00", to: "12:00" }, { from: "16:00", to: "22:00" }] }, policies: { returns: { ar: "", en: "Within 7 days" } } });
      const page = await context.newPage();
      await page.setViewportSize({ width: 390, height: 844 });
      await open(context, store, page);
      const fits = async where => {
        const [over, ...heights] = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll("header button, header a, dialog[open] button")].filter(one => one.checkVisibility()).map(one => one.getBoundingClientRect().height)]);
        assert.ok(over <= 0 && heights.every(height => height >= 44), `${where} fits a phone: ${over}, ${heights}`);
      };
      await page.getByRole("button", { name: "Publish", exact: true }).click();
      const question = ask(page, "Publish your website?");
      await question.waitFor();
      assert.doesNotMatch(await question.innerText(), /[\u0600-\u06ff]/, "no Arabic left");
      await shot(page, "question-en-390");
      await fits("the question");
      await press(page, question, "Publish now");
      await page.getByText("Your website is published. Shoppers see it now.").waitFor();
      await shot(page, "published-en-390");
      await page.getByRole("button", { name: "Versions of your website" }).click();
      await ask(page, "Versions of your website").waitFor();
      await shot(page, "versions-en-390");
      await fits("the list");
      step("English at 390");
    },
  }, { browser, problems, shots });
}
