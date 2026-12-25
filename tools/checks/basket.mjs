// The basket (W036, W037, W038) in a real browser, signed in and as a guest, on the embedded database.
//   npm run build && node tools/app-local.mjs 3150 tools/checks/basket.mjs
// With SOUQAK_SHOTS=<folder> it also keeps pictures there, beside the approved pages.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { launch, openFrame, serve, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS;
const api = "/api/shopper/basket";
// Each has a basket of their own, and works with products that nobody else touches here.
// The numbers are the pieces in stock: see tests/fixtures/test-people.mjs.
const runs = [
  { who: "shopper", lang: "ar", width: 1440, one: 1, two: 2, none: 4 },
  { who: "vendor", lang: "en", width: 1440, one: 5, two: 6, none: 8 },
  { who: "twoStores", lang: "ar", width: 390, one: 9, two: 3, none: 4 },
  { who: "closedStore", lang: "en", width: 390, one: 10, two: 7, none: 8 },
];

/** Texts with their place and look, to compare with the approved page. */
const texts = () => [...document.querySelectorAll("main h1,main h2,main h3,main dt,main dd,main strong,main s,main button,main p,dialog[open] h2,dialog[open] p,dialog[open] button")].filter(e => e.checkVisibility()).map(e => {
  const b = e.getBoundingClientRect(), s = getComputedStyle(e);
  return { words: e.textContent.trim().replace(/\s+/g, " "), x: Math.round(b.x), y: Math.round(b.y + scrollY), w: Math.round(b.width), size: s.fontSize, weight: s.fontWeight, color: s.color };
}).filter(({ words, w }) => words && w > 1);

