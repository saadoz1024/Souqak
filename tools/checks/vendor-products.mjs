// The vendor's product list (V056) in a real browser, signed in, on the embedded database.
//   npm run build && node tools/app-local.mjs 3150 tools/checks/vendor-products.mjs
// With SOUQAK_SHOTS=<folder> it also keeps pictures there, beside the approved page.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { launch, openFrame, serve, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS;
const list = "/vendor/products?store=test-one";

/** Texts with their place and look, to compare with the approved page. */
const texts = () => [...document.querySelectorAll("h1,h1+p,nav[aria-labelledby] li span:last-child,main button span,th,label>span,select,input[type=search]")].filter(e => e.checkVisibility()).map(e => {
  const b = e.getBoundingClientRect(), s = getComputedStyle(e);
  return { words: (e.placeholder || (e.tagName === "SELECT" ? "<select>" : e.textContent)).trim(), x: Math.round(b.x), y: Math.round(b.y + scrollY), w: Math.round(b.width), size: s.fontSize, weight: s.fontWeight, color: s.color };
}).filter(({ words, w }) => words && w > 1);

export default async function check({ origin, people, as }) {
  if (out) mkdirSync(out, { recursive: true });
  const [gallery, browser] = [await serve(), await launch()];
  const failures = [];
  const contexts = new Map();
  async function enter(name) {
    // Five tries a minute for each person: sign in once and share the cookie.
    const context = await browser.newContext(), page = await context.newPage(), person = people[name];
    await page.goto(origin + "/vendor/products", { waitUntil: "networkidle" });
    assert.match(page.url(), /\/sign-in\?next=%2Fvendor%2Fproducts$/, "a guest is asked to sign in");
    await page.fill("#email", person.email);
    await page.fill("#password", person.password);
    await page.press("#password", "Enter");
    await page.waitForURL(url => !url.pathname.startsWith("/sign-in"));
    contexts.set(name, { cookies: await context.cookies(), landed: new URL(page.url()) });
    await context.close();
  }
  await Promise.all(["vendor", "twoStores", "closedStore", "shopper"].map(enter));
  assert.equal(contexts.get("vendor").landed.search, "?store=test-one", "one store opens at once");
  assert.equal(contexts.get("twoStores").landed.search, "", "two stores ask which one");

  async function open(name, lang, width, address) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...contexts.get(name).cookies, { name: "souqak-lang", value: lang, url: origin }]);
    const page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    await page.goto(origin + address, { waitUntil: "networkidle" });
    await settle(page);
    return { context, page, errors };
  }
  const shot = (page, name) => out && page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  async function step(name, work) {
    try { await work(); console.log("ok   " + name); } catch (error) { failures.push(name); console.log("FAIL " + name + "\n     " + error.message.split("\n").slice(0, 6).join("\n     ") + "\n     " + error.stack.match(/vendor-products\.mjs:\d+/g)?.[0]); }
  }
  async function healthy(page, errors, width) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    assert.deepEqual(await page.evaluate(() => [...document.images].filter(i => i.complete && !i.naturalWidth).map(i => i.src)), [], "no broken picture");
    if (width < 500) assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main a,main button,main select,main label")].filter(e => e.checkVisibility())
      .map(e => [e.textContent.trim().slice(0, 20) || e.firstElementChild?.getAttribute("aria-label"), e.getBoundingClientRect()]).filter(([, b]) => b.width < 43.5 || b.height < 43.5).map(([n, b]) => `${n} ${Math.round(b.width)}x${Math.round(b.height)}`)), [], "44 px to touch");
    assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id + ": " + v.nodes[0].target), []);
    assert.deepEqual(errors, []);
  }

  // The look, and each state. Nothing is changed here, so all sizes run side by side.
  await Promise.all(["ar", "en"].flatMap(lang => [1440, 390].map(width => step(`look ${lang} ${width}`, async () => {
    const { context, page, errors } = await open("vendor", lang, width, list);
    await shot(page, `V056-${lang}-${width}-built`);
    await healthy(page, errors, width);
    if (out) {
      const { page: approved } = await openFrame(browser, gallery.origin, "V056", lang, width);
      await approved.screenshot({ path: `${out}/V056-${lang}-${width}-approved.png`, fullPage: true });
      const left = await page.evaluate(texts);
      for (const text of await approved.evaluate(texts)) {
        const at = left.findIndex(({ words }) => words === text.words);
        if (at < 0) { console.log(`     ${lang} ${width} only approved: ${text.words}`); continue; }
        const [mine] = left.splice(at, 1);
        const other = Object.keys(text).filter(key => typeof text[key] === "number" ? Math.abs(text[key] - mine[key]) > 2 : text[key] !== mine[key]);
        if (other.length) console.log(`     ${lang} ${width} differs: ${text.words} ${other.map(key => `${key} ${text[key]}>${mine[key]}`).join(", ")}`);
      }
      await approved.close();
    }
    await context.close();
  }))));
  const states = [["none", "vendor", list + "&search=zzzz"], ["empty", "twoStores", "/vendor/products?store=test-three"], ["choice", "twoStores", "/vendor/products"],
    ["closed", "closedStore", "/vendor/products"], ["denied", "shopper", "/vendor/products"], ["foreign", "vendor", "/vendor/products?store=test-two"]];
  await Promise.all([["ar", 1440], ["en", 390]].map(([lang, width]) => step(`states ${lang} ${width}`, async () => {
    for (const [name, who, address] of states) {
      const { context, page, errors } = await open(who, lang, width, address);
      await shot(page, `V056-${name}-${lang}-${width}`);
      await healthy(page, errors, width).catch(error => { throw Error(name + ": " + error.message); });
      await context.close();
    }
  })));

  // Working with it. These change products, so they run one after the other.
  for (const [lang, width] of [["ar", 390], ["en", 1440]]) await step(`work ${lang} ${width}`, async () => {
    // The run before deleted one. Without a new one there is no second page.
    if (lang === "en") await as(null, `INSERT INTO souqak.products VALUES ('spare','test-one','spare',false,'منتج إضافي','Spare product','وصف','Text','home','brand',1000,1000,4,'store',1)`);
    const { context, page, errors } = await open("vendor", lang, width, list);
    const ar = lang === "ar", main = page.locator("main"), rows = main.locator("tbody tr"), message = main.locator('div[role="status"]');
    const button = (a, e) => main.getByRole("button", { name: ar ? a : e, exact: true });
    const product = n => rows.filter({ has: page.getByText(ar ? `منتج تجريبي ${n}` : `Test product ${n}`, { exact: true }) });
    const settled = () => page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]'));
    const total = async n => page.waitForFunction(count => document.querySelector('main p[role="status"]')?.textContent.match(/\d+/g)?.at(-1) === String(count), n);

    // Search while typing, Back, and what was typed stays.
    const search = main.getByRole("searchbox");
    await search.pressSequentially(ar ? "تجريبي 10" : "product 10", { delay: 30 });
    await total(1);
    assert.equal(await search.inputValue(), ar ? "تجريبي 10" : "product 10");
    await search.fill("");
    await page.waitForFunction(() => document.querySelectorAll("main tbody tr").length === 10);
    await main.locator("select").nth(1).selectOption("out");
    await total(2);
    assert.match(page.url(), /stock=out/);
    await page.goBack();
    await page.waitForFunction(() => document.querySelectorAll("main tbody tr").length === 10);
    assert.equal(await main.locator("select").nth(1).inputValue(), "");
    await button("تصفية متقدمة", "Advanced filter").click();
    await main.getByLabel(ar ? "المتوفر في المخزون فقط" : "In stock only").check();
    await page.waitForURL(/stock=in/);
    await settled();
    await main.getByLabel(ar ? "المتوفر في المخزون فقط" : "In stock only").uncheck();
    await page.waitForURL(url => !url.search.includes("stock"));

    // The second page, and Back to the first.
    await main.getByRole("link", { name: ar ? "صفحة 2" : "Page 2" }).click();
    await page.waitForFunction(() => document.querySelectorAll("main tbody tr").length < 10);
    await page.goBack();
    await page.waitForFunction(() => document.querySelectorAll("main tbody tr").length === 10);

    // Nothing ticked, then the switch with the keyboard.
    await button("إخفاء", "Hide").click();
    await message.getByText(ar ? "اختر منتجًا واحدًا على الأقل أولًا." : "Select at least one product first.").waitFor();
    const toggle = product(9).getByRole("switch");
    await toggle.focus();
    await page.keyboard.press("Space");
    await message.getByText(ar ? "أُخفي عن المتجر: منتج واحد" : "Hidden from the store: 1 product").waitFor();
    await settled();
    assert.equal(await toggle.isChecked(), false);
    assert.ok(await toggle.evaluate(e => e === document.activeElement), "the keyboard stays on the switch");
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await toggle.isChecked(), false, "it was saved");

    // Two products at once.
    for (const n of [9, 10]) await product(n).getByRole("checkbox").first().check();
    await button("نشر", "Publish").click();
    await message.getByText(ar ? "نُشر: منتج واحد" : "Published: 1 product").waitFor();
    await message.getByText(ar ? "لا يحتاج إلى نشر: منتج واحد" : "Nothing to publish: 1 product").waitFor();
    await settled();
    assert.equal(await toggle.isChecked(), true);
    assert.equal(await main.locator("tbody input:not([role]):checked").count(), 0, "no tick is left for the next button");

    // Somebody else changes it meanwhile: nothing is overwritten and the page says so.
    // Each language takes a product that no other step has changed.
    const shared = ar ? 5 : 3;
    const other = await context.newPage();
    await other.goto(origin + list, { waitUntil: "networkidle" });
    await other.locator("main tbody tr").filter({ has: other.getByText(ar ? `منتج تجريبي ${shared}` : `Test product ${shared}`, { exact: true }) }).getByRole("switch").click();
    await other.locator('main div[role="status"] li').first().waitFor();
    await product(shared).getByRole("switch").click();
    await message.getByText(ar ? /غيّره شخص آخر قبلك/ : /Somebody else changed it first/).waitFor();
    await settled();
    assert.equal(await product(shared).getByRole("switch").isChecked(), false);
    await other.close();

    // No connection: the switch goes back and nothing is claimed.
    await page.route("**/api/vendor/products/**", route => route.abort());
    await product(10).getByRole("switch").click();
    await message.getByText(ar ? /انقطع الاتصال/ : /The connection broke/).waitFor();
    await settled();
    assert.equal(await product(10).getByRole("switch").isChecked(), true);
    await page.unroute("**/api/vendor/products/**");
    errors.splice(0); // the browser logs the broken request itself

    // Deleting: refused in the store, asked first, and "keep" keeps it.
    const n = ar ? 7 : 6;
    await product(n).getByRole("checkbox").first().check();
    await button("حذف", "Delete").click();
    await message.getByText(ar ? /أخفِ المنتج أولًا/ : /Hide a product first/).waitFor();
    await button("إخفاء", "Hide").click();
    await message.getByText(ar ? "أُخفي عن المتجر: منتج واحد" : "Hidden from the store: 1 product").waitFor();
    await settled();
    await product(n).getByRole("checkbox").first().check();
    await button("حذف", "Delete").click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await shot(page, `V055-${lang}-${width}-built`);
    assert.deepEqual((await new AxeBuilder({ page }).include("dialog").analyze()).violations.map(v => v.id), []);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await product(n).count(), 1);
    await button("حذف", "Delete").click();
    await dialog.getByRole("button", { name: ar ? "حذف" : "Delete", exact: true }).click();
    await message.getByText(ar ? "حُذف: منتج واحد" : "Deleted: 1 product").waitFor();
    await settled();
    await page.waitForFunction(text => ![...document.querySelectorAll("main tbody bdi")].some(e => e.textContent === text), ar ? `منتج تجريبي ${n}` : `Test product ${n}`);
    await shot(page, `V056-message-${lang}-${width}`);
    assert.deepEqual(errors, []);

    // The header's own controls, on this page too.
    await page.getByRole("button", { name: ar ? "EN English" : "العربية" }).click();
    await page.waitForFunction(dir => document.documentElement.dir === dir, ar ? "ltr" : "rtl");
    assert.match(page.url(), /store=test-one/);
    await context.close();
  });

  await step("log out ends the session", async () => {
    const { context, page } = await open("closedStore", "en", 1440, "/vendor/products");
    await page.getByRole("button", { name: "Log out" }).click();
    await page.waitForURL(/\/sign-in$/);
    await page.goto(origin + "/vendor/products?store=test-closed");
    assert.match(page.url(), /\/sign-in\?next=/);
    await context.close();
  });
  await browser.close();
  gallery.close();
  if (failures.length) throw Error(`${failures.length} failed: ${failures.join(", ")}`);
}
