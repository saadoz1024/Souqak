// The product panel (V054) and "Print waybill" in a real browser, signed in, on real rows of the embedded database.
//   SOUQAK_ORDERS=ready node tools/app-local.mjs 3170 --dev tools/checks/waybill.mjs
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_ONLY=<pattern> runs only the steps whose name it finds.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, home = "/vendor/products?store=test-one", only = new RegExp(process.env.SOUQAK_ONLY ?? "");
const words = {
  ar: { eye: /^عرض التفاصيل: /, print: "طباعة بوليصة", go: "طباعة", close: "إغلاق" },
  en: { eye: /^View details: /, print: "Print waybill", go: "Print", close: "Close" },
};

export default async function check({ origin, people, as }) {
  if (out) mkdirSync(out, { recursive: true });
  await Promise.all(["/vendor/products", "/sign-in", "/api/account/sign-in", "/api/vendor/parcels/test-one", "/api/vendor/products/test-one/x", "/api/vendor/reports/test-one/products/x"]
    .map(path => fetch(origin + path, { redirect: "manual" }).then(answer => answer.text())));
  const browser = await launch(), failures = [];
  let cookies;
  const step = async (name, work) => {
    if (!only.test(name)) return;
    try { await work(); console.log("ok   " + name); }
    catch (error) { failures.push(name); console.log("FAIL " + name + "\n     " + error.message.split("\n").slice(0, 10).join("\n     ")); }
  };
  async function open(lang, width, product) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1155 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...cookies.filter(one => one.name !== "souqak-lang"), { name: "souqak-lang", value: lang, url: origin }]);
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(15_000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    // The browser's own print window would stop the check.
    await page.addInitScript(() => { window.printed = 0; window.print = () => { window.printed++; }; });
    await page.goto(origin + home + "&size=20", { waitUntil: "load", timeout: 60_000 });
    await settle(page);
    const eye = page.locator("tbody tr", { hasText: new RegExp((lang === "ar" ? "منتج تجريبي " : "Test product ") + product + "(?!\\d)") }).getByRole("button", { name: words[lang].eye });
    await eye.click();
    const panel = page.getByRole("dialog");
    await panel.waitFor();
    const read = () => page.waitForFunction(() => !/Loading\.\.\.|جارٍ التحميل\.\.\./.test(document.querySelector("dialog[open]")?.innerText ?? ""));
    await read();
    return { page, eye, panel, errors, read, close: () => context.close() };
  }
  async function sound(page, errors, width) {
    const wide = await page.evaluate(() => { const box = document.querySelector("dialog[open]"); return [document.documentElement.scrollWidth - innerWidth, box.scrollWidth - box.clientWidth]; });
    assert.ok(wide.every(n => n <= 0), "no sideways scrolling " + wide);
    if (width < 500) assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("dialog[open] :is(a, button)")].filter(e => e.checkVisibility() && e.getBoundingClientRect().height < 44).map(e => e.outerHTML.slice(0, 90))), [], "at least 44 px");
    const { violations } = await new AxeBuilder({ page }).include("dialog[open]").analyze();
    assert.deepEqual(violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 140)), []);
    assert.deepEqual(errors, []);
  }
  try {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + "/sign-in?next=" + encodeURIComponent(home), { timeout: 60_000 });
    await settle(page);
    await page.fill("#email", people.vendor.email);
    await page.fill("#password", people.vendor.password);
    await page.press("#password", "Enter");
    await page.waitForURL(url => url.pathname === "/vendor/products", { timeout: 60_000 });
    cookies = await context.cookies();
    await context.close();

    const looks = ["ar", "en"].flatMap(lang => [1440, 1024, 390, 360].map(width => ({ lang, width })));
    const looking = Promise.all([1, 2].map(async () => {
      for (let one; (one = looks.shift());) {
        const { lang, width } = one, t = words[lang];
        await step(`${lang}-${width}: panel, choice, waybill, nothing ready`, async () => {
          const { page, panel, errors, read, close } = await open(lang, width, 2);
          const shot = name => out && page.screenshot({ path: `${out}/waybill-${name}-${lang}-${width}.png` });
          try {
            await sound(page, errors, width); await shot("panel");
            await panel.getByRole("button", { name: t.print }).click(); await read();
            await sound(page, errors, width); await shot("choose");
            await panel.getByRole("radio").first().check();
            await sound(page, errors, width); await shot("chosen");
          } finally { await close(); }
          const none = await open(lang, width, 5);
          try {
            await none.panel.getByRole("button", { name: t.print }).click(); await none.read();
            await sound(none.page, none.errors, width);
            if (out) await none.page.screenshot({ path: `${out}/waybill-none-${lang}-${width}.png` });
          } finally { await none.close(); }
        });
      }
    }));
    const acting = (async () => {
      await step("the button asks which order, and prints that one alone", async () => {
        const { page, panel, read, close } = await open("en", 1440, 2);
        await panel.getByRole("button", { name: "Print waybill" }).click(); await read();
        assert.equal(await panel.getByRole("radio").count(), 2);
        assert.doesNotMatch(await panel.locator("fieldset").innerText(), /SIM-/, "one parcel of each order needs no number");
        const go = panel.getByRole("button", { name: "Print", exact: true });
        assert.ok(await go.isDisabled(), "no order chosen yet");
        await panel.getByText("Choose the order first").waitFor();
        await panel.locator("label", { hasText: "فيصل" }).click();
        await go.click();
        assert.equal(await page.evaluate(() => window.printed), 1);
        await page.emulateMedia({ media: "print" });
        const paper = await page.evaluate(() => document.body.innerText);
        assert.match(paper, /فيصل الأحمد/); assert.match(paper, /SIM-/); assert.match(paper, /Trial waybill: not valid for shipping/);
        assert.match(paper, /Test product 2[\s\S]*× 2[\s\S]*Test product 3[\s\S]*× 1/);
        assert.doesNotMatch(paper, /ليان|966500000000|Products|Dashboard/);
        const file = await page.pdf({ preferCSSPageSize: true, printBackground: true, ...(out && { path: `${out}/waybill-printed-en.pdf` }) });
        assert.equal(file.toString("latin1").match(/\/Type\s*\/Page\b/g)?.length, 1, "one label on one page");
        if (out) { await page.setViewportSize({ width: 378, height: 567 }); await page.screenshot({ path: `${out}/waybill-printed-en.png` }); }
        await close();
      });
      await step("one ready order is chosen already", async () => {
        const { panel, read, close } = await open("en", 1440, 3);
        await panel.getByRole("button", { name: "Print waybill" }).click(); await read();
        assert.ok(await panel.getByRole("radio").isChecked());
        assert.ok(await panel.getByRole("button", { name: "Print", exact: true }).isEnabled());
        await close();
      });
      await step("more waiting parcels than one answer holds: the next part, and nothing chosen without a press", async () => {
        const { page, panel, read, close } = await open("en", 1440, 2);
        // The real rows, one in each part.
        const parts = "**/api/vendor/parcels/**", small = route => route.continue({ url: route.request().url().replace("size=50", "size=1") });
        await page.route(parts, small);
        await panel.getByRole("button", { name: "Print waybill" }).click(); await read();
        const next = panel.getByRole("button", { name: "Next" }), before = panel.getByRole("button", { name: "Previous" }), go = panel.getByRole("button", { name: "Print", exact: true });
        await panel.getByText("1 - 1 of 2, oldest first").waitFor();
        assert.match(await panel.locator("label").innerText(), /ليان/);
        assert.deepEqual([await before.isDisabled(), await go.isDisabled()], [true, true]);
        await panel.getByRole("radio").check();
        assert.ok(await go.isEnabled());
        if (out) await page.screenshot({ path: `${out}/waybill-parts-en-1440.png` });
        await next.click(); await read();
        await panel.getByText("2 - 2 of 2, oldest first").waitFor();
        assert.match(await panel.locator("label").innerText(), /فيصل/);
        assert.deepEqual([await next.isDisabled(), await go.isDisabled()], [true, true], "the choice of the part before is gone");
        assert.equal(await page.evaluate(() => document.activeElement.id), "panel-title", "the keyboard starts at the head of the new part");
        await before.click(); await read();
        await panel.getByText("1 - 1 of 2, oldest first").waitFor();
        // Somebody ships the second one before "Next" is pressed: an empty part, and one parcel in all.
        await page.route(parts, route => new URL(route.request().url()).searchParams.get("page") === "2"
          ? route.fulfill({ json: { result: { parcels: [], total: 1, page: 2, size: 1 } } }) : small(route));
        await next.click();
        await panel.getByText("1 - 1 of 2, oldest first").waitFor();
        await close();
      });
      await step("an order packed in part: each parcel by itself, told apart by its number, and no word for a missing district or postal code", async () => {
        for (const [lang, width] of [["en", 1440], ["ar", 360]]) {
          const { page, panel, errors, read, close } = await open(lang, width, 8);
          let district;
          // The address book still asks everybody for a postal code. An order can come without one.
          await page.route("**/api/vendor/parcels/**", async route => {
            const response = await route.fetch(), json = await response.json();
            for (const { to } of json.result.parcels) { district = to.district; to.postalCode = null; }
            await route.fulfill({ response, json });
          });
          await panel.getByRole("button", { name: words[lang].print }).click(); await read();
          assert.equal(district, null);
          const found = await panel.locator("fieldset label").allInnerTexts(), numbers = found.map(text => text.match(/SIM-\w+/)?.[0]);
          assert.ok(found.length === 2 && numbers.every(Boolean) && numbers[0] !== numbers[1], "the same order twice: " + found);
          // Lines are counted, not boxes: an Arabic date has two boxes side by side, one for the day and one for the month.
          assert.deepEqual(await panel.locator("fieldset small bdi").evaluateAll(all => all.filter(e => new Set([...e.getClientRects()].map(box => Math.round(box.top))).size !== 1).map(e => e.textContent)), [], "no number is cut in two");
          await panel.getByRole("radio").nth(1).check();
          const bill = panel.locator("section").last();
          assert.ok((await bill.innerText()).includes(numbers[1]), "the chosen parcel, not the other one");
          assert.deepEqual(await bill.locator("dd").nth(3).locator("bdi").allInnerTexts(), ["نوف العسيري", "شارع المثال 3", "الخرج"]);
          await sound(page, errors, width);
          if (out) await page.screenshot({ path: `${out}/waybill-partly-${lang}-${width}.png` });
          await close();
        }
      });
      await step("not packed, shipped and new orders are not offered", async () => {
        for (const n of [5, 6, 7]) {
          const { panel, read, close } = await open("en", 1440, n);
          await panel.getByRole("button", { name: "Print waybill" }).click(); await read();
          await panel.getByText("No order of this product is ready to ship.").waitFor();
          assert.equal(await panel.getByRole("button", { name: "Print", exact: true }).count(), 0);
          await close();
        }
      });
      await step("lost connection, try again, back, Escape and the keyboard's place", async () => {
        const { page, panel, eye, read, close } = await open("en", 1440, 2);
        await page.route("**/api/vendor/parcels/**", route => route.abort());
        await panel.getByRole("button", { name: "Print waybill" }).click();
        await panel.getByText("This part could not be loaded just now.").waitFor();
        await page.unroute("**/api/vendor/parcels/**");
        await panel.getByRole("button", { name: "Try again" }).click(); await read();
        assert.equal(await panel.getByRole("radio").count(), 2);
        await panel.getByRole("button", { name: "Back to the product" }).click();
        await panel.getByText("Product information").waitFor();
        await page.keyboard.press("Escape");
        await panel.waitFor({ state: "detached" });
        assert.ok(await eye.evaluate(e => e === document.activeElement), "the keyboard is back at the eye");
        await eye.dblclick();
        await panel.waitFor();
        await page.waitForTimeout(300);
        assert.equal(await panel.count(), 1, "a double click opens it and does not close it again");
        await close();
      });
      await step("the figures follow the period", async () => {
        const { page, panel, read, close } = await open("en", 1440, 2);
        // The opened list itself: the options of the browser's own hidden lists never leave the page.
        const period = panel.getByRole("combobox", { name: "Period" }), list = page.getByRole("listbox", { name: "Period" });
        const choose = (days, work) => Promise.all([page.waitForRequest(request => request.url().endsWith("products/test-one-product-2?days=" + days)), work()]).then(read);
        await choose(7, async () => {
          await period.click();
          if (out) await page.screenshot({ path: `${out}/waybill-period-en-1440.png` });
          await list.getByRole("option", { name: "Last 7 days" }).click();
        });
        assert.match(await panel.innerText(), /Orders\s*2/);
        await period.click();
        await list.waitFor();
        await page.keyboard.press("Escape");
        await list.waitFor({ state: "detached" });
        // A panel that closes too is gone a moment later.
        await page.waitForTimeout(300);
        assert.ok(await panel.isVisible(), "Escape closes the list and not the panel");
        assert.ok(await period.evaluate(e => e === document.activeElement), "the keyboard is still at the period");
        await choose(90, async () => { await page.keyboard.press("Enter"); await list.waitFor(); await page.keyboard.press("End"); await page.keyboard.press("Enter"); });
        assert.match(await period.innerText(), /Last 90 days/);
        assert.equal(await list.count(), 0);
        await page.keyboard.press("Escape");
        await panel.waitFor({ state: "detached" });
        await close();
      });
      await step("delete only when hidden, and it asks first", async () => {
        const shown = await open("en", 1440, 2);
        assert.ok(await shown.panel.getByRole("button", { name: "Delete product" }).isDisabled());
        await shown.panel.getByText("Hide the product first").waitFor();
        await shown.close();
        const { page, panel, close } = await open("en", 1440, 12);
        await panel.getByRole("button", { name: "Delete product" }).click();
        const question = page.getByRole("dialog", { name: "Delete this product?" });
        await question.waitFor();
        assert.equal(await page.locator("dialog[open]").count(), 1, "the panel has gone");
        await question.getByRole("button", { name: "No, keep this" }).click();
        await question.waitFor({ state: "hidden" });
        assert.equal(await page.locator("tbody tr", { hasText: "Test product 12" }).count(), 1);
        await close();
      });
    })();
    await Promise.all([looking, acting]);
    // Last, because it changes the rights of the person.
    await step("without the right to see orders and figures there is no such button", async () => {
      await as(null, "UPDATE souqak.memberships SET permissions = array_remove(array_remove(permissions,'vendor.order.read'),'vendor.report.read') WHERE user_id=$1", [people.vendor.accountId]);
      const { page, panel, close } = await open("en", 1440, 2);
      assert.equal(await panel.getByRole("button", { name: "Print waybill" }).count(), 0);
      assert.equal(await panel.getByText("Product figures").count(), 0);
      assert.equal(await page.evaluate(account => fetch("/api/vendor/parcels/test-one?product=test-one-product-2", { headers: { "X-Souqak-Account": account } }).then(answer => answer.status), people.vendor.accountId), 403);
      await close();
    });
  } finally { await browser.close(); }
  console.log(failures.length ? "FAILED: " + failures.join(", ") : "all passed");
  assert.deepEqual(failures, []);
}
