// S002 to S007 in a real browser, signed in, on real test quotes. After `next build`:
//   SOUQAK_PICTURES=ready node tools/app-local.mjs 3161 tools/checks/supplier-quotes.mjs
// The settings stand in supplier-browser.mjs.
import assert from "node:assert/strict";
import { addSuppliers } from "../../tests/fixtures/supplier-people.mjs";
import { openBrowser, widths } from "./supplier-browser.mjs";

const list = "/supplier/quotes?store=sup-one", form = "/supplier/quotes/new?store=sup-one";
const later = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);

export default async function check({ origin, as }) {
  const database = await globalThis.souqakDatabase;
  const world = await addSuppliers({ as, database }), made = await world.addQuotes();
  const { open, rest, sound, shot, firstBytes, run, sessions } = await openBrowser({ origin, world });
  const cases = {};
  /** The bodies of the writes, as they leave the page. */
  const writes = page => { const sent = []; page.on("request", request => request.method() === "POST" && request.url().includes("/api/supplier/quotes/") && sent.push(request.postDataJSON())); return sent; };
  // A product's card by its title. Not by the card's whole text: there the price follows the name without a space,
  // so "lamp 1" beside 100.50 could not be told from "lamp 1100".
  const card = (page, drawer, name) => drawer.locator("li").filter({ has: page.locator("h3", { hasText: name }) });
  const button = (at, name) => at.getByRole("button", { name, exact: true });
  const quiet = at => { at.errors.length = 0; return at; }; // the browser writes every refusal into its console
  async function terms(page) {
    await page.fill("#until", later); await page.selectOption("#days", "5-7"); await page.fill("#shipping", "15"); await page.fill("#discount", "10.5"); await page.fill("#notes", "التغليف مجاني");
  }

  for (const lang of ["ar", "en"]) for (const width of widths) {
    const t = (ar, en) => lang === "ar" ? ar : en;
    cases[`list-${lang}-${width}`] = async () => {
      const at = await open("supplier", lang, width), { page, drawer } = at;
      await at.go(list);
      assert.equal(await page.locator("html").getAttribute("dir"), lang === "ar" ? "rtl" : "ltr");
      assert.equal(await page.locator("tbody tr").count(), 10);
      await shot(page, `S002-${lang}-${width}`, true);
      await sound(page, width, "main");
      await at.go(list + "&tab=progress&quote=" + made.offered); await drawer.waitFor(); await rest(page);
      await shot(page, `S002-details-${lang}-${width}`);
      await sound(page, width, "dialog[open]");
      return at;
    };
    cases[`form-${lang}-${width}`] = async () => {
      const at = await open("supplier", lang, width), { page, drawer } = at, next = button(page, t("التالي", "Next"));
      await at.go(form);
      assert.equal(await page.getByRole("radio").count(), 12);
      await page.getByRole("radio").nth(2).check({ force: true });
      await shot(page, `S003-${lang}-${width}`, true); await sound(page, width, "main");
      await next.click(); await rest(page);
      await page.locator("#add-product").click(); await drawer.locator("li").first().waitFor(); await rest(page);
      for (const name of t([/كرسي/, /ملاءة/, /حائط 1$/], [/Oak chair/, /Linen sheet/, /Wall lamp 1$/])) await card(page, drawer, name).getByRole("button").click();
      await shot(page, `S007-${lang}-${width}`); await sound(page, width, "dialog[open]");
      await button(drawer, t("إضافة المنتجات المحددة", "Add the chosen products")).click(); await rest(page);
      assert.equal(await page.locator("tbody tr").count(), 3);
      await shot(page, `S004-${lang}-${width}`, true); await sound(page, width, "main");
      await next.click(); await rest(page);
      await button(page, t("إرسال العرض للتاجر", "Send the quote")).click(); await page.locator("#until[aria-invalid]").waitFor(); await rest(page);
      await shot(page, `S005-errors-${lang}-${width}`, true); await sound(page, width, "main");
      await terms(page);
      await shot(page, `S005-${lang}-${width}`, true); await sound(page, width, "main");
      await button(page, t("إرسال العرض للتاجر", "Send the quote")).click();
      await drawer.waitFor(); await rest(page);
      await shot(page, `S006-${lang}-${width}`); await sound(page, width, "dialog[open]");
      return at;
    };
  }

  // Every action with a double click.
  cases["act-new"] = async () => {
    const at = await open("supplier"), { page, drawer } = at, sent = writes(page), next = button(page, "التالي");
    await at.go(list);
    await page.getByRole("link", { name: "إنشاء عرض سعر" }).dblclick(); await page.waitForURL(/quotes\/new/); await at.ready();
    await next.dblclick(); await page.getByRole("alert").getByText("اختر التاجر أولًا").waitFor();
    await page.locator('main input[type="search"]').fill("najd"); await page.getByRole("radio").nth(1).waitFor({ state: "detached" });
    await page.getByText("Najd Home").dblclick(); await rest(page);
    await next.dblclick(); await rest(page);
    assert.equal(await page.locator("#step-title").innerText(), "إضافة المنتجات", "a double click goes one step");
    await next.click(); await page.getByText("أضف منتجًا واحدًا على الأقل.").waitFor(); await rest(page);
    await page.locator("#add-product").dblclick(); await drawer.locator("li").first().waitFor(); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 1);
    await drawer.locator("li").filter({ hasText: "كرسي" }).getByRole("button").click();
    await button(drawer, "إضافة المنتجات المحددة").dblclick(); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 0, "the second press opens nothing");
    assert.equal(await page.locator("tbody tr").count(), 1);
    await page.getByRole("button", { name: "زيادة الكمية: كرسي خشب بلوط" }).dblclick();
    assert.equal(await page.getByLabel("الكمية: كرسي خشب بلوط", { exact: true }).inputValue(), "12", "two presses of plus are two pieces");
    await page.getByLabel("سعر الوحدة: كرسي خشب بلوط").fill("199.50");
    await next.dblclick(); await rest(page);
    assert.deepEqual(sent, [], "nothing is sent by the second press of Next");
    await terms(page);
    await button(page, "إرسال العرض للتاجر").dblclick(); await drawer.getByText("أُرسل عرض السعر").waitFor(); await rest(page);
    assert.deepEqual(sent.map(({ action, traderId, offer }) => [action, traderId, offer.lines]), [["send", "trader-2", [{ productId: "oak-chair", quantity: 12, unitPriceMinor: 19950 }]]]);
    const number = (await drawer.locator("bdi").innerText()).toLowerCase(), quote = await world.readQuote(number);
    assert.deepEqual([quote.status, quote.offers[0].totalMinor], ["offered", 12 * 19950 - 1050 + 1500]);
    await button(drawer, "العودة للعروض").dblclick(); await page.waitForURL(/tab=progress/); await at.ready();
    await at.row(number).waitFor();
    return at;
  };
  cases["act-answer"] = async () => {
    const id = await world.quote("requested", 4), at = await open("supplier", "ar", 390), { page, drawer } = at, sent = writes(page);
    await at.go(list);
    await at.row(id).dblclick(); await drawer.waitFor(); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 1);
    await drawer.getByText("ملاحظات التاجر").waitFor();
    await drawer.getByRole("link", { name: "إعداد العرض" }).dblclick(); await page.waitForURL(/quotes\/new/); await at.ready();
    assert.equal(await page.getByLabel("سعر الوحدة: كرسي خشب بلوط").inputValue(), "240");
    assert.equal(await page.getByRole("button", { name: "تغيير التاجر" }).count(), 0, "the trader who asked stays");
    await button(page, "التالي").click(); await rest(page); await terms(page);
    await button(page, "إرسال العرض للتاجر").dblclick(); await drawer.getByText("أُرسل عرض السعر").waitFor(); await rest(page);
    assert.equal(sent.length, 1);
    assert.equal((await world.readQuote(id)).status, "offered");
    await button(drawer, "إنشاء عرض جديد").dblclick(); await page.waitForURL(url => !url.search.includes("quote=")); await at.ready();
    await page.getByRole("radio").first().waitFor();
    return at;
  };
  cases["act-draft"] = async () => {
    const at = await open("supplier"), { page, drawer } = at, sent = writes(page);
    await at.go(form);
    await page.getByText("Najd Home").click(); await button(page, "التالي").click(); await rest(page);
    await page.locator("#add-product").click(); await drawer.locator("li").first().waitFor(); await rest(page);
    await drawer.locator("li").filter({ hasText: "ملاءة" }).getByRole("button").click(); await button(drawer, "إضافة المنتجات المحددة").click(); await rest(page);
    await page.getByLabel("سعر الوحدة: ملاءة كتان").fill("");
    await button(page, "حفظ كمسودة").dblclick(); await page.getByText("حُفظت المسودة").waitFor(); await rest(page);
    assert.deepEqual(sent.map(({ action }) => action), ["draft"]);
    const id = new URL(page.url()).searchParams.get("quote");
    assert.equal((await world.readQuote(id)).status, "draft");
    await page.getByLabel("سعر الوحدة: ملاءة كتان").fill("80");
    await button(page, "حفظ كمسودة").click(); await page.getByText("حُفظت المسودة").waitFor(); await rest(page);
    assert.equal((await world.readQuote(id)).draft.lines[0].unitPriceMinor, 8000);
    await page.reload(); await at.ready();
    assert.equal(await page.getByLabel("سعر الوحدة: ملاءة كتان").inputValue(), "80", "it goes on after loading again");
    await at.go(list + "&quote=" + id); await drawer.waitFor(); await rest(page);
    await button(drawer, "حذف المسودة").dblclick(); await rest(page);
    const ask = page.locator("dialog dialog[open]"); await ask.waitFor();
    await button(ask, "لا، احتفظ به").click(); await rest(page);
    await button(drawer, "حذف المسودة").click(); await rest(page);
    await button(ask, "حذف المسودة").dblclick(); await page.getByText("حُذفت المسودة.").waitFor(); await rest(page);
    await at.row(id).waitFor({ state: "detached" });
    assert.equal(await page.locator("dialog[open]").count(), 0);
    assert.deepEqual(sent.map(({ action }) => action), ["draft", "draft", "delete"]);
    return at;
  };
  cases["act-decline"] = async () => {
    const id = await world.quote("requested", 5), at = await open("supplier"), { page, drawer } = at, sent = writes(page);
    await at.go(list + "&quote=" + id); await drawer.waitFor(); await rest(page);
    await button(drawer, "رفض").dblclick(); await rest(page);
    const ask = page.locator("dialog dialog[open]"); await ask.waitFor();
    assert.deepEqual(sent, [], "a double click does not answer the question");
    await page.keyboard.press("Escape"); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 1, "Escape closes the question only");
    await button(drawer, "رفض").click(); await rest(page); await shot(page, "S002-decline-ar-1440"); await sound(page, 1440, "dialog dialog[open]");
    await button(ask, "رفض").dblclick();
    await drawer.locator("header").getByText("مرفوض", { exact: true }).waitFor(); await rest(page);
    assert.equal(sent.length, 1);
    assert.equal((await world.readQuote(id)).status, "declined");
    assert.equal(await drawer.getByRole("link").count(), 0, "nothing more to do");
    return at;
  };
  cases["act-list"] = async () => {
    const at = await open("supplier"), { page } = at, settled = () => page.locator('main [aria-busy="true"]').waitFor({ state: "detached" });
    await at.go(list);
    const tab = name => page.locator("main section nav a").filter({ hasText: name });
    await page.getByRole("link", { name: "التالي" }).dblclick(); await page.waitForURL(/page=2/); await rest(page);
    assert.match(page.url(), /page=2$/);
    await page.goBack(); await page.waitForURL(url => !url.search.includes("page")); await settled();
    await tab("مكتمل").dblclick(); await page.waitForURL(/tab=done/); await settled(); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 0);
    assert.ok((await page.locator("tbody tr td:nth-child(4)").allInnerTexts()).every(text => text.includes("تم التحويل لطلب")));
    const status = page.locator("main select").first();
    await status.selectOption("expired"); await page.waitForURL(/status=expired/); await settled();
    assert.equal(await tab("ملغي").getAttribute("aria-current"), "true", "the status opens its tab");
    assert.equal(await page.locator("tbody tr").count(), 1);
    await status.selectOption(""); await page.waitForURL(url => !url.search.includes("status")); await settled();
    await page.locator('main input[type="search"]').fill("لا أحد"); await page.getByText("لا يوجد عرض مطابق هنا").waitFor(); await rest(page);
    await button(page, "إزالة البحث والتصفية").dblclick(); await page.locator("tbody tr").first().waitFor(); await rest(page);
    await page.getByLabel("الفترة").selectOption({ index: 2 }); await page.waitForURL(/month=/); await page.getByText("لا يوجد عرض مطابق هنا").waitFor();
    assert.equal(await page.locator('[data-status="accepted"] b').innerText(), "12", "the figures stay those of the store");
    return at;
  };
  cases["act-picker"] = async () => {
    const at = await open("supplier"), { page, drawer } = at;
    await at.go(form + "&quote=" + made.draft);
    const add = page.locator("#add-product"), cards = drawer.locator("li");
    await add.click(); await cards.first().waitFor(); await rest(page);
    assert.equal(await cards.count(), 12);
    await drawer.getByText("في العرض", { exact: true }).first().waitFor();
    await button(drawer, "عرض المزيد من المنتجات").dblclick(); await cards.nth(23).waitFor();
    assert.equal(await cards.count(), 24);
    await drawer.locator('input[type="search"]').fill("حائط 2"); await page.waitForFunction(() => document.querySelectorAll("dialog li").length === 6);
    const lamp = card(page, drawer, /حائط 2$/);
    await lamp.locator("select").selectOption({ label: "S" }); await lamp.getByRole("button").click(); await lamp.getByText("تمت الإضافة").waitFor();
    await lamp.locator("select").selectOption({ label: "M" }); await lamp.getByRole("button").click();
    await drawer.getByText("المحدد: منتجان").waitFor();
    await drawer.locator("select").first().selectOption("furniture"); await drawer.getByText("مصباح حائط 21").waitFor();
    await button(drawer, "إضافة المنتجات المحددة").click(); await rest(page);
    assert.equal(await page.evaluate(() => document.activeElement.id), "add-product");
    assert.deepEqual(await page.locator("tbody tr td:first-child small").allInnerTexts(), ["S", "M"]);
    await page.getByRole("button", { name: "حذف من العرض: مصباح حائط 2 (S)" }).dblclick(); await rest(page);
    assert.equal(await page.locator("tbody tr").count(), 3, "a double click removes one line");
    await add.click(); await cards.first().waitFor(); await rest(page); await cards.last().getByRole("button").click();
    await page.keyboard.press("Escape"); await rest(page);
    assert.equal(await page.locator("tbody tr").count(), 3, "Escape adds nothing");
    return at;
  };
  cases["act-keyboard"] = async () => {
    const at = await open("supplier", "en"), { page, drawer } = at, press = async key => { await page.keyboard.press(key); };
    await at.go(form);
    await page.locator('main input[type="search"]').focus(); await press("Tab"); await press("Space");
    assert.equal(await page.getByRole("radio").first().isChecked(), true);
    await press("ArrowRight");
    const next = button(page, "Next"); await next.focus(); await press("Enter"); await rest(page);
    assert.equal(await page.evaluate(() => document.activeElement.id), "step-title");
    await press("Tab"); assert.equal(await page.evaluate(() => document.activeElement.id), "add-product");
    await press("Enter"); await drawer.locator("li").first().waitFor(); await rest(page);
    assert.equal(await page.evaluate(() => document.activeElement.type), "search");
    await page.keyboard.type("Oak"); await page.waitForFunction(() => document.querySelectorAll("dialog li").length === 1);
    await press("Tab"); await press("Tab");
    assert.equal(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle !== "none"), true, "the focus is visible");
    await press("Enter"); await button(drawer, "Add the chosen products").focus(); await press("Enter"); await rest(page);
    await page.getByLabel("Price each: Oak chair").focus(); await page.keyboard.press("Control+a"); await page.keyboard.type("111");
    await next.focus(); await press("Enter"); await rest(page);
    await button(page, "Send the quote").focus(); await press("Enter"); await rest(page);
    assert.equal(await page.evaluate(() => document.activeElement.id), "until", "the first wrong field");
    await terms(page);
    await button(page, "Send the quote").focus(); await press("Enter"); await drawer.getByText("The quote is sent").waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Back to the quotes");
    return at;
  };
  // The same, but Forward always comes before the page has drawn what Back asked for. Without the repair it fails each time.
  cases["act-forward-at-once"] = async () => {
    const at = await open("supplier"), { page, drawer } = at;
    await at.go(list);
    await page.evaluate(() => { window.steps = []; addEventListener("popstate", () => steps.push(location.search), { capture: true }); });
    for (let n = 0; n < 3; n++) {
      await at.row(made.requested).click(); await drawer.waitFor(); await rest(page);
      await page.evaluate(() => { steps.length = 0;
        addEventListener("popstate", () => { history.forward(); const end = performance.now() + 150; while (performance.now() < end); }, { capture: true, once: true }); });
      await page.keyboard.press("Escape"); await page.waitForFunction(() => steps.length === 2);
      assert.deepEqual(await page.evaluate(() => steps.map(one => one.includes("quote="))), [false, true], "Back, then Forward");
      await drawer.waitFor({ timeout: 4000 }); await rest(page);
      await page.keyboard.press("Escape"); await page.waitForURL(url => !url.search.includes("quote=")); await rest(page);
    }
    return at;
  };
  cases["act-forward"] = async () => {
    const at = await open("supplier"), { page, drawer } = at;
    await at.go(list);
    for (let n = 0; n < 8; n++) {
      await at.row(made.requested).click(); await drawer.waitFor(); await rest(page);
      await page.keyboard.press("Escape"); await page.waitForURL(url => !url.search.includes("quote="));
      await page.goForward(); await drawer.waitFor({ timeout: 4000 }); await rest(page);
      // This time the address is replaced, so the next round opens the quote anew.
      await page.keyboard.press("Escape"); await page.waitForURL(url => !url.search.includes("quote=")); await rest(page);
    }
    return at;
  };

  /** The form of a new request, ready to be sent. */
  async function ready(n = 6) {
    const id = await world.quote("requested", n), at = await open("supplier"), { page } = at;
    await at.go(form + "&quote=" + id); await button(page, "التالي").click(); await rest(page); await terms(page);
    return { ...at, id, sent: writes(page), press: () => button(page, "إرسال العرض للتاجر").click(), notes: () => page.inputValue("#notes") };
  }
  cases["trouble-stale"] = async () => {
    const at = await ready(), { page, id } = at;
    const quote = await world.readQuote(id);
    await world.change(id, { action: "decline", revision: quote.revision });
    await at.press(); await page.getByRole("alert").getByText("تغيّر العرض قبل أن تحفظ").waitFor(); await rest(page);
    assert.equal(await at.notes(), "التغليف مجاني");
    await page.evaluate(() => { onbeforeunload = null; });
    page.on("dialog", dialog => dialog.accept());
    await page.getByRole("link", { name: "افتح العرض كما هو الآن" }).click(); await at.drawer.getByText("مرفوض").first().waitFor();
    return quiet(at);
  };
  cases["trouble-lost-answer"] = async () => {
    const at = await ready(7), { page, id, sent } = at;
    let lost = false;
    await page.route("**/api/supplier/quotes/sup-one/" + id, async route => { if (lost) return route.continue(); lost = true; await route.fetch(); await route.abort(); });
    await at.press(); await page.getByText("لم يصلنا رد").waitFor(); await rest(page);
    assert.equal(await page.locator("#notes").isDisabled(), true, "nothing changes until it is known");
    await button(page, "أعد المحاولة").dblclick(); await at.drawer.getByText("أُرسل عرض السعر").waitFor();
    assert.equal(sent.length, 2); assert.deepEqual(sent[0], sent[1], "the very same request");
    assert.equal((await world.readQuote(id)).offers.length, 1);
    return quiet(at);
  };
  cases["trouble-session"] = async () => {
    const at = await ready(8), { page, context, id } = at;
    await context.clearCookies({ name: /session/ });
    await at.press(); await page.getByRole("alert").getByText("انتهت جلستك").waitFor(); await rest(page);
    assert.equal(await at.notes(), "التغليف مجاني");
    await context.addCookies(sessions.get("supplier"));
    await at.press(); await at.drawer.getByText("أُرسل عرض السعر").waitFor();
    assert.equal((await world.readQuote(id)).status, "offered");
    return quiet(at);
  };
  cases["trouble-other-account"] = async () => {
    const second = await open("supplierTwo"); await second.context.close();
    const at = await ready(9), { page, context, id } = at;
    await context.clearCookies({ name: /session/ }); await context.addCookies(sessions.get("supplierTwo"));
    await at.press(); await page.locator("main").getByText("سُجّل الدخول الآن بحساب آخر").waitFor();
    assert.equal(await page.locator("#notes").count(), 0, "nothing of the first person stays");
    assert.equal((await world.readQuote(id)).status, "requested");
    return quiet(at);
  };
  cases["trouble-refused-field"] = async () => {
    const at = await ready(10), { page } = at;
    await page.route("**/api/supplier/quotes/sup-one/*", route => route.fulfill({ status: 400, json: { error: "invalid", fields: { "lines.1.productId": "not_found" } } }));
    await at.press(); await page.getByText("لم يعد هذا المنتج في متجرك").waitFor(); await rest(page);
    assert.equal(await page.locator("#step-title").innerText(), "إضافة المنتجات", "the step with the wrong field opens");
    return quiet(at);
  };
  cases["trouble-offline"] = async () => {
    const at = await open("supplier"), { page, context, drawer } = at;
    await at.go(list); await context.setOffline(true);
    await page.getByRole("link", { name: "التالي" }).click(); await page.getByText("تعذّر الوصول إلى سوقك").waitFor();
    await context.setOffline(false);
    await at.go(form + "&quote=" + made.draft); await context.setOffline(true);
    await page.locator("#add-product").click(); await drawer.getByText("تعذّر تحميل القائمة.").waitFor(); await rest(page);
    await context.setOffline(false); await button(drawer, "حاول مرة أخرى").click(); await drawer.locator("li").first().waitFor();
    return quiet(at);
  };

  const state = (person, path, text, name) => async () => {
    for (const lang of ["ar", "en"]) for (const width of [1440, 390]) {
      const at = await open(person, lang, width), { page } = at;
      await at.go(path); await page.locator("main").getByText(text[lang === "ar" ? 0 : 1]).first().waitFor();
      await shot(page, `quotes-${name}-${lang}-${width}`); await sound(page, width, "main");
      assert.deepEqual(at.errors, []); await at.context.close();
    }
  };
  const denied = ["ليست لديك صلاحية لفتح هذه الصفحة", "You do not have the right to open this page"];
  cases["state-empty"] = state("supplierEmpty", "/supplier/quotes", ["لا توجد عروض بعد", "No quotes yet"], "empty");
  cases["state-no-trader"] = state("supplierEmpty", "/supplier/quotes/new", ["لم يطلب منك أي تاجر", "No trader has asked you"], "no-trader");
  cases["state-denied"] = state("supplierReads", list, denied, "denied");
  cases["state-form-denied"] = state("supplierWithout", form, denied, "form-denied");
  cases["state-stranger"] = state("supplierEmpty", list, denied, "stranger");
  cases["state-choose"] = state("supplierTwo", "/supplier/quotes", ["اختر المتجر", "Choose the store"], "choose");
  cases["state-missing"] = state("supplier", form + "&quote=q-2026-99999", ["لم نجد هذا العرض", "We could not find this quote"], "missing");
  cases["state-reads-only"] = async () => {
    const at = await open("supplierWithout"), { page, drawer } = at;
    await at.go(list + "&quote=" + made.requested); await drawer.waitFor();
    assert.equal(await page.getByRole("link", { name: "إنشاء عرض سعر" }).count(), 0);
    assert.equal(await drawer.locator("footer a, footer button").count(), 0);
    await drawer.getByText("ليست لديك صلاحية للرد على هذا الطلب.").waitFor();
    return at;
  };
  cases["state-writes-only"] = async () => {
    const at = await open("supplierWriter"), { page } = at;
    await at.go(form + "&quote=" + made.draft); await button(page, "التالي").click(); await rest(page);
    assert.equal(await button(page, "إرسال العرض للتاجر").count(), 0);
    await page.getByText("ليست لديك صلاحية لإرسال العروض").waitFor();
    return at;
  };
  cases["state-guest"] = async () => {
    const at = await open(null), { page } = at;
    for (const path of [list, form]) { await page.goto(origin + path); await page.waitForURL(url => url.pathname === "/sign-in" && url.searchParams.get("next") === path); }
    return at;
  };
  cases["state-loading"] = async () => {
    const at = await open("supplier");
    for (const path of [list, form]) assert.ok((await firstBytes(at.context, path)).includes("جارٍ التحميل"), "the first bytes already say that it loads");
    return at;
  };
  await run(cases, { "state-failed": async () => {
    // Alone, because the whole app loses its database.
    const at = await open("supplier"), whole = globalThis.souqakDatabase;
    globalThis.souqakDatabase = Promise.reject(Error("Test: no database")); globalThis.souqakDatabase.catch(() => {});
    try { for (const path of [list, form]) { await at.go(path); await at.page.getByText("تعذّر تحميل هذه الصفحة الآن").waitFor(); } } finally { globalThis.souqakDatabase = whole; }
    return quiet(at);
  } });
}
