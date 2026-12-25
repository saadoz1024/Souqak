// The reviews (W024) and the pictures (W027) on the page of a product, in a real browser. They need the product page of T2.1.
//   SOUQAK_PUBLIC_STORES=1 node tools/app-local.mjs 3150 tools/checks/reviews.mjs          (after a build)
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_STEPS=<pattern> runs only such cases.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import AxeBuilder from "@axe-core/playwright";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, wanted = new RegExp(process.env.SOUQAK_STEPS ?? ""), slug = "watch";
const words = {
  tab: ["المراجعات", "Reviews"], all: ["جميع المراجعات", "All reviews"], rate: ["قيّم هذا المنتج", "Rate this product"], begin: ["كتابة مراجعة", "Write a review"], mine: ["مراجعتك", "Your review"],
  write: [/مراجعتك \(اختياري\)/, /Your review \(optional\)/], enlarge: [/تكبير/, /Enlarge/], close: ["إغلاق", "Close"], pictures: ["صور المنتج", "Product pictures"], next: ["الصورة التالية", "Next picture"], back: ["الصورة السابقة", "Previous picture"], signIn: [/تسجيل الدخول|سجّل الدخول/, /Sign in/],
  sort: ["ترتيب حسب", "Sort by"], helpful: [/^مفيد/, /^Helpful/], notHelpful: [/^غير مفيد/, /^Not helpful/], edit: ["تعديل المراجعة", "Edit the review"], cancel: ["إلغاء", "Cancel"], edited: [/، معدّلة$/, /, edited$/],
};
const scoreWords = (stars, n) => stars + [" من 5", " of 5"][n];
// Newest, highest, lowest and most helpful give four different orders.
const written = [
  { name: "firstWriter", stars: 5, days: 3, helped: ["thirdWriter"], text: "ساعة ممتازة، وصلت في الموعد." },
  { name: "secondWriter", stars: 2, days: 2, helped: [], text: "The strap is shorter than I expected." },
  { name: "thirdWriter", stars: 4, days: 1, helped: ["firstWriter", "secondWriter"], text: "جيدة، لكن العلبة كبيرة." },
];
const orders = { highest: [5, 4, 2], lowest: [2, 4, 5], helpful: [4, 5, 2], newest: [4, 2, 5] };

/** The height of a window for each width that is checked. */
export const heights = { 1440: 1024, 1366: 768, 390: 844 };

/** What is under 44 px high to touch. It measures the area that takes the press: a field inside a label counts with its label,
 * such as each of the five stars. The width is not measured. */
export const tooSmall = all => all.filter(e => e.checkVisibility() && (e.closest("label") ?? e).getBoundingClientRect().height < 43.5).map(e => e.outerHTML.slice(0, 120));

/** The cookies of a test person who has just signed in. */
export async function signIn(browser, origin, { email, password }) {
  const context = await browser.newContext(), page = await context.newPage();
  await page.goto(origin + "/sign-in?next=%2Fbasket", { waitUntil: "networkidle" });
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.press("#password", "Enter");
  await page.waitForURL(origin + "/basket");
  const cookies = (await context.cookies()).filter(({ name }) => name !== "souqak-lang");
  await context.close();
  return cookies;
}

/** The page changes after the server has answered: what is expected has five seconds to come. */
async function soon(read, expected, why) {
  for (const until = Date.now() + 5000; Date.now() < until && !isDeepStrictEqual(await read(), expected);) await new Promise(done => setTimeout(done, 50));
  assert.deepEqual(await read(), expected, why);
}