export default async function check({ origin, people, as }) {
  if (out) mkdirSync(out, { recursive: true });
  const [gallery, browser] = [await serve(), await launch()];
  const failures = [];
  const cookies = new Map();

  // SOUQAK_STEPS=<pattern> runs only the cases with such a name.
  const wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
  let ran = 0;
  async function step(name, work) {
    if (!wanted.test(name)) return;
    ran++;
    try { await work(); console.log("ok   " + name); } catch (error) {
      failures.push(name);
      console.log(`FAIL ${name}\n     ${error.message.split("\n").slice(0, 8).join("\n     ")}\n     ${error.stack.match(/basket\.mjs:\d+/g)?.join(" ")}`);
    }
  }
  async function device({ who, lang, width }, from = cookies) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...(who ? from.get(who) : []), { name: "souqak-lang", value: lang, url: origin }]);
    context.setDefaultTimeout(15000);
    return context;
  }
  async function open(context, address = "/basket") {
    const page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    await page.goto(origin + address, { waitUntil: "networkidle" });
    await settle(page);
    return { page, errors };
  }
  const shot = (page, name, fullPage = true) => out && page.screenshot({ path: `${out}/${name}.png`, fullPage });
  async function healthy(page, errors, width) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    assert.deepEqual(await page.evaluate(() => [...document.images].filter(i => i.complete && !i.naturalWidth).map(i => i.src)), [], "no broken picture");
    if (width < 500) assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main button,main label,main a,dialog[open] button")].filter(e => e.checkVisibility() && !e.closest("h3"))
      .map(e => [e.textContent.trim().slice(0, 20) || e.getAttribute("aria-label") || e.firstElementChild?.getAttribute("aria-label"), e.getBoundingClientRect()]).filter(([, b]) => b.width < 43.5 || b.height < 43.5).map(([n, b]) => `${n} ${Math.round(b.width)}x${Math.round(b.height)}`)), [], "44 px to touch");
    // While the page is read again Next takes the title away for up to 0.3 s and puts it back.
    await page.waitForFunction(() => document.title);
    assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id + ": " + v.nodes[0].target), []);
    assert.deepEqual(errors, []);
  }
  /** The basket as the server has it: { slug: quantity }. */
  const stored = page => page.evaluate(async address => {
    const { result } = await (await fetch(address)).json();
    return Object.fromEntries(result.items.filter(item => item.quantity !== null).map(item => [item.slug, item.quantity]));
  }, api);
  /** Changes it behind the page's back, as another device would. */
  const elsewhere = (page, ...changes) => page.evaluate(async ([address, list]) => {
    for (const change of list) {
      const now = await fetch(address);
      if (!now.ok) throw Error(`the basket cannot be read: ${now.status} ${await now.text()}`);
      const { result: { revision } } = await now.json();
      const { result: { accountId } } = await (await fetch("/api/account")).json();
      const answer = await fetch(address, { method: "POST", headers: { "Content-Type": "application/json", "X-Souqak-Account": accountId }, body: JSON.stringify({ revision, change }) });
      if (!answer.ok) throw Error(await answer.text());
    }
  }, [api, changes]);
  const put = (slug, quantity) => ({ type: "quantity", slug, quantity });
  const slugOf = n => `test-one-product-${n}`;
  const until = async (what, read, wanted) => {
    let last;
    for (let n = 0; n < 50; n++) {
      last = await read();
      try { assert.deepEqual(last, wanted); return; } catch { await new Promise(done => setTimeout(done, 100)); }
    }
    assert.deepEqual(last, wanted, what);
  };

  /** What a page of one language offers to press. */
  function hands(page, lang) {
    const w = (ar, en) => lang === "ar" ? ar : en;
    const line = n => page.getByTestId("basket-line").filter({ has: page.getByRole("heading", { name: typeof n === "string" ? n : w(`منتج تجريبي ${n}`, `Test product ${n}`), exact: true }) });
    const press = (at, ar, en) => at.getByRole("button", { name: w(ar, en), exact: true }).click();
    return {
      w, line, dialog: page.getByRole("dialog"),
      plus: n => press(line(n), "زيادة الكمية", "Increase quantity"),
      minus: n => press(line(n), "تقليل الكمية", "Decrease quantity"),
      out: n => press(line(n), "إزالة من السلة", "Remove from the basket"),
      quantity: async n => Number((await line(n).getByRole("status").innerText()).match(/\d+/)[0]),
      total: async () => (await page.locator("main dl > div").last().locator("dd").innerText()).trim(),
      clear: () => press(page.locator("main"), "مسح الكل", "Clear all"),
      add: page.getByTestId("product-card").getByRole("button", { name: w("أضف إلى السلة", "Add to basket") }),
      empty: page.getByRole("heading", { name: w("لا توجد منتجات بعد", "No products yet") }),
    };
  }
  const find = ({ lang }, n) => "/search?q=" + encodeURIComponent(lang === "ar" ? `منتج تجريبي ${n}` : `Test product ${n}`);

  // Without a number in stock nothing can be ordered. And the test store gets a name that looks like one.
  await as(null, "INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) SELECT id, merchant_id, 50, 1 FROM souqak.products WHERE id = ANY($1)", [["chair", "sweater", "perfume"]]);
  await as(null, "UPDATE souqak.products SET store_label = 'Souqak Test Store' WHERE merchant_id = 'test-one'");
  // One store has one name. The sample products carry four different ones, although they lie in one store here.
  await as(null, "UPDATE souqak.stores SET label = 'living' WHERE id = 'test-two'");
  await as(null, "UPDATE souqak.products SET store_label = 'living' WHERE merchant_id = 'test-two'");
  // Five tries a minute for each person: sign in twice and share the cookies. The second one is for the case that signs out.
  const leaving = new Map();
  await Promise.all(runs.flatMap(({ who }) => [[who, cookies], [who, leaving]]).map(async ([who, kept]) => {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + "/sign-in?next=%2Fbasket", { waitUntil: "networkidle" });
    await page.fill("#email", people[who].email);
    await page.fill("#password", people[who].password);
    await page.press("#password", "Enter");
    await page.waitForURL(origin + "/basket");
    kept.set(who, (await context.cookies()).filter(({ name }) => name !== "souqak-lang"));
    await context.close();
  }));

  async function compare(page, frame, { lang, width }) {
    if (!out) return;
    const { page: approved } = await openFrame(browser, gallery.origin, frame, lang, width);
    await approved.screenshot({ path: `${out}/${frame}-${lang}-${width}-approved.png`, fullPage: frame !== "W038" });
    const left = await page.evaluate(texts);
    for (const text of await approved.evaluate(texts)) {
      const at = left.findIndex(({ words }) => words === text.words);
      if (at < 0) { console.log(`     ${frame} ${lang} ${width} only approved: ${text.words.slice(0, 80)}`); continue; }
      const [mine] = left.splice(at, 1);
      const other = Object.keys(text).filter(key => typeof text[key] === "number" ? Math.abs(text[key] - mine[key]) > 2 : text[key] !== mine[key]);
      if (other.length) console.log(`     ${frame} ${lang} ${width} differs: ${text.words.slice(0, 50)} ${other.map(key => `${key} ${text[key]}>${mine[key]}`).join(", ")}`);
    }
    await approved.close();
  }

  await Promise.all(runs.map(async run => {
    const { who, lang, width, one, two, none } = run, tag = `${lang} ${width}`, file = `${lang}-${width}`;
    const context = await device(run);

    await step(`look ${tag}`, async () => {
      const { page, errors } = await open(context), { w, line, dialog, empty } = hands(page, lang);
      await empty.waitFor();
      await shot(page, `W037-${file}-built`);
      await healthy(page, errors, width);
      await compare(page, "W037", run);
      await elsewhere(page, put("chair", 1), put("sweater", 2), put("perfume", 1), put(slugOf(two), 1), put(slugOf(none), 1));
      await page.reload({ waitUntil: "networkidle" });
      await settle(page);
      assert.equal(await page.getByTestId("basket-line").count(), 5);
      await line(none).getByText(w("نفد من المخزون الآن، ولا يدخل في الإجمالي.", "Out of stock now. Not in the total.")).waitFor();
      await shot(page, `W036-${file}-built`);
      await healthy(page, errors, width);
      assert.deepEqual(await page.getByTestId("basket-line").evaluateAll(lines => lines.map(line => {
        const [price, step] = [line.querySelector("strong"), line.querySelector('[role="group"]')].map(e => e.getBoundingClientRect());
        return price.top < step.bottom && step.top < price.bottom;
      })), [true, true, true, true, true], "price and quantity stand side by side");
      await compare(page, "W036", run);
      // The sold-out line is not chosen, cannot be, and costs nothing. The rest of its store still can.
      const all = 689 + 349 + 2 * 249, sar = n => n.toLocaleString("en-US", { minimumFractionDigits: 2 }) + " SAR";
      const { total } = hands(page, lang), choice = line(none).getByRole("checkbox");
      assert.deepEqual([await choice.isChecked(), await choice.isDisabled(), await line(two).getByRole("checkbox").isChecked()], [false, true, true]);
      assert.equal(await total(), sar(all + two * 10));
      const whole = page.getByRole("checkbox", { name: w("اختيار كل منتجات ", "Choose everything from ") + "Souqak Test Store" });
      assert.equal(await whole.isChecked(), true);
      await whole.locator("xpath=..").click();
      await until("the store is left out", total, sar(all));
      await whole.locator("xpath=..").click();
      await until("the store is chosen again", total, sar(all + two * 10));
      assert.equal(await choice.isChecked(), false);
      for (const [ar, en] of [["ركن المفروشات", "Living Corner"]]) await page.getByRole("heading", { name: w(ar, en), exact: true }).waitFor();
      const chair = page.getByTestId("basket-line").filter({ has: page.locator('a[href="/?product=chair"]') });
      await chair.getByRole("button").last().click();
      await dialog.waitFor();
      await shot(page, `W038-${file}-built`, false);
      await healthy(page, errors, width);
      await compare(page, "W038", run);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.equal((await stored(page)).chair, 1, "Escape removes nothing");
      // Fewer in stock than chosen, and then a basket with nothing that can be ordered.
      await elsewhere(page, { type: "clear" }, put("chair", 1), put(slugOf(two), 9));
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(await total(), "689.00 SAR");
      assert.deepEqual([await line(two).getByRole("checkbox").isChecked(), await whole.isDisabled()], [false, true]);
      await settle(page);
      await shot(page, `fewer-${file}`);
      await healthy(page, errors, width);
      await elsewhere(page, { type: "clear" }, put(slugOf(none), 1));
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(await total(), "0.00 SAR");
      await settle(page);
      await shot(page, `all-sold-out-${file}`);
      await healthy(page, errors, width);
      await elsewhere(page, { type: "clear" });
      await page.close();
    });

    await step(`work ${tag}`, async () => {
      const { page: shop, errors: shopErrors } = await open(context, find(run, two)), there = hands(shop, lang);
      assert.equal(await there.add.count() >= 1, true, "the product is found");
      await there.add.first().dblclick();
      await until("a double click on Add adds one", () => stored(shop), { [slugOf(two)]: 1 });
      await shop.waitForTimeout(900);
      assert.deepEqual(await stored(shop), { [slugOf(two)]: 1 }, "and it stays one");
      await there.add.first().click();
      await until("a later click adds another", () => stored(shop), { [slugOf(two)]: 2 });

      const { page, errors } = await open(context), h = hands(page, lang);
      assert.equal(await h.quantity(two), 2);
      /** Plus is off, keeps the keyboard's place, and a press changes nothing. */
      const off = async (n, quantity) => {
        const plus = h.line(n).getByRole("button", { name: h.w("زيادة الكمية", "Increase quantity") });
        assert.equal(await plus.getAttribute("aria-disabled"), "true");
        await plus.focus();
        await page.keyboard.press("Enter");
        await page.waitForTimeout(300);
        assert.equal(await h.quantity(n), quantity);
        assert.equal((await stored(page))[slugOf(n)], quantity);
      };
      const cost = n => (n * two * 10).toLocaleString("en-US", { minimumFractionDigits: 2 }) + " SAR";
      assert.equal(await h.total(), cost(2));
      const stock = n => as(null, "UPDATE inventory.stock SET on_hand = $2, revision = revision + 1 WHERE product_id = $1", [slugOf(two), n]);
      await stock(5);
      for (let n = 0; n < 3; n++) await h.plus(two);
      await until("three quick clicks on plus add three", () => stored(page), { [slugOf(two)]: 5 });
      await h.plus(two);
      await until("more than the stock costs nothing", () => h.total(), cost(0));
      await off(two, 6);
      await h.line(two).getByText(h.w("الكمية المتوفرة أقل من المطلوبة. قلّل الكمية ليدخل في الإجمالي.", "There are fewer in stock than you chose. Lower the quantity to have it in the total.")).waitFor();
      for (let n = 0; n < 5; n++) await h.minus(two);
      await until("minus", () => stored(page), { [slugOf(two)]: 1 });
      await until("it counts again", () => h.total(), cost(1));
      await stock(50);
      await h.out(two);
      await h.dialog.getByRole("button", { name: h.w("لا، احتفظ بهذا", "No, keep it"), exact: true }).click();
      assert.deepEqual(await stored(page), { [slugOf(two)]: 1 }, "keeping it removes nothing");

      // The last one in stock.
      await elsewhere(page, put(slugOf(one), 1));
      await page.reload({ waitUntil: "networkidle" });
      const few = h.line(one).getByText(h.w("الكمية المتوفرة أقل من المطلوبة. قلّل الكمية ليدخل في الإجمالي.", "There are fewer in stock than you chose. Lower the quantity to have it in the total."));
      const stockOf = one === 10 ? 2 : 1;
      if (stockOf === 2) await h.plus(one);
      await until("the last one", () => stored(page), { [slugOf(one)]: stockOf, [slugOf(two)]: 1 });
      assert.equal(await few.count(), 0, "the last one can be had");
      await h.plus(one);
      await few.waitFor();
      await off(one, stockOf + 1);
      await shot(page, `last-${file}`);

      // Another person buys everything, and the price changes, while the page is open.
      await as(null, "UPDATE inventory.stock SET on_hand = 0, revision = revision + 1 WHERE product_id = $1", [slugOf(one)]);
      await as(null, "UPDATE souqak.products SET price_halalas = 12345, original_halalas = 20000 WHERE id = $1", [slugOf(two)]);
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      await h.line(two).getByText("123.45 SAR").waitFor();
      await h.line(one).getByText(h.w("نفد من المخزون الآن، ولا يدخل في الإجمالي.", "Out of stock now. Not in the total.")).waitFor();
      assert.equal(await h.total(), "123.45 SAR", "what ran out left the total");
      await until("and that is said", async () => /(نفد من المخزون الآن|Out of stock now)/.test(await page.locator('main p.spoken[role="status"]').first().textContent()), true);
      await shot(page, `price-${file}`);
      await healthy(page, errors, width);

      // Not for sale any more: it can only leave.
      await as(null, "UPDATE souqak.products SET published = false WHERE id = $1", [slugOf(one)]);
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      const gone = page.getByTestId("basket-line").filter({ hasText: h.w("منتج من سلتك", "A product from your basket") });
      await gone.waitFor();
      assert.equal(await h.total(), "123.45 SAR", "it costs nothing");
      const left = (await page.locator('main p.spoken[role="status"]').first().textContent()).trim();
      assert.equal(left, h.w(`منتج تجريبي ${one}: لم يعد معروضًا للبيع، ولا يدخل في الإجمالي.`, `Test product ${one}: No longer for sale. Not in the total.`), "that is said, with its name");
      const pieces = stockOf + 2; // the one that is gone is counted like every line that shows
      assert.equal(Number((await page.locator("main h1").innerText()).match(/\d+/)[0]), pieces);
      await shot(page, `gone-${file}`);
      await healthy(page, errors, width);
      await gone.getByRole("button", { name: h.w("إزالة", "Remove"), exact: true }).click();
      await h.dialog.getByText(h.w("فلا يمكنك إضافته مرة أخرى الآن", "you cannot add it again now")).waitFor();
      await shot(page, `gone-question-${file}`, false);
      await h.dialog.getByRole("button", { name: h.w("إزالة", "Remove"), exact: true }).click();
      await until("removed", () => stored(page), { [slugOf(two)]: 1 });

      // Two tabs. The other one changes the basket, and this one has not been looked at since.
      await elsewhere(shop, put(slugOf(two), 4));
      await h.plus(two);
      await page.getByRole("alert").getByText(h.w("تغيّرت سلتك في مكان آخر. هذه هي السلة الآن، حاول مرة أخرى.", "Your basket changed elsewhere. This is how it is now. Try again.")).waitFor();
      await until("the newest basket shows", () => h.quantity(two), 4);
      assert.deepEqual(await stored(page), { [slugOf(two)]: 4 }, "nothing was overwritten");
      await shot(page, `tabs-${file}`);
      await h.plus(two);
      await until("trying again works", () => stored(page), { [slugOf(two)]: 5 });
      assert.deepEqual(errors.splice(0).filter(text => !/409/.test(text)), []);

      // The answer is lost, after the server has saved the change.
      await page.route("**" + api, async route => {
        if (route.request().method() !== "POST") return route.continue();
        await route.fetch();
        await route.abort();
      }, { times: 1 });
      await h.plus(two);
      await page.getByRole("alert").getByText(h.w("انقطع الاتصال", "The connection broke")).waitFor();
      await until("what was saved shows", () => h.quantity(two), 6);

      // Leaving out of the payment, then emptying it.
      await elsewhere(shop, put(slugOf(two), 1));
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      await until("one of them can be ordered", () => h.total(), "123.45 SAR");
      await h.line(two).locator("label").click();
      await until("nothing chosen costs nothing", () => h.total(), "0.00 SAR");
      await h.clear();
      await h.dialog.getByRole("button", { name: h.w("مسح الكل", "Clear all"), exact: true }).click();
      await h.empty.waitFor();
      assert.deepEqual(await stored(page), {});
      await shot(page, `emptied-${file}`);
      assert.deepEqual(shopErrors, []);
      await shop.close();
      await page.close();
    });

    await step(`guest ${tag}`, async () => {
      const own = await device({ lang, width });
      const { page: shop } = await open(own, "/search?q=" + (lang === "ar" ? encodeURIComponent("كرسي استرخاء") : "lounge")), there = hands(shop, lang);
      await there.add.first().dblclick();
      await shop.waitForTimeout(900);
      const { page, errors } = await open(own), h = hands(page, lang);
      const lines = page.getByTestId("basket-line"), count = async () => Number((await lines.first().getByRole("status").innerText()).match(/\d+/)[0]);
      await lines.first().waitFor();
      assert.equal(await lines.count(), 1);
      assert.equal(await count(), 1, "a double click on Add adds one");
      const up = tab => tab.getByTestId("basket-line").first().getByRole("button", { name: h.w("زيادة الكمية", "Increase quantity") }).click();
      await up(page);
      await until("plus", count, 2);
      await shot(page, `guest-${file}`);
      await healthy(page, errors, width);

      const { page: second } = await open(own);
      await up(second);
      await until("the other tab follows", count, 3);
      await second.close();
      await page.reload({ waitUntil: "networkidle" });
      await until("still there after loading again", count, 3);

      // Signing in with it: nothing joins the account before the person has seen it.
      await own.addCookies(cookies.get(who));
      await page.reload({ waitUntil: "networkidle" });
      const box = page.getByRole("region", { name: h.w("منتجات اخترتها على هذا الجهاز", "Products chosen on this device") });
      await box.waitFor();
      // Its products cannot be read: that is said, and nothing is lost.
      await page.route("**/api/shopper/basket/listings*", route => route.abort(), { times: 1 });
      await page.reload({ waitUntil: "networkidle" });
      await box.getByText(h.w("تعذّر تحميلها الآن. لم يُحذف منها شيء.", "They cannot be loaded just now. Nothing was removed.")).waitFor();
      await box.getByRole("button", { name: h.w("حاول مرة أخرى", "Try again") }).click();
      await box.getByRole("button", { name: h.w("أضفها إلى سلتي", "Add them to my basket") }).waitFor();
      errors.splice(0); // the browser logs the broken request itself
      assert.deepEqual(await stored(page), {});
      await shot(page, `join-${file}`);
      await healthy(page, errors, width);
      await box.getByRole("button", { name: h.w("أضفها إلى سلتي", "Add them to my basket") }).dblclick();
      await box.waitFor({ state: "hidden" });
      await until("joined once", () => stored(page), { chair: 3 });
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(await box.count(), 0, "the device holds nothing any more");
      await elsewhere(page, { type: "clear" });

      // The session ends while the page is open.
      await elsewhere(page, put("chair", 1));
      await page.reload({ waitUntil: "networkidle" });
      await own.clearCookies({ name: cookies.get(who)[0].name });
      await up(page);
      await page.getByRole("alert").getByRole("link", { name: h.w("تسجيل الدخول", "Sign in") }).waitFor();
      await shot(page, `ended-${file}`);
      await own.close();
    });
    await context.close();
  }));

  // One after the other: the guests share a product, and at the end each person signs out.
  for (const run of runs) await step(`changed price ${run.lang} ${run.width}`, async () => {
    const { who, lang, width, two } = run, file = `${lang}-${width}`;
    const cost = (slug, halalas) => as(null, "UPDATE souqak.products SET price_halalas = $2, original_halalas = 90000 WHERE id = $1", [slug, halalas]);
    const kept = page => page.evaluate(() => JSON.parse(localStorage.getItem("souqak.prices") ?? "{}"));
    const told = page => page.getByTestId("basket-line").getByText(lang === "ar" ? "تغيّر السعر." : "The price changed.");
    const said = async (page, before) => {
      await told(page).waitFor();
      assert.equal((await told(page).innerText()).replace(/[\u2066-\u2069]/g, ""), lang === "ar" ? `تغيّر السعر. كان ${before} SAR.` : `The price changed. It was ${before} SAR.`);
    };
    const again = async page => { await page.reload({ waitUntil: "networkidle" }); await page.getByTestId("basket-line").first().waitFor(); };

    for (const slug of [slugOf(two), "chair"]) {
      const guest = slug === "chair", context = await device(guest ? { lang, width } : run, leaving), kind = guest ? "guest" : "account";
      await cost(slug, 10000);
      if (guest) {
        const { page: shop } = await open(context, "/search?q=" + (lang === "ar" ? encodeURIComponent("كرسي استرخاء") : "lounge"));
        await hands(shop, lang).add.first().click();
        await shop.waitForTimeout(700);
        await shop.close();
      }
      const { page, errors } = await open(context);
      if (!guest) { await elsewhere(page, { type: "clear" }, put(slug, 1)); await again(page); }
      await page.getByTestId("basket-line").getByText("100.00 SAR").waitFor();
      assert.equal(await told(page).count(), 0, "nothing changed yet");
      assert.deepEqual(await kept(page), { [slug]: 10000 }, "only the product and its price are kept");

      await cost(slug, 12000);
      await again(page);
      await said(page, "100.00");
      await shot(page, `price-up-${kind}-${file}`);
      await healthy(page, errors, width);
      await again(page);
      assert.equal(await told(page).count(), 0, "gone at the next visit");

      await cost(slug, 8000);
      await again(page);
      await said(page, "120.00");
      await shot(page, `price-down-${kind}-${file}`);
      await healthy(page, errors, width);
      await again(page);
      assert.equal(await told(page).count(), 0, "gone at the next visit");

      if (!guest) {
        // While the page is open: it shows when the person comes back, and stays there.
        await cost(slug, 9000);
        await page.evaluate(() => dispatchEvent(new Event("focus")));
        await said(page, "80.00");
        await page.evaluate(() => dispatchEvent(new Event("focus")));
        await page.waitForTimeout(500);
        await said(page, "80.00");
        // The account menu closes the session, and this browser forgets.
        await page.getByRole("button", { name: lang === "ar" ? "قائمة الحساب" : "Account menu" }).click();
        await page.locator("#account-panel").getByRole("button").click();
        await page.locator('a[href^="/sign-in"]').first().waitFor();
        await page.getByTestId("basket-line").waitFor({ state: "hidden" });
        assert.deepEqual(await kept(page), {}, "nothing is kept after signing out");
        await page.reload({ waitUntil: "networkidle" });
        assert.deepEqual(await kept(page), {});
        assert.deepEqual(errors, []);
        assert.equal(await page.evaluate(async address => (await fetch(address)).status, api), 401, "signed out here");
        const other = await device(run), { page: still } = await open(other);
        assert.deepEqual(await stored(still), { [slug]: 1 }, "another device of the same person stays signed in");
        await other.close();
      }
      await context.close();
    }
  });

  for (const run of runs) await step(`a guest and a sold-out product ${run.lang} ${run.width}`, async () => {
    const { lang, width, none } = run, own = await device({ lang, width });
    await as(null, "UPDATE souqak.products SET price_halalas = 8000, original_halalas = 90000 WHERE id = 'chair'");
    for (const address of [find(run, none), "/search?q=" + (lang === "ar" ? encodeURIComponent("كرسي استرخاء") : "lounge")]) {
      const { page: shop } = await open(own, address);
      await hands(shop, lang).add.first().click();
      await shop.waitForTimeout(700);
      await shop.close();
    }
    const { page, errors } = await open(own), h = hands(page, lang), line = h.line(none);
    await line.getByText(h.w("نفد من المخزون الآن، ولا يدخل في الإجمالي.", "Out of stock now. Not in the total.")).waitFor();
    assert.equal(await page.getByTestId("basket-line").count(), 2);
    assert.deepEqual([await line.getByRole("checkbox").isChecked(), await line.getByRole("checkbox").isDisabled()], [false, true]);
    assert.equal(await h.total(), "80.00 SAR", "only the chair");
    await page.getByRole("heading", { name: h.w("ركن المفروشات", "Living Corner"), exact: true }).waitFor();
    assert.equal(await line.getByRole("button", { name: h.w("زيادة الكمية", "Increase quantity") }).getAttribute("aria-disabled"), "true");
    await settle(page);
    await shot(page, `guest-sold-out-${lang}-${width}`);
    await healthy(page, errors, width);
    await h.out(none);
    await h.dialog.getByRole("button", { name: h.w("إزالة", "Remove"), exact: true }).click();
    await until("it can be removed", () => page.getByTestId("basket-line").count(), 1);
    await own.close();
  });

  // What Design wants to see: a long name, a saved address, stock never entered, options that came later, loading and failure.
  for (const run of runs) await step(`rare pictures ${run.lang} ${run.width}`, async () => {
    const { lang, width, two } = run, file = `${lang}-${width}`, context = await device(run), slug = slugOf(two);
    const { page, errors } = await open(context), h = hands(page, lang);
    await elsewhere(page, { type: "clear" }, put(slug, 1), put("perfume", 1), put("chair", 1));
    const saved = await page.evaluate(async ([account, address]) => (await fetch("/api/account/addresses", { method: "POST", headers: { "Content-Type": "application/json", "X-Souqak-Account": account }, body: JSON.stringify({ key: crypto.randomUUID(), address }) })).status, [people[run.who].accountId, {
      country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: h.w("الرياض", "Riyadh"), district: null, building: null, buildingType: "villa", postalCode: "12345", phone: "0500000000",
      fullAddress: h.w("شارع تجريبي طويل الاسم بجوار الحديقة الكبيرة، مبنى 19، الطابق الثالث", "A test street with a long name beside the big garden, building 19, third floor") }]);
    assert.equal(saved, 200);
    const [was] = await as(null, "SELECT name_ar, name_en FROM souqak.products WHERE id = $1", [slug]);
    const name = names => as(null, "UPDATE souqak.products SET name_ar = $2, name_en = $3 WHERE id = $1", [slug, ...names]);
    await name(["سماعات رأس لاسلكية بخاصية إلغاء الضوضاء وبطارية تدوم ثلاثين ساعة وعلبة حفظ سوداء للسفر ".repeat(2).trim(), "Wireless headphones with noise cancelling, a battery for thirty hours and a black travel case ".repeat(2).trim()]);
    await page.reload({ waitUntil: "networkidle" });
    await settle(page);
    await page.getByText(h.w("شارع تجريبي طويل الاسم", "A test street with a long name")).waitFor();
    await shot(page, `long-name-address-${file}`);
    await healthy(page, errors, width);
    await name([was.name_ar, was.name_en]);

    await as(null, "DELETE FROM inventory.stock WHERE product_id = $1", [slug]);
    await page.reload({ waitUntil: "networkidle" });
    await h.line(two).getByText(h.w("لا يمكن طلبه الآن، ولا يدخل في الإجمالي.", "It cannot be ordered just now. Not in the total.")).waitFor();
    await settle(page);
    await shot(page, `stock-not-entered-${file}`);
    await healthy(page, errors, width);
    await as(null, "INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) SELECT id, merchant_id, 50, 1 FROM souqak.products WHERE id = $1", [slug]);
    await as(null, `INSERT INTO souqak.product_combinations (id, product_id, merchant_id, value_key, price_halalas, original_halalas, currency, on_hand, position)
      SELECT 'v-00000000-0000-4000-8000-' || lpad($2::text, 12, '0'), id, merchant_id, 'x', 300, 300, 'SAR', 5, 1 FROM souqak.products WHERE id = $1`, [slug, String(two)]);
    await page.evaluate(() => dispatchEvent(new Event("focus")));
    await h.line(two).getByText(h.w("لهذا المنتج خيارات الآن.", "This product now comes in options.")).waitFor();
    assert.equal(await h.line(two).getByRole("checkbox").isChecked(), false);
    await shot(page, `options-${file}`);
    await healthy(page, errors, width);

    await h.clear();
    await h.dialog.waitFor();
    await shot(page, `clear-all-${file}`, false);
    await healthy(page, errors, width);
    await page.keyboard.press("Escape");
    const { page: search } = await open(context, "/search");
    await shot(search, `W031-basket-${file}`, false);
    const slow = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, javaScriptEnabled: false });
    await slow.addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
    const first = await slow.newPage();
    await first.goto(origin + "/basket");
    await shot(first, `loading-${file}`);
    await slow.close();
    // The basket of the account cannot be read.
    await as(null, "ALTER FUNCTION souqak.shopper_basket_availability() RENAME TO away");
    try {
      await page.reload({ waitUntil: "networkidle" });
      await page.getByRole("alert").getByRole("button", { name: h.w("حاول مرة أخرى", "Try again") }).waitFor();
      assert.equal(await page.getByText("0.00 SAR").count() + await page.locator('a[href="/basket"] .badge').count(), 0, "no sum and no number is claimed");
      await shot(page, `failed-${file}`);
    } finally { await as(null, "ALTER FUNCTION souqak.away() RENAME TO shopper_basket_availability"); }
    await context.close();
  });

  await step("a guest removes and empties", async () => {
    const own = await device({ lang: "en", width: 1440 });
    const { page: shop } = await open(own, "/search?q=lounge");
    await hands(shop, "en").add.first().click();
    const { page } = await open(own), h = hands(page, "en");
    await page.getByTestId("basket-line").getByRole("button", { name: "Remove from the basket" }).click();
    await h.dialog.getByRole("button", { name: "Remove", exact: true }).click();
    await h.empty.waitFor();
    await shop.waitForTimeout(700);
    await hands(shop, "en").add.first().click();
    await page.getByTestId("basket-line").first().waitFor();
    await h.clear();
    await h.dialog.getByRole("button", { name: "Clear all", exact: true }).click();
    await h.empty.waitFor();
    await own.close();
  });

  await browser.close();
  gallery.close();
  if (!ran) throw Error("No case has such a name: " + wanted);
  if (failures.length) throw Error(`${failures.length} failed: ${failures.join(", ")}`);
}
