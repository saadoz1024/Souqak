// The search page as a guest sees it: products with filters (W031) and nothing found (W032), in a real browser, on the embedded database.
//   npm run build && node tools/app-local.mjs 3151 tools/checks/search.mjs
// With SOUQAK_SHOTS=<folder> it also keeps pictures there, beside the approved pages.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { countProducts } from "../../lib/count.ts";
import { launch, openFrame, serve, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, onPage = 18;
const runs = [["ar", 1440], ["en", 1440], ["ar", 390], ["en", 390]], two = [["ar", 390], ["en", 1440]];
// Lower than 44 px on a phone until WISHES.md repairs it: the name of a product in its card. Every run that meets it says so.
const known = "[data-testid=product-card] h3 a";

export default async function check({ origin, as }) {
  if (out) mkdirSync(out, { recursive: true });
  // What the page must show comes from the list that a guest may read, never from the page itself.
  const all = await as(null, "SELECT slug, brand, store_label AS store, price_halalas::float8 AS price, rating::float8 AS rating FROM souqak.public_catalog");
  assert.ok(all.length > onPage && all.length <= 2 * onPage, "this check needs two pages of products, not " + all.length);
  const slugs = list => list.map(p => p.slug).sort(), product = slug => all.find(p => p.slug === slug);
  const [gallery, browser] = [await serve(), await launch()], failures = [], low = new Set();
  // SOUQAK_STEPS=<pattern> runs only the cases with such a name.
  const wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
  let ran = 0;
  async function step(name, work) {
    if (!wanted.test(name)) return;
    ran++;
    try { await work(); console.log("ok   " + name); } catch (error) {
      failures.push(name);
      console.log(`FAIL ${name}\n     ${error.message.split("\n").slice(0, 8).join("\n     ")}\n     ${error.stack.match(/search\.mjs:\d+/g)?.join(" ")}`);
    }
  }
  async function until(what, read, wanted) {
    let last;
    for (let n = 0; n < 60; n++) {
      last = await read();
      try { assert.deepEqual(last, wanted); return; } catch { await new Promise(done => setTimeout(done, 100)); }
    }
    assert.deepEqual(last, wanted, `${what}: ${JSON.stringify(last)} instead of ${JSON.stringify(wanted)}`);
  }
  const shot = (page, name) => out && page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  async function approved(frame, lang, width) {
    if (!out) return;
    const { page } = await openFrame(browser, gallery.origin, frame, lang, width);
    await page.screenshot({ path: `${out}/${frame}-${lang}-${width}-approved.png`, fullPage: true });
    await page.close();
  }
  async function healthy(page, width, errors = []) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    assert.deepEqual(await page.evaluate(() => [...document.images].filter(i => i.complete && !i.naturalWidth).map(i => i.src)), [], "no broken picture");
    if (width < 500) {
      // The list behind "Sort by" is hidden: people press the box in front of it.
      const small = await page.evaluate(known => [...document.querySelector("main").querySelectorAll("button,label:has(input),a,select:not([data-testid=sort]),summary,input:not(.spoken)")].filter(e => e.checkVisibility())
        .map(e => [e.matches(known), e.textContent.trim().slice(0, 20) || e.getAttribute("aria-label") || e.name, (e.closest("label") ?? e).getBoundingClientRect()]).filter(([, , b]) => b.width < 43.5 || b.height < 43.5)
        .map(([isKnown, name, b]) => ({ isKnown, name, size: `${Math.round(b.width)}x${Math.round(b.height)}` })), known);
      for (const { size } of small.filter(s => s.isKnown)) low.add(size.split("x")[1]);
      assert.deepEqual(small.filter(s => !s.isKnown).map(s => `${s.name} ${s.size}`), [], "44 px to touch");
    }
    assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id + ": " + v.nodes[0].target), []);
    assert.deepEqual(errors, []);
  }

  /** A new guest on this page, with what they see and press there. */
  async function visit(address, lang, width) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
    context.setDefaultTimeout(8000);
    const page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    const answer = await page.goto(origin + address, { waitUntil: "networkidle" });
    await settle(page);

    const say = (ar, en) => lang === "ar" ? ar : en, main = page.getByRole("main"), side = page.locator("#side-body");
    const filters = page.getByRole("button", { name: new RegExp("^" + say("الفلاتر", "Filters")) }), brandLabels = page.locator("label:has(input[name=brand])");
    const h = {
      main, side, filters,
      alert: main.getByRole("alert"),
      clear: page.getByRole("link", { name: say("مسح الفلاتر", "Clear filters") }),
      order: page.getByRole("combobox", { name: say("ترتيب حسب", "Sort by") }),
      pages: page.getByRole("navigation", { name: say("صفحات النتائج", "Result pages") }),
      param: name => new URL(page.url()).searchParams.get(name),
      slugs: () => page.getByTestId("product-card").locator("h3").evaluateAll(names => names.map(name => name.id.replace(/^product-/, ""))),
      // Arabic has words for one and two, so the start of the sentence is compared, not a number in it.
      total: (n, what) => until("total, " + what, async () => (await page.getByTestId("result-status").textContent()).replace(/\s+/g, " ").trim().slice(0, countProducts(n, lang).length), countProducts(n, lang)),
      // On a phone the filters are closed at first.
      async showFilters() {
        if (await filters.isVisible() && await filters.getAttribute("aria-expanded") === "false") await filters.click();
        await side.waitFor();
      },
      async brands() {
        await h.showFilters();
        return brandLabels.evaluateAll(labels => labels.map(label => {
          const number = [...label.querySelectorAll("span")].at(-1).textContent;
          return { name: label.textContent.slice(0, label.textContent.lastIndexOf(number)).trim(), count: Number(number.replace(/\D/g, "")) };
        }));
      },
      async pressBrand(name) {
        const at = (await h.brands()).findIndex(brand => brand.name === name);
        assert.ok(at >= 0, "still in the list of brands: " + name);
        await brandLabels.nth(at).click();
      },
      async typePrice(min, max) {
        await h.showFilters();
        await page.locator("input[name=min]").fill(min);
        await page.locator("input[name=max]").fill(max);
        await page.locator("input[name=max]").press("Enter");
      },
      /** Exactly these products: the total, and a first page with nothing else on it. */
      async shows(list, what) {
        await h.total(list.length, what);
        await until("cards, " + what, async () => {
          const cards = await h.slugs();
          return [cards.length, cards.filter(slug => !list.includes(product(slug)))];
        }, [Math.min(onPage, list.length), []]);
      },
    };
    return { context, page, errors, status: answer.status(), h };
  }

  await Promise.all(runs.map(([lang, width]) => step(`look ${lang} ${width}`, async () => {
    const { context, page, errors, status, h } = await visit("/search", lang, width), file = `W031-${lang}-${width}`;
    assert.equal(status, 200);
    await h.shows(all, "everything");
    assert.equal(await h.filters.isVisible(), width <= 1100, "a button for the filters on small screens only");
    await shot(page, file + "-all-built");
    await healthy(page, width, errors);
    const [brand] = await h.brands();
    await h.pressBrand(brand.name);
    await h.shows(all.filter(p => p.brand === brand.name), brand.name);
    await shot(page, file + "-built");
    await healthy(page, width, errors);
    await approved("W031", lang, width);
    await context.close();
  })));

  await Promise.all(["ar", "en"].map(lang => step(`filters open and close ${lang} 390`, async () => {
    const { context, page, errors, h } = await visit("/search", lang, 390), expanded = () => h.filters.getAttribute("aria-expanded");
    assert.equal(await expanded(), "false");
    assert.equal(await h.side.isVisible(), false);
    await h.filters.click();
    await until("open", expanded, "true");
    await h.side.waitFor();
    await shot(page, `W031-${lang}-390-filters-built`);
    await healthy(page, 390, errors);
    await h.filters.click();
    await until("closed", expanded, "false");
    await h.side.waitFor({ state: "hidden" });
    await h.shows(all, "opening the filters changes nothing");
    await context.close();
  })));

  await Promise.all(two.map(([lang, width]) => step(`brands and Back ${lang} ${width}`, async () => {
    const { context, page, errors, h } = await visit("/search", lang, width), brands = await h.brands(), [first, second] = brands;
    const of = (...names) => all.filter(p => names.includes(p.brand));
    const chosen = async () => { await h.showFilters(); return page.locator("input[name=brand]:checked").count(); };
    const sizes = Object.values(Object.groupBy(all.filter(p => p.brand), p => p.brand)).map(list => list.length).sort((a, b) => b - a);
    assert.deepEqual(brands.map(brand => brand.count), sizes.slice(0, 6), "the six brands with the most products");
    for (const { name, count } of brands) assert.equal(count, of(name).length, "the number beside " + name);
    await h.pressBrand(first.name);
    await h.shows(of(first.name), first.name);
    await h.pressBrand(second.name);
    await h.shows(of(first.name, second.name), "two brands add up");
    await until("two boxes", chosen, 2);
    await healthy(page, width, errors);
    await page.goBack();
    await h.shows(of(first.name), "Back once");
    await until("one box", chosen, 1);
    await page.goBack();
    await h.shows(all, "Back twice");
    await until("no box", chosen, 0);
    await context.close();
  })));

  await Promise.all(two.map(([lang, width]) => step(`the words stay when the filters go ${lang} ${width}`, async () => {
    const { context, page, errors, h } = await visit("/search?q=lounge", lang, width), found = (await h.slugs()).map(product);
    const address = () => ["q", "min", "max"].map(h.param);
    assert.ok(found.includes(product("chair")) && found.length < onPage, "lounge finds the chair and not everything: " + slugs(found));
    assert.ok(found.every(p => p.price > 200), "nothing here costs 1 to 2 riyals");
    await h.shows(found, "lounge");
    await h.typePrice("1", "2");
    await until("address with a price", address, ["lounge", "1", "2"]);
    await until("no cards", h.slugs, []);
    if (lang === "en") await h.main.getByRole("heading", { level: 2, name: "No products match these filters" }).waitFor();
    // One link in the filters and one beside the message: each language presses another one.
    await h.showFilters();
    await until("two links that clear", () => h.clear.count(), 2);
    await shot(page, `filters-leave-nothing-${lang}-${width}-built`);
    await healthy(page, width, errors);
    await h.clear.nth(lang === "ar" ? 0 : 1).click();
    await until("address without a price", address, ["lounge", null, null]);
    await h.shows(found, "lounge again");
    await context.close();
  })));

  await Promise.all(two.map(([lang, width]) => step(`price ${lang} ${width}`, async () => {
    const { context, page, errors, h } = await visit("/search", lang, width);
    // Both ends belong to the range: products of exactly 20 and 100 riyals are in it.
    const typed = all.filter(p => p.price >= 2000 && p.price <= 10000);
    assert.ok(typed.some(p => p.price === 2000) && typed.some(p => p.price === 10000) && typed.length < all.length, "prices at both ends are needed");
    await h.typePrice("20", "100");
    await h.shows(typed, "20 to 100");

    const choice = (hasText, hasNotText) => page.locator("label:has(input[name=price])").filter({ hasText, ...(hasNotText && { hasNotText }) });
    for (const [label, list, what] of [
      [choice(/\b500\b/, /2500/), all.filter(p => p.price < 50000), "under 500"],
      [choice(/\b500\b.*2500/), all.filter(p => p.price >= 50000 && p.price <= 250000), "500 to 2500"],
      [choice(/2500/, /\b500\b/), all.filter(p => p.price > 250000), "over 2500"],
    ]) {
      assert.ok(list.length, "a product is needed: " + what);
      await h.showFilters();
      await label.click();
      await h.shows(list, what);
      await until("chosen, " + what, () => label.locator("input").isChecked(), true);
    }

    // A price that cannot be used says so and hides nothing.
    await page.goto(origin + "/search", { waitUntil: "networkidle" });
    const said = [];
    for (const [min, max, english] of [["abc", "", "Write the price in digits, such as 500"], ["500", "100", "The minimum is above the maximum"]]) {
      await h.typePrice(min, max);
      await until("a message for " + [min, max], async () => {
        const words = (await h.alert.allInnerTexts()).join(" ").trim();
        if (!words || said.includes(words)) return false;
        return lang === "en" ? words.includes(english) : /[\u0600-\u06ff]/.test(words);
      }, true);
      said.push((await h.alert.allInnerTexts()).join(" ").trim());
      await h.shows(all, "a wrong price: " + [min, max]);
      await shot(page, `price-${min}-${lang}-${width}-built`);
      await healthy(page, width, errors);
    }
    await context.close();
  })));

  await Promise.all(two.map(([lang, width]) => step(`order ${lang} ${width}`, async () => {
    const { context, page, errors, h } = await visit("/search?page=2", lang, width);
    for (const [at, value, key, up] of [[1, "price-asc", "price", 1], [2, "price-desc", "price", -1], [3, "rating", "rating", -1]]) {
      await h.order.click();
      await page.getByRole("option").nth(at).click();
      await until("the order", () => page.getByTestId("sort").inputValue(), value);
      // Equal prices may stand in any order, so prices are compared and not products.
      await until(value, async () => (await h.slugs()).map(slug => product(slug)[key] ?? 0), all.map(p => p[key] ?? 0).sort((a, b) => up * (a - b)).slice(0, onPage));
      assert.equal(h.param("page"), null, "a new order begins on the first page");
    }
    await h.total(all.length, "an order hides nothing");
    await healthy(page, width, errors);
    await context.close();
  })));

  await Promise.all(two.map(([lang, width]) => step(`pages ${lang} ${width}`, async () => {
    const { context, page, errors, h } = await visit("/search", lang, width), first = await h.slugs();
    await h.pages.locator("a, button").filter({ hasText: /\b2\b/ }).first().click();
    await until("the address", () => h.param("page"), "2");
    await until("every product once", async () => [...first, ...await h.slugs()].sort(), slugs(all));
    const second = await h.slugs();
    await h.total(all.length, "page 2 counts everything");
    await healthy(page, width, errors);
    const [brand] = await h.brands();
    await h.pressBrand(brand.name);
    await h.shows(all.filter(p => p.brand === brand.name), "a brand from page 2");
    assert.equal(h.param("page"), null, "a filter begins on the first page");
    await page.goBack();
    await until("page 2 again", h.slugs, second);
    await page.goBack();
    await until("page 1 again", h.slugs, first);
    await context.close();
  })));

  await Promise.all(runs.map(([lang, width]) => step(`nothing found ${lang} ${width}`, async () => {
    const words = "<b>zzqq</b>", { context, page, errors, h } = await visit("/search?q=" + encodeURIComponent(words), lang, width);
    const title = (await h.main.getByRole("heading", { level: 1 }).innerText()).trim();
    assert.ok(title.includes(words), "the words as the person wrote them: " + title);
    if (lang === "en") assert.match(title, /^No results for/);
    assert.equal(await h.main.locator("b", { hasText: "zzqq" }).count(), 0, "words never become a tag");
    assert.deepEqual(await h.slugs(), []);
    assert.ok(await h.main.locator('a[href="/"]').first().isVisible(), "a way home");
    await shot(page, `W032-${lang}-${width}-built`);
    await healthy(page, width, errors);
    await approved("W032", lang, width);
    await h.main.locator('a[href="/search"]').first().click();
    await h.shows(all, "all products after nothing found");
    await context.close();
  })));

  // The page of a store (W034) waits for T3.7. Until then this address narrows the list.
  await step("the products of one store", async () => {
    const [own, ...others] = Object.values(Object.groupBy(all.filter(p => p.store), p => p.store)).sort((a, b) => a.length - b.length);
    assert.ok(others.length, "products of two stores are needed");
    const { context, h } = await visit("/search?store=" + encodeURIComponent(own[0].store), "en", 1440);
    await h.shows(own, own[0].store);
    await context.close();
  });

  // One after another from here on: these cases change what everybody sees.
  await step("a very long name", async () => {
    const [was] = await as(null, "SELECT name_ar, name_en FROM souqak.products WHERE slug = 'chair'");
    const rename = names => as(null, "UPDATE souqak.products SET name_ar = $1, name_en = $2 WHERE slug = 'chair'", [names.name_ar, names.name_en]);
    const long = { name_ar: "زززطويل " + "كرسيمكتبيمريح".repeat(8), name_en: "Zzlong " + "armchairwithalongname".repeat(5) };
    await rename(long);
    try {
      for (const [lang, width] of [["ar", 360], ["en", 360], ["ar", 1440], ["en", 1440]]) {
        const { context, page, errors, h } = await visit("/search?q=" + encodeURIComponent(long["name_" + lang].split(" ")[0]), lang, width);
        await h.shows([product("chair")], "found by its new name");
        assert.equal((await page.locator("#product-chair").innerText()).trim(), long["name_" + lang]);
        await shot(page, `long-name-${lang}-${width}-built`);
        await healthy(page, width, errors);
        await context.close();
      }
    } finally { await rename(was); }
  });

  // Alone and last: for a moment the products cannot be read.
  await step("a shop that cannot be read never says nothing found", async () => {
    const back = () => as(null, "ALTER VIEW souqak.public_catalog_away RENAME TO public_catalog");
    await as(null, "ALTER VIEW souqak.public_catalog RENAME TO public_catalog_away");
    let away = true;
    try {
      const open = [];
      for (const [lang, width, words] of [["ar", 390, "تعذّر تحميل المنتجات الآن."], ["en", 1440, "Products are temporarily unavailable."]]) {
        // A word that finds nothing: the page must not blame the word.
        const seen = await visit("/search?q=zzqq", lang, width);
        open.push(seen);
        assert.ok((await seen.h.alert.allInnerTexts()).join(" ").includes(words), words);
        assert.doesNotMatch(await seen.h.main.innerText(), /No results for/);
        assert.deepEqual(await seen.h.slugs(), []);
        await shot(seen.page, `unavailable-${lang}-${width}-built`);
      }
      await back();
      away = false;
      for (const { context, page, h } of open) {
        await page.goto(origin + "/search", { waitUntil: "networkidle" });
        await h.shows(all, "the shop is back");
        await context.close();
      }
    } finally { if (away) await back(); }
  });

  await browser.close();
  gallery.close();
  if (low.size) console.log(`note the name of a product in its card is ${[...low].join(", ")} px high on a phone, not 44: WISHES.md`);
  if (!ran) throw Error("No case has such a name: " + wanted);
  if (failures.length) throw Error(`${failures.length} failed: ${failures.join(", ")}`);
}
