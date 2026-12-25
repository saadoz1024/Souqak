// The vendor's product list (V056) in a real browser, signed in, on the embedded database.
//   npm run build && node tools/app-local.mjs 3150 tools/checks/vendor-products.mjs
// With SOUQAK_SHOTS=<folder> it also keeps pictures there, beside the approved page.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { asked, calm, dice, leaving, patient, place, pressAround, timed, wasDouble, wasInTime, watch } from "./quick-presses.mjs";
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
  const shot = (page, name, fullPage = true) => out && page.screenshot({ path: `${out}/${name}.png`, fullPage });
  // SOUQAK_STEPS=<pattern> runs only the cases with such a name.
  const wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
  let ran = 0;
  async function step(name, work) {
    if (!wanted.test(name)) return;
    ran++;
    try { await work(); console.log("ok   " + name); } catch (error) { failures.push(name); console.log("FAIL " + name + "\n     " + error.message.split("\n").slice(0, 6).join("\n     ") + "\n     " + error.stack.match(/vendor-products\.mjs:\d+/g)?.[0]); }
  }
  async function until(read, wanted) {
    let last;
    for (let n = 0; n < 80; n++) {
      last = await read().catch(() => undefined);
      if (last === wanted) return;
      await new Promise(done => setTimeout(done, 100));
    }
    assert.equal(last, wanted);
  }
  async function healthy(page, errors, width) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    assert.deepEqual(await page.evaluate(() => [...document.images].filter(i => i.complete && !i.naturalWidth).map(i => i.src)), [], "no broken picture");
    if (width < 500) assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main a,main button,main select,main label")].filter(e => e.checkVisibility())
      .map(e => [e.textContent.trim().slice(0, 20) || e.firstElementChild?.getAttribute("aria-label"), e.getBoundingClientRect()]).filter(([, b]) => b.width < 43.5 || b.height < 43.5).map(([n, b]) => `${n} ${Math.round(b.width)}x${Math.round(b.height)}`)), [], "44 px to touch");
    // While a new list arrives Next takes the title away for up to 0.1 s and puts it back.
    await page.waitForFunction(() => document.title);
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
    // The way there has only just come back with the longer list. The page takes no press on what appeared a moment ago when it
    // follows another press within 0.8 s: it was meant for what lay there before.
    await page.waitForTimeout(900);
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
    // The whole connection is cut: the page and its message stay, also for a filter and a search.
    await context.setOffline(true);
    const before = page.url();
    await product(10).getByRole("switch").click();
    await message.getByText(ar ? /انقطع الاتصال/ : /The connection broke/).waitFor();
    await shot(page, `V056-offline-${lang}-${width}`);
    await button("حدّث القائمة", "Load the list again").click();
    await main.locator("select").first().selectOption({ index: 1 });
    await message.getByText(ar ? /تعذّر الوصول إلى سوقك/ : /Souqak cannot be reached/).waitFor();
    await search.fill("zzz");
    await page.waitForTimeout(600);
    assert.equal(page.url(), before);
    assert.equal(await rows.count(), 10, "the list stays");
    assert.equal(await main.locator("select").first().inputValue(), "", "the filter goes back");
    await search.fill("");
    await page.waitForTimeout(600);
    // Somebody hides it meanwhile. The list is read again by itself once the connection is back.
    await as(null, "UPDATE souqak.products SET published = false, revision = revision + 1 WHERE id = 'test-one-product-10'");
    await product(10).getByRole("switch").click();
    await message.getByText(ar ? /انقطع الاتصال/ : /The connection broke/).waitFor();
    await context.setOffline(false);
    await until(() => product(10).getByRole("switch").isChecked(), false);
    await as(null, "UPDATE souqak.products SET published = true, revision = revision + 1 WHERE id = 'test-one-product-10'");
    await page.reload({ waitUntil: "networkidle" });
    errors.splice(0); // the browser logs the broken requests itself

    // A proxy answers instead of us: nobody knows whether it was saved.
    await page.route("**/api/vendor/products/**", route => route.fulfill({ status: 502, body: "<html>" }), { times: 1 });
    await product(10).getByRole("switch").click();
    await message.getByText(ar ? /قد يكون التغيير حُفظ/ : /may have been saved/).waitFor();
    await button("حدّث القائمة", "Load the list again").click();
    await button("حدّث القائمة", "Load the list again").waitFor({ state: "hidden" });
    await settled();

    // Two saves at once: both results stay, and a product on its way is not left out in silence.
    await page.route("**/api/vendor/products/**", async route => { await new Promise(done => setTimeout(done, 1500)); await route.continue(); });
    const pair = [9, 10];
    await product(pair[0]).getByRole("switch").click();
    for (const n of pair) await product(n).getByRole("checkbox").first().check();
    await button("إخفاء", "Hide").click();
    await message.getByText(ar ? /ما زال يُحفظ/ : /Still being saved/).waitFor();
    await until(() => message.getByText(ar ? "أُخفي عن المتجر: منتج واحد" : "Hidden from the store: 1 product").count(), 2);
    await settled();
    await page.unroute("**/api/vendor/products/**");
    for (const n of pair) await product(n).getByRole("checkbox").first().check();
    await button("نشر", "Publish").click();
    await message.getByText(ar ? "نُشر: منتجان" : "Published: 2 products").waitFor();
    await settled();
    errors.splice(0);

    // A product that leaves the filtered list takes the keyboard's place with it: the title gets it.
    await main.locator("select").nth(1).selectOption("published");
    await page.waitForURL(/status=published/);
    await settled();
    await product(pair[0]).getByRole("switch").focus();
    await page.keyboard.press("Space");
    await until(() => product(pair[0]).count(), 0);
    await until(() => page.evaluate(() => document.activeElement?.tagName), "H1");
    await as(null, "UPDATE souqak.products SET published = true, revision = revision + 1 WHERE id = $1", [`test-one-product-${pair[0]}`]);
    await page.goto(origin + list, { waitUntil: "networkidle" });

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
    // Only what is on the screen: the grey layer covers no more than that.
    await shot(page, `V055-${lang}-${width}-built`, false);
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

  await step("the last product of the last page", async () => {
    const { context, page } = await open("vendor", "en", 1440, list);
    const { total } = await page.evaluate(async () => (await (await fetch("/api/vendor/products/test-one")).json()).result);
    for (let n = total; n <= 10; n++) await as(null, `INSERT INTO souqak.products VALUES ($1,'test-one',$1,false,'منتج أخير','Last ' || $1,'وصف','Text','home','brand',1000,1000,4,'store',1)`, [`last-${n}`]);
    await page.goto(origin + list + "&page=2", { waitUntil: "networkidle" });
    const boxes = page.locator("main tbody tr");
    assert.ok(await boxes.count() >= 1);
    // All that is on this page: hide first, then delete.
    await page.getByLabel("Select all").check();
    await page.locator("main").getByRole("button", { name: "Hide", exact: true }).click();
    await page.locator('main div[role="status"] li').first().waitFor();
    await page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]'));
    if (!await page.getByLabel("Select all").isChecked()) await page.getByLabel("Select all").check();
    await page.locator("main").getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
    await page.waitForURL(url => !url.search.includes("page="));
    await page.getByText(/^Deleted: /).waitFor();
    await until(() => page.evaluate(() => document.activeElement !== document.body), true);
    await context.close();
  });
  // Eleven products or more: what is on page 2 is all that a save has to empty.
  let made = 0; // an id is never used twice
  const shown = (await as(null, "SELECT id FROM souqak.products WHERE merchant_id = 'test-one' AND published")).map(({ id }) => id);
  const lastPage = async left => {
    await as(null, "DELETE FROM souqak.products WHERE id LIKE 'end-%'");
    const { context, page } = await open("vendor", "en", 1440, list);
    const { total } = await page.evaluate(async () => (await (await fetch("/api/vendor/products/test-one")).json()).result);
    for (let n = total; n < 10 + left; n++) await as(null, `INSERT INTO souqak.products VALUES ($1,'test-one',$1,$2,'منتج أخير','End ' || $1,'وصف','Text','home','brand',1000,1000,4,'store',1)`, [`end-${++made}`, left > 1]);
    return { context, page, rows: page.locator("main tbody tr"), message: page.locator('main div[role="status"]') };
  };
  await step("a filter chosen while a delete empties the last page", async () => {
    const { context, page, rows, message } = await lastPage(1);
    await page.goto(origin + list + "&page=2", { waitUntil: "networkidle" });
    assert.equal(await rows.count(), 1);
    if (await rows.getByRole("switch").isChecked()) {
      await rows.getByRole("switch").click();
      await page.getByText("Hidden from the store: 1 product").waitFor();
      await page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]'));
    }
    await page.route("**/api/vendor/products/**", async route => { const response = await route.fetch(); await new Promise(done => setTimeout(done, 700)); await route.fulfill({ response }); });
    await page.getByLabel("Select all").check();
    await page.locator("main").getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
    await page.locator("main select").nth(1).selectOption("published");
    await message.getByText("Deleted: 1 product").waitFor();
    await page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]'));
    await page.waitForTimeout(1500);
    assert.match(page.url(), /status=published/, "the choice made meanwhile wins");
    assert.equal(await page.locator("main select").nth(1).inputValue(), "published");
    assert.equal(await message.getByText("Deleted: 1 product").count(), 1);
    await context.close();
  });
  await step("two hides a second apart empty the last page", async () => {
    for (const apart of [50, 400, 1000, 1500]) {
      const { context, page, rows, message } = await lastPage(2);
      await page.goto(origin + list + "&status=published", { waitUntil: "networkidle" });
      // Page 2 of the published ones keeps exactly two.
      const { total } = await page.evaluate(async () => (await (await fetch("/api/vendor/products/test-one?status=published")).json()).result);
      for (let n = total; n < 12; n++) await as(null, `INSERT INTO souqak.products VALUES ($1,'test-one',$1,true,'منتج أخير','End ' || $1,'وصف','Text','home','brand',1000,1000,4,'store',1)`, [`end-${++made}`]);
      if (total > 12) await as(null, "UPDATE souqak.products SET published = false WHERE id IN (SELECT id FROM souqak.products WHERE id LIKE 'end-%' AND published LIMIT $1)", [total - 12]);
      await page.goto(origin + list + "&status=published&page=2", { waitUntil: "networkidle" });
      assert.equal(await rows.count(), 2);
      await page.route("**/api/vendor/products/**", async route => { const response = await route.fetch(); await new Promise(done => setTimeout(done, 300)); await route.fulfill({ response }); });
      const [first, second] = await rows.getByRole("switch").evaluateAll(all => all.map(e => e.getAttribute("aria-label")));
      await page.getByRole("switch", { name: first, exact: true }).press("Space");
      await page.waitForTimeout(apart);
      await page.getByRole("switch", { name: second, exact: true }).press("Space");
      await page.waitForURL(url => !url.search.includes("page="));
      await until(() => rows.count(), 10);
      await page.waitForTimeout(800);
      assert.match(await message.innerText(), /Hidden from the store: 1 product/, apart + " ms: the message stays");
      assert.equal(await page.evaluate(() => document.activeElement !== document.body), true, apart + " ms: the keyboard keeps its place");
      assert.match(page.url(), /status=published/);
      await context.close();
    }
    // The next cases find the store as it was.
    await as(null, "DELETE FROM souqak.products WHERE id LIKE 'end-%'");
    await as(null, "UPDATE souqak.products SET published = true, revision = revision + 1 WHERE id = ANY($1) AND NOT published", [shown]);
  });
  await step("Back wins over a choice that still tests the connection", async () => {
    const { context, page } = await open("vendor", "en", 1440, list);
    await page.locator("main select").nth(1).selectOption("published");
    await page.waitForURL(/status=published/);
    await page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]'));
    await page.route("**/design/logo.svg", async route => { await new Promise(done => setTimeout(done, 1000)); await route.continue(); });
    await page.locator("main select").nth(1).selectOption("draft");
    await page.waitForTimeout(200);
    await page.goBack();
    await page.waitForTimeout(2000);
    assert.doesNotMatch(page.url(), /status=/);
    await context.close();
  });
  await step("Back after a filter on an address past the last page", async () => {
    // Of its own: the cases before this one leave fewer than two pages.
    for (let n = 0; n < 12; n++) await as(null, `INSERT INTO souqak.products VALUES ($1,'test-one',$1,true,'منتج صفحة','Page ' || $1,'وصف','Text','home','brand',1000,1000,4,'store',1)`, [`page-${n}`]);
    const { context, page } = await open("vendor", "en", 1440, list + "&page=9");
    const rows = page.locator("main tbody tr"), status = page.locator("main select").nth(1), names = () => rows.locator("bdi").first().innerText();
    const quiet = () => page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]'));
    await page.waitForURL(url => /^[2-8]$/.test(url.searchParams.get("page")));
    const [corrected, first, count] = [page.url(), await names(), await rows.count()];
    await status.selectOption("draft");
    await page.waitForURL(/status=draft/);
    await quiet();
    await page.goBack();
    await page.waitForURL(corrected);
    await until(() => status.inputValue(), "");
    await until(names, first);
    assert.equal(await rows.count(), count, "the list belongs to the address again");
    await page.goForward();
    await until(() => status.inputValue(), "draft");
    await context.close();

    // After the correction a save reads the list once, and the page stays where it is.
    const other = await open("vendor", "en", 1440, list + "&page=9"), reads = [];
    await other.page.waitForURL(url => /^[2-8]$/.test(url.searchParams.get("page")));
    await other.page.setViewportSize({ width: 1440, height: 420 });
    await other.page.waitForTimeout(500);
    other.page.on("request", request => new URL(request.url()).pathname === "/vendor/products" && !request.headers()["next-router-prefetch"] && reads.push(request.url()));
    const toggle = other.page.locator("main tbody tr").first().getByRole("switch"), was = await toggle.isChecked();
    await toggle.scrollIntoViewIfNeeded();
    const place = await other.page.evaluate(() => scrollY);
    assert.ok(place > 0, "there is something to scroll");
    await toggle.press("Space");
    await other.page.getByText(/^(Hidden from the store|Published): 1 product$/).waitFor();
    await other.page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]'));
    await other.page.waitForTimeout(800);
    assert.equal(reads.length, 1, "the list is read once: " + reads.join(" "));
    assert.ok(Math.abs(await other.page.evaluate(() => scrollY) - place) < 80, "the page does not jump");
    await toggle.press("Space");
    await until(() => toggle.isChecked(), was);
    await other.page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]'));
    await other.context.close();
    await as(null, "DELETE FROM souqak.products WHERE id LIKE 'page-%'");
  });
  await step("Back just after typing", async () => {
    const { context, page } = await open("vendor", "en", 1440, list);
    const box = page.locator("main").getByRole("searchbox"), status = page.locator("main select").nth(1);
    await status.selectOption("published");
    await page.waitForURL(/status=published/);
    await page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]'));
    await box.pressSequentially("zzz");
    await page.goBack();
    await until(() => box.inputValue(), "");
    await status.selectOption("draft");
    await page.waitForURL(/status=draft/);
    assert.doesNotMatch(page.url(), /search=/, "words that were never sent are not taken along");
    await context.close();
  });
  await step("long names and the narrowest phone", async () => {
    const long = "W".repeat(95), arabic = "متجر المفروشات والأدوات المنزلية ".repeat(4).trim();
    const [{ label }] = await as(null, "SELECT label FROM souqak.stores WHERE id = 'test-one'");
    const [{ label: other }] = await as(null, "SELECT label FROM souqak.stores WHERE id = 'test-three'");
    const named = (one, three = one) => Promise.all([["test-one", one], ["test-three", three]].map(([id, name]) => as(null, "UPDATE souqak.stores SET label = $2 WHERE id = $1", [id, name])));
    try {
      for (const name of [long, arabic]) for (const [who, address] of [["vendor", list], ["twoStores", "/vendor/products"]]) for (const [lang, width] of [["en", 320], ["en", 390], ["ar", 320], ["ar", 390], ["en", 1440]]) {
        if (name === arabic && lang === "en") continue;
        await named(name);
        const { context, page } = await open(who, lang, width, address);
        if (who === "twoStores") await page.locator("main a").filter({ hasText: name }).waitFor();
        await shot(page, `long-${name === long ? "word" : "words"}-${who}-${lang}-${width}`);
        assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main h1, main h1 + p, main a, main .hit, main button")].filter(e => e.checkVisibility()).map(e => e.getBoundingClientRect()).filter(b => b.left < -1 || b.right > innerWidth + 1).length), 0, `${who} ${lang} ${width}: nothing leaves the screen`);
        const box = await page.locator(".category span").evaluate(e => { const words = document.createRange(); words.selectNodeContents(e); return [words.getBoundingClientRect().width, e.getBoundingClientRect().width]; });
        assert.ok(box[0] <= box[1] + .01, `${lang} ${width}: "All categories" stands in full, ${box}`);
        await context.close();
      }
    } finally { await named(label, other); }
  });
  await step("the session ends during a bulk change", async () => {
    const { context, page } = await open("vendor", "en", 1440, list);
    await page.getByLabel("Select all").check();
    let sent = 0;
    await page.route("**/api/vendor/products/**", route => sent++ ? route.fulfill({ status: 401, json: { error: "signed_out" } }) : route.fulfill({ json: { result: { id: new URL(route.request().url()).pathname.split("/").at(-1), status: "draft" } } }));
    await page.locator("main").getByRole("button", { name: "Hide", exact: true }).click();
    await page.getByText("Hidden from the store: 1 product").waitFor();
    await page.getByText(/^Not changed: \d+ products\. Your session has ended/).waitFor();
    assert.equal(sent, 2, "nothing is sent after that");
    await shot(page, "V056-ended-en-1440");
    await page.unroute("**/api/vendor/products/**");
    await context.clearCookies({ name: contexts.get("vendor").cookies.find(({ name }) => name.includes("souqak-session")).name });
    await page.getByRole("link", { name: "Sign in", exact: true }).last().click();
    await page.waitForURL(/\/sign-in\?next=.*&ended=1$/);
    await page.getByText("Your session has ended. Sign in again to go on.").waitFor();
    await context.addCookies([{ name: contexts.get("vendor").cookies.find(({ name }) => name.includes("souqak-session")).name, value: "0".repeat(64), url: origin }]);
    await page.goto(origin + list);
    await page.getByText("Your session has ended. Sign in again to go on.").waitFor();
    await context.close();
  });
  await step("the server cannot be reached, while the browser says it is online", async () => {
    // Enough products for two pages, all in the store.
    for (let n = 0; n < 12; n++) await as(null, `INSERT INTO souqak.products VALUES ($1,'test-one',$1,true,'منتج شبكة','Net ' || $1,'وصف','Text','home','brand',1000,1000,4,'store',1)`, [`net-${n}`]);
    const { context, page } = await open("vendor", "en", 1440, list);
    const main = page.locator("main"), message = main.locator('div[role="status"]'), rows = main.locator("tbody tr"), before = page.url();
    const button = name => main.getByRole("button", { name, exact: true });
    const gone = route => route.abort("connectionrefused");
    const cannot = message.getByText(/Souqak cannot be reached/);
    const still = async () => {
      await cannot.waitFor();
      await page.waitForTimeout(500);
      assert.equal(page.url(), before);
      assert.equal(await rows.count(), 10, "the list stays");
      assert.equal(await page.evaluate(() => navigator.onLine), true);
      await button("Close message").click();
    };
    const names = await main.locator("tbody bdi").allInnerTexts();
    await page.route("**/*", gone);
    await main.locator("select").first().selectOption({ index: 1 });
    await still();
    assert.equal(await main.locator("select").first().inputValue(), "", "the filter goes back");
    await main.getByRole("searchbox").fill("zzz");
    await still();
    await main.getByRole("searchbox").fill("");
    await still();
    await main.getByRole("link", { name: "Page 2", exact: true }).click();
    await still();
    await main.getByRole("link", { name: "Next", exact: true }).click();
    await still();
    await page.unroute("**/*", gone);

    // The connection drops after a change was saved.
    let answered = false;
    const after = async route => {
      if (answered) return route.abort("connectionrefused");
      if (!route.request().url().includes("/api/vendor/products/")) return route.continue();
      const response = await route.fetch();
      answered = true;
      await route.fulfill({ response });
    };
    await page.route("**/*", after);
    const toggle = rows.nth(0).getByRole("switch");
    const on = await toggle.isChecked();
    await toggle.click();
    await message.getByText(on ? "Hidden from the store: 1 product" : "Published: 1 product").waitFor();
    await cannot.waitFor();
    await button("Close message").click();
    await message.getByText("This list may be old.").waitFor();
    const word = rows.nth(0).locator("td").nth(-2);
    assert.match(await word.innerText(), on ? /Not published/ : /Published/, "the status changes with the switch");
    await toggle.click();
    await message.getByText("This change is saved. Load the list again before you change it once more.").waitFor();
    await button("Close message").click();
    await button("Load the list again").click();
    await cannot.waitFor();
    assert.equal(page.url(), before);
    await page.unroute("**/*", after);
    await button("Load the list again").click();
    await until(() => button("Load the list again").count(), 0);
    await until(() => rows.nth(0).getByRole("switch").isEnabled(), true);
    assert.equal(await rows.nth(0).getByRole("switch").isChecked(), !on, "the saved change shows");
    await until(() => page.evaluate(() => document.activeElement?.tagName), "H1");

    // Two saves at once: one answer is lost and everything after the other one too.
    let sent = 0, down = false;
    const half = async route => {
      if (!route.request().url().includes("/api/vendor/products/")) return down ? route.abort("connectionrefused") : route.continue();
      if (sent++ === 0) { await new Promise(done => setTimeout(done, 300)); return route.abort("connectionrefused"); }
      const response = await route.fetch();
      await new Promise(done => setTimeout(done, 600));
      down = true;
      await route.fulfill({ response });
    };
    await page.route("**/*", half);
    await rows.nth(1).getByRole("switch").click();
    await rows.nth(2).getByRole("switch").click();
    await message.getByText(/The connection broke/).waitFor();
    await cannot.waitFor();
    assert.equal(page.url(), before);
    assert.equal(await rows.count(), 10);
    await page.unroute("**/*", half);
    await button("Load the list again").click();
    await until(() => main.locator('[aria-busy="true"]').count(), 0);
    assert.deepEqual(await main.locator("tbody bdi").allInnerTexts(), names);

    // The page links still work, and leave the filter as it is.
    await page.goto(origin + list + "&status=published&page=1", { waitUntil: "networkidle" });
    await main.getByRole("link", { name: "Page 2", exact: true }).click();
    await page.waitForURL(/page=2/);
    await as(null, "DELETE FROM souqak.products WHERE id LIKE 'net-%'").catch(() => as(null, "UPDATE souqak.products SET published = false WHERE id LIKE 'net-%'"));
    await context.close();
  });
  await step("a closed store can hide, and nothing else", async () => {
    await as(null, `INSERT INTO souqak.products VALUES ('closed-1','test-closed','closed-1',true,'منتج مغلق','Closed product','وصف','Text','home','brand',1000,1000,4,'Closed shop',1)`);
    const { context, page, errors } = await open("closedStore", "en", 1440, "/vendor/products");
    const button = name => page.locator("main").getByRole("button", { name, exact: true });
    await page.locator("h1 + p").getByText("Closed shop").waitFor();
    assert.deepEqual([await button("Delete").isDisabled(), await button("Publish").isDisabled(), await button("Hide").isDisabled()], [true, true, false]);
    await shot(page, "V056-closed-one-en-1440");
    await page.getByRole("switch").click();
    await page.getByText("Hidden from the store: 1 product").waitFor();
    await until(() => page.getByRole("switch").isDisabled(), true);
    assert.equal(await page.getByRole("switch").isChecked(), false);
    await healthy(page, errors, 1440);
    await context.close();
  });
  // Each kind of second press on the button that opens the question, then on the answer. What is saved counts, not the page.
  for (const [how, width] of [["a double click", 1440], ["a double tap", 390], ["Enter twice", 1440], ["Enter held", 1440]]) await step(`${how} does not answer the question before deleting`, async () => {
    const own = `twice-${how.length}-`, ids = [own + "a", own + "b"];
    for (const id of ids) await as(null, `INSERT INTO souqak.products VALUES ($1,'test-one',$1,false,'منتج مرتين',$1,'وصف','Text','home','brand',1000,1000,4,'store',1)`, [id]);
    const there = async () => (await as(null, "SELECT id FROM souqak.products WHERE id = ANY($1) ORDER BY id", [ids])).map(({ id }) => id);
    const { context, page } = await open("vendor", "en", width, list + "&search=" + own), dialog = page.getByRole("dialog");
    const middle = async button => { const { x, y, width, height } = await button.boundingBox(); return [x + width / 2, y + height / 2]; };
    const press = at => width === 390 ? page.touchscreen.tap(...at) : page.mouse.click(...at);
    const tick = page.getByRole("checkbox", { name: new RegExp(ids[0]) });
    await tick.check();
    const ask = page.locator("main").getByRole("button", { name: "Delete", exact: true }).first(), yes = dialog.getByRole("button", { name: "Delete", exact: true });
    await ask.click();
    await calm(yes);
    const answer = await middle(yes);
    const close = async () => { if (await dialog.count()) { await page.keyboard.press("Escape"); await dialog.waitFor({ state: "hidden" }); } };
    const held = async () => { for (let n = 0; n < 12; n++) { await page.keyboard.down("Enter"); await page.waitForTimeout(35); } await page.keyboard.up("Enter"); };
    for (const gap of [0, 100, 300, 500]) {
      await close();
      await calm(ask);
      if (how === "Enter held") { await ask.focus(); await held(); }
      else if (how === "Enter twice") { await ask.focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(gap); await page.keyboard.press("Enter"); }
      else { await press(await middle(ask)); await page.waitForTimeout(gap); await press(answer); }
      await page.waitForTimeout(500);
      assert.deepEqual(await there(), ids, `deleted after ${gap} ms without being asked`);
      if (!how.startsWith("Enter")) assert.equal(await dialog.count(), 1, "the question stays to be read");
    }
    if (!await dialog.count()) await ask.click();
    await calm(yes);
    // On purpose, so not right after the presses before.
    await page.waitForTimeout(900);
    // The answer twice: it deletes what was asked, once.
    let sent = 0;
    page.on("request", request => { if (request.method() === "POST" && request.url().includes("/api/vendor/products/")) sent++; });
    if (how.startsWith("Enter")) { await yes.focus(); await held(); } else { await press(answer); await page.waitForTimeout(60); await press(answer); }
    await until(async () => (await there()).join(), ids[1]);
    await page.waitForTimeout(900);
    assert.deepEqual([await there(), sent, await dialog.count()], [[ids[1]], 1, 0]);
    await context.close();
  });
  // Two ways: the list is ready and arrives right after the first press, or the save itself is still on its way then.
  // The page lets a second press count 0.8 s after the first one. On a slow PC the list took so long that the two presses lay
  // 1.2 s apart, which is no double click. So the page's own times of the presses are read, and a round that was too slow is
  // done again with new products. It is never counted as passed: without one quick round the case fails.
  for (const way of ["the list", "the save"]) await step(`a double click on Delete while ${way} of an earlier save arrives`, async () => {
    let quick = false;
    for (let round = 0; round < 6 && !quick; round++) {
      const own = `early-${way.slice(4)}-${round}-`, [first, second] = [own + "a", own + "b"];
      for (const id of [first, second]) await as(null, `INSERT INTO souqak.products VALUES ($1,'test-one',$1,false,'منتج مبكر',$1,'وصف','Text','home','brand',1000,1000,4,'store',1)`, [id]);
      const { context, page } = await open("vendor", "en", 1440, list + "&status=draft&search=" + own), dialog = page.getByRole("dialog");
      const middle = async button => { const { x, y, width, height } = await button.boundingBox(); return [x + width / 2, y + height / 2]; };
      const ask = page.locator("main").getByRole("button", { name: "Delete", exact: true }).first(), yes = dialog.getByRole("button", { name: "Delete", exact: true });
      const moved = page.getByRole("switch", { name: new RegExp(first), includeHidden: true });
      await page.getByRole("checkbox", { name: new RegExp(second) }).check();
      await ask.click();
      await calm(yes);
      const answer = await middle(yes);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      await page.waitForTimeout(900);
      const at = await middle(ask);
      await page.evaluate(() => { window.presses = []; addEventListener("pointerdown", ({ timeStamp }) => window.presses.push(timeStamp), true); });
      let release, ready;
      const gate = new Promise(done => { release = done; }), fetched = new Promise(done => { ready = done; });
      if (way === "the save") await page.route("**/api/vendor/products/**", async route => { const response = await route.fetch(); await new Promise(done => setTimeout(done, 350)); await route.fulfill({ response }); });
      else await page.route("**/vendor/products?*", async route => {
        const headers = route.request().headers();
        if (!headers.rsc || headers["next-router-prefetch"]) return route.continue();
        const response = await route.fetch();
        ready();
        await gate;
        await route.fulfill({ response });
      });
      await page.getByRole("switch", { name: new RegExp(first) }).click();
      if (way === "the list") await fetched;
      await page.waitForTimeout(300);
      await page.mouse.click(...at);
      const began = Date.now();
      release();
      await moved.waitFor({ state: "detached" });
      await page.waitForTimeout(Math.max(60, 600 - (Date.now() - began)));
      await page.mouse.click(...answer);
      await page.waitForTimeout(700);
      const presses = await page.evaluate(() => window.presses), between = presses.at(-1) - presses.at(-2);
      quick = between < 780;
      if (!quick) { console.log(`     again: the two presses lay ${Math.round(between)} ms apart`); await page.unrouteAll({ behavior: "ignoreErrors" }); await context.close(); continue; }
      console.log(`     ${Math.round(between)} ms between the presses`);
      assert.deepEqual([(await as(null, "SELECT id FROM souqak.products WHERE id = $1", [second])).length, await dialog.count()], [1, 1], "deleted without being asked");
      // The list has changed under the open question. The answer still deletes the product that the question names, and no other.
      const sent = [];
      page.on("request", request => { if (request.method() === "POST" && request.url().includes("/api/vendor/products/")) sent.push([request.url().split("/").at(-1), request.postDataJSON().action]); });
      await dialog.getByText(second, { exact: true }).waitFor();
      await page.waitForTimeout(900);
      await yes.click();
      await page.getByText(/^Deleted: /).waitFor();
      assert.deepEqual(sent, [[second, "delete"]]);
      assert.equal((await as(null, "SELECT id FROM souqak.products WHERE id = $1", [first])).length, 1);
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await context.close();
    }
    assert.ok(quick, "this PC was never quick enough for a double click, so nothing is proven");
  });
  for (const [width, seed] of [[1440, 1], [1440, 2], [390, 3], [390, 4]]) await step(`a double and random quick presses ${width} ${seed}: nothing is deleted without an answer`, async () => {
    const random = dice(seed), touch = width === 390, seen = [];
    const context = await browser.newContext({ viewport: { width, height: touch ? 844 : 1024 }, reducedMotion: "reduce", ...(touch && { isMobile: true, hasTouch: true }) });
    await watch(context);
    await context.addCookies([...contexts.get("vendor").cookies, { name: "souqak-lang", value: "en", url: origin }]);
    const page = await context.newPage(), main = page.locator("main"), dialog = page.getByRole("dialog");
    let losses = [];
    page.on("request", request => { if (request.method() === "POST" && request.url().includes("/api/vendor/products/") && request.postDataJSON().action === "delete") losses.push({ at: Date.now(), what: request.url().split("/").at(-1) }); });
    await page.route("**/api/vendor/products/**", async route => { const response = await route.fetch(); await new Promise(done => setTimeout(done, 50 + random() * 550)); await route.fulfill({ response }).catch(() => {}); });
    for (let round = 0; round < 3; round++) {
      // New ones each time: the number of a deleted product is never given again.
      const own = `quick${seed}-${round}-`, ids = [..."abcdef"].map(x => own + x);
      losses = [];
      for (const [i, id] of ids.entries()) await as(null, `INSERT INTO souqak.products VALUES ($1,'test-one',$1,$2,'منتج سريع',$1,'وصف','Text','home','brand',1000,1000,4,'store',1)`, [id, i > 3]);
      await page.goto(origin + list + (round % 2 ? "" : "&status=draft") + "&search=" + own, { waitUntil: "networkidle" });
      // Where the answer comes to lie.
      // A hidden one: Delete only says "Hide a product first" for a published one, and opens no question.
      await page.getByRole("checkbox", { name: new RegExp(ids[0]) }).check();
      const button = name => main.getByRole("button", { name, exact: true }).first(), any = found => async () => place(found.nth(Math.floor(random() * Math.max(1, await found.count()))));
      await button("Delete").click();
      const yes = dialog.getByRole("button", { name: "Delete", exact: true });
      await yes.waitFor();
      const answer = await place(yes);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(900);
      const flips = any(page.getByRole("switch")), ticks = any(page.getByRole("checkbox", { name: new RegExp(own) })), ask = () => place(button("Delete"));
      await pressAround({ page, random, touch, aims: [flips, flips, ticks, ticks, ask, ask, ask, () => answer, () => answer, () => answer, () => place(button("Hide"))] });
      await page.waitForTimeout(1500);
      seen.push(await asked(page, losses, ["Delete"]));
    }
    console.log("     " + JSON.stringify(seen));
    await context.close();
  });
  // The real thing: the browser counts the clicks itself, the answer lies exactly under the button that opens the question,
  // and the page hangs, so that the second press is handed over late. And a screen reader's click, which has no press.
  for (const how of ["mouse", "touch"]) for (const slow of [0, 300, 1500]) await step(`a double ${how} press on a page that hangs ${slow} ms`, async () => {
    const id = `hang-${how}-${slow}`, touch = how === "touch";
    await as(null, `INSERT INTO souqak.products VALUES ($1,'test-one',$1,false,'منتج بطيء',$1,'وصف','Text','home','brand',1000,1000,4,'store',1)`, [id]);
    const { context, page } = await open("vendor", "en", touch ? 390 : 1440, list + "&search=" + id), dialog = page.getByRole("dialog");
    await page.getByRole("checkbox", { name: new RegExp(id) }).check();
    const ask = page.locator("main").getByRole("button", { name: "Delete", exact: true }).first(), yes = dialog.getByRole("button", { name: "Delete", exact: true });
    await ask.scrollIntoViewIfNeeded();
    const box = await ask.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2, there = async () => (await as(null, "SELECT id FROM souqak.products WHERE id = $1", [id])).length;
    await page.addStyleTag({ content: `dialog[open] button:first-of-type { position: fixed; z-index: 9; inset: auto; left: ${x - 60}px; top: ${y - 30}px; width: 120px; height: 60px; margin: 0; }` });
    await page.evaluate(slow => {
      window.heard = [];
      addEventListener("click", ({ detail, pointerType }) => window.heard.push([detail, pointerType]), true);
      const hang = () => { const until = performance.now() + slow; while (performance.now() < until); };
      // While the question opens, and between the finger and its click.
      new MutationObserver(all => { if (all.some(({ target }) => target.open)) hang(); }).observe(document.querySelector("dialog"), { attributes: true, attributeFilter: ["open"] });
      addEventListener("pointerup", () => { if (document.querySelector("dialog[open]")) hang(); }, true);
    }, slow);
    const cdp = await context.newCDPSession(page), sent = [];
    // Not waited for one by one: a person does not wait for the page either.
    for (const n of [1, 2]) {
      if (touch) sent.push(cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }), cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }));
      else sent.push(...["mousePressed", "mouseReleased"].map(type => cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: n })));
      await new Promise(done => setTimeout(done, 120));
    }
    await Promise.all(sent);
    await page.waitForTimeout(700);
    assert.deepEqual([await there(), await dialog.count()], [1, 1], "deleted by the second press: " + JSON.stringify(await page.evaluate(() => window.heard)));
    if (slow === 0) {
      // Without a press, as from a screen reader: never in the first moment, and then it counts.
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      await page.waitForTimeout(900);
      await ask.click();
      await yes.waitFor();
      await yes.evaluate(button => button.click());
      await page.waitForTimeout(300);
      assert.deepEqual([await there(), await dialog.count()], [1, 1], "not before it could be read");
      await page.waitForTimeout(700);
      await yes.evaluate(button => button.click());
      await page.getByText("Deleted: 1 product").waitFor();
      assert.equal(await there(), 0);
    }
    await context.close();
  });
  // Code Review's gaps. Each says what the second press, or a press that nobody meant, may not do.
  const middleOf = async button => { const { x, y, width, height } = await button.boundingBox(); return [x + width / 2, y + height / 2]; };
  const inShop = async id => (await as(null, "SELECT id FROM souqak.products WHERE id = $1", [id])).length;
  const make = (id, published = false) => as(null, `INSERT INTO souqak.products VALUES ($1,'test-one',$1,$2,'منتج ثغرة',$1,'وصف','Text','home','brand',1000,1000,4,'store',1)`, [id, published]);
  /** The list with one product ticked, and the two buttons that count. */
  async function ready(id, width = 1440) {
    await make(id);
    const opened = await open("vendor", "en", width, list + "&search=" + id), { page } = opened, dialog = page.getByRole("dialog");
    await page.getByRole("checkbox", { name: new RegExp(id) }).check();
    return { ...opened, dialog, ask: page.locator("main").getByRole("button", { name: "Delete", exact: true }).first(), yes: dialog.getByRole("button", { name: "Delete", exact: true }), no: dialog.getByRole("button", { name: "No, keep this" }) };
  }
  /** Filter, "no right" notice, right given back, Back: the browser draws the list by itself, without a full load. */
  async function overNotice(page) {
    const who = people.vendor.accountId;
    const [{ rights }] = await as(null, "SELECT to_jsonb(m) AS rights FROM souqak.memberships m WHERE to_jsonb(m)::text LIKE '%' || $1 || '%' AND to_jsonb(m)::text LIKE '%test-one%'", [who]);
    const column = Object.keys(rights).find(name => Array.isArray(rights[name])), person = Object.keys(rights).find(name => rights[name] === who), store = Object.keys(rights).find(name => rights[name] === "test-one");
    const give = value => as(null, `UPDATE souqak.memberships SET ${column} = $1 WHERE ${person} = $2 AND ${store} = 'test-one'`, [value, who]);
    await give([]);
    try {
      await page.locator("main select").nth(1).selectOption("draft");
      await page.getByText("You do not have the right to see this store's products").waitFor();
    } finally { await give(rights[column]); }
    await page.goBack();
  }
  await step("gap keyboard: Enter twice on Delete after a notice and Back", async () => {
    const id = "gap-back";
    await make(id);
    const { context, page } = await open("vendor", "en", 1440, list + "&search=" + id), dialog = page.getByRole("dialog");
    await overNotice(page);
    await page.getByRole("checkbox", { name: new RegExp(id) }).check();
    const ask = page.locator("main").getByRole("button", { name: "Delete", exact: true }).first();
    await ask.focus();
    await page.keyboard.press("Enter");
    await dialog.waitFor();
    const place = await page.evaluate(() => document.activeElement.textContent.trim());
    await page.waitForTimeout(120);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(700);
    assert.deepEqual([await inShop(id), place], [1, "No, keep this"], "[still there, where the keyboard is]");
    await context.close();
  });
  // On a page that was loaded in full, and on one that the browser drew by itself.
  for (const key of ["Enter", "Space"]) for (const held of [false, true]) await step(`gap key ${key} ${held ? "held" : "twice"}: the question opens on the safe answer and nothing is deleted`, async () => {
    const id = `gap-key-${key.toLowerCase()}-${held}`, { context, page, dialog, ask, yes } = await ready(id);
    for (const drawn of [false, true]) {
      if (drawn) {
        await overNotice(page);
        const tick = page.getByRole("checkbox", { name: new RegExp(id) });
        await tick.waitFor();
        await tick.setChecked(true);
        await page.waitForTimeout(900);
      }
      for (const gap of held ? [35] : [60, 300]) {
        await ask.focus();
        for (let n = 0; n < (held ? 25 : 2); n++) { await page.keyboard.down(key); if (!held) await page.keyboard.up(key); await page.waitForTimeout(gap); }
        if (held) await page.keyboard.up(key);
        await page.waitForTimeout(400);
        assert.equal(await inShop(id), 1, `deleted, ${gap} ms`);
        if (await dialog.count()) {
          assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), "No, keep this");
          await page.keyboard.press("Escape");
          await dialog.waitFor({ state: "hidden" });
        }
        await page.waitForTimeout(900);
      }
    }
    // On purpose, the same key does delete.
    await ask.focus();
    await page.keyboard.press(key);
    await yes.focus();
    await page.waitForTimeout(900);
    await page.keyboard.press(key);
    await until(() => inShop(id), 0);
    await context.close();
  });
  await step("gap message: the second press on No does not close the message", async () => {
    await make("gap-msg-a");
    await make("gap-msg-b", true);
    const { context, page } = await open("vendor", "en", 1440, list + "&search=gap-msg-"), dialog = page.getByRole("dialog"), close = page.getByRole("button", { name: "Close message" });
    for (const box of await page.getByRole("checkbox", { name: /gap-msg-/ }).all()) await box.check();
    await page.locator("main").getByRole("button", { name: "Delete", exact: true }).first().click();
    const no = dialog.getByRole("button", { name: "No, keep this" });
    await calm(no);
    const [first, second] = [await middleOf(no), await middleOf(close)];
    await page.mouse.click(...first);
    await page.waitForTimeout(90);
    await page.mouse.click(...second);
    await page.waitForTimeout(500);
    assert.equal(await close.count(), 1, "the message left before anybody read it");
    await close.click();
    await close.waitFor({ state: "hidden" });
    await context.close();
  });
  for (const rate of [6, 20]) await step(`gap slow ${rate}: what lies under the closing question is not pressed`, async () => {
    const id = "gap-slow-" + rate;
    const { context, page, dialog, ask, no } = await ready(id);
    await as(null, "UPDATE souqak.products SET published = true WHERE id = $1", [id]);
    await page.reload({ waitUntil: "networkidle" });
    await as(null, "UPDATE souqak.products SET published = false WHERE id = $1", [id]);
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("checkbox", { name: new RegExp(id) }).check();
    await ask.click();
    await calm(no);
    const [x, y] = await middleOf(no), cdp = await context.newCDPSession(page), sent = [];
    // The worst place: the switch that publishes comes to lie exactly under the finger.
    await page.addStyleTag({ content: `main input[role="switch"] { position: fixed !important; z-index: 9; left: ${x - 40}px; top: ${y - 25}px; width: 80px; height: 50px; }` });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    for (const n of [1, 2]) {
      sent.push(...["mousePressed", "mouseReleased"].map(type => cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: n })));
      await new Promise(done => setTimeout(done, 130));
    }
    await Promise.all(sent);
    await page.waitForTimeout(1500);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await page.waitForTimeout(600);
    const [{ published }] = await as(null, "SELECT published FROM souqak.products WHERE id = $1", [id]);
    assert.deepEqual([published, await dialog.count()], [false, 0], "[published by the second press, questions open]");
    await context.close();
  });
  // The page hangs while the question closes, so the second press is handed over after the pause has run out.
  for (const how of ["mouse", "touch"]) await step(`gap hang ${how}: a press handed over late does not reach what lies below`, async () => {
    const id = "gap-hang-" + how, touch = how === "touch", { context, page, dialog, ask, no } = await ready(id, touch ? 390 : 1440);
    await ask.click();
    await calm(no);
    const [x, y] = await middleOf(no), cdp = await context.newCDPSession(page), sent = [];
    await page.addStyleTag({ content: `main input[role="switch"] { position: fixed !important; z-index: 9; left: ${x - 40}px; top: ${y - 25}px; width: 80px; height: 50px; }` });
    await page.evaluate(() => document.querySelector("dialog[open]").addEventListener("close", () => setTimeout(() => { const until = performance.now() + 1500; while (performance.now() < until); }, 30)));
    await page.waitForTimeout(900);
    for (const n of [1, 2]) {
      if (touch) sent.push(cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }), cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }));
      else sent.push(...["mousePressed", "mouseReleased"].map(type => cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: n })));
      await new Promise(done => setTimeout(done, 200));
    }
    await Promise.all(sent);
    await page.waitForTimeout(1200);
    const [{ published }] = await as(null, "SELECT published FROM souqak.products WHERE id = $1", [id]);
    assert.deepEqual([published, await dialog.count()], [false, 0], "[published by the second press, questions open]");
    await context.close();
  });
  await step("gap again: four quick presses do not outlast the pause", async () => {
    const { context, page, dialog, ask, yes } = await ready("gap-again");
    await ask.click();
    await calm(yes);
    const answer = await middleOf(yes);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.waitForTimeout(900);
    const at = await middleOf(ask);
    await page.mouse.click(...at);
    for (let n = 0; n < 5; n++) { await page.waitForTimeout(260); await page.mouse.click(...answer); }
    await page.waitForTimeout(700);
    assert.deepEqual([await inShop("gap-again"), await dialog.count()], [1, 1], "deleted by impatient presses");
    await page.waitForTimeout(300);
    await yes.click();
    await until(() => inShop("gap-again"), 0);
    await context.close();
  });
  await step("gap elsewhere: the press before it counts, wherever it was", async () => {
    const { context, page, dialog, ask, yes } = await ready("gap-else");
    await ask.click();
    await calm(yes);
    const answer = await middleOf(yes), words = await middleOf(dialog.getByRole("heading"));
    await page.waitForTimeout(200);
    await page.mouse.click(...words);
    await page.waitForTimeout(250);
    await page.mouse.click(...answer);
    await page.waitForTimeout(700);
    assert.deepEqual([await inShop("gap-else"), await dialog.count()], [1, 1]);
    await context.close();
  });
  await step("gap aid: a click without a press counts, also just after a key", async () => {
    const { context, page, dialog, ask, yes } = await ready("gap-aid");
    await ask.click();
    await calm(yes);
    // Enter on nothing, let go a moment before.
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.press("Enter");
    await page.waitForTimeout(150);
    assert.equal(await dialog.count(), 1);
    await yes.evaluate(button => button.click());
    await until(() => inShop("gap-aid"), 0);
    await context.close();
  });
  // Hide has no question: it saves at once, and can be undone with Publish.
  for (const [how, width] of [["a double click", 1440], ["a double tap", 390], ["Enter held", 1440]]) await step(`${how} on Hide hides only what was chosen, once`, async () => {
    const own = `hide-${how.length}-`, ids = ["a", "b", "c"].map(x => own + x);
    for (const id of ids) await as(null, `INSERT INTO souqak.products VALUES ($1,'test-one',$1,true,'منتج يخفى',$1,'وصف','Text','home','brand',1000,1000,4,'store',1)`, [id]);
    const shown = async () => (await as(null, "SELECT id FROM souqak.products WHERE id = ANY($1) AND published ORDER BY id", [ids])).map(({ id }) => id);
    // Only published ones are listed, so the hidden one leaves the list and the next one takes its place.
    const { context, page } = await open("vendor", "en", width, list + "&status=published&search=" + own);
    const hide = page.locator("main").getByRole("button", { name: "Hide", exact: true });
    let sent = 0;
    page.on("request", request => { if (request.method() === "POST" && request.url().includes("/api/vendor/products/")) sent++; });
    for (const gap of [60, 250, 400]) {
      await as(null, "UPDATE souqak.products SET published = true WHERE id = ANY($1)", [ids]);
      await page.reload({ waitUntil: "networkidle" });
      sent = 0;
      await page.locator("tbody").getByRole("checkbox").first().check();
      if (how === "Enter held") { await hide.focus(); for (let n = 0; n < 20; n++) { await page.keyboard.down("Enter"); await page.waitForTimeout(35); } await page.keyboard.up("Enter"); }
      else { await calm(hide); const { x, y, width: w, height: h } = await hide.boundingBox(), at = [x + w / 2, y + h / 2], press = () => width === 390 ? page.touchscreen.tap(...at) : page.mouse.click(...at); await press(); await page.waitForTimeout(gap); await press(); }
      await page.waitForTimeout(900);
      assert.deepEqual([(await shown()).length, sent], [2, 1], `${gap} ms`);
    }
    await context.close();
  });
  // Somebody else answers, with 200: a sign-in page of a hotel, or nothing that names the product.
  await step("a foreign answer is not a yes", async () => {
    for (const x of ["a", "b"]) await as(null, `INSERT INTO souqak.products VALUES ($1,'test-one',$1,$2,'منتج جواب',$1,'وصف','Text','home','brand',1000,1000,4,'store',1)`, ["said-" + x, x === "a"]);
    const { context, page } = await open("vendor", "en", 1440, list + "&search=said-"), main = page.locator("main"), message = main.locator('div[role="status"]');
    const button = name => main.getByRole("button", { name, exact: true });
    const answers = [{ contentType: "text/html", body: "<html><body>Welcome to the hotel</body></html>" }, { json: {} }, { json: { result: {} } }, { json: { result: { id: "somebody-elses", status: "draft" } } }];
    for (const [i, answer] of answers.entries()) for (const [what, row, press] of [
      ["the switch", "said-a", () => page.getByRole("switch", { name: /said-a/ }).click()],
      ["Hide", "said-a", () => button("Hide").click()],
      ["Publish", "said-b", () => button("Publish").click()],
      ["Delete", "said-b", async () => { await button("Delete").click(); await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click(); }],
    ]) {
      await page.goto(origin + list + "&search=said-", { waitUntil: "networkidle" });
      await page.route("**/api/vendor/products/**", route => route.fulfill(answer), { times: 1 });
      if (what !== "the switch") await page.getByRole("checkbox", { name: new RegExp(row) }).check();
      await press();
      await message.getByText(/may have been saved/).waitFor();
      assert.equal(await message.getByText(/^(Hidden from the store|Published|Deleted):/).count(), 0, `${what}, answer ${i}`);
      await page.unroute("**/api/vendor/products/**");
    }
    // And a real delete still says so.
    await page.goto(origin + list + "&search=said-", { waitUntil: "networkidle" });
    await page.getByRole("checkbox", { name: /said-b/ }).check();
    await button("Delete").click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
    await message.getByText("Deleted: 1 product").waitFor();
    assert.equal((await as(null, "SELECT id FROM souqak.products WHERE id = 'said-b'")).length, 0);
    await context.close();
  });
  // The message under the list comes, goes and changes its height. At the end of the page everything slid down when it left, and
  // the second press of a double click published the next product. Only with a slow answer: a fast one holds the page again.
  const roomy = [["ar", 1440, 900], ["en", 1440, 900], ["ar", 1440, 700], ["en", 1440, 700], ["en", 1024, 768], ["ar", 390, 844]];
  const middles = () => { window.middle = e => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }; };
  async function room(lang, width, height, own, before) {
    await as(null, "INSERT INTO souqak.products SELECT $1 || n, 'test-one', $1 || n, false, $1 || n, $1 || n, 'وصف', 'Text', 'home', 'brand', 1000, 1000, 4, 'store', 1 FROM generate_series(1, 9) n", [own]);
    const { context, page } = await open("vendor", lang, width, list + "&search=" + own), api = "**/api/vendor/products/**";
    await page.setViewportSize({ width, height });
    await page.evaluate(middles);
    const message = page.locator('main div[role="status"] li'), sent = [];
    if (before === "one line") await page.getByRole("switch").first().click();
    if (before === "several lines") {
      // Three products whose answers never came, each named in the message.
      await page.route(api, route => route.abort());
      for (const n of [0, 1, 2]) await page.locator("tbody input:not([role])").nth(n).check();
      await page.getByRole("button", { name: lang === "ar" ? "نشر" : "Publish", exact: true }).click();
    }
    if (before) {
      await message.nth(before === "one line" ? 0 : 2).waitFor();
      await page.unroute(api);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(1200);
    }
    await page.route(api, async route => { await new Promise(done => setTimeout(done, 600)); await route.continue().catch(() => {}); });
    page.on("request", request => { if (request.method() === "POST" && request.url().includes("/api/vendor/products/")) sent.push(request.url().split("/").at(-1)); });
    return { context, page, message, sent, ticks: () => page.locator("tbody input:not([role]):checked").count(), press: at => width === 390 ? page.touchscreen.tap(...at) : page.mouse.click(...at) };
  }
  for (const [lang, width, height] of roomy) for (const how of ["one line", "several lines", "one that arrives"]) await step(`room ${how} ${lang} ${width}x${height}: a double click on a switch changes that product only`, () => Promise.all([80, 250, 400].map(async gap => {
    const own = `room-${how.length}-${lang}${width}x${height}-${gap}-`;
    const { context, page, message, sent, ticks, press } = await room(lang, width, height, own, how === "one that arrives" ? "" : how);
    const free = () => page.evaluate(() => {
      const all = [...document.querySelectorAll("tbody [role=switch]")].filter(e => { const [x, y] = window.middle(e); return !e.checked && !e.disabled && y > 0 && document.elementFromPoint(x, y)?.closest("label") === e.closest("label"); });
      const one = all.at(-2) ?? all.at(-1);
      return { at: window.middle(one), name: one.getAttribute("aria-label").match(/room\S+/)[0] };
    });
    const stands = () => page.evaluate(() => [scrollY, document.querySelector("table").getBoundingClientRect().top, document.querySelector("#size-label").getBoundingClientRect().top].map(Math.round));
    await page.evaluate(() => scrollTo(0, 1e6));
    await page.waitForTimeout(900);
    if (how === "one that arrives") {
      // Its answer comes between the two presses.
      await page.getByRole("switch").first().evaluate(e => e.click());
      await page.evaluate(() => scrollTo(0, 1e6));
      await page.waitForTimeout(600 - gap / 2);
    }
    const first = sent.length, { at, name } = await free(), before = await stands();
    await press(at);
    await page.waitForTimeout(gap);
    const between = await stands();
    await press(at);
    await message.first().waitFor();
    await page.waitForTimeout(1500);
    const after = await stands();
    assert.deepEqual([[...new Set(sent.slice(first))], await ticks() > (how === "several lines" ? 3 : 0)], [[name], false], `${gap} ms: nothing else was changed`);
    assert.deepEqual([between, after], [before, before], `${gap} ms: nothing slides`);
    // One press on purpose, on the next one.
    const next = await free();
    await press(next.at);
    await until(async () => sent.at(-1), next.name);
    await context.close();
  })));
  // What closes over the list: right over something of it, in the windows where that can be. A case in which nothing lies there fails.
  const kinds = { switch: "tbody label:has([role=switch])", tick: "tbody label:not(:has([role=switch]))", "page link": "main nav a[href]" };
  /** Where the middle of `button` lies over one of `kinds`, for each kind in the middle one of its windows. */
  async function covered(page, button, wanted) {
    const places = {};
    // Between 600 and 720 the page numbers pass under it, and they are small.
    for (let width = 400; width <= 1440; width += width >= 600 && width < 720 ? 3 : 10) {
      await page.setViewportSize({ width, height: 844 });
      const found = await button.evaluate(async (x, kinds) => {
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        const out = {};
        for (let y = 0; y < document.documentElement.scrollHeight; y += 8) {
          scrollTo(0, y);
          const at = window.middle(x), all = document.elementsFromPoint(...at);
          if (all[0]?.closest("button") !== x) continue;
          for (const [kind, what] of Object.entries(kinds)) if (all.some(e => e.closest(what))) out[kind] ??= { y: scrollY, at };
        }
        return out;
      }, kinds);
      for (const [kind, where] of Object.entries(found)) (places[kind] ??= []).push({ width, ...where });
    }
    assert.ok(Object.keys(places).length, "no window in which something lies under it");
    for (const kind of wanted) assert.ok(places[kind], `no window in which a ${kind} lies under it`);
    return Object.entries(places).map(([kind, all]) => ({ kind, windows: all.length, ...all[all.length >> 1] }));
  }
  async function over(lang, own, live) {
    await as(null, "INSERT INTO souqak.products SELECT $1 || n, 'test-one', $1 || n, n <= $2::int, $1 || n, $1 || n, 'وصف', 'Text', 'home', 'brand', 1000, 1000, 4, 'store', 1 FROM generate_series(1, 12) n", [own, live]);
    return visit(lang, own);
  }
  /** Every try begins with the products as they were, also when the one before it came too late and changed one. */
  const fresh = (own, live) => as(null, "UPDATE souqak.products SET published = substr(id, length($1) + 1)::int <= $2::int WHERE starts_with(id, $1)", [own, live]);
  async function visit(lang, own) {
    const { context, page } = await open("vendor", lang, 1440, list + "&search=" + own), sent = [];
    await page.addInitScript(middles);
    page.on("request", request => { if (request.method() === "POST" && request.url().includes("/api/vendor/products/")) sent.push(request.url().split("/").at(-1)); });
    const again = async () => { await page.setViewportSize({ width: 1440, height: 844 }); await page.goto(origin + list + "&search=" + own, { waitUntil: "networkidle" }); };
    await again();
    return { context, page, sent, again, ticks: () => page.locator("tbody input:not([role]):checked").count(), cross: page.locator('main div[role="status"] button').last() };
  }
  for (const lang of ["ar", "en"]) await step(`room cross ${lang}: a double click on the cross of a wide message reaches nothing below it`, async () => {
    const own = `room-x-${lang}-`, first = await over(lang, own, 6), wrong = [];
    const show = async ({ page, cross }) => {
      await page.locator("tbody tr").last().locator("input").first().check();
      await page.locator("main").getByRole("button", { name: lang === "ar" ? "حذف" : "Delete", exact: true }).click();
      await cross.waitFor();
    };
    await show(first);
    const places = await covered(first.page, first.cross, ["switch", ...(lang === "ar" ? ["tick"] : ["page link"])]);
    await Promise.all(places.flatMap(place => [120, 350].map(gap => [place, gap])).map(([{ kind, windows, width, y, at }, gap]) => patient(async () => {
      await fresh(own, 6);
      const visitor = await visit(lang, own), { context, page, sent, ticks, cross } = visitor;
      await show(visitor);
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(y => scrollTo(0, y), y);
      await page.waitForTimeout(900);
      const url = page.url(), before = await ticks();
      await timed(page);
      sent.length = 0;
      await page.mouse.click(...at);
      await page.waitForTimeout(gap);
      assert.equal(await cross.count(), 0, "the first press closes the message");
      await page.mouse.click(...at);
      await page.waitForTimeout(1300);
      await wasDouble(page, sent.length || page.url() !== url || await ticks() !== before).catch(async error => { await context.close(); throw error; });
      if (sent.length || page.url() !== url || await ticks() !== before) wrong.push(`${kind} at ${width}, ${gap} ms`);
      if (gap === 120) console.log(`     over a ${kind}: ${windows} windows, pressed at ${width}`);
      await context.close();
    })));
    assert.deepEqual(wrong, []);
    await first.context.close();
  });
  // Alone it is narrow. With the reason before it, it is wide, and only the button leaves.
  for (const lang of ["ar", "en"]) for (const how of ["alone", "with the reason"]) await step(`room again ${lang} ${how}: a double click on "Load the list again" reaches nothing below it`, async () => {
    const own = `room-a-${lang}-${how.length}-`, first = await over(lang, own, 0), wrong = [];
    const button = page => page.locator('main div[role="status"]').getByRole("button", { name: lang === "ar" ? "حدّث القائمة" : "Load the list again" });
    const show = async ({ page, cross }) => {
      // An answer that is not ours: the list may be old.
      await page.route("**/api/vendor/products/**", route => route.fulfill({ json: {} }), { times: 1 });
      await page.getByRole("switch").first().click();
      await button(page).waitFor();
      if (how === "alone") await cross.click();
      await page.waitForTimeout(900);
    };
    await show(first);
    const places = await covered(first.page, button(first.page), []);
    await Promise.all(places.flatMap(place => [120, 250, 400, 650].map(gap => [place, gap])).map(([{ kind, windows, width, y, at }, gap]) => patient(async () => {
      await fresh(own, 0);
      const visitor = await visit(lang, own), { context, page, sent, ticks } = visitor, load = button(page);
      await show(visitor);
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(y => scrollTo(0, y), y);
      await page.waitForTimeout(900);
      const url = page.url(), before = await ticks();
      await timed(page);
      sent.length = 0;
      await page.mouse.click(...at);
      await page.waitForTimeout(gap);
      const gone = !await load.count();
      await page.mouse.click(...at);
      await page.waitForTimeout(1300);
      await wasDouble(page, sent.length || page.url() !== url || await ticks() !== before).catch(async error => { await context.close(); throw error; });
      if (sent.length || page.url() !== url || await ticks() !== before) wrong.push(`${kind} at ${width}, ${gap} ms`);
      console.log(`     over a ${kind}: ${windows} windows, pressed at ${width}, ${gap} ms, the button had ${gone ? "gone" : "not gone"}`);
      await load.waitFor({ state: "detached" });
      await context.close();
    })));
    assert.deepEqual(wrong, []);
    await first.context.close();
  });
  // More quick presses than two, and a button that goes without a press. The worst place for both: the first product's switch lies
  // exactly under the finger, below the question or the message.
  const sizes = [["en", 1440], ["ar", 390]], lines = { again: ["حدّث القائمة", "Load the list again"], away: ["تعذّر الوصول إلى سوقك.", "Souqak cannot be reached."] };
  async function risky(lang, width, own) {
    await as(null, "INSERT INTO souqak.products SELECT $1 || n, 'test-one', $1 || n, false, $1 || n, $1 || n, 'وصف', 'Text', 'home', 'brand', 1000, 1000, 4, 'store', 1 FROM generate_series(1, 4) n ON CONFLICT (id) DO UPDATE SET published = false", [own]);
    const { context, page } = await open("vendor", lang, width, list + "&search=" + own), box = page.locator('main div[role="status"]'), sent = [], [again, away] = [lines.again, lines.away].map(words => words[lang === "ar" ? 0 : 1]);
    page.on("request", request => { if (request.method() === "POST" && request.url().includes("/api/vendor/products/")) sent.push(request.url().split("/").at(-1)); });
    const flips = page.getByRole("switch", { includeHidden: true }), names = await flips.evaluateAll(all => all.map(e => e.getAttribute("aria-label").match(/\S+$/)[0]));
    const press = at => width === 390 ? page.touchscreen.tap(...at) : page.mouse.click(...at);
    return { context, page, sent, box, flips, names, press, again: box.getByRole("button", { name: again }), cross: box.getByRole("button").last(), words: { again, away },
      button: (ar, en) => page.locator("main").getByRole("button", { name: lang === "ar" ? ar : en, exact: true }).first(),
      /** The answer to a save is lost, so the list may be old. The reason is closed, and only the button stays. */
      async lose() {
        await page.route("**/api/vendor/products/**", route => route.fulfill({ json: {} }), { times: 1 });
        await flips.last().evaluate(e => e.click());
        await box.getByRole("button").nth(1).click();
        await until(() => box.getByRole("button").count(), 1);
        sent.length = 0;
      },
      async under(target) {
        await target.scrollIntoViewIfNeeded();
        await page.waitForTimeout(900);
        const [x, y] = await middleOf(target);
        await page.addStyleTag({ content: `main tbody tr:first-child [role="switch"] { position: fixed !important; z-index: 2; left: ${x - 40}px; top: ${y - 25}px; width: 80px; height: 50px; }` });
        return [x, y];
      },
      async run(at, count) { for (let n = 0; n < count; n++) { if (n) await page.waitForTimeout(230); await press(at); } },
      /** After a pause a press at the same place is made on purpose, and shows that the switch really lay there. */
      async onPurpose(at) { await page.waitForTimeout(900); await press(at); await until(async () => sent.join(), names[0]); } };
  }
  for (const [lang, width] of sizes) for (const what of ["No, keep this", "the cross", "Load the list again"]) await step(`run ${lang} ${width}: six quick presses on ${what} reach nothing below it, and one after a pause does`, () => patient(async () => {
    const { context, page, sent, box, again, cross, button, lose, under, run, onPurpose } = await risky(lang, width, `run-${what.length}-${lang}-`);
    try {
      if (what === "No, keep this") { await page.locator("tbody input:not([role])").first().check(); await button("حذف", "Delete").click(); }
      else if (what === "the cross") { await button("حذف", "Delete").click(); await box.locator("li").waitFor(); }
      else await lose();
      const at = await under(what === "No, keep this" ? page.getByRole("dialog").locator("[data-safe]") : what === "the cross" ? cross : again);
      await timed(page);
      await run(at, 6);
      await page.waitForTimeout(400);
      await wasDouble(page, sent.length, 6);
      assert.deepEqual(sent, [], "the run went on to what lay below");
      await onPurpose(at);
    } finally { await context.close(); }
  }));
  await step("run Enter: six quick ones on No, keep this do not ask again, and one after a pause does", () => patient(async () => {
    await as(null, "DELETE FROM souqak.products WHERE id = 'run-enter'");
    const { context, page, dialog, ask } = await ready("run-enter");
    try {
      await ask.focus();
      await page.keyboard.press("Enter");
      await dialog.waitFor();
      await page.waitForTimeout(900);
      await timed(page, ["keydown"]);
      for (let n = 0; n < 6; n++) { if (n) await page.waitForTimeout(230); await page.keyboard.press("Enter"); }
      await page.waitForTimeout(400);
      await wasDouble(page, await dialog.count(), 6);
      assert.equal(await dialog.count(), 0, "the question came again");
      await page.waitForTimeout(900);
      await page.keyboard.press("Enter");
      await dialog.waitFor();
    } finally { await context.close(); }
  }));
  // The connection is back, the page reads the list again by itself, and the button goes just when somebody reaches for it. When the
  // message also says that Souqak cannot be reached, that line goes first, and the button jumps to another place before it goes.
  for (const [lang, width] of sizes) for (const how of ["with the new list", "with a line before it"]) for (const count of [1, 6]) await step(`leaves ${lang} ${width}: Load the list again goes by itself ${how}, and ${count === 1 ? "a press for it reaches" : "six quick presses for it reach"} nothing below it`, () => patient(async () => {
    const { context, page, sent, flips, names, press, again, words, lose, under, run, onPurpose } = await risky(lang, width, `leaves-${how.length}-${count}-${lang}-`), line = how === "with a line before it";
    try {
      await lose();
      if (line) { await context.setOffline(true); await again.click(); await page.getByText(words.away).waitFor(); }
      const at = await under(again);
      // The new list is late.
      if (line) await page.route("**/vendor/products?*", async route => { await new Promise(done => setTimeout(done, 4000)); await route.continue().catch(() => {}); });
      await timed(page, ["pointerdown", "keydown"]);
      await leaving(page, line ? words.away : words.again);
      if (!line) await context.setOffline(true);
      await context.setOffline(false);
      await page.waitForFunction(() => window.left);
      await page.waitForTimeout(80);
      await run(at, count);
      // Everywhere else the page goes on: a press of the mouse counts, and two quick ones with the keyboard.
      const elsewhere = count === 1 && width === 1440 ? names.slice(1) : [];
      if (elsewhere.length) {
        await press(await middleOf(flips.nth(1)));
        for (const n of [2, 3]) { await flips.nth(n).focus(); await page.keyboard.press("Space"); }
      }
      await page.waitForTimeout(400);
      await wasInTime(page, sent.join() !== elsewhere.join(), elsewhere.length ? 1 : count);
      if (count > 1) await wasDouble(page, sent.length, count);
      assert.deepEqual(sent, elsewhere, "what was pressed");
      if (!elsewhere.length) await onPurpose(at);
    } finally { await context.close(); }
  }));
  // The browser draws the open list of a select itself, over the page, and a check browser cannot press in it. So the choice is
  // made by code, and the second press comes just after it.
  await step("room choice: the second press on a choice of a filter, the page size or the header's category reaches nothing below it", async () => {
    const { context, page, sent, again, ticks } = await over("en", "room-c-", 0), wrong = [];
    await page.route("**/search?**", route => route.fulfill({ status: 204 }));
    for (const [n, value] of [[0, null], [1, "draft"], [2, null], ["header", null]]) for (const gap of [50, 200]) await patient(async () => {
      await fresh("room-c-", 0);
      await again();
      const box = n === "header" ? page.locator("header select") : page.locator("main select").nth(n);
      const other = value ?? await box.evaluate(e => [...e.options].find(o => o.value !== e.value).value);
      const flip = page.locator("tbody label:has([role=switch])").first();
      await flip.scrollIntoViewIfNeeded();
      const at = await flip.evaluate(e => window.middle(e));
      await page.waitForTimeout(900);
      sent.length = 0;
      const before = await ticks();
      await timed(page);
      await box.evaluate((e, value) => { window.downs.push(performance.now()); e.value = value; e.dispatchEvent(new Event("change", { bubbles: true })); }, other);
      await page.waitForTimeout(gap);
      await page.mouse.click(...at);
      await page.waitForTimeout(500);
      await wasDouble(page, sent.length || await ticks() !== before);
      if (sent.length || await ticks() !== before) wrong.push(`${n}, ${gap} ms`);
    });
    assert.deepEqual(wrong, []);
    await context.close();
  });
  await step("room account: the second press on Sign out reaches nothing below the menu", async () => {
    const { context, page } = await over("en", "room-o-", 0), wrong = [];
    // Not really: the other cases share this session.
    await page.route("**/api/account/sign-out", async route => { await new Promise(done => setTimeout(done, 60)); await route.fulfill({ json: { result: {} } }); });
    for (const gap of [150, 300]) {
      await page.goto(origin + list, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Account menu" }).click();
      await page.waitForTimeout(900);
      const leave = page.getByRole("button", { name: "Sign out" }), at = await leave.evaluate(e => window.middle(e));
      await page.evaluate(() => { window.below = []; document.addEventListener("click", event => { if (!event.target.closest("#account-panel")) window.below.push(event.target.tagName); }); });
      await page.mouse.click(...at);
      await page.waitForTimeout(gap);
      assert.equal(await leave.isVisible(), false, "the menu closed after the first press");
      await page.mouse.click(...at);
      await page.waitForTimeout(300);
      if ((await page.evaluate(() => window.below)).length) wrong.push(gap);
    }
    assert.deepEqual(wrong, []);
    await context.close();
  });
  await step("switch: a double click hides one product, not the next one too", async () => {
    const ids = ["a", "b", "c"].map(x => "flip-" + x);
    for (const id of ids) await as(null, `INSERT INTO souqak.products VALUES ($1,'test-one',$1,true,'منتج يخفى',$1,'وصف','Text','home','brand',1000,1000,4,'store',1)`, [id]);
    const { context, page } = await open("vendor", "en", 1440, list + "&status=published&search=flip-"), seen = [];
    for (const gap of [60, 150, 250, 400]) {
      await as(null, "UPDATE souqak.products SET published = true WHERE id = ANY($1)", [ids]);
      await page.reload({ waitUntil: "networkidle" });
      const flip = page.getByRole("switch").first();
      await flip.scrollIntoViewIfNeeded();
      const { x, y, width, height } = await flip.boundingBox();
      await page.mouse.click(x + width / 2, y + height / 2);
      await page.waitForTimeout(gap);
      await page.mouse.click(x + width / 2, y + height / 2);
      await page.waitForTimeout(900);
      seen.push([gap, (await as(null, "SELECT id FROM souqak.products WHERE id = ANY($1) AND published", [ids])).length]);
    }
    assert.equal(JSON.stringify(seen), JSON.stringify(seen.map(([gap]) => [gap, 2])), "[wait, still in the store of 3]");
    await context.close();
  });
  await step("another person signs in in another tab", async () => {
    // With every right in the same store, so that only the account of the page can tell them apart.
    await as(null, "INSERT INTO souqak.memberships SELECT $1, merchant_id, true, permissions FROM souqak.memberships WHERE user_id = $2", [people.shopper.accountId, people.vendor.accountId]);
    try {
      const seen = async () => (await as(null, "SELECT id, published, revision FROM souqak.products WHERE merchant_id = 'test-one' ORDER BY id"));
      const words = "Another account is signed in on this browser now.";
      for (const way of ["press", "return"]) {
        const { context, page } = await open("vendor", "en", 1440, list), before = await seen();
        await context.addCookies(contexts.get("shopper").cookies);
        if (way === "press") await page.locator("main tbody").getByRole("switch").first().click();
        else await page.evaluate(() => dispatchEvent(new Event("focus")));
        await page.getByRole("alert").getByText(words).waitFor();
        assert.equal(await page.locator("main tbody tr").count(), 0, "the first person's list is gone");
        await until(() => page.locator('a[href="/basket"] .badge').count(), 0);
        assert.deepEqual(await seen(), before, "nothing was changed");
        if (way === "press") await shot(page, "V056-other-account-en-1440");
        assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id), []);
        await page.getByRole("link", { name: "Load the page again" }).click();
        await page.locator("main tbody tr").first().waitFor();
        await page.locator("main tbody").getByRole("switch").first().click();
        await until(async () => JSON.stringify(await seen()) !== JSON.stringify(before), true);
        await context.close();
      }
    } finally { await as(null, "DELETE FROM souqak.memberships WHERE user_id = $1", [people.shopper.accountId]); }
  });
  if (out) await step("another person: the other pictures", async () => {
    for (const [lang, width] of [["en", 390], ["ar", 1440], ["ar", 390]]) {
      const { context, page } = await open("vendor", lang, width, list);
      await context.addCookies(contexts.get("shopper").cookies);
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      await page.locator('main [role="alert"]').waitFor();
      await settle(page);
      await shot(page, `V056-other-account-${lang}-${width}`);
      await context.close();
    }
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
  if (!ran) throw Error("No case has such a name: " + wanted);
  if (failures.length) throw Error(`${failures.length} failed: ${failures.join(", ")}`);
}
