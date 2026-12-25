// The home page (W001) in a real browser, on the embedded database: nothing published, everything published, old links.
//   npm run build && node tools/app-local.mjs 3150 tools/checks/home.mjs
// With SOUQAK_SHOTS=<folder> it also keeps pictures there. Languages and widths run side by side: about a minute in all.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { launch, settle } from "../frames/gallery.mjs";

export const views = [["ar", 1440], ["en", 1440], ["ar", 390], ["en", 390]];
const out = process.env.SOUQAK_SHOTS;

/** Runs named cases, and opens pages that are checked for width, touch size, axe and errors. */
export async function checker(origin, file) {
  if (out) mkdirSync(out, { recursive: true });
  const browser = await launch(), failures = [];
  const step = async (name, work) => {
    try { await work(); console.log("ok   " + name); } catch (error) {
      failures.push(name);
      console.log(`FAIL ${name}\n     ${error.message.split("\n").slice(0, 8).join("\n     ")}\n     ${error.stack.match(new RegExp(file + "\\.mjs:\\d+", "g"))?.join(" ")}`);
    }
  };
  async function open(address, lang, width, status = 200) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
    context.setDefaultTimeout(8000);
    const page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && !(status === 404 && /404/.test(entry.text())) && errors.push(entry.text()));
    assert.equal((await page.goto(origin + address, { waitUntil: "networkidle" })).status(), status, address);
    await settle(page);
    return { page, errors, done: () => context.close() };
  }
  async function healthy({ page, errors }, width, name) {
    if (out) await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    if (width < 500) assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main button, main a[class], main summary, footer a")]
      .filter(e => e.checkVisibility()).map(e => [e.textContent.trim().slice(0, 30), e.getBoundingClientRect()])
      .filter(([, box]) => box.height < 43.5).map(([words, box]) => `${words} ${box.height}`)), [], "44px to touch");
    assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id + ": " + v.nodes[0].target), []);
    assert.deepEqual(errors, []);
  }
  async function end() {
    await browser.close();
    if (failures.length) throw Error(`${failures.length} failed: ${failures.join(", ")}`);
  }
  return { step, open, healthy, end };
}

export default async function check({ origin, as }) {
  const { step, open, healthy, end } = await checker(origin, "home");
  const products = (await as(null, `SELECT p.slug, p.category, p.name_en FROM souqak.products p JOIN souqak.open_shops o ON o.id=p.merchant_id
    WHERE p.published ORDER BY p.slug LIMIT 6`));
  assert.ok(products.length > 1, "the embedded database has public products");
  const add = (slot, more = {}) => {
    const row = { id: "check-" + slot + (more.position ?? 0), revision: 1, published: true, slot, title_ar: "عنوان " + slot, title_en: "Title " + slot, ...more };
    const names = Object.keys(row);
    return as(null, `INSERT INTO souqak.content_items (created_at,updated_at,${names}) VALUES (now(),now(),${names.map((_, i) => "$" + (i + 1))})`, Object.values(row));
  };
  const some = JSON.stringify(products.map(one => one.slug));
  await as(null, "DELETE FROM souqak.content_items WHERE id LIKE 'check-%'");

  await Promise.all(views.map(([lang, width]) => step(`nothing published, ${lang} ${width}`, async () => {
    const seen = await open("/", lang, width);
    assert.ok(await seen.page.getByTestId("product-card").count() > 0);
    assert.equal(await seen.page.getByRole("heading", { name: lang === "ar" ? "المنتجات" : "Products", exact: true }).count(), 1);
    await healthy(seen, width, `W001-none-${lang}-${width}`);
    await seen.done();
  })));

  await add("hero", { button_ar: "اكتشف", button_en: "See it", target_kind: "product", target_id: products[0].slug });
  await add("hero", { position: 1 });
  await add("categories", { target_kind: "category", target_id: products[0].category });
  await add("today", { products: some, ends_at: new Date(Date.now() + 3 * 86400e3).toISOString() });
  await add("feature", { text_ar: "نص", text_en: "Words", target_kind: "category", target_id: products[0].category });
  for (const position of [0, 1, 2, 3]) await add("tiles", { position, target_kind: "category", target_id: products[0].category });
  await add("month", { products: some });
  await add("exclusive", { eyebrow_ar: "جديد", eyebrow_en: "New", products: some });

  await Promise.all(views.map(([lang, width]) => step(`everything published, ${lang} ${width}`, async () => {
    const seen = await open("/", lang, width), title = name => seen.page.getByRole("heading", { name: (lang === "ar" ? "عنوان " : "Title ") + name });
    for (const [name, count] of [["hero", 2], ["today", 1], ["feature", 1], ["tiles", 4], ["month", 1], ["exclusive", 1]]) assert.equal(await title(name).count(), count, name);
    assert.equal(await seen.page.getByRole("heading", { name: lang === "ar" ? "المنتجات" : "Products", exact: true }).count(), 0);
    await healthy(seen, width, `W001-${lang}-${width}`);
    await seen.done();
  })));

  await Promise.all([
    step("arrows move the first row there and back", async () => {
      const { page, done } = await open("/", "ar", 1440);
      const next = page.getByRole("button", { name: /^التالي: أبرز/ }), back = page.getByRole("button", { name: /^السابق: أبرز/ });
      assert.equal(await back.getAttribute("aria-disabled"), "true");
      await next.click();
      await page.waitForFunction(button => button.getAttribute("aria-disabled") === "true", await next.elementHandle());
      await back.click();
      await page.waitForFunction(button => button.getAttribute("aria-disabled") === "true", await back.elementHandle());
      await done();
    }),
    step("a product goes into the basket from the home page", async () => {
      const { page, done } = await open("/", "en", 1440);
      await page.getByRole("button", { name: /^Add to basket:/ }).first().click();
      await page.getByText("Added to the basket").waitFor();
      await page.getByRole("link", { name: "Cart, 1" }).waitFor();
      await done();
    }),
    step("old links lead to the list, and the page keeps other words", async () => {
      const { page, done } = await open("/?q=cup&utm_source=mail", "en", 1440);
      assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, "/search?q=cup&utm_source=mail");
      await page.goto(origin + "/?utm_source=mail");
      assert.equal(new URL(page.url()).pathname, "/");
      await done();
    }),
  ]);
  await as(null, "DELETE FROM souqak.content_items WHERE id LIKE 'check-%'");
  await end();
}