export default async function check({ origin, as, people, addPerson }) {
  assert.equal(process.env.SOUQAK_PUBLIC_STORES, "1", "start with SOUQAK_PUBLIC_STORES=1: reviews are closed without it");
  if (out) mkdirSync(out, { recursive: true });
  const [product] = await as(null, "SELECT id, merchant_id AS store FROM souqak.products WHERE slug = $1 AND published", [slug]);
  assert.ok(product, "no test product " + slug);
  // Three pictures of the product, past the virus scan. Their files are plain colours, drawn by `open`.
  const shots = ["#b45309", "#0f766e", "#4338ca"].map(colour => ({ colour, id: "f-" + randomUUID() }));
  for (const [n, { id }] of shots.entries()) await as(null, `INSERT INTO souqak.files (id, merchant_id, purpose, parent_id, position, name, media_type, bytes, width, height, sha256, storage_key, uploaded_by, upload_key, scan)
    VALUES ($1,$2,'product-picture',$3,$4,'test.png','image/png',68,600,600,$5,$6,$7,$8,'clean')`, [id, product.store, product.id, n + 1, "0".repeat(64), randomUUID(), people.vendor.accountId, randomUUID()]);
  const buyer = people.shopper.accountId, order = "ord-261225-0000000a";
  const write = async (person, stars, text, days = 0) => (await as(null, `INSERT INTO souqak.reviews (product_id, merchant_id, person_id, order_id, stars, body, written_at)
    VALUES ($1,$2,$3,$4,$5,$6,now() - make_interval(days => $7)) RETURNING id`, [product.id, product.store, person, "ord-" + stars, stars, text, days]))[0].id;
  // Three people have written and voted, and the buyer has received the product and has not written yet.
  for (const { name } of written) await addPerson(name);
  for (const { name, stars, text, days, helped } of written) {
    const review = await write(people[name].accountId, stars, text, days);
    for (const reader of helped) await as(null, "INSERT INTO souqak.review_votes (review_id, person_id, helpful) VALUES ($1,$2,true)", [review, people[reader].accountId]);
  }
  await as(null, `INSERT INTO souqak.shopper_orders (id, account_id, request_key, request_digest, basket_revision, status, held_until, delivery, ship_to, bill_to,
    items_minor, savings_minor, discount_minor, shipping_minor, tax_minor, total_minor, paid_at) VALUES ($1,$2,$3,'d',1,'paid',now(),'standard','{}','{}',100,0,0,0,0,100,now())`, [order, buyer, randomUUID()]);
  await as(null, `INSERT INTO souqak.shopper_order_stores (order_id, merchant_id, store_name_ar, store_name_en, status, items_minor, savings_minor, discount_minor, shipping_minor,
    tax_minor, total_minor, expected_on, received_at, placed_at) VALUES ($1,$2,'متجر','Shop','completed',100,0,0,0,0,100,'2026-12-30',now(),now())`, [order, product.store]);
  await as(null, `INSERT INTO souqak.shopper_order_lines (order_id, merchant_id, line, product_id, slug, name_ar, name_en, quantity, unit_price_minor, original_price_minor, discount_minor)
    VALUES ($1,$2,1,$3,$4,'ساعة','Watch',1,100,100,0)`, [order, product.store, product.id, slug]);

  const browser = await launch(), failures = [], cases = [];
  const signedIn = await signIn(browser, origin, people.shopper);
  async function open(lang, width, cookies = []) {
    const context = await browser.newContext({ viewport: { width, height: heights[width] }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...cookies, { name: "souqak-lang", value: lang, url: origin }]);
    const page = await context.newPage(), errors = [], n = lang === "ar" ? 0 : 1, main = page.locator("main");
    await page.route("**/api/files/*", route => route.fulfill({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="${shots.find(({ id }) => route.request().url().includes(id))?.colour ?? "red"}"/></svg>` }));
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    await page.goto(`${origin}/product/${slug}`);
    await settle(page);
    return { context, page, errors, n, main };
  }
  async function healthy({ page, errors }, width, id, part = "main") {
    if (out) await page.screenshot({ path: `${out}/${id}.png`, fullPage: part === "main" });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    if (width < 500) assert.deepEqual(await page.locator(part).locator("a, button, select, input").evaluateAll(tooSmall), [], "44 px to touch");
    assert.deepEqual((await new AxeBuilder({ page }).include(part).analyze()).violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 140)), []);
    assert.deepEqual(errors, []);
  }
  /** The buyer has neither written nor voted, whatever the case before did. A review has a history, which goes first. */
  async function forget() {
    await as(null, "DELETE FROM souqak.review_votes WHERE person_id = $1", [buyer]);
    await as(null, "DELETE FROM souqak.review_history WHERE review_id IN (SELECT id FROM souqak.reviews WHERE person_id = $1)", [buyer]);
    await as(null, "DELETE FROM souqak.reviews WHERE person_id = $1", [buyer]);
  }
  const add = (id, work) => wanted.test(id) && cases.push([id, work]);

  for (const lang of ["ar", "en"]) for (const width of [1440, 1366, 390]) {
    add(`reviews-${lang}-${width}`, async id => {
      const at = await open(lang, width), cards = at.main.getByTestId("review");
      await at.main.getByRole("tab", { name: words.tab[at.n], exact: true }).click();
      await at.main.getByRole("heading", { name: words.all[at.n], exact: true }).waitFor();
      await cards.nth(2).waitFor();
      await at.main.getByRole("tabpanel", { name: words.tab[at.n], exact: true }).getByText("3.7", { exact: true }).waitFor();
      assert.ok(await at.main.getByRole("link", { name: words.signIn[at.n] }).count(), "a guest is told to sign in");
      await healthy(at, width, id);
      await at.main.getByRole("combobox").first().selectOption("2");
      await soon(() => cards.count(), 1, "only reviews with 2 stars");
      await at.main.getByText(written[1].text).waitFor();
      await at.context.close();
    });
    add(`write-${lang}-${width}`, async id => {
      const at = await open(lang, width, signedIn), text = "تصل بسرعة " + id;
      await at.main.getByRole("tab", { name: words.tab[at.n], exact: true }).click();
      await at.main.getByRole("heading", { name: words.rate[at.n], exact: true }).waitFor();
      await at.main.getByRole("button", { name: words.begin[at.n], exact: true }).click();
      await at.main.getByRole("radio", { name: scoreWords(4, at.n), exact: true }).check({ force: true });
      await at.main.getByRole("textbox", { name: words.write[at.n] }).fill(text);
      await healthy(at, width, id);
      await at.main.locator("form button[type=submit]").last().click();
      await at.main.getByRole("heading", { name: words.mine[at.n], exact: true }).waitFor();
      const saved = await as(null, "SELECT stars, body FROM souqak.reviews WHERE person_id = $1", [buyer]);
      assert.deepEqual(saved, [{ stars: 4, body: text }]);
      await healthy(at, width, id + "-after");
      await at.context.close();
    });
    add(`sort-${lang}-${width}`, async id => {
      const at = await open(lang, width), shown = () => at.main.getByTestId("review").evaluateAll(all => all.map(e => Number(e.querySelector("p bdi").textContent)));
      await at.main.getByRole("tab", { name: words.tab[at.n], exact: true }).click();
      await soon(shown, orders.newest, "the newest first, before anybody chooses");
      for (const [sort, order] of Object.entries(orders)) {
        await at.main.getByLabel(words.sort[at.n]).selectOption(sort);
        await soon(shown, order, sort);
        if (sort === "helpful") await healthy(at, width, id);
      }
      await at.context.close();
    });
    add(`vote-${lang}-${width}`, async id => {
      const at = await open(lang, width, signedIn), card = at.main.getByTestId("review").filter({ hasText: written[1].text });
      const press = key => card.getByRole("button", { name: words[key][at.n] }).click();
      // "Not helpful" comes first: how many said it, and whether the reader did.
      const shown = () => card.getByRole("group").getByRole("button").evaluateAll(all => all.map(e => [Number(e.textContent.replace(/\D/g, "")), e.getAttribute("aria-pressed")]));
      const kept = () => as(null, "SELECT helpful FROM souqak.review_votes WHERE person_id = $1", [buyer]), none = [[0, "false"], [0, "false"]];
      await at.main.getByRole("tab", { name: words.tab[at.n], exact: true }).click();
      await soon(shown, none);
      await press("helpful");
      await soon(shown, [[0, "false"], [1, "true"]], "one more person was helped");
      assert.deepEqual(await kept(), [{ helpful: true }]);
      await press("notHelpful");
      await soon(shown, [[1, "true"], [0, "false"]], "the other choice takes the place of the first");
      assert.deepEqual(await kept(), [{ helpful: false }]);
      await healthy(at, width, id);
      await at.page.reload();
      await settle(at.page);
      await at.main.getByRole("tab", { name: words.tab[at.n], exact: true }).click();
      await soon(shown, [[1, "true"], [0, "false"]], "the vote is still there");
      await press("notHelpful");
      await soon(shown, none, "the same choice again takes it back");
      assert.deepEqual(await kept(), []);
      await at.context.close();
    });
    add(`edit-${lang}-${width}`, async id => {
      const before = "كانت جيدة.", after = "بعد أسبوع " + id;
      await write(buyer, 3, before);
      const at = await open(lang, width, signedIn), own = at.main.getByRole("region", { name: words.mine[at.n], exact: true });
      const text = own.getByRole("textbox", { name: words.write[at.n] }), edit = own.getByRole("button", { name: words.edit[at.n], exact: true });
      const score = stars => own.getByRole("radio", { name: scoreWords(stars, at.n), exact: true });
      await at.main.getByRole("tab", { name: words.tab[at.n], exact: true }).click();
      await edit.click();
      assert.deepEqual([await text.inputValue(), await score(3).isChecked()], [before, true], "the form holds what was written");
      await text.fill("لا");
      await own.getByRole("button", { name: words.cancel[at.n], exact: true }).click();
      await own.getByText(before, { exact: true }).waitFor();
      await edit.click();
      assert.equal(await text.inputValue(), before, "cancelled words are gone");
      await score(1).check({ force: true });
      await text.fill(after);
      await healthy(at, width, id);
      await own.locator("button[type=submit]").click();
      await own.getByText(after, { exact: true }).waitFor();
      await own.getByText(words.edited[at.n]).waitFor();
      assert.deepEqual(await as(null, "SELECT stars, body, revision::int, edited_at IS NOT NULL AS edited FROM souqak.reviews WHERE person_id = $1", [buyer]), [{ stars: 1, body: after, revision: 2, edited: true }]);
      await at.main.getByRole("tabpanel", { name: words.tab[at.n], exact: true }).getByText("3.0", { exact: true }).waitFor();
      await healthy(at, width, id + "-after");
      await as(null, "UPDATE souqak.reviews SET written_at = now() - interval '31 days' WHERE person_id = $1", [buyer]);
      await at.page.reload();
      await settle(at.page);
      await at.main.getByRole("tab", { name: words.tab[at.n], exact: true }).click();
      await own.getByText(after, { exact: true }).waitFor();
      assert.equal(await edit.count(), 0, "after 30 days a review stays as it is");
      await at.context.close();
    });
    add(`gallery-${lang}-${width}`, async id => {
      const at = await open(lang, width), large = at.main.getByRole("button", { name: words.enlarge[at.n] }), dialog = at.page.getByRole("dialog");
      /** Which picture is the large one, and which small one is marked. */
      const shown = async part => [await part.locator("img[alt]:not([alt=''])").first().getAttribute("src"), await part.getByRole("listitem").locator("[aria-current=true] img").getAttribute("src")]
        .map(src => shots.findIndex(({ id }) => src.includes(id)));
      const row = at.main.getByRole("list", { name: words.pictures[at.n], exact: true }), press = name => dialog.getByRole("button", { name: name[at.n], exact: true }).click();
      const pictures = large.locator("xpath=ancestor::*[.//ul][1]");
      assert.deepEqual(await row.locator("img").evaluateAll(all => all.map(e => e.getAttribute("src"))), shots.map(({ id }) => "/api/files/" + id), "every picture of the product, the main one first");
      assert.deepEqual(await shown(pictures), [0, 0]);
      await healthy(at, width, id);
      await row.getByRole("button").nth(2).click();
      assert.deepEqual(await shown(pictures), [2, 2], "a small picture becomes the large one");
      await large.click();
      await dialog.waitFor();
      assert.deepEqual(await shown(dialog), [2, 2], "the window opens on the same picture");
      await press(words.next);
      assert.deepEqual(await shown(dialog), [0, 0], "after the last one comes the first");
      await healthy(at, width, id + "-window", "dialog[open]");
      await press(words.back);
      assert.deepEqual(await shown(dialog), [2, 2]);
      await at.page.keyboard.press(lang === "ar" ? "ArrowRight" : "ArrowLeft");
      assert.deepEqual(await shown(dialog), [1, 1], "the arrow key against the reading direction goes back");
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
