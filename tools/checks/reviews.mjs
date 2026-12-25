// The reviews (W024) and the pictures (W027) on the page of a product, in a real browser. They need the product page of T2.1.
//   SOUQAK_PUBLIC_STORES=1 node tools/app-local.mjs 3150 tools/checks/reviews.mjs          (after a build)
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_STEPS=<pattern> runs only such cases.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, wanted = new RegExp(process.env.SOUQAK_STEPS ?? ""), slug = "watch";
const words = {
  tab: ["المراجعات", "Reviews"], all: ["جميع المراجعات", "All reviews"], rate: ["قيّم هذا المنتج", "Rate this product"], begin: ["كتابة مراجعة", "Write a review"], mine: ["مراجعتك", "Your review"],
  write: [/مراجعتك \(اختياري\)/, /Your review \(optional\)/], stars: ["4 من 5", "4 of 5"], enlarge: [/تكبير/, /Enlarge/], close: ["إغلاق", "Close"], signIn: [/تسجيل الدخول|سجّل الدخول/, /Sign in/],
};

export default async function check({ origin, as, people, addPerson }) {
  assert.equal(process.env.SOUQAK_PUBLIC_STORES, "1", "start with SOUQAK_PUBLIC_STORES=1: reviews are closed without it");
  if (out) mkdirSync(out, { recursive: true });
  const [product] = await as(null, "SELECT id, merchant_id AS store FROM souqak.products WHERE slug = $1 AND published", [slug]);
  assert.ok(product, "no test product " + slug);
  const buyer = people.shopper.accountId, order = "ord-261225-0000000a";
  // Two people have written, and a third has received the product and has not written yet.
  for (const [who, stars, text] of [[await addPerson("firstWriter"), 5, "ساعة ممتازة، وصلت في الموعد."], [await addPerson("secondWriter"), 2, "The strap is shorter than I expected."]])
    await as(null, "INSERT INTO souqak.reviews (product_id, merchant_id, person_id, order_id, stars, body) VALUES ($1,$2,$3,$4,$5,$6)", [product.id, product.store, who.accountId, "ord-" + stars, stars, text]);
  await as(null, `INSERT INTO souqak.shopper_orders (id, account_id, request_key, request_digest, basket_revision, status, held_until, delivery, ship_to, bill_to,
    items_minor, savings_minor, discount_minor, shipping_minor, tax_minor, total_minor, paid_at) VALUES ($1,$2,$3,'d',1,'paid',now(),'standard','{}','{}',100,0,0,0,0,100,now())`, [order, buyer, randomUUID()]);
  await as(null, `INSERT INTO souqak.shopper_order_stores (order_id, merchant_id, store_name_ar, store_name_en, status, items_minor, savings_minor, discount_minor, shipping_minor,
    tax_minor, total_minor, expected_on, received_at, placed_at) VALUES ($1,$2,'متجر','Shop','completed',100,0,0,0,0,100,'2026-12-30',now(),now())`, [order, product.store]);
  await as(null, `INSERT INTO souqak.shopper_order_lines (order_id, merchant_id, line, product_id, slug, name_ar, name_en, quantity, unit_price_minor, original_price_minor, discount_minor)
    VALUES ($1,$2,1,$3,$4,'ساعة','Watch',1,100,100,0)`, [order, product.store, product.id, slug]);

  const browser = await launch(), failures = [], cases = [];
  const signedIn = await (async () => {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + "/sign-in?next=%2Fbasket", { waitUntil: "networkidle" });
    await page.fill("#email", people.shopper.email);
    await page.fill("#password", people.shopper.password);
    await page.press("#password", "Enter");
    await page.waitForURL(origin + "/basket");
    const cookies = (await context.cookies()).filter(({ name }) => name !== "souqak-lang");
    await context.close();
    return cookies;
  })();
  async function open(lang, width, cookies = []) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...cookies, { name: "souqak-lang", value: lang, url: origin }]);
    const page = await context.newPage(), errors = [], n = lang === "ar" ? 0 : 1, main = page.locator("main");
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    await page.goto(`${origin}/product/${slug}`);
    await settle(page);
    return { context, page, errors, n, main };
  }
  async function healthy({ page, errors }, width, id, part = "main") {
    if (out) await page.screenshot({ path: `${out}/${id}.png`, fullPage: part === "main" });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    if (width < 500) assert.deepEqual(await page.locator(part).locator("a, button, select, input:not([type=radio])").evaluateAll(all => all.filter(e => e.checkVisibility() && !e.closest("label") && e.getBoundingClientRect().height < 43.5).map(e => e.outerHTML.slice(0, 120))), [], "44 px to touch");
    assert.deepEqual((await new AxeBuilder({ page }).include(part).analyze()).violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 140)), []);
    assert.deepEqual(errors, []);
  }
  /** The buyer has not written yet, whatever the case before did. A review has a history, which goes first. */
  async function forget() {
    await as(null, "DELETE FROM souqak.review_history WHERE review_id IN (SELECT id FROM souqak.reviews WHERE person_id = $1)", [buyer]);
    await as(null, "DELETE FROM souqak.reviews WHERE person_id = $1", [buyer]);
  }
  const add = (id, work) => wanted.test(id) && cases.push([id, work]);

  for (const lang of ["ar", "en"]) for (const width of [1440, 390]) {
    add(`reviews-${lang}-${width}`, async id => {
      const at = await open(lang, width), cards = at.main.getByTestId("review");
      await at.main.getByRole("tab", { name: words.tab[at.n], exact: true }).click();
      await at.main.getByRole("heading", { name: words.all[at.n], exact: true }).waitFor();
      await cards.nth(1).waitFor();
      await at.main.getByRole("tabpanel", { name: words.tab[at.n], exact: true }).getByText("3.5", { exact: true }).waitFor();
      assert.ok(await at.main.getByRole("link", { name: words.signIn[at.n] }).count(), "a guest is told to sign in");
      await healthy(at, width, id);
      await at.main.getByRole("combobox").first().selectOption("2");
      await at.main.getByText("The strap is shorter than I expected.").waitFor();
      assert.equal(await cards.count(), 1, "only reviews with 2 stars");
      await at.context.close();
    });
    add(`write-${lang}-${width}`, async id => {
      const at = await open(lang, width, signedIn), text = "تصل بسرعة " + id;
      await at.main.getByRole("tab", { name: words.tab[at.n], exact: true }).click();
      await at.main.getByRole("heading", { name: words.rate[at.n], exact: true }).waitFor();
      await at.main.getByRole("button", { name: words.begin[at.n], exact: true }).click();
      await at.main.getByRole("radio", { name: words.stars[at.n], exact: true }).check({ force: true });
      await at.main.getByRole("textbox", { name: words.write[at.n] }).fill(text);
      await healthy(at, width, id);
      await at.main.locator("form button[type=submit]").last().click();
      await at.main.getByRole("heading", { name: words.mine[at.n], exact: true }).waitFor();
      const saved = await as(null, "SELECT stars, body FROM souqak.reviews WHERE person_id = $1", [buyer]);
      assert.deepEqual(saved, [{ stars: 4, body: text }]);
      await healthy(at, width, id + "-after");
      await at.context.close();
    });
    add(`gallery-${lang}-${width}`, async id => {
      const at = await open(lang, width), large = at.main.getByRole("button", { name: words.enlarge[at.n] }), dialog = at.page.getByRole("dialog");
      await healthy(at, width, id);
      await large.click();
      await dialog.waitFor();
      await healthy(at, width, id + "-window", "dialog[open]");
      await dialog.getByRole("button", { name: words.close[at.n], exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
      assert.ok(await large.evaluate(e => e === document.activeElement), "the focus is back on the picture");
      await at.context.close();
    });
  }
  assert.ok(cases.length, "no case has such a name");
  try {
    for (const [id, work] of cases)
      try { await forget(); await work(id); console.log("ok   " + id); } catch (error) { failures.push(id); console.log("FAIL " + id + "\n     " + error.message.split("\n").slice(0, 9).join("\n     ")); }
  } finally { await browser.close(); }
  console.log(`${cases.length - failures.length} of ${cases.length} passed`);
  assert.deepEqual(failures, []);
}
