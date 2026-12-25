// The vendor's product list (V056) in a real browser: the uploaded picture, a name in one language, and the ways into the form.
//   npm run build && SOUQAK_TEST_UPLOADS=1 node tools/app-local.mjs 3150 tools/checks/vendor-products-list.mjs
// The picture needs T2.8's `pictureId` in the list, and "(one language)" T2.8's rule for names. Before them these cases fail, and rightly so.
// With SOUQAK_SHOTS=<folder> it also keeps pictures there. SOUQAK_STEPS=<pattern> runs only the cases with such a name.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { calm } from "./quick-presses.mjs";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, store = "test-one", uploads = process.env.SOUQAK_TEST_UPLOADS === "1";
const list = (of = store, more = "") => `/vendor/products?store=${of}${more}`;
const words = { ar: { add: "إضافة منتج", edit: "تعديل: " }, en: { add: "Add product", edit: "Edit: " } };

export default async function check({ origin, people, as }) {
  if (out) mkdirSync(out, { recursive: true });
  const browser = await launch(), failures = [], cookies = new Map(), wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
  async function step(name, work) {
    if (!wanted.test(name)) return;
    try { await work(); console.log("ok  ", name); } catch (error) { failures.push(name); console.error("FAIL", name, "\n", error); }
  }
  async function open(who, to, { lang = "en", width = 1440 } = {}) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...cookies.get(who), { name: "souqak-lang", value: lang, url: origin }]);
    context.setDefaultTimeout(8000);
    const page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    await page.goto(origin + to, { waitUntil: "networkidle" });
    await settle(page);
    return { context, page, errors };
  }
  /** The row of one product, found by the way into its form. */
  const rowOf = (page, id) => page.locator("tbody tr").filter({ has: page.locator(`a[href="/vendor/products/${id}?store=${store}"]`) });
  const shown = async () => (await as(null, "SELECT id, name_ar, name_en FROM souqak.products WHERE merchant_id = $1 AND archived_at IS NULL ORDER BY number DESC LIMIT 3", [store]));

  for (const who of ["vendor", "twoStores", "closedStore"]) {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + "/sign-in?next=%2Fbasket", { waitUntil: "networkidle" });
    await page.fill("#email", people[who].email);
    await page.fill("#password", people[who].password);
    await page.press("#password", "Enter");
    await page.waitForURL(origin + "/basket");
    cookies.set(who, (await context.cookies()).filter(({ name }) => name !== "souqak-lang"));
    await context.close();
  }

  for (const [lang, width] of [["ar", 1440], ["en", 1440], ["ar", 390], ["en", 390]]) await step(`every row and the head lead to the form, ${lang} ${width}`, async () => {
    const { context, page, errors } = await open("vendor", list(), { lang, width }), { add, edit } = words[lang];
    assert.equal(await page.getByRole("link", { name: add, exact: true }).getAttribute("href"), "/vendor/products/new?store=" + store);
    const rows = await page.locator("tbody tr").count(), ways = page.locator("tbody").getByRole("link", { name: edit });
    assert.ok(rows > 0 && await ways.count() === rows, "one way in each row");
    assert.equal(new Set(await ways.evaluateAll(all => all.map(one => one.getAttribute("href")))).size, rows, "each to its own product");
    // The link looks like the buttons beside it, and is as easy to touch.
    const sizes = await page.locator("tbody tr").first().evaluate(row => { const way = row.querySelector('a[href*="/vendor/products/"]'); return [way, way.nextElementSibling].map(one => { const { width, height } = one.getBoundingClientRect(); return [width, height]; }); });
    assert.deepEqual(sizes[0], sizes[1]);
    if (width < 500) assert.ok(sizes[0][0] >= 43.5 && sizes[0][1] >= 43.5, "44 pixels to touch");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(one => one.id + ": " + one.nodes[0].target), []);
    assert.deepEqual(errors, []);
    if (out) await page.screenshot({ path: `${out}/vendor-products-list-${lang}-${width}.png`, fullPage: true });
    await context.close();
  });

  await step("a row opens the stored product, and Back comes to the same list", async () => {
    const [, second] = await shown(), from = list(store, "&size=20"), { context, page } = await open("vendor", from);
    const way = rowOf(page, second.id).getByRole("link", { name: words.en.edit });
    await calm(way);
    await way.click();
    await page.locator("#name").waitFor();
    assert.equal(await page.inputValue("#name"), second.name_en || second.name_ar, "the form has this product");
    await page.goBack({ waitUntil: "networkidle" });
    assert.equal(page.url(), origin + from);
    await rowOf(page, second.id).waitFor();
    await context.close();
  });

  await step("a picture uploaded in the form stands in the list", async () => {
    assert.ok(uploads, "uploads are closed: start the app with SOUQAK_TEST_UPLOADS=1");
    const [{ id }] = await shown(), { context, page } = await open("vendor", `/vendor/products/${id}?store=${store}`);
    const red = await page.evaluate(() => { const canvas = Object.assign(document.createElement("canvas"), { width: 600, height: 600 }), draw = canvas.getContext("2d"); draw.fillStyle = "#c00"; draw.fillRect(0, 0, 600, 600); return canvas.toDataURL("image/png").split(",")[1]; });
    await page.setInputFiles('input[type="file"]', { name: "made-up.png", mimeType: "image/png", buffer: Buffer.from(red, "base64") });
    await page.getByRole("button", { name: /^Remove image 1/, includeHidden: true }).waitFor({ state: "attached" });
    const save = page.getByRole("button", { name: "Save changes", exact: true });
    await calm(save);
    await save.click();
    await page.getByText("The changes are saved").waitFor();
    const [{ picture }] = await as(null, "SELECT id AS picture FROM souqak.files WHERE purpose = 'product-picture' AND parent_id = $1 ORDER BY position, id LIMIT 1", [id]);
    const image = rowOf(page, id).locator("img");
    // The virus scan may need a moment.
    for (let n = 0; n < 20; n++) { await page.goto(origin + list(), { waitUntil: "networkidle" }); if (await image.count()) break; await page.waitForTimeout(500); }
    assert.equal(await image.getAttribute("src"), `/api/files/${picture}?as=${store}`);
    await image.scrollIntoViewIfNeeded();
    await image.evaluate(one => one.decode());
    assert.equal(await image.evaluate(one => one.naturalWidth), 600, "the picture itself, not a broken one");
    await context.close();
  });

  await step("a name in one language stands on both pages (one language)", async () => {
    const [, , { id }] = await shown(), name = "كوب مختلق للفحص";
    await as(null, "UPDATE souqak.products SET name_ar = $2, name_en = '' WHERE id = $1", [id, name]);
    for (const lang of ["ar", "en"]) {
      const { context, page } = await open("vendor", list(), { lang });
      await rowOf(page, id).getByText(name, { exact: true }).waitFor();
      assert.equal(await page.getByRole("link", { name: words[lang].edit + name, exact: true }).count(), 1);
      await context.close();
    }
  });

  await step("who may only read sees no way in, and a closed store shows a grey one with its reason", async () => {
    const reader = await open("twoStores", list("test-three"));
    assert.equal(await reader.page.getByText("Add product").count(), 0);
    await reader.context.close();
    const { context, page } = await open("closedStore", list("test-closed")), add = page.getByRole("button", { name: "Add product", exact: true });
    assert.ok(await add.isDisabled());
    assert.match(await page.locator("#" + await add.getAttribute("aria-describedby")).textContent(), /not add, change, publish or delete/);
    assert.equal(await page.locator('main a[href*="/vendor/products/new"]').count(), 0);
    await context.close();
  });

  await browser.close();
  if (failures.length) throw Error(`${failures.length} failed: ${failures.join("; ")}`);
}
