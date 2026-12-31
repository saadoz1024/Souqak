// SUP-017 in a real browser, signed in, on an invented supplier and factories. After `next build`:
//   node tools/app-local.mjs 3217 tools/checks/supplier-manufacturing.mjs
// The settings stand in supplier-browser.mjs.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { addManufacturing, factoryWork, noWork, otherShop, rights, shop } from "../../tests/fixtures/manufacturing-stores.mjs";
import { openBrowser } from "./supplier-browser.mjs";
import { trackRefusals } from "./supplier-browser-refusals.mjs";

const start = `/supplier/manufacturing?store=${shop}&factory=sand-loom`;
const typed = { "category-ar": "ملابس", "category-en": "Clothing", "productType-ar": "هودي", "productType-en": "Hoodie", sku: "HD-500", quantity: "500",
  "color-ar": "كحلي", "color-en": "Navy", sizes: "S 100, M 200, L 200", "print-ar": "تطريز على الصدر", "print-en": "Embroidery on the chest",
  "fabric-ar": "قطن ثقيل", "fabric-en": "Heavy cotton", notes: "الشعار بخيط أبيض\nInner label with the size" };

export default async function check({ origin, people, addPerson, as }) {
  const admin = (sql, values) => as(null, sql, values);
  const { join } = await addManufacturing(admin);
  const world = { people };
  const { open, rest, sound, shot, run } = await openBrowser({ origin, world });
  const draftUrl = origin + "/api/supplier/manufacturing/" + shop;
  const accessUrl = draftUrl + "/access";
  const factoryAccessUrl = accessUrl + "?factory=sand-loom";
  const cases = {};
  for (const lang of ["ar", "en"]) for (const width of [1366, 390]) {
    const name = `maker-${lang}-${width}`, t = (ar, en) => lang === "ar" ? ar : en;
    await join((await addPerson(name)).accountId);
    cases[width === 1366 ? `frame-${lang}` : `picker-${lang}-390`] = async () => {
      const at = await open(name, lang, width), { page } = at;
      await at.go(start);
      const header = page.locator("header").filter({ has: page.getByRole("search") });
      const logo = header.getByRole("img", { name: t("سوقك", "Souqak"), exact: true });
      await logo.waitFor();
      assert.ok(await logo.evaluate(image => image.complete && image.naturalWidth > 0), "The supplier logo loads");
      if (width === 1366) {
        for (const [label, route] of [[t("التنبيهات", "Alerts"), "notifications"], [t("إعدادات المتجر", "Store settings"), "settings"]]) {
          const link = header.getByRole("link", { name: label, exact: true });
          assert.ok(await link.isVisible());
          assert.equal(await link.getAttribute("href"), `/supplier/${route}?store=${shop}`);
        }
        const sidebar = page.getByRole("navigation", { name: t("لوحة التحكم", "Dashboard"), exact: true });
        const current = sidebar.locator("[aria-current=page]");
        assert.equal(await current.count(), 1);
        assert.equal(await current.getAttribute("href"), `/supplier/factories?store=${shop}`);
      }
      const breadcrumb = page.getByRole("navigation", { name: t("مسار الصفحة", "Breadcrumb"), exact: true });
      const currentDraft = breadcrumb.locator("[aria-current=page]");
      assert.equal(await currentDraft.count(), 1);
      assert.equal(await currentDraft.innerText(), t("مسودة جديدة", "New draft"));
      if (width === 1366) assert.equal(await page.locator("[aria-current=page]").count(), 2);
      const search = header.getByRole("search");
      const label = t("فئة البحث", "Search category");
      const category = search.getByRole("button", { name: label });
      const categoryNamed = value => search.getByRole("button", { name: `${value} (${label})`, exact: true });
      const native = search.locator("select");
      const popup = search.getByRole("dialog", { name: label, exact: true });
      const filter = popup.getByRole("combobox");
      const electronics = t("إلكترونيات", "Electronics");
      const longest = t("العناية بالحيوانات الأليفة", "Beauty & fragrance");
      await native.locator('option[value="electronics"]').waitFor({ state: "attached" });
      assert.equal(await native.locator('option[value="electronics"]').textContent(), electronics);
      await categoryNamed(t("جميع الفئات", "All categories")).waitFor();
      assert.ok((await category.boundingBox()).height >= 44);
      if (width === 390) await category.tap(); else await category.press("Enter");
      assert.ok(await filter.evaluate(node => node === document.activeElement));
      const longOption = popup.getByRole("option", { name: longest, exact: true });
      await longOption.waitFor();
      assert.ok((await longOption.boundingBox()).height >= 44);
      assert.ok(await longOption.locator("span").evaluate(node => node.scrollWidth <= node.clientWidth + 1));
      if (width === 390) await longOption.tap(); else await longOption.click();
      assert.equal(await category.innerText(), longest);
      await categoryNamed(longest).waitFor();
      if (width === 1366) {
        assert.ok(await category.locator("span").evaluate(node => node.scrollWidth <= node.clientWidth + 1));
        await category.press("ArrowDown");
      } else {
        assert.equal(await category.evaluate(node => document.getElementById(node.getAttribute("aria-describedby"))?.textContent), longest);
        await category.press("Enter");
        const selected = popup.getByRole("option", { name: longest, exact: true, selected: true });
        await selected.waitFor();
        assert.ok(await selected.locator("span").evaluate(node => node.scrollWidth <= node.clientWidth + 1));
        const box = await popup.boundingBox();
        assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= 844);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await shot(page, `picker-open-${lang}-390`);
      }
      await filter.press("Escape");
      await popup.waitFor({ state: "hidden" });
      assert.ok(await category.evaluate(node => node === document.activeElement && node.matches(":focus-visible")));
      const query = search.getByRole("searchbox");
      await category.click();
      await query.click();
      await popup.waitFor({ state: "hidden" });
      await category.press("Enter");
      await filter.fill(electronics);
      assert.equal(await popup.getByRole("option").count(), 1);
      await filter.press("ArrowDown");
      await filter.press("Enter");
      assert.equal(await native.inputValue(), "electronics");
      await page.keyboard.press("Tab");
      const submit = search.getByRole("button", { name: t("بحث", "Search"), exact: true });
      assert.ok(await submit.evaluate(node => node === document.activeElement && node.matches(":focus-visible")));
      await query.fill("iPhone");
      await Promise.all([
        page.waitForURL(url => url.pathname === "/search" && url.searchParams.get("q") === "iPhone" &&
          url.searchParams.get("category") === "electronics"),
        query.press("Enter"),
      ]);
      await page.route("**/api/catalog", route => route.fulfill({ json: { items: [], count: 0 } }));
      await Promise.all([
        page.waitForResponse(response => new URL(response.url()).pathname === "/api/catalog" && response.ok()),
        at.go(start),
      ]);
      await category.press("Enter");
      assert.equal(await popup.getByRole("option").count(), 1);
      await filter.press("Escape");
      await query.fill("iPhone");
      await Promise.all([
        page.waitForURL(url => url.pathname === "/search" && url.searchParams.get("q") === "iPhone" &&
          !url.searchParams.has("category")),
        query.press("Enter"),
      ]);
      return at;
    };
    cases[`needs-${lang}-${width}`] = async () => {
      const at = await open(name, lang, width), { page } = at, posts = [];
      page.on("request", request => request.method() === "POST" && request.url().includes("/api/supplier/manufacturing/") && posts.push(request.postDataJSON()));
      const button = text => page.getByRole("button", { name: text, exact: true });
      const look = async state => { await rest(page); await shot(page, `needs-${state}-${lang}-${width}`, true); await sound(page, width, "main"); };
      const values = async () => Object.fromEntries(await Promise.all(Object.keys(typed).map(async id => [id, await page.locator("#draft-" + id).inputValue()])));
      await at.go(start);
      // The needs summary spans the column and is read before the product cards at both widths.
      const place = await page.evaluate(() => { const side = document.querySelector("main aside"), fields = document.querySelector("main section[aria-labelledby=step-needs]"), a = side.getBoundingClientRect(), b = fields.getBoundingClientRect();
        return { words: side.innerText, first: !!(side.compareDocumentPosition(fields) & Node.DOCUMENT_POSITION_FOLLOWING), above: a.bottom <= b.top, level: Math.abs(a.top - b.top) < 1, after: getComputedStyle(side).direction === "rtl" ? a.right <= b.left : a.left >= b.right,
          presses: side.querySelectorAll("a, button, input, [tabindex]").length }; });
      for (const word of [t("منوال الرمال", "Sand Loom"), t("جدة", "Jeddah"), t("متجر الحياكة", "متجر الحياكة")]) assert.ok(place.words.includes(word), word);
      delete place.words;
      assert.deepEqual(place, { first: true, above: true, level: false, after: false, presses: 0 });
      const product = page.locator("main section[aria-labelledby=step-needs]");
      const specs = page.locator("main section[aria-labelledby=step-specifications]");
      const quantity = specs.locator("#draft-quantity");
      const layout = async viewport => {
        const measured = await page.evaluate(() => {
          const get = id => document.getElementById(id);
          const rect = element => element.getBoundingClientRect();
          const product = rect(get("step-needs").closest("section"));
          const specs = rect(get("step-specifications").closest("section"));
          const fields = ["category-ar", "category-en", "productType-ar", "productType-en"].map(id => rect(get("draft-" + id)));
          const tiles = [...get("draft-images").parentElement.querySelector("button").parentElement.children].map(rect);
          const amount = get("draft-quantity"), box = rect(amount), unit = rect(get("draft-quantity-unit"));
          const surface = rect(amount.parentElement);
          const style = getComputedStyle(amount);
          const rtl = style.direction === "rtl";
          return {
            stackedCards: Math.abs(product.left - specs.left) < 1 && Math.abs(product.right - specs.right) < 1 && product.bottom <= specs.top,
            firstRow: fields.filter(field => Math.abs(field.top - fields[0].top) < 1).length,
            tileCount: tiles.length,
            tileRow: tiles.filter(tile => Math.abs(tile.top - tiles[0].top) < 1).length,
            tilesFit: tiles.every(tile => tile.left >= product.left && tile.right <= product.right),
            tileWidth: tiles.at(-1).width, tileHeight: tiles.at(-1).height,
            unitInside: unit.left >= box.left && unit.right <= box.right && unit.top >= box.top && unit.bottom <= box.bottom,
            unitAtEnd: rtl ? unit.left - box.left < 24 : box.right - unit.right < 24,
            quantityAtStart: Math.abs((rtl ? surface.right - box.right : box.left - surface.left) - 13) <= 2,
            compactQuantity: box.width < surface.width / 2,
            valueAlign: style.textAlign,
          };
        });
        const { tileWidth, tileHeight, ...layout } = measured;
        assert.deepEqual(layout, { stackedCards: true, firstRow: viewport >= 1280 ? 4 : viewport > 640 ? 2 : 1,
          tileCount: 4, tileRow: viewport > 640 ? 4 : 3, tilesFit: true, unitInside: true, unitAtEnd: true,
          quantityAtStart: true, compactQuantity: true, valueAlign: "end" });
        if (viewport <= 640) assert.ok(tileWidth >= 44 && tileHeight >= 44, "the disabled tile keeps its phone footprint");
        else assert.ok(tileWidth <= 127 && tileHeight >= 121, "the desktop tile fits its intended footprint");
      };
      await layout(width);
      if (width === 1366) {
        for (const viewport of [1279, 1280, 1440, width]) {
          await page.setViewportSize({ width: viewport, height: 900 });
          await layout(viewport);
        }
      }
      const tile = product.getByRole("button", { name: t("إضافة صورة", "Add image"), exact: true });
      assert.ok(await tile.isDisabled());
      assert.equal(await tile.getAttribute("aria-describedby"), "draft-images-why");
      assert.ok(await product.locator("#draft-images-why").isVisible());
      assert.equal(await product.locator("input[type=file]").count(), 0);
      assert.ok(await specs.locator("#draft-sizes").isVisible());
      assert.equal(await quantity.getAttribute("aria-describedby"), "draft-quantity-unit");
      await look("1-empty");
      for (const [id, value] of Object.entries(typed)) await page.fill("#draft-" + id, value);
      await layout(width);
      await look("2-filled");
      if (lang === "ar" && width === 1366) {
        const viewport = page.viewportSize();
        const scroll = await page.evaluate(() => ({ left: scrollX, top: scrollY }));
        try {
          await page.setViewportSize({ width: 1440, height: 1382 });
          await page.evaluate(async () => {
            document.activeElement?.blur();
            await document.fonts.ready;
            window.scrollTo({ top: 0, behavior: "instant" });
          });
          assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight, scrollY]), [1440, 1382, 0]);
          const card = await specs.boundingBox();
          assert.ok(card && Math.abs(card.y + card.height - 1270) <= 12, "Specifications end near the reference");
          const notes = await specs.locator("#draft-notes").evaluate(el => ({
            height: el.getBoundingClientRect().height,
            fits: el.scrollHeight <= el.clientHeight + 1,
          }));
          assert.ok(notes.height >= 60 && notes.height <= 64 && notes.fits, "Both lines fit in the notes field");
          const actions = [
            page.getByRole("link", { name: "إلغاء", exact: true }),
            button("حفظ كمسودة"),
            button("التالي"),
          ];
          const [cancel, save, next] = await Promise.all(actions.map(async action => {
            const label = await action.innerText();
            assert.ok(await action.isVisible(), label);
            const bounds = await action.boundingBox();
            assert.ok(bounds && bounds.width >= 44 && bounds.height >= 48, label);
            assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 1440 &&
              bounds.y >= card.y + card.height && bounds.y + bounds.height <= 1382, label);
            assert.ok(Math.abs(bounds.y - 1314) <= 12, label);
            return bounds;
          }));
          const footer = await page.locator("[data-draft] > fieldset + div").evaluate(element => {
            const { left, right, top, bottom } = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            const inset = side => parseFloat(style["padding" + side]) + parseFloat(style["border" + side + "Width"]);
            return { left: left + inset("Left"), right: right - inset("Right"),
              top: top + inset("Top"), bottom: bottom - inset("Bottom"), direction: style.direction };
          });
          const gap = cancel.x - (save.x + save.width);
          console.log("S016 geometry", JSON.stringify({ card, notes, footer, cancel, save, next, gap }));
          assert.equal(footer.direction, "rtl");
          for (const action of [cancel, save, next]) {
            assert.ok(Math.abs(action.y - cancel.y) <= 1, "All three actions share the same row");
            assert.ok(action.x >= footer.left - 1 && action.x + action.width <= footer.right + 1 &&
              action.y >= footer.top - 1 && action.y + action.height <= footer.bottom + 1,
              "Each action fits inside the footer content");
          }
          assert.ok(Math.abs(cancel.x + cancel.width - footer.right) <= 1, "Cancel aligns at RTL inline start");
          assert.ok(Math.abs(next.x - footer.left) <= 1, "Next aligns at RTL inline end");
          assert.ok(Math.abs(gap - 16) <= 1, "Cancel and Save use the 16px footer gap");
          assert.ok(cancel.x >= save.x + save.width, "Cancel and Save are grouped on the right");
          assert.ok(save.x - (next.x + next.width) >= card.width / 2, "Next is separated from Save on the left");
          assert.deepEqual(await values(), typed);
          await layout(1440);
          await sound(page, 1440, "main");
          await page.locator("header a.logo img").evaluate(image => image.decode());
          await shot(page, "s016-filled-ar-1440x1382-viewport");
          await shot(page, "s016-filled-ar-1440x1382-full", true);
        } finally {
          await page.setViewportSize(viewport);
          await page.evaluate(position => window.scrollTo({ ...position, behavior: "instant" }), scroll);
        }
      }
      await page.fill("#draft-quantity", "12.5"); await page.fill("#draft-color-en", "");
      await button(t("حفظ كمسودة", "Save as a draft")).click();
      await page.getByRole("alert").getByText(t("لم يُحفظ شيء", "Nothing was saved")).waitFor();
      assert.deepEqual([posts.length, await values()], [0, { ...typed, quantity: "12.5", "color-en": "" }], "nothing is sent and everything typed stays");
      await page.locator("#draft-quantity:focus").waitFor();
      assert.equal(await quantity.getAttribute("aria-invalid"), "true");
      assert.equal(await quantity.getAttribute("aria-describedby"), "draft-quantity-error draft-quantity-unit");
      assert.equal(await page.locator("#draft-color-en").getAttribute("aria-describedby"), "draft-color-en-error");
      assert.ok(await specs.locator("#draft-quantity-error").isVisible());
      assert.ok(await specs.locator("#draft-color-en-error").isVisible());
      await layout(width);
      await look("3-errors");
      await quantity.fill(typed.quantity); await page.fill("#draft-color-en", typed["color-en"]);
      assert.equal(await quantity.getAttribute("aria-describedby"), "draft-quantity-unit");
      assert.equal(await specs.locator("[aria-invalid=true]").count(), 0);
      await button(t("التالي", "Next")).click();
      await page.locator("#step-delivery").waitFor();
      await rest(page);
      await button(t("التالي", "Next")).click();
      await page.getByRole("heading", { name: t("المراجعة", "Review"), exact: true }).waitFor();
      const title = await page.evaluate(() => { const { top, bottom } = document.activeElement.getBoundingClientRect(); return { id: document.activeElement.id, seen: top >= 0 && bottom <= innerHeight }; });
      assert.deepEqual(title, { id: "step-review", seen: true }, "the focus stands on the heading of the step, and it is seen");
      await look("4-review");
      const banner = page.locator("main p[class*=unsent]"), before = t("لا يُحفظ شيء قبل", "Nothing is stored until"), review = page.locator("section[aria-labelledby=step-review]");
      assert.match(await banner.innerText(), RegExp(before));
      const saveUrl = new URL("/api/supplier/manufacturing/" + shop, origin).href;
      const refusal = { error: "invalid", fields: { sku: "too_long", quantity: "too_high" } };
      const resourceError = "Failed to load resource: the server responded with a status of 400 (Bad Request)";
      const refusalErrors = [];
      const trackRefusal = entry => {
        if (entry.type() === "error" && entry.location().url === saveUrl && entry.text() === resourceError) {
          // openBrowser's console listener has already recorded this entry.
          refusalErrors.push(at.errors.length - 1);
        }
      };
      let refusedRequest;
      const refuseSave = route => {
        const request = route.request();
        if (refusedRequest || request.method() !== "POST") return route.fallback();
        refusedRequest = request;
        return route.fulfill({ status: 400, json: refusal });
      };
      page.on("console", trackRefusal);
      await page.route(saveUrl, refuseSave);
      const [refused] = await Promise.all([
        page.waitForResponse(response => response.request() === refusedRequest),
        button(t("حفظ كمسودة", "Save as a draft")).click(),
      ]);
      await page.unroute(saveUrl, refuseSave);
      assert.equal(refused.status(), 400);
      assert.deepEqual(await refused.json(), refusal);
      await page.locator("#draft-sku:focus").waitFor();
      assert.ok(await product.locator("#draft-sku-error").isVisible());
      assert.ok(await specs.locator("#draft-quantity-error").isVisible());
      assert.equal(await quantity.getAttribute("aria-describedby"), "draft-quantity-error draft-quantity-unit");
      assert.ok(await review.isHidden());
      assert.deepEqual(await values(), typed, "a refused save returns to Needs with every value intact");
      assert.equal(posts.length, 1);
      await layout(width);
      await look("save-refused");
      page.off("console", trackRefusal);
      assert.equal(refusalErrors.length, 1, "one console error belongs to the injected refusal");
      assert.equal(at.errors[refusalErrors[0]], resourceError);
      at.errors.splice(refusalErrors[0], 1);
      await button(t("التالي", "Next")).click();
      await page.locator("#step-delivery:focus").waitFor();
      await button(t("التالي", "Next")).click();
      await page.locator("#step-review:focus").waitFor();
      await button(t("حفظ كمسودة", "Save as a draft")).click();
      await page.getByText(t("تم حفظ المسودة.", "Draft saved."), { exact: true }).waitFor();
      assert.equal(posts.length, 2);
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
      await button(t("العودة", "Back")).click(); await rest(page);
      await page.locator("#step-needs").waitFor();
      await page.fill("#draft-quantity", "750");
      assert.equal(await banner.getAttribute("data-saved"), "changed");
      await look("6-changed");
      await button(t("التالي", "Next")).click(); await rest(page);
      await button(t("التالي", "Next")).click(); await rest(page);
      await page.locator("#step-review").waitFor();
      assert.match(await review.innerText(), RegExp(t("راجع تعديلاتك قبل حفظها", "Check your changes before you save them")));
      await look("7-changed-review");
      await button(t("العودة", "Back")).click(); await rest(page);
      await button(t("العودة", "Back")).click(); await rest(page);
      await page.locator("#step-needs").waitFor();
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

  // One at a time: the test people share one mailbox.
  let last = Promise.resolve();
  const maker = (name, ...stores) => last = last.then(async () => { const person = await addPerson(name); for (const store of stores.length ? stores : [shop]) await join(person.accountId, store); return person; });
  /** The page of a new draft for a person of their own, with what a check needs. */
  async function begin(name, lang = "ar", width = 1366) {
    const { accountId } = await maker(name), at = await open(name, lang, width), { page } = at, sent = [], t = (ar, en) => lang === "ar" ? ar : en;
    page.on("request", request => request.method() === "POST" && request.url().includes("/api/supplier/manufacturing/") && sent.push(request.postDataJSON()));
    await at.go(start);
    const press = async text => { await page.getByRole("button", { name: text, exact: true }).click(); };
    return { ...at, at, refusals: trackRefusals(at), accountId, sent, t, press, quantity: page.locator("#draft-quantity"), sku: page.locator("#draft-sku"), banner: page.locator("main p[class*=unsent]"),
      save: () => press(t("حفظ كمسودة", "Save as a draft")), saved: async () => { await page.getByText(t("تم حفظ المسودة.", "Draft saved."), { exact: true }).waitFor(); await rest(page); },
      says: async text => { await page.getByRole("alert").getByText(text).waitFor(); await rest(page); },
      id: () => new URL(page.url()).searchParams.get("draft"),
      focus: () => page.evaluate(() => dispatchEvent(new Event("focus"))),
      drafts: async sku => (await admin("SELECT id, quantity FROM manufacturing.requests WHERE sku=$1", [sku])) };
  }
  /** Nothing that was typed or loaded is left, on the screen or in a box. */
  const emptied = async page => { assert.equal(await page.locator("main input, main textarea").count(), 0); assert.ok(!(await page.locator("main").innerText()).includes("SECRET")); };

  cases["language"] = async () => {
    const one = await begin("tongue"), { page, sku, quantity, banner } = one;
    await sku.fill("SECRET-1"); await quantity.fill("12,5");
    const other = async lang => { await page.locator("header button.language").click(); await page.waitForFunction(lang => document.querySelector("main h1").textContent === lang, lang); await rest(page); };
    await other("Manufacturing request draft");
    assert.deepEqual([await sku.inputValue(), await quantity.inputValue()], ["SECRET-1", "12,5"], "before the first save");
    await quantity.fill("125"); await page.getByRole("button", { name: "Next", exact: true }).click(); await rest(page);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.locator("#step-review").waitFor();
    await rest(page);
    await page.getByRole("button", { name: "Save as a draft", exact: true }).click(); await page.getByText("Draft saved.", { exact: true }).waitFor(); await rest(page);
    const id = one.id(); assert.ok(id);
    await page.getByRole("button", { name: "Back", exact: true }).click(); await rest(page);
    await page.getByRole("button", { name: "Back", exact: true }).click(); await rest(page);
    await page.locator("#step-needs").waitFor();
    await quantity.fill("126");
    await other("مسودة طلب تصنيع");
    assert.deepEqual([await sku.inputValue(), await quantity.inputValue(), await banner.getAttribute("data-saved"), one.id()], ["SECRET-1", "126", "changed", id], "after it, with a change not saved yet");
    await one.save(); await one.saved();
    assert.deepEqual(await one.drafts("SECRET-1"), [{ id, quantity: 126 }]);
    // The language again right after a save, then loading again: still this draft, and no second one.
    await other("Manufacturing request draft"); assert.equal(one.id(), id);
    await page.reload(); await one.ready();
    assert.deepEqual([one.id(), await sku.inputValue(), await quantity.inputValue(), await banner.getAttribute("data-saved")], [id, "SECRET-1", "126", "whole"]);
    await quantity.fill("127"); await page.getByRole("button", { name: "Save as a draft", exact: true }).click(); await page.getByText("Draft saved.", { exact: true }).waitFor();
    assert.deepEqual(await one.drafts("SECRET-1"), [{ id, quantity: 127 }]);
    assert.deepEqual(one.sent.map(({ action }) => action), [undefined, "edit", "edit"]);
    return one.at;
  };
  // What the server finds when a change of language draws the page again. Only a lost right or another account may empty the form.
  const turn = async ({ page }) => { await page.locator("header button.language").click(); await page.locator('header button.language[lang="ar"]').waitFor(); await rest(page); };
  const stays = async ({ page, sku, quantity }, words) => {
    assert.deepEqual([await page.locator("main h1").textContent(), await sku.inputValue(), await quantity.inputValue()], ["Manufacturing request draft", words, "31"]);
    await sound(page, 1366, "main");
  };
  const stored = async (name, words) => { const one = await begin(name); await one.sku.fill(words); await one.quantity.fill("30"); await one.save(); await one.saved(); await one.quantity.fill("31"); return one; };
  const saveNow = ({ page }) => page.getByRole("button", { name: "Save as a draft", exact: true }).click();
  cases["language-factory-gone"] = async () => {
    const one = await begin("tongue-factory"), listed = on => admin(`UPDATE directory.profiles SET listed=${on}, approved_revision=${on ? "revision" : "NULL"} WHERE merchant_id='fab-palm-stitch'`);
    await one.go(start.replace("sand-loom", "palm-stitch"));
    await one.sku.fill("KEPT-1"); await one.quantity.fill("31");
    try {
      await listed(false);
      await turn(one); await stays(one, "KEPT-1");
      const page = await one.context.newPage();
      await page.goto(origin + start.replace("sand-loom", "palm-stitch"));
      await page.getByText("This factory is not available to your store now").waitFor();
    } finally { await listed(true); }
    return one.refusals.finish();
  };
  cases["language-deleted"] = async () => {
    const one = await stored("tongue-deleted", "KEPT-2"), id = one.id();
    const [{ revision }] = await admin("SELECT revision::text FROM manufacturing.requests WHERE id=$1", [id]);
    const answer = await one.context.request.post(`${origin}/api/supplier/manufacturing/${shop}/${id}`, { headers: { Origin: origin, "X-Souqak-Account": one.accountId }, data: { action: "delete", key: randomUUID(), revision } });
    assert.equal(answer.status(), 200, await answer.text());
    await turn(one); await stays(one, "KEPT-2");
    one.refusals.allow("POST", `${draftUrl}/${id}`, 404, "missing");
    await saveNow(one); await one.says("This draft is no longer in your store"); await stays(one, "KEPT-2");
    assert.deepEqual(await one.drafts("KEPT-2"), []);
    return one.refusals.finish();
  };
  cases["language-sent"] = async () => {
    const one = await stored("tongue-sent", "KEPT-3");
    await admin(`UPDATE manufacturing.requests SET status='sent', sent_at=now(), category=$2, product_type=$2, packaging='none', speed='normal' WHERE id=$1`, [one.id(), JSON.stringify({ ar: "قميص", en: "Shirt" })]);
    await turn(one); await stays(one, "KEPT-3");
    one.refusals.allow("POST", `${draftUrl}/${one.id()}`, 409, "stale");
    await saveNow(one); await one.says("Somebody else changed this draft"); await stays(one, "KEPT-3");
    assert.deepEqual((await one.drafts("KEPT-3")).map(({ quantity }) => quantity), [30]);
    return one.refusals.finish();
  };
  cases["language-right-withdrawn"] = async () => {
    const one = await stored("tongue-former", "SECRET-former");
    const id = one.id();
    const draftRows = () => admin("SELECT to_jsonb(requests) AS row FROM manufacturing.requests WHERE id=$1", [id]);
    const before = await draftRows(), writes = one.sent.length;
    assert.equal(before.length, 1);
    await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [one.accountId, [rights[0]]]);
    // A language refresh checks permissions on the server. Probe the existing page's access endpoint separately.
    const access = await one.context.request.get(accessUrl, { headers: { "X-Souqak-Account": one.accountId } });
    assert.equal(access.status(), 403);
    assert.deepEqual(await access.json(), { error: "denied" });
    await turn(one); await emptied(one.page);
    await one.page.getByText("You do not have the right to open this page").waitFor();
    assert.equal(one.sent.length, writes);
    assert.deepEqual(await draftRows(), before, "withdrawing the right leaves the saved row intact");
    return one.refusals.finish();
  };
  cases["language-other-account"] = async () => {
    const one = await begin("tongue-first"), two = await begin("tongue-second");
    await one.sku.fill("SECRET-first");
    const mine = (await two.context.cookies()).filter(({ name }) => name.includes("souqak-session"));
    assert.ok(mine.length);
    await one.context.addCookies(mine);
    const access = await one.context.request.get(factoryAccessUrl, { headers: { "X-Souqak-Account": one.accountId } });
    assert.equal(access.status(), 409);
    assert.deepEqual(await access.json(), { error: "other_account" });
    await turn(one);
    assert.deepEqual([await one.sku.inputValue(), await one.page.locator("main").innerText().then(text => text.includes("SECRET"))], ["", false], "a form of the other account, empty");
    assert.deepEqual([one.sent.length, two.sent.length, await one.drafts("SECRET-first")], [0, 0, []]);
    await two.refusals.finish();
    await two.context.close();
    assert.deepEqual(two.errors, []);
    return one.refusals.finish();
  };
  cases["unreadable-label-edit"] = async () => {
    const one = await begin("unreadable-label", "en"), { page } = one;
    const categoryAr = page.locator("#draft-category-ar"), categoryEn = page.locator("#draft-category-en");
    await categoryAr.fill(typed["category-ar"]);
    await categoryEn.fill(typed["category-en"]);
    await one.sku.fill("LABEL-KEEP");
    await one.save(); await one.saved();
    const id = one.id();
    assert.ok(id);
    const draftRows = () => admin("SELECT to_jsonb(requests) AS row FROM manufacturing.requests WHERE id=$1", [id]);
    const before = await draftRows();
    assert.equal(before.length, 1);
    assert.deepEqual(before[0].row.category, { ar: typed["category-ar"], en: typed["category-en"] });
    assert.equal(one.sent.length, 1);
    await categoryAr.fill("\u200f");
    await categoryEn.fill("\u200e");
    await one.save();
    await page.locator("#draft-category-ar[aria-invalid=true], #draft-category-en[aria-invalid=true]").first().waitFor();
    await rest(page);
    assert.equal(one.sent.length, 1, "an unreadable edit sends no write");
    assert.deepEqual(await draftRows(), before, "the saved bilingual category and revision stay intact");
    return one.refusals.finish();
  };
  // Alone at the end: nobody can read a draft meanwhile. That is no lost right.
  const alone = { "language-read-failed": async () => {
    const one = await stored("tongue-unlucky", "KEPT-4"), named = (from, to) => admin(`ALTER FUNCTION manufacturing.${from}(text, uuid) RENAME TO ${to}`);
    await named("read_request", "read_request_away");
    try {
      await turn(one); await stays(one, "KEPT-4");
      const page = await one.context.newPage(); await page.goto(origin + new URL(one.page.url()).pathname + new URL(one.page.url()).search);
      await page.getByText("This page could not be loaded just now").waitFor();
    } finally { await named("read_request_away", "read_request"); }
    await saveNow(one); await one.page.getByText("Draft saved.", { exact: true }).waitFor();
    assert.deepEqual((await one.drafts("KEPT-4")).map(({ quantity }) => quantity), [31]);
    return one.refusals.finish();
  } };
  // The check on focus closes the page while a save runs. The good answer comes after it, and brings nothing back.
  for (const held of ["check", "answer"]) cases["right-withdrawn-during-" + held] = async () => {
    const one = await begin("former-during-" + held), { page, sku } = one, words = "SECRET-during-" + held, before = page.url();
    let release, waiting; const go = new Promise(done => { release = done; }), arrived = new Promise(done => { waiting = done; }); let first = true;
    await page.route(held === "check" ? "**/api/supplier/manufacturing/*/access*" : "**/api/supplier/manufacturing/" + shop, async route => {
      if (!first) return route.continue();
      first = false; const response = await route.fetch(); waiting(); await go; await route.fulfill({ response });
    });
    await sku.fill(words); await one.save(); await arrived;
    await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [one.accountId, [rights[0]]]);
    one.refusals.allow("GET", accessUrl, 403, "denied");
    await one.focus(); await page.getByRole("alert").getByText(lostRight.ar).waitFor();
    release(); await rest(page);
    await emptied(page); await page.getByRole("alert").getByText(lostRight.ar).waitFor();
    assert.equal(page.url(), before, "the address does not name the draft");
    assert.deepEqual([one.sent.length, (await one.drafts(words)).length], held === "check" ? [0, 0] : [1, 1]);
    return one.refusals.finish();
  };
  // A new draft that began with a factory needs a clear yes before it is saved. Without one nothing is sent and nothing is lost.
  cases["check-failed"] = async () => {
    const one = await begin("doubtful"), { page, sku, quantity } = one, nothing = "لم يُحفظ شيء. حاول مرة أخرى بعد قليل.";
    const json = (status, body) => route => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    let answer;
    await page.route("**/api/supplier/manufacturing/*/access*", route => answer(route));
    await sku.fill("DOUBT-1"); await quantity.fill("8");
    // Save always checks access. A focus check may already be in flight and be reused.
    one.refusals.allow("GET", factoryAccessUrl, 503, "unavailable", { optional: 1 });
    one.refusals.allow("GET", factoryAccessUrl, "net::ERR_FAILED", undefined, { optional: 1 });
    for (const wrong of [json(503, { error: "unavailable" }), json(200, {}), route => route.fulfill({ status: 200, contentType: "text/html", body: "<html>Welcome</html>" }), route => route.abort()]) {
      answer = wrong;
      await one.focus(); await rest(page);
      await one.save(); await one.says(nothing);
      assert.deepEqual([await sku.inputValue(), await quantity.inputValue(), one.sent.length, one.id()], ["DOUBT-1", "8", 0, null]);
    }
    await sound(page, 1366, "main");
    // The save goes out and its answer is lost. A directory access change cannot block its replay.
    answer = route => route.continue(); let lost = false;
    await page.route("**/api/supplier/manufacturing/" + shop, async route => { if (lost) return route.continue(); lost = true; await route.fetch(); await route.abort(); });
    one.refusals.allow("POST", draftUrl, "net::ERR_FAILED");
    await one.save(); await one.says("لم يصلنا رد");
    const committedRows = () => admin("SELECT id, revision::text, quantity FROM manufacturing.requests WHERE merchant_id=$1 AND sku=$2", [shop, "DOUBT-1"]);
    const before = await committedRows();
    assert.equal(before.length, 1, "the first save committed before directory access is withdrawn");
    assert.ok(before[0].id);
    assert.match(before[0].revision, /^[1-9]\d*$/);
    await admin("DELETE FROM directory.entitlements WHERE user_id=$1", [one.accountId]);
    const focused = page.waitForResponse(response => new URL(response.url()).pathname.endsWith("/access"));
    await one.focus();
    const checked = await focused;
    assert.equal(new URL(checked.url()).searchParams.has("factory"), false);
    assert.equal(checked.status(), 200);
    await one.says("لم يصلنا رد");
    await one.press("أعد المحاولة"); await one.saved();
    assert.deepEqual([one.sent.length, one.sent[1], await one.drafts("DOUBT-1")], [2, one.sent[0], [{ id: one.id(), quantity: 8 }]]);
    assert.deepEqual(await committedRows(), before, "retry keeps the same single row and revision");
    assert.equal(one.id(), before[0].id, "the browser opens the originally committed draft");
    // A saved draft does not ask before a save.
    answer = json(503, { error: "unavailable" }); await quantity.fill("9"); await one.save(); await one.saved();
    assert.equal((await one.drafts("DOUBT-1"))[0].quantity, 9);
    return one.refusals.finish();
  };
  cases["lost-answer"] = async () => {
    const one = await begin("unlucky"), { page, sku, quantity, banner } = one;
    await sku.fill("LOST-1"); await quantity.fill("5");
    let n = 0;
    const trouble = async route => { if (route.request().method() !== "POST") return route.continue(); n++;
      if (n === 1) { await route.fetch(); return route.abort(); }
      return n === 2 ? route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' }) : route.continue(); };
    await page.route("**/api/supplier/manufacturing/**", trouble);
    one.refusals.allow("POST", draftUrl, "net::ERR_FAILED");
    one.refusals.allow("POST", draftUrl, 503, "unavailable");
    const unknown = "لم يصلنا رد، وقد تكون المسودة حُفظت";
    await one.save(); await one.says(unknown);
    assert.ok(await sku.isDisabled(), "nothing may change while it is not known");
    assert.doesNotMatch(await banner.innerText(), /محفوظة|لا يُحفظ/, "the line above says neither");
    await shot(page, "lost-answer-ar-1366", true); await sound(page, 1366, "main");
    await one.press("أعد المحاولة"); await one.says(unknown);
    await one.press("أعد المحاولة"); await one.saved();
    assert.deepEqual([one.sent.length, one.sent[1], one.sent[2]], [3, one.sent[0], one.sent[0]], "the very same request");
    assert.equal((await one.drafts("LOST-1")).length, 1);
    // The same for an edit.
    n = 0; await quantity.fill("6");
    one.refusals.allow("POST", `${draftUrl}/${one.id()}`, "net::ERR_FAILED");
    one.refusals.allow("POST", `${draftUrl}/${one.id()}`, 503, "unavailable");
    await one.save(); await one.says(unknown); await one.press("أعد المحاولة"); await one.says(unknown); await one.press("أعد المحاولة"); await one.saved();
    assert.deepEqual(await one.drafts("LOST-1"), [{ id: one.id(), quantity: 6 }]);
    return one.refusals.finish();
  };
  cases["changed-by-another"] = async () => {
    const one = await begin("slow", "en", 390), { page, quantity, sku } = one;
    await sku.fill("STALE-1"); await quantity.fill("5"); await one.save(); await one.saved();
    const id = one.id();
    await admin("UPDATE manufacturing.requests SET quantity=77 WHERE id=$1", [id]);
    await quantity.fill("6");
    one.refusals.allow("POST", `${draftUrl}/${id}`, 409, "stale", { count: 2 });
    for (const _ of [1, 2]) {
      await one.save(); await one.says("Somebody else changed this draft");
      assert.deepEqual([await quantity.inputValue(), await one.drafts("STALE-1")], ["6", [{ id, quantity: 77 }]], "what was typed stays, and their change too");
    }
    await shot(page, "stale-en-390", true); await sound(page, 390, "main");
    const [fresh] = await Promise.all([page.waitForEvent("popup"), page.getByRole("link", { name: "Open the draft as it is now, in a new window" }).click()]);
    await fresh.locator("#draft-quantity").waitFor();
    assert.equal(await fresh.locator("#draft-quantity").inputValue(), "77");
    // Saved without an answer, then changed by somebody else: still one draft.
    const two = await begin("slower"); let lost = false;
    await two.page.route("**/api/supplier/manufacturing/**", async route => { if (lost || route.request().method() !== "POST") return route.continue(); lost = true; await route.fetch(); await route.abort(); });
    two.refusals.allow("POST", draftUrl, "net::ERR_FAILED");
    await two.sku.fill("STALE-2"); await two.save(); await two.says("لم يصلنا رد");
    const [{ id: newer }] = await two.drafts("STALE-2");
    await admin("UPDATE manufacturing.requests SET quantity=78 WHERE id=$1", [newer]);
    await two.press("أعد المحاولة"); await two.says("غيّر شخص آخر هذه المسودة");
    two.refusals.allow("POST", `${draftUrl}/${newer}`, 409, "stale");
    await two.save(); await two.says("غيّر شخص آخر هذه المسودة");
    assert.deepEqual(await two.drafts("STALE-2"), [{ id: two.id(), quantity: 78 }]);
    await two.refusals.finish();
    await two.context.close();
    assert.deepEqual(two.errors, []);
    return one.refusals.finish();
  };
  const lostRight = { ar: "لم تعد لديك صلاحية لمسودات التصنيع", en: "You no longer have the right" };
  for (const [n, how] of ["save", "focus"].entries()) cases["right-withdrawn-" + how] = async () => {
    const lang = ["ar", "en"][n], width = [390, 1366][n], one = await begin("former-" + how, lang, width), { page, sku } = one;
    await sku.fill("SECRET-" + how);
    // Offline, nobody can say: everything stays.
    one.refusals.allow("GET", factoryAccessUrl, "net::ERR_INTERNET_DISCONNECTED");
    await one.context.setOffline(true);
    try {
      await Promise.all([
        page.waitForEvent("requestfailed", request => request.method() === "GET" && request.url() === factoryAccessUrl),
        one.focus(),
      ]);
      await rest(page);
      assert.equal(await sku.inputValue(), "SECRET-" + how);
    } finally {
      await one.context.setOffline(false);
    }
    await one.focus(); await rest(page); assert.equal(await sku.inputValue(), "SECRET-" + how, "with the right it stays too");
    await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [one.accountId, [rights[0]]]);
    one.refusals.allow("GET", factoryAccessUrl, 403, "denied");
    if (how === "save") await one.save(); else await one.focus();
    await page.getByRole("alert").getByText(lostRight[lang]).waitFor(); await rest(page);
    await emptied(page);
    assert.deepEqual(await one.drafts("SECRET-" + how), []);
    await shot(page, `right-withdrawn-${lang}-${width}`, true); await sound(page, width, "main");
    return one.refusals.finish();
  };
  for (const how of ["save", "focus"]) cases["signed-out-" + how] = async () => {
    const one = await begin("leaver-" + how), { page, sku } = one, cookies = await one.context.cookies();
    await sku.fill("SECRET-out-" + how);
    await one.context.clearCookies(); await one.context.addCookies(cookies.filter(({ name }) => !name.includes("souqak-session")));
    one.refusals.allow("GET", factoryAccessUrl, 401, "signed_out");
    if (how === "save") await one.save(); else await one.focus();
    await page.getByRole("alert").getByText("انتهت جلستك").waitFor(); await rest(page);
    await emptied(page);
    assert.match(await page.locator("main").getByRole("link", { name: "تسجيل الدخول", exact: true }).getAttribute("href"), /^\/sign-in\?next=%2Fsupplier%2Fmanufacturing/);
    assert.deepEqual(await one.drafts("SECRET-out-" + how), []);
    return one.refusals.finish();
  };
  for (const lang of ["en", "ar"]) cases[lang === "en" ? "keyboard" : "keyboard-ar"] = async () => {
    const one = await begin(lang === "en" ? "typist" : "typist-ar", lang), { page, quantity, t } = one;
    const main = page.locator("main");
    const html = page.locator("html");
    assert.equal(await main.locator("#step-needs").count(), 1);
    assert.equal(await html.getAttribute("lang"), lang);
    assert.equal(await html.getAttribute("dir"), t("rtl", "ltr"));
    const at = () => page.evaluate(() => document.activeElement.id);
    const field = id => main.locator("#draft-" + id);
    const enter = async name => {
      await main.getByRole("button", { name, exact: true }).focus();
      await page.keyboard.press("Enter");
    };
    const step = async (name, heading) => {
      await enter(name);
      await main.locator(`section:not([hidden]) h2#${heading}:focus`).waitFor();
      assert.equal(await at(), heading, "focus moves to the heading of the active step");
      await rest(page);
    };
    const keep = async (values, message) => {
      for (const [id, value] of Object.entries(values)) {
        assert.equal(await field(id).inputValue(), value, `${message}: ${id}`);
      }
    };
    const next = t("التالي", "Next"), back = t("العودة", "Back");
    const draft = { ...typed, sku: t("KEYS-AR", "KEYS-1"), quantity: "9" };
    const ids = Object.keys(draft);
    await field(ids[0]).focus();
    const order = [await at()];
    for (let n = 1; n < ids.length; n++) {
      await page.keyboard.press("Tab");
      order.push(await at());
    }
    assert.deepEqual(order, ids.map(id => "draft-" + id), "the boxes follow each other as they are read");

    for (const [id, value] of Object.entries(draft)) await field(id).fill(value);
    await quantity.fill("0");
    await enter(next);
    await main.locator("#draft-quantity:focus").waitFor();
    assert.equal(await at(), "draft-quantity", "the first wrong box");
    assert.equal(await quantity.getAttribute("aria-invalid"), "true");
    assert.equal(await quantity.getAttribute("aria-describedby"), "draft-quantity-error draft-quantity-unit");
    assert.equal(await main.getByLabel(t("الكمية المطلوبة", "Quantity needed"), { exact: true }).getAttribute("id"), "draft-quantity");
    assert.equal(await main.locator("#draft-quantity-unit").innerText(), t("قطعة", "pieces"));
    const error = main.locator("#draft-quantity-error");
    await error.waitFor();
    assert.equal((await error.innerText()).trim(),
      t("اكتب عددًا صحيحًا من 1 إلى 10,000,000.", "Write a whole number from 1 to 10,000,000."));
    await keep({ ...draft, quantity: "0" }, "values after validation");
    await quantity.press("ControlOrMeta+a");
    await page.keyboard.type(draft.quantity);
    await error.waitFor({ state: "hidden" });
    assert.equal(await quantity.inputValue(), draft.quantity);
    assert.equal(await quantity.getAttribute("aria-invalid"), null);
    assert.equal(await quantity.getAttribute("aria-describedby"), "draft-quantity-unit");
    await main.getByRole("button", { name: next, exact: true }).focus();
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), "none", "the focus is seen");

    await step(next, "step-delivery");
    await step(next, "step-review");
    await step(back, "step-delivery");
    await step(back, "step-needs");
    await keep(draft, "unsaved values after Back");

    await step(next, "step-delivery");
    await step(next, "step-review");
    await enter(t("حفظ كمسودة", "Save as a draft"));
    await one.saved();
    assert.deepEqual((await one.drafts(draft.sku)).map(draft => draft.quantity), [9]);
    await step(back, "step-delivery");
    await step(back, "step-needs");
    return one.at;
  };
  cases["lists-and-notices"] = async () => {
    await maker("keeper-of-two", shop, otherShop);
    const at = await open("keeper-of-two", "ar", 390), { page } = at, main = page.locator("main"), list = `/supplier/manufacturing?store=${otherShop}`;
    await at.go("/supplier/manufacturing");
    await main.getByRole("link", { name: "متجر آخر" }).click(); await page.waitForURL(url => url.searchParams.get("store") === otherShop); await at.ready();
    await main.getByText("لا توجد مسودات محفوظة في هذا المتجر.").waitFor();
    await shot(page, "drafts-empty-ar-390", true); await sound(page, 390, "main");
    await admin("INSERT INTO manufacturing.requests (merchant_id, sku, quantity) SELECT $1, 'LIST-' || n, n FROM generate_series(1,23) n", [otherShop]);
    await at.go(list);
    const rows = main.locator("li a[href*='draft=']"), first = await rows.count();
    await shot(page, "drafts-ar-390", true); await sound(page, 390, "main");
    await main.getByRole("link", { name: "التالي" }).click(); await page.waitForURL(/page=2/); await at.ready();
    assert.deepEqual([first, await rows.count()], [20, 3]);
    await rows.first().click(); await page.waitForURL(/draft=/); await at.ready();
    assert.match(await page.locator("#draft-sku").inputValue(), /^LIST-/);
    // A draft of one store is not found in the other, and a wrong address opens nothing.
    const { draft } = Object.fromEntries(new URL(page.url()).searchParams), missing = "لم نجد هذه المسودة في متجرك", none = "ليست لديك صلاحية لفتح هذه الصفحة", gone = "هذا المصنع غير متاح لمتجرك الآن";
    for (const [path, words] of [[`store=${shop}&draft=${draft}`, missing], [`store=${shop}&draft=x`, missing], [`store=${shop}&factory=quiet-kiln`, gone], [`store=${shop}&factory=nobody`, gone],
      [`store=${shop}&factory=sand-loom&factory=palm-stitch`, gone], [`store=${shop}&store=${otherShop}`, none], [`store=${shop}&draft=${draft}&factory=sand-loom`, none], ["store=somebody-else", none]]) {
      await at.go("/supplier/manufacturing?" + path); await main.getByText(words).waitFor();
      assert.equal(await main.locator("input").count(), 0, path);
    }
    await sound(page, 390, "main");
    return at;
  };
  await run(cases, alone);
}
