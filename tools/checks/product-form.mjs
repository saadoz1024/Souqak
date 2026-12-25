// The vendor's product form (V057 to V062) in a real browser, on the embedded database.
//   npm run build && SOUQAK_TEST_UPLOADS=1 node tools/app-local.mjs 3150 tools/checks/product-form.mjs
// Without SOUQAK_TEST_UPLOADS uploads are closed: the picture case checks the words for that, and two more picture cases are left out.
// Cases with "(one language)" need the server that takes a name in one language (T2.8). Before it they fail, and rightly so.
// With SOUQAK_SHOTS=<folder> it also keeps pictures there. SOUQAK_STEPS=<pattern> runs only the cases with such a name.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { calm } from "./quick-presses.mjs";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, store = "test-one", uploads = process.env.SOUQAK_TEST_UPLOADS === "1";
const address = (id, of = store) => `/vendor/products/${id}?store=${of}`;
/** Independent cases that run side by side. More would only slow each other down. */
const atOnce = 3;

export default async function check({ origin, people, as, addPerson }) {
  if (out) mkdirSync(out, { recursive: true });
  const browser = await launch(), failures = [], cookies = new Map(), wanted = new RegExp(process.env.SOUQAK_STEPS ?? ""), cases = [];
  const step = (name, work) => { if (wanted.test(name)) cases.push({ name, work }); };
  async function until(what, read, wanted) {
    let last;
    for (let n = 0; n < 60; n++) {
      last = await read();
      try { assert.deepEqual(last, wanted); return; } catch { await new Promise(done => setTimeout(done, 100)); }
    }
    assert.deepEqual(last, wanted, what);
  }
  /** A page of its own for one person. `before` can put something between the page and the server. */
  async function open(who, to, { lang = "en", width = 1440, before } = {}) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...cookies.get(who), { name: "souqak-lang", value: lang, url: origin }]);
    context.setDefaultTimeout(8000);
    const page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    // Until its scan is done, a picture answers 409, and the browser writes that into the console. Every other line counts.
    const waits = entry => /\b409\b/.test(entry.text()) && /\/api\/files\/f-[0-9a-f-]+\?as=/.test(entry.location().url);
    page.on("console", entry => entry.type() === "error" && !waits(entry) && errors.push(entry.text()));
    await before?.(page);
    await page.goto(origin + to, { waitUntil: "networkidle" });
    await settle(page);
    return { context, page, errors };
  }
  async function healthy(page, width, errors) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    if (width < 500) assert.deepEqual(await page.evaluate(() => [...(document.querySelector("dialog[open]") ?? document.querySelector("main")).querySelectorAll("button, a, select, label:has(input), input, textarea")]
      .filter(one => one.checkVisibility() && !one.disabled).map(one => (one.matches("input") && one.closest("label")) || one).map(one => [one.textContent.trim().slice(0, 24) || one.getAttribute("aria-label") || one.id, one.getBoundingClientRect()])
      .filter(([, { width, height }]) => width < 43.5 || height < 43.5).map(([name, { width, height }]) => `${name} ${Math.round(width)}x${Math.round(height)}`)), [], "everything to press is 44 pixels");
    assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(one => one.id + ": " + one.nodes[0].target), []);
    assert.deepEqual(errors, []);
  }
  const press = async (page, name) => { const button = page.getByRole("button", { name, exact: true }); await calm(button); await button.click(); };
  const ask = (page, who, path, body) => page.evaluate(async ([path, account, body]) => {
    const answer = await fetch(path, { headers: { "X-Souqak-Account": account, "Content-Type": "application/json" }, ...(body && { method: "POST", body: JSON.stringify(body) }) });
    if (!answer.ok) throw Error(`${path}: ${answer.status} ${await answer.text()}`);
    return (await answer.json()).result;
  }, [path, people[who].accountId, body]);
  const product = async (page, id) => (await ask(page, "vendor", `/api/vendor/products/${store}/${id}`)).product;
  const details = async (page, id) => (await ask(page, "vendor", `/api/vendor/product-options/${store}/${id}`)).product;
  /** The form of a stored product, at one of its steps. */
  async function at(page, n) {
    const button = page.locator("main ol button").filter({ has: page.locator("b", { hasText: String(n) }) });
    await calm(button);
    await button.click();
    await page.locator(`[data-step="${n}"]:not([hidden])`).waitFor();
  }
  const idOf = page => new URL(page.url()).pathname.split("/").at(-1);
  const count = async () => Number((await as(null, "SELECT count(*) AS all FROM souqak.products WHERE merchant_id = $1 AND name_ar LIKE 'فحص%'", [store]))[0].all);

  /** Sets the combinations of a product, as a colleague would. Each one: its value, its price and its price before the discount, in riyals. */
  const combine = async (page, id, option, lines) => ask(page, "vendor", `/api/vendor/product-options/${store}/${id}`, { action: "options", revision: (await details(page, id)).revision,
    fields: { options: [option], combinations: lines.map(([value, price, original = price]) => ({ valueIds: [value], sku: null, priceMinor: price * 100, originalPriceMinor: original * 100, currency: "SAR", pictureId: null })) } });
  /** A product with an option of its own, and a combination at each of these prices. The form is open at step 3. */
  async function priced(id, ...prices) {
    const opened = await open("vendor", address(id)), { page } = opened, both = name => ({ nameAr: "فحص " + name, nameEn: name }), names = prices.map((_, n) => `Value ${id.split("-").at(-1)}-${n + 1}`);
    const made = await ask(page, "vendor", "/api/vendor/taxonomy/" + store, { key: crypto.randomUUID(), term: { kind: "attribute", forOptions: true, ...both("Option of " + id), values: names.map(both) } });
    const values = names.map(name => made.values.find(one => one.nameEn === name).id), box = (label, n) => page.getByLabel(label + names[n]);
    await combine(page, id, made.id, values.map((value, n) => [value, prices[n]]));
    await page.reload({ waitUntil: "networkidle" });
    await at(page, 3);
    return { ...opened, option: made.id, values, price: n => box("Price in riyals: ", n), before: n => box("Price before discount in riyals: ", n), shown: () => Promise.all(names.map((_, n) => box("Price in riyals: ", n).inputValue())),
      stored: async () => { const { combinations } = await details(page, id); return values.map(value => combinations.find(one => one.valueIds[0] === value)).map(one => [one.priceMinor, one.originalPriceMinor]); } };
  }
  const image = async (page, name, side, colour) => ({ name, mimeType: "image/png", buffer: Buffer.from(await page.evaluate(async ([side, colour]) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: side, height: side }), draw = canvas.getContext("2d");
    draw.fillStyle = colour; draw.fillRect(0, 0, side, side);
    return canvas.toDataURL("image/png").split(",")[1];
  }, [side, colour]), "base64") });
  const filesOf = async (page, who, id) => (await ask(page, who, `/api/files/of/${store}/product-picture${id ? "/" + id : ""}`)).files;

  // People of their own: one may not publish, and pictures that wait for a product belong to one person. One after the other, because of the codes.
  const own = ["mayNotPublish", ...(uploads ? ["earlyPicture", "refusedPicture"] : [])];
  for (const name of own) await addPerson(name, { [store]: "all" });
  await as(null, "UPDATE souqak.memberships SET permissions = array_remove(permissions, 'vendor.catalog.publish') WHERE user_id = $1", [people.mayNotPublish.accountId]);
  await Promise.all(["vendor", "twoStores", "shopper", ...own].map(async who => {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + "/sign-in?next=%2Fbasket", { waitUntil: "networkidle" });
    await page.fill("#email", people[who].email);
    await page.fill("#password", people[who].password);
    await page.press("#password", "Enter");
    await page.waitForURL(origin + "/basket");
    cookies.set(who, (await context.cookies()).filter(({ name }) => name !== "souqak-lang"));
    await context.close();
  }));

  for (const [lang, width] of [["ar", 1440], ["en", 1440], ["ar", 390], ["en", 390]]) step(`every step is clean, ${lang} ${width}`, async () => {
    const { context, page, errors } = await open("vendor", address("new"), { lang, width }), next = lang === "ar" ? "التالي" : "Next";
    const look = async n => { await healthy(page, width, errors); if (out) await page.screenshot({ path: `${out}/product-form-${n}-${lang}-${width}.png`, fullPage: true }); };
    await page.fill("#name", lang === "ar" ? "فحص كوب" : "Check cup");
    await page.fill("#description", lang === "ar" ? "كوب من الخزف" : "A cup of clay");
    await look(1);
    await press(page, next);
    await page.locator('[data-step="2"]:not([hidden])').waitFor();
    await look(2);
    await press(page, next);
    await page.fill("#price", "120");
    await page.fill("#count", "25");
    await look(3);
    assert.equal(await page.locator("#minimum").count(), 0, "a vendor has no minimum order");
    await press(page, next);
    await page.fill("#weight", "0.25");
    await look(4);
    assert.deepEqual(await page.evaluate(() => { const shown = document.activeElement; return shown.closest("[data-step]")?.dataset.step ?? shown.id; }), "4", "the keyboard is in the step");
    await context.close();
  });

  step("a wrong box is named, and gets the keyboard", async () => {
    const { context, page } = await open("vendor", address("new"));
    await press(page, "Next");
    await page.getByText("Write the name of the product.").waitFor();
    await until("the first wrong box", () => page.evaluate(() => document.activeElement.id), "name");
    await page.fill("#name", "Check");
    await page.fill("#description", "Words");
    await press(page, "Save as draft");
    // The price is on another step: the form goes there.
    await page.getByText("Write the price.").waitFor();
    await until("the wrong box of the other step", () => page.evaluate(() => document.activeElement.id), "price");
    assert.equal(idOf(page), "new", "nothing was saved");
    await context.close();
  });

  step("a stored product is changed, and only what was changed is sent", async () => {
    const id = store + "-product-1", sent = [];
    const { context, page } = await open("vendor", address(id), { before: page => page.on("request", one => one.method() !== "GET" && one.url().includes("/api/vendor/") && sent.push(one.postDataJSON().action)) });
    const before = await product(page, id);
    await at(page, 3);
    await page.fill("#price", "77.50");
    await press(page, "Save changes");
    await page.getByText("The changes are saved").waitFor();
    const after = await product(page, id);
    assert.deepEqual([after.priceMinor, after.nameAr, after.nameEn], [7750, before.nameAr, before.nameEn]);
    assert.deepEqual(sent, ["edit"]);
    await page.reload({ waitUntil: "networkidle" });
    await at(page, 3);
    assert.equal(await page.inputValue("#price"), "77.50");
    await context.close();
  });

  // The box is a supplier's, see supplier-products.mjs.
  step("a vendor sees no minimum order, and no save asks for one", async () => {
    const id = store + "-product-4", asked = [], { context, page } = await open("vendor", address(id), { before: page => page.on("request", one => one.url().includes("/minimums/") && asked.push(one.url())) });
    await at(page, 3);
    await page.locator("#sku").waitFor();
    assert.equal(await page.locator("#minimum").or(page.getByText("Minimum order")).count(), 0);
    await page.fill("#price", "41");
    await press(page, "Save changes");
    await page.getByText("The changes are saved, and customers see them now.").waitFor();
    assert.equal((await product(page, id)).priceMinor, 4100);
    assert.deepEqual(asked, []);
    await context.close();
  });

  step("options: made in the window, priced, counted and one taken out (one language)", async () => {
    const id = store + "-product-2", { context, page, errors } = await open("vendor", address(id));
    await at(page, 3);
    await page.getByRole("switch").click();
    await press(page, "Create a new option");
    await page.getByRole("dialog").waitFor();
    await page.fill("#option-name", "Check fabric");
    for (const value of ["Linen", "Silk", "Wool"]) { await page.fill("#option-value", value); await page.press("#option-value", "Enter"); }
    await healthy(page, 1440, errors);
    if (out) await page.screenshot({ path: `${out}/product-form-option-en-1440.png` });
    await press(page, "Create the options");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await until("a line for each value", () => page.locator("tbody tr").count(), 3);
    for (const [n, name] of ["Linen", "Silk", "Wool"].entries()) await page.getByLabel("Quantity: " + name).fill(String(n + 1));
    await page.getByLabel("Price in riyals: Silk").fill("250");
    await press(page, "Remove the combination: Wool");
    await healthy(page, 1440, errors);
    await press(page, "Save changes");
    await page.getByText("The changes are saved").waitFor();
    const { combinations } = await details(page, id);
    assert.deepEqual(combinations.map(one => one.onHand).sort(), [1, 2]);
    assert.ok(combinations.some(one => one.priceMinor === 25000));
    await context.close();
  });

  step("a double click publishes one product, and the window says so (one language)", async () => {
    const made = [], had = await count(), { context, page, errors } = await open("vendor", address("new"), { lang: "ar", before: page => page.on("request", one => one.method() === "POST" && one.url().endsWith("/api/vendor/products/" + store) && made.push(one.url())) });
    await page.fill("#name", "فحص النشر");
    await page.fill("#description", "كوب من الخزف");
    await press(page, "التالي");
    await press(page, "التالي");
    await page.fill("#price", "45");
    await press(page, "التالي");
    const button = page.getByRole("button", { name: "نشر المنتج", exact: true });
    await calm(button);
    await button.dblclick();
    await page.getByRole("dialog").waitFor();
    await healthy(page, 1440, errors);
    if (out) await page.screenshot({ path: `${out}/product-form-done-ar-1440.png` });
    assert.equal(made.length, 1);
    assert.equal(await count(), had + 1);
    assert.notEqual(idOf(page), "new", "loading the page again goes on with this product");
    await context.close();
  });

  step("a lost answer locks the form, and the same request goes out again", async () => {
    const id = store + "-product-3";
    let lost = false;
    const { context, page } = await open("vendor", address(id), { before: page => page.route(`**/api/vendor/products/${store}/${id}`, async route => {
      if (route.request().method() === "GET" || lost) return route.continue();
      // The server saves it, and the answer never comes.
      lost = true;
      await route.fetch();
      await route.abort();
    }) });
    await at(page, 3);
    await page.fill("#price", "33");
    await press(page, "Save changes");
    await page.getByText("The connection broke").waitFor();
    assert.equal(await page.locator("#price").isDisabled(), true);
    assert.equal(await page.locator("main").getByRole("button", { name: "Save changes" }).count(), 0);
    const { revision } = await product(page, id);
    await press(page, "Check and go on");
    await page.getByText("The changes are saved").waitFor();
    const after = await product(page, id);
    assert.deepEqual([after.priceMinor, after.revision], [3300, revision], "it was saved once");
    await context.close();
  });

  step("two people at the same time: both changes stay", async () => {
    const id = store + "-product-5", { context, page } = await open("vendor", address(id));
    const { revision, nameAr, descriptionAr, descriptionEn, priceMinor, originalPriceMinor } = await product(page, id);
    await at(page, 4);
    await page.fill("#weight", "2");
    await ask(page, "vendor", `/api/vendor/products/${store}/${id}`, { action: "edit", revision, product: { nameAr, nameEn: "Renamed by a colleague", descriptionAr, descriptionEn, priceMinor, originalPriceMinor, currency: "SAR" } });
    await press(page, "Save changes");
    await page.getByText("Somebody else changed this product").waitFor();
    await press(page, "Save changes");
    await page.getByText("The changes are saved").waitFor();
    assert.deepEqual([(await product(page, id)).nameEn, (await details(page, id)).weightGrams], ["Renamed by a colleague", 2000]);
    await context.close();
  });

  step("a price typed key by key passes a combination with its own, and its price before the discount has a box", async () => {
    const id = store + "-product-8", { context, page, errors, option, values, price, before, shown, stored } = await priced(id, 20, 25);
    assert.equal(await before(0).count(), 0, "no combination has its own price before the discount");
    await page.fill("#price", "");
    // On the way to 250 the box says 25, and that is the price of the other combination.
    await page.locator("#price").pressSequentially("250");
    assert.deepEqual(await shown(), ["250", "25"]);
    await press(page, "Save changes");
    await page.getByText("The changes are saved").waitFor();
    assert.deepEqual([await page.inputValue("#price"), await shown(), await stored()], ["250", ["250", "25"], [[25000, 25000], [2500, 2500]]]);
    await combine(page, id, option, [[values[0], 250, 300], [values[1], 25]]);
    await page.reload({ waitUntil: "networkidle" });
    await at(page, 3);
    assert.equal(await before(0).inputValue(), "300");
    await before(0).fill("100");
    await press(page, "Save changes");
    await page.getByText("This price is lower than the selling price.").waitFor();
    await healthy(page, 1440, errors);
    await before(0).fill("320");
    await press(page, "Save changes");
    await page.getByText("The changes are saved").waitFor();
    assert.deepEqual([await price(0).inputValue(), await stored()], ["250", [[25000, 32000], [2500, 2500]]]);
    const phone = await open("vendor", address(id), { lang: "ar", width: 390 });
    await at(phone.page, 3);
    await phone.page.getByLabel(/^السعر قبل الخصم بالريال: /).first().waitFor();
    await healthy(phone.page, 390, phone.errors);
    if (out) await phone.page.screenshot({ path: `${out}/product-form-before-discount-ar-390.png`, fullPage: true });
    await Promise.all([context.close(), phone.context.close()]);
  });

  step("a colleague's price of one combination is shown, and mine of the other one stays", async () => {
    const id = store + "-product-10", { context, page, option, values, price, shown, stored } = await priced(id, 20, 25);
    await price(1).fill("40");
    await combine(page, id, option, [[values[0], 30], [values[1], 25]]);
    await press(page, "Save changes");
    await page.getByText("Somebody else changed this product").waitFor();
    assert.deepEqual(await shown(), ["30", "40"]);
    await press(page, "Save changes");
    await page.getByText("The changes are saved").waitFor();
    assert.deepEqual((await stored()).map(([now]) => now), [3000, 4000]);
    await context.close();
  });

  step("without the right to publish a published product can only be counted", async () => {
    const who = "mayNotPublish", id = store + "-product-9", sent = [];
    const { context, page, errors } = await open(who, address(id), { before: page => page.on("request", one => one.method() !== "GET" && one.url().includes("/api/vendor/") && sent.push(one.postDataJSON().action)) });
    await page.getByText("This product is published. You do not have the right to publish, so you cannot change it.").waitFor();
    assert.equal(await page.locator("#name").isDisabled(), true);
    await healthy(page, 1440, errors);
    if (out) await page.screenshot({ path: `${out}/product-form-closed-en-1440.png`, fullPage: true });
    await at(page, 3);
    assert.deepEqual(await Promise.all(["#price", "#original", "#sku", "#count"].map(box => page.locator(box).isDisabled())), [true, true, true, false]);
    await page.fill("#count", "7");
    await press(page, "Save changes");
    await page.getByText("The changes are saved").waitFor();
    assert.deepEqual([sent, (await ask(page, who, `/api/vendor/product-options/${store}/${id}`)).product.stock.onHand], [["stock"], 7]);
    await context.close();
  });

  step("a published product is taken out of the shop, and put back", async () => {
    const id = store + "-product-6", { context, page } = await open("vendor", address(id));
    await at(page, 4);
    await page.getByRole("radio", { name: /Draft/ }).check();
    await press(page, "Save changes");
    await page.getByText("customers no longer see it").waitFor();
    assert.equal((await product(page, id)).status, "draft");
    await page.getByRole("radio", { name: /Published/ }).check();
    await press(page, "Publish product");
    await page.getByRole("dialog").getByRole("link", { name: "View product" }).waitFor();
    assert.equal((await product(page, id)).status, "published");
    await context.close();
  });

  step("pictures", async () => {
    const id = store + "-product-7", { context, page, errors } = await open("vendor", address(id));
    await at(page, 2);
    if (!uploads) {
      await page.getByText("Images cannot be uploaded yet").waitFor();
      assert.equal(await page.locator('input[type="file"]').count(), 0);
      return context.close();
    }
    await page.setInputFiles('input[type="file"]', [await image(page, "one.png", 600, "#c00"), await image(page, "two.png", 600, "#00c"), await image(page, "small.png", 100, "#0c0")]);
    await page.getByText("Each side needs at least 600 pixels").waitFor();
    await until("two pictures arrived", () => page.getByRole("button", { name: /^Remove image \d/ }).count(), 2);
    await healthy(page, 1440, errors);
    await press(page, "Make main: image 2");
    await press(page, "Remove small.png");
    await press(page, "Save changes");
    await page.getByText("The changes are saved").waitFor();
    const files = async () => (await filesOf(page, "vendor", id)).map(({ name }) => name);
    assert.deepEqual(await files(), ["two.png", "one.png"]);
    await press(page, "Remove image 1: two.png");
    assert.deepEqual(await files(), ["two.png", "one.png"], "it stays until the product is saved");
    await press(page, "Save changes");
    await page.getByText("The changes are saved").waitFor();
    assert.deepEqual(await files(), ["one.png"]);
    await context.close();
  });

  if (!uploads) console.log("left out: a picture from an earlier form, a refused picture (SOUQAK_TEST_UPLOADS is not 1)");
  else step("a picture from an earlier form waits until step 2 shows it, and is never saved unseen (one language)", async () => {
    const who = "earlyPicture", begin = async () => { const opened = await open(who, address("new")); await opened.page.fill("#name", "Early"); await opened.page.fill("#description", "Words"); return opened; };
    const first = await begin(), mine = page => page.getByRole("button", { name: "Remove image 1: early.png" });
    await press(first.page, "Next");
    await first.page.setInputFiles('input[type="file"]', [await image(first.page, "early.png", 600, "#c00")]);
    await mine(first.page).waitFor();
    await first.context.close();
    const { context, page, errors } = await begin(), line = page.getByText("uploaded earlier and never saved with a product");
    await press(page, "Save as draft");
    // The price is missing, so the form jumps past the pictures.
    await page.getByText("Write the price.").waitFor();
    await page.fill("#price", "20");
    await press(page, "Save as draft");
    await page.getByText("The draft is saved").waitFor();
    assert.deepEqual(await filesOf(page, who, idOf(page)), []);
    await at(page, 2);
    await line.waitFor();
    await mine(page).waitFor();
    await healthy(page, 1440, errors);
    await press(page, "Save as draft");
    await page.getByText("The draft is saved").waitFor();
    assert.deepEqual([(await filesOf(page, who, idOf(page))).map(({ name }) => name), await line.count()], [["early.png"], 0]);
    await context.close();
  });

  if (uploads) step("a picture that failed the scan is named after the save, and one that is gone leaves the form", async () => {
    const who = "refusedPicture", id = store + "-product-12", { context, page } = await open(who, address(id)), mine = name => page.getByRole("button", { name: "Remove image 1: " + name });
    const add = async name => { await page.setInputFiles('input[type="file"]', [await image(page, name, 600, "#c00")]); await mine(name).waitFor(); };
    await at(page, 2);
    await add("bad.png");
    // The scan ends while the form still says that the picture is being checked.
    await as(null, "UPDATE souqak.files SET scan = 'refused' WHERE name = 'bad.png' AND uploaded_by = $1", [people[who].accountId]);
    await press(page, "Save as draft");
    await page.getByText("One of the images did not pass the check. Remove it, then try again.").waitFor();
    await page.getByText("Did not pass the check. Remove it.", { exact: true }).waitFor();
    assert.deepEqual(await filesOf(page, who, id), []);
    await press(page, "Remove image 1: bad.png");
    await mine("bad.png").waitFor({ state: "detached" });
    await add("gone.png");
    const [gone] = await filesOf(page, who);
    assert.equal(await page.evaluate(async ([path, account]) => (await fetch(path, { method: "DELETE", headers: { "X-Souqak-Account": account } })).ok, [`/api/files/${gone.id}?revision=${gone.revision}&as=${store}`, people[who].accountId]), true);
    await press(page, "Save as draft");
    await page.getByText("The images could not be saved just now.").waitFor();
    assert.equal(await mine("gone.png").count(), 0);
    await press(page, "Save as draft");
    await page.getByText("The draft is saved").waitFor();
    await context.close();
  });

  step("leaving with changes asks first", async () => {
    const { context, page } = await open("vendor", address("new")), asked = [];
    page.on("dialog", dialog => { asked.push(dialog.type()); void dialog.accept(); });
    await page.fill("#name", "Not saved");
    await Promise.all([page.waitForEvent("close"), page.close({ runBeforeUnload: true })]);
    assert.deepEqual(asked, ["beforeunload"]);
    await context.close();
  });

  for (const [name, who, to, words] of [["may only look", "twoStores", address("new", "test-three"), "You do not have the right to do this."], ["no store", "shopper", address("new"), "You do not have the right to see this store's products."],
    ["another store's", "vendor", address("new", "test-two"), "You do not have the right to see this store's products."], ["gone", "vendor", address("nothing-here"), "This product no longer exists."],
    ["archived", "vendor", address(store + "-product-11"), "This product is archived, so it cannot be changed."]]) step("closed door: " + name, async () => {
    const { context, page, errors } = await open(who, to);
    await page.getByText(words).waitFor();
    assert.equal(await page.locator("#name").count(), 0);
    await healthy(page, 1440, errors);
    await context.close();
  });

  step("another account in the same browser ends the form", async () => {
    const { context, page } = await open("vendor", address(store + "-product-9"));
    await at(page, 3);
    await page.fill("#price", "12");
    await context.addCookies(cookies.get("shopper"));
    await press(page, "Save changes");
    await page.getByText("Another account is signed in").waitFor();
    assert.equal(await page.locator("#price").count(), 0);
    await context.close();
  });

  const queue = [...cases];
  await Promise.all(Array.from({ length: atOnce }, async () => {
    for (let one; one = queue.shift();) try { await one.work(); console.log("ok   " + one.name); } catch (error) {
      failures.push(one.name);
      console.log(`FAIL ${one.name}\n     ${error.message.split("\n").slice(0, 8).join("\n     ")}\n     ${error.stack.match(/product-form\.mjs:\d+/g)?.join(" ")}`);
    }
  }));
  await browser.close();
  if (!cases.length) throw Error("No case has such a name: " + wanted);
  if (failures.length) throw Error(`${failures.length} failed: ${failures.join(", ")}`);
}
