// The product page (W022) with its tabs (W023, W025, W026), windows (W028, W030) and message (W029) in a real browser, on the embedded database.
//   npm run build && node tools/app-local.mjs 3150 tools/checks/product-page.mjs
// With SOUQAK_SHOTS=<folder> it also keeps pictures there, beside the approved pages.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { form, value } from "../../tests/fixtures/product-options.mjs";
import { launch, openFrame, serve, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, basketApi = "/api/shopper/basket", heartApi = "/api/account/saved";
const runs = [["shopper", "ar", 1440], ["vendor", "en", 1440], ["twoStores", "ar", 390], ["closedStore", "en", 390]];
const sar = n => n.toLocaleString("en-US", { minimumFractionDigits: 2 }) + " SAR";

export default async function check({ origin, people, as, database }) {
  if (out) mkdirSync(out, { recursive: true });
  const [gallery, browser] = [await serve(), await launch()], failures = [], cookies = new Map(), phones = new Map();
  // SOUQAK_STEPS=<pattern> runs only the cases with such a name.
  const wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
  let ran = 0;
  async function step(name, work) {
    if (!wanted.test(name)) return;
    ran++;
    try { await work(); console.log("ok   " + name); } catch (error) {
      failures.push(name);
      console.log(`FAIL ${name}\n     ${error.message.split("\n").slice(0, 8).join("\n     ")}\n     ${error.stack.match(/product-page\.mjs:\d+/g)?.join(" ")}`);
    }
  }
  async function until(what, read, wanted) {
    let last;
    for (let n = 0; n < 60; n++) {
      last = await read();
      try { assert.deepEqual(last, wanted); return; } catch { await new Promise(done => setTimeout(done, 100)); }
    }
    assert.deepEqual(last, wanted, what);
  }
  async function device(who, lang = "en", width = 1440) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...(who ? cookies.get(who) : []), { name: "souqak-lang", value: lang, url: origin }]);
    context.setDefaultTimeout(8000);
    return context;
  }
  async function open(context, address) {
    const page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    const answer = await page.goto(origin + address, { waitUntil: "networkidle" });
    await settle(page);
    return { page, errors, status: answer.status() };
  }
  const shot = (page, name, fullPage = true) => out && page.screenshot({ path: `${out}/${name}.png`, fullPage });
  async function healthy(page, width, errors = []) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    assert.deepEqual(await page.evaluate(() => [...document.images].filter(i => i.complete && !i.naturalWidth).map(i => i.src)), [], "no broken picture");
    if (width < 500) assert.deepEqual(await page.evaluate(() => [...(document.querySelector("dialog[open]") ?? document.querySelector("main")).querySelectorAll("button,label:has(input),a,select,summary,input:not(.spoken)")].filter(e => e.checkVisibility())
      .map(e => [e.textContent.trim().slice(0, 20) || e.getAttribute("aria-label") || e.name, (e.closest("label") ?? e).getBoundingClientRect()]).filter(([, b]) => b.width < 43.5 || b.height < 43.5).map(([n, b]) => `${n} ${Math.round(b.width)}x${Math.round(b.height)}`)), [], "44 px to touch");
    assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id + ": " + v.nodes[0].target), []);
    assert.deepEqual(errors, []);
  }

  // The sample products belong to the store of twoStores. Nobody has entered their stock, options or texts yet.
  const seller = { personId: people.twoStores.accountId, businessId: "test-two" };
  async function sell(call, values) {
    const { rows: [{ answer }] } = await database.query(seller, `SELECT souqak.${call} AS answer`, values);
    assert.equal(answer.outcome, "ok", `${call} ${JSON.stringify(answer)}`);
    return answer;
  }
  const attribute = async (name, values, more) => (await sell("change_term($1,$2::bigint,$3,$4::jsonb)", ["t-" + randomUUID(), null, "create", JSON.stringify(form("attribute", name, { values, ...more }))])).term;
  const combine = async (slug, options, combinations) => (await sell("save_product_options($1,$2::bigint,$3::jsonb)", [slug, "0", JSON.stringify({ options, combinations })])).product;
  const describe = (slug, revision, fields) => sell("save_product_details($1,$2::bigint,$3::jsonb)", [slug, revision, JSON.stringify(fields)]);
  const sold = (valueIds, priceMinor, onHand, more) => ({ valueIds, sku: null, priceMinor, originalPriceMinor: priceMinor, pictureId: null, onHand, ...more });
  const said = (labelAr, labelEn, textAr, textEn, more) => ({ groupAr: null, groupEn: null, labelAr, labelEn, textAr, textEn, ...more });
  const publish = (slug, published) => as(null, "UPDATE souqak.products SET published = $2 WHERE slug = $1", [slug, published]);

  const colour = await attribute(["اللون", "Colour"], [value("أزرق", "Blue", { colour: "#2a4d9b" }), value("أحمر", "Red", { colour: "#b3261e" }), value("رمادي", "Grey", { colour: "#8a8f98" })], { display: "swatches" });
  const size = await attribute(["المقاس", "Size"], [value("صغير", "Small"), value("وسط", "Medium")]);
  const longName = ["اسم خيار طويل جدًا حتى يظهر كيف يلتف داخل الصندوق الضيق على الهاتف", "A very long name of an option that shows how it wraps in a narrow box on a phone"];
  const long = await attribute(longName, [value(longName[0], longName[1]), value("قصير", "Short")]);
  const [blue, red, grey] = colour.values.map(v => v.id), [small, medium] = size.values.map(v => v.id);
  // Blue in small, red in medium. Blue in medium and grey are sold out.
  const { combinations } = await combine("sweater", [colour.id, size.id],
    [sold([blue, medium], 9000, 0), sold([blue, small], 10000, 5, { originalPriceMinor: 12500 }), sold([red, medium], 15000, 5), sold([grey, small], 9000, 0)]);
  const redMedium = combinations.find(({ valueIds }) => valueIds.join() === [red, medium].join()).id;
  await combine("hoodie", [size.id], [sold([small], 12900, 0), sold([medium], 12900, 0)]);
  await combine("watch", [long.id], long.values.map(({ id }, n) => sold([id], 149900 + n * 1000, 5)));
  const height = (ar, en) => said("الارتفاع", "Height", ar, en, { groupAr: "الأبعاد", groupEn: "Dimensions" });
  const folds = { groupAr: "الأبعاد", groupEn: "Dimensions", labelAr: "يُطوى", labelEn: "Folds", yes: false };
  const warning = (ar, en) => ({ titleAr: ar, titleEn: en, textAr: "اقرأ هذا أولًا:\n- أبعده عن النار\n- أبعده عن الأطفال", textEn: "Read this first:\n- Keep it away from fire\n- Keep it away from children" });
  const warnings = [warning("السلامة", "Safety"), warning("العناية", "Care"), warning("التخزين", "Storage")];
  await describe("sweater", "1", { specifications: [height("70 سم", "70 cm"), folds, said("الخامة", "Material", "قطن", "Cotton")], warnings });
  await describe("chair", "0", { specifications: [height("90 سم", "90 cm"), folds, said("الخامة", "Material", "بلوط", "Oak")], warnings });
  await describe("vacuum", "0", { specifications: [height("10 سم", "10 cm"), said("اللون", "Colour", "أبيض", "White")] });
  await describe("dove", "0", { warnings: [] });
  const wide = "كلمة_طويلة_بلا_فراغ_".repeat(4), wideEn = "OneLongWordWithoutAnySpace".repeat(3);
  await as(null, "UPDATE souqak.products SET name_ar = $1, name_en = $2, description_ar = $3, description_en = $4 WHERE slug = 'watch'",
    ["ساعة ذكية باسم طويل جدًا " + wide, "A smart watch with a very long name " + wideEn, wide + "\n- " + wide, wideEn + "\n- " + wideEn]);
  // Everything but the perfume lies in the store. A product with options counts its own.
  await as(null, `INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision)
    SELECT id, merchant_id, CASE id WHEN 'perfume' THEN 0 ELSE 50 END, 1 FROM souqak.products WHERE merchant_id = 'test-two' AND id <> ALL($1) ON CONFLICT DO NOTHING`, [["sweater", "hoodie", "watch"]]);

  // Each person's own second device.
  await Promise.all(runs.map(async ([who]) => {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + "/sign-in?next=%2Fbasket", { waitUntil: "networkidle" });
    await signIn(page, who);
    await page.waitForURL(origin + "/basket");
    cookies.set(who, (await context.cookies()).filter(({ name }) => name !== "souqak-lang"));
    phones.set(who, page);
  }));
  async function signIn(page, who) {
    await page.fill("#email", people[who].email);
    await page.fill("#password", people[who].password);
    await page.press("#password", "Enter");
  }
  const ask = (who, path, body) => phones.get(who).evaluate(async ([path, account, body]) => {
    const answer = await fetch(path, { headers: { "X-Souqak-Account": account, "Content-Type": "application/json" }, ...(body && { method: "POST", body: JSON.stringify(body) }) });
    if (!answer.ok) throw Error(`${path}: ${answer.status} ${await answer.text()}`);
    return (await answer.json()).result;
  }, [path, people[who].accountId, body]);
  const change = async (who, wish) => ask(who, basketApi, { revision: (await ask(who, basketApi)).revision, change: wish });
  const put = (who, slug, quantity, optionId) => change(who, { type: "quantity", slug, quantity, ...(optionId && { optionId }) });
  /** What the server keeps: ["sweater", "v-…", 2] for each line, and the saved products. */
  const lines = async who => (await ask(who, basketApi)).items.filter(({ quantity }) => quantity !== null).map(({ slug, optionId, quantity }) => [slug, optionId ?? null, quantity]).sort();
  const hearts = async who => [...new Set((await ask(who, basketApi)).items.filter(({ saved }) => saved).map(({ slug }) => slug))].sort();
  async function clean(who) {
    for (const slug of await hearts(who)) await ask(who, heartApi, { slug, saved: false });
    await change(who, { type: "clear" });
  }

  /** What the page of one language offers. */
  function hands(page, lang) {
    const w = (ar, en) => lang === "ar" ? ar : en, main = page.locator("main"), box = page.getByRole("dialog");
    const button = (ar, en, inside = main) => inside.getByRole("button", { name: w(ar, en), exact: true });
    const choice = (ar, en) => main.locator("fieldset label").filter({ has: page.getByText(w(ar, en), { exact: true }) });
    return {
      w, main, box, button, choice,
      add: button("أضف إلى السلة", "Add to basket"), buy: button("اشترِ الآن", "Buy now"),
      heart: button("أضف إلى المفضلة", "Add to favourites"), share: button("مشاركة المنتج", "Share this product"),
      more: button("زيادة الكمية", "Increase quantity"), less: button("إنقاص الكمية", "Decrease quantity"), amount: main.locator("output"),
      signIn: main.getByRole("link", { name: w("تسجيل الدخول", "Sign in"), exact: true }),
      price: async () => (await main.locator("h1 + p strong").innerText()).trim(),
      before: () => main.locator("h1 + p s bdi").allInnerTexts(),
      chosen: () => main.locator("fieldset label").filter({ has: page.locator("input:checked") }).locator("span:not([aria-hidden])").allInnerTexts(),
      has: async words => (await main.innerText()).includes(words),
      alert: async () => (await main.getByRole("alert").allInnerTexts()).join(" ").trim(),
      tab: (ar, en) => page.getByRole("tab", { name: w(ar, en), exact: true }),
      view: page.locator('[role="tabpanel"]:not([hidden])'),
      count: () => page.locator('header a[href="/basket"] .badge').allInnerTexts(),
    };
  }
  const focused = page => page.evaluate(() => (document.activeElement.getAttribute("aria-label") ?? document.activeElement.textContent).trim());
  /** Adds and closes the window. */
  async function add(h) {
    await h.add.click();
    await h.box.waitFor();
    // The window takes no press in its first moment.
    await h.box.page().waitForTimeout(1000);
    await h.button("تابع التسوق", "Continue shopping", h.box).click();
    await h.box.waitFor({ state: "hidden" });
  }

  await Promise.all(runs.map(([who, lang, width]) => step(`look ${lang} ${width}`, async () => {
    const file = `${lang}-${width}`;
    await clean(who);
    const context = await device(who, lang, width), { page, errors, status } = await open(context, "/product/sweater"), h = hands(page, lang);
    assert.equal(status, 200);
    assert.ok((await page.title()).includes(await h.main.locator("h1").innerText()), "the title names the product");
    await shot(page, `W022-${file}-built`);
    await healthy(page, width, errors);
    for (const [frame, ar, en, words] of [["W023", "المواصفات", "Specifications", ["70 سم", "70 cm"]], ["W025", "تحذيرات", "Warnings", ["أبعده عن النار", "Keep it away from fire"]]]) {
      await h.tab(ar, en).click();
      await until("the tab is open", async () => (await h.view.innerText()).includes(h.w(...words)), true);
      await shot(page, `${frame}-${file}-built`);
      await healthy(page, width, errors);
    }
    assert.equal(await h.view.locator("details[open]").count(), 2, "the first two warnings are open");
    await h.share.click();
    await h.box.waitFor();
    await settle(page);
    await shot(page, `W030-${file}-built`, false);
    await healthy(page, width, errors);
    await page.keyboard.press("Escape");
    await h.box.waitFor({ state: "hidden" });
    await page.waitForTimeout(1000);
    await h.heart.click();
    await h.main.getByText(h.w("أضيف إلى المفضلة", "Added to favourites")).waitFor();
    await shot(page, `W029-${file}-built`, false);
    await healthy(page, width, errors);
    await page.waitForTimeout(1000);
    await h.add.click();
    await h.box.waitFor();
    await settle(page);
    await shot(page, `W028-${file}-built`, false);
    await healthy(page, width, errors);
    if (out) for (const frame of ["W022", "W023", "W025", "W026", "W028", "W029", "W030"]) {
      const { page: approved } = await openFrame(browser, gallery.origin, frame, lang, width);
      await approved.screenshot({ path: `${out}/${frame}-${file}-approved.png`, fullPage: !["W028", "W029", "W030"].includes(frame) });
      await approved.close();
    }
    await context.close();
  })));

  await Promise.all(runs.slice(1, 3).map(([who, lang, width]) => step(`choose ${lang} ${width}`, async () => {
    await clean(who);
    const context = await device(who, lang, width), { page, errors } = await open(context, "/product/sweater"), h = hands(page, lang);
    // It opens with something that can be bought.
    assert.deepEqual(await h.chosen(), [h.w("أزرق", "Blue"), h.w("صغير", "Small")]);
    assert.deepEqual([await h.price(), await h.before()], [sar(100), [sar(125)]]);
    assert.ok(await h.has(h.w("خصم 20%", "20% off")));
    for (const words of [["رمادي", "Grey"], ["وسط", "Medium"]]) {
      assert.equal(await h.choice(...words).locator("input").isDisabled(), true, words[1]);
      assert.ok((await h.choice(...words).innerText()).includes(h.w("نفد", "Sold out")), words[1]);
    }
    // Red has no small: the page asks again and chooses nothing for the person.
    await h.choice("أحمر", "Red").click();
    assert.deepEqual(await h.chosen(), [h.w("أحمر", "Red")]);
    assert.ok(await h.has(h.w("اختر أولًا: المقاس.", "Choose first: Size.")));
    for (const button of [h.add, h.buy]) {
      assert.equal(await button.getAttribute("aria-disabled"), "true");
      // The browser tool waits for such a button for ever, a person does not.
      await button.click({ force: true });
    }
    assert.deepEqual([page.url(), await h.box.count(), await lines(who)], [origin + "/product/sweater", 0, []], "nothing happened");
    await h.choice("وسط", "Medium").click();
    assert.deepEqual([await h.price(), await h.before()], [sar(150), []]);
    await h.more.click();
    await until("two", () => h.amount.innerText(), "2");
    await h.add.click();
    await h.box.waitFor();
    const words = await h.box.innerText();
    for (const part of [h.w("أحمر، وسط", "Red, Medium"), "2 × " + sar(150)]) assert.ok(words.includes(part), `${part} in ${words}`);
    assert.deepEqual(await lines(who), [["sweater", redMedium, 2]]);
    await page.waitForTimeout(1000);
    await h.button("تابع التسوق", "Continue shopping", h.box).click();
    await h.box.waitFor({ state: "hidden" });
    await until("the keyboard is where it was", () => focused(page), h.w("أضف إلى السلة", "Add to basket"));
    assert.deepEqual([await h.count(), await h.amount.innerText()], [["2"], "1"]);
    assert.ok(await h.has(h.w("في سلتك الآن من هذا الاختيار: ", "In your basket of this choice: ") + "2"));
    // Once more: it adds to what lies there.
    await add(h);
    assert.deepEqual(await lines(who), [["sweater", redMedium, 3]]);
    // Blue has no medium left.
    await h.choice("أزرق", "Blue").click();
    assert.deepEqual(await h.chosen(), [h.w("أزرق", "Blue")]);
    assert.deepEqual(errors, []);
    await context.close();
  })));

  await Promise.all([runs[0], runs[3]].map(([who, lang, width]) => step(`without options ${lang} ${width}`, async () => {
    await clean(who);
    await put(who, "charger", 1);
    const context = await device(who, lang, width), { page, errors } = await open(context, "/product/chair"), h = hands(page, lang);
    assert.equal(await h.main.locator("fieldset").count(), 0);
    assert.deepEqual([await h.price(), await h.before()], [sar(689), [sar(1378)]]);
    // A double click is one press.
    await h.add.dblclick();
    await h.box.waitFor();
    await page.waitForTimeout(1500);
    assert.deepEqual(await lines(who), [["chair", null, 1], ["charger", null, 1]]);
    assert.equal(await h.box.isVisible(), true, "the second click does not answer the window");
    await h.button("تابع التسوق", "Continue shopping", h.box).click();
    await h.box.waitFor({ state: "hidden" });
    await page.waitForTimeout(1000);
    await h.more.click();
    await add(h);
    assert.deepEqual(await lines(who), [["chair", null, 3], ["charger", null, 1]]);
    // An answer that got lost is never shown as a success.
    await page.route("**" + basketApi, (route, request) => request.method() === "POST" ? route.abort() : route.continue());
    await h.add.click();
    await until("it says so", async () => (await h.alert()).includes(h.w("انقطع الاتصال", "The connection broke")), true);
    assert.equal(await h.box.count(), 0);
    await page.unroute("**" + basketApi);
    // "Buy now" orders the number on the page and nothing else of the basket.
    assert.deepEqual(errors.filter(words => !/Failed to load resource/.test(words)), []);
    await h.buy.click();
    await page.waitForURL(origin + "/checkout");
    assert.deepEqual(await lines(who), [["chair", null, 1], ["charger", null, 1]]);
    await until("the checkout has one chair and no charger", async () => (await page.locator("main dl > div").filter({ hasText: h.w("الإجمالي المقدر", "Estimated total") }).locator("dd").innerText()).trim(), sar(689));
    await context.close();
  })));

  await Promise.all(runs.slice(1, 3).map(([who, lang, width]) => step(`guest ${lang} ${width}`, async () => {
    await clean(who);
    const context = await device(null, lang, width), { page, errors } = await open(context, "/product/chair"), h = hands(page, lang);
    await add(h);
    assert.deepEqual(await h.count(), ["1"]);
    await page.reload({ waitUntil: "networkidle" });
    await settle(page);
    await until("the device kept it", () => h.has(h.w("في سلتك الآن من هذا الاختيار: ", "In your basket of this choice: ") + "1"), true);
    // The device cannot keep an option, so the only button is the one that works.
    await page.goto(origin + "/product/sweater", { waitUntil: "networkidle" });
    await settle(page);
    await h.choice("أحمر", "Red").click();
    await h.choice("وسط", "Medium").click();
    const chosen = "/product/sweater?option=" + redMedium;
    assert.equal(await h.signIn.getAttribute("href"), "/sign-in?next=" + encodeURIComponent(chosen));
    assert.deepEqual([await h.add.count(), await h.buy.count()], [0, 0]);
    await healthy(page, width, errors);
    // The heart asks for an account too, and brings the person back.
    await h.heart.click();
    await page.waitForURL(address => address.pathname === "/sign-in");
    assert.equal(new URL(page.url()).searchParams.get("next"), chosen);
    await settle(page);
    await signIn(page, who);
    await page.waitForURL(origin + chosen);
    await settle(page);
    assert.deepEqual(await h.chosen(), [h.w("أحمر", "Red"), h.w("وسط", "Medium")], "the choice came back too");
    await add(h);
    assert.deepEqual(await lines(who), [["sweater", redMedium, 1]]);
    await context.close();
  })));

  await Promise.all(runs.slice(1, 3).map(([who, lang, width]) => step(`sold out ${lang} ${width}`, async () => {
    await clean(who);
    const context = await device(who, lang, width);
    for (const slug of ["perfume", "hoodie"]) {
      const { page, errors } = await open(context, "/product/" + slug), h = hands(page, lang);
      assert.ok(await h.has(h.w("نفد من المخزون الآن.", "Out of stock now.")), slug);
      assert.equal(await h.amount.count(), 0);
      assert.equal(await h.main.locator("fieldset input:enabled").count(), 0);
      for (const button of [h.add, h.buy]) await button.click({ force: true });
      assert.deepEqual([page.url(), await h.box.count(), await lines(who)], [`${origin}/product/${slug}`, 0, []]);
      await healthy(page, width, errors);
      await shot(page, `sold-out-${slug}-${lang}-${width}`);
      await page.close();
    }
    await context.close();
  })));

  await Promise.all([["shopper", "ar", 1440, "vacuum"], ["closedStore", "en", 390, "goodlands"]].map(([who, lang, width, slug]) => step(`taken off while open ${lang} ${width}`, async () => {
    await clean(who);
    const context = await device(who, lang, width), { page } = await open(context, "/product/" + slug), h = hands(page, lang);
    await publish(slug, false);
    try {
      await h.add.click();
      await until("it says so", async () => (await h.alert()).includes(h.w("لم يعد هذا المنتج معروضًا للبيع.", "This product is no longer for sale.")), true);
      assert.deepEqual([await h.box.count(), await lines(who)], [0, []]);
      await healthy(page, width);
      await page.waitForTimeout(1000);
      const [answer] = await Promise.all([page.waitForResponse(origin + "/product/" + slug), h.button("حمّل الصفحة من جديد", "Load the page again").click()]);
      assert.equal(answer.status(), 404);
      await page.getByRole("heading", { level: 1, name: h.w("هذا المنتج غير معروض للبيع", "This product is not for sale") }).waitFor();
    } finally { await publish(slug, true); }
    await context.close();
  })));

  await Promise.all([["ar", 1440], ["en", 390]].map(([lang, width]) => step(`unknown ${lang} ${width}`, async () => {
    const context = await device(null, lang, width);
    for (const slug of ["no-such-product", "UPPER", "a--b", "x".repeat(201), "%D9%83%D8%B1%D8%B3%D9%8A"]) {
      const { page, status } = await open(context, "/product/" + slug), h = hands(page, lang);
      assert.equal(status, 404, slug);
      await page.getByRole("heading", { level: 1, name: h.w("هذا المنتج غير معروض للبيع", "This product is not for sale") }).waitFor();
      assert.deepEqual(await h.main.locator("a").evaluateAll(all => all.map(a => a.getAttribute("href"))), ["/search", "/"]);
      if (slug === "UPPER") { await healthy(page, width); await shot(page, `unknown-${lang}-${width}`); }
      await page.close();
    }
    await context.close();
  })));

  await step("another account and no account", async () => {
    await Promise.all([clean("shopper"), clean("vendor")]);
    const context = await device("shopper", "en"), { page } = await open(context, "/product/chair"), h = hands(page, "en");
    // Somebody else signs in on this browser. The page still belongs to the first person.
    await context.addCookies(cookies.get("vendor"));
    await h.heart.click();
    await h.main.getByText("Another account is signed in on this browser now. Nothing was changed.").first().waitFor();
    await h.add.click();
    await until("it says so", async () => (await h.alert()).includes("Another account is signed in on this browser now."), true);
    for (const who of ["shopper", "vendor"]) assert.deepEqual([await lines(who), await hearts(who)], [[], []], who);
    assert.equal(await h.box.count(), 0);
    await context.clearCookies({ name: "souqak-session" });
    await page.waitForTimeout(1000);
    await h.add.click();
    await until("it says so", async () => (await h.alert()).includes("Your session has ended."), true);
    assert.equal(await h.main.getByRole("alert").getByRole("link", { name: "Sign in" }).getAttribute("href"), "/sign-in?next=%2Fproduct%2Fchair&ended=1");
    await context.close();
  });

  await step("the heart shows only what the server said", async () => {
    const who = "shopper";
    await clean(who);
    const context = await device(who, "en"), { page } = await open(context, "/product/sweater"), h = hands(page, "en");
    const pressed = () => h.heart.getAttribute("aria-pressed");
    await h.heart.click();
    await until("saved", pressed, "true");
    assert.deepEqual(await hearts(who), ["sweater"]);
    await page.reload({ waitUntil: "networkidle" });
    await settle(page);
    assert.equal(await pressed(), "true");
    // The answer of a change that was saved gets lost: the page asks how it is now.
    await page.route("**" + heartApi, async route => { await route.fetch(); await route.abort(); }, { times: 1 });
    await h.heart.click();
    await until("taken back", pressed, "false");
    assert.deepEqual(await hearts(who), []);
    // And one that never arrived.
    await page.route("**" + heartApi, route => route.abort(), { times: 1 });
    await h.heart.click();
    await h.main.getByText("Your favourites did not change. Try again.").waitFor();
    assert.deepEqual([await pressed(), await hearts(who)], ["false", []]);
    // With an option of it in the basket the heart can be taken back too.
    await put(who, "sweater", 1, redMedium);
    await page.reload({ waitUntil: "networkidle" });
    await settle(page);
    for (const now of ["true", "false"]) {
      await h.heart.click();
      await until("the heart is " + now, pressed, now);
      assert.deepEqual(await hearts(who), now === "true" ? ["sweater"] : []);
    }
    assert.deepEqual(await lines(who), [["sweater", redMedium, 1]], "the basket is as it was");
    await context.close();
  });

  await Promise.all([["ar", 1440], ["en", 390]].map(([lang, width]) => step(`share ${lang} ${width}`, async () => {
    const context = await device(null, lang, width);
    // Without the browser's own window, and with a clipboard that can refuse.
    await context.addInitScript(() => {
      window.copied = [];
      Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async words => { if (window.refuse) throw new DOMException("no", "NotAllowedError"); window.copied.push(words); } } });
    });
    const { page, errors } = await open(context, "/product/chair?option=somewhere#warnings"), h = hands(page, lang), strangers = [];
    page.on("request", request => { if (!request.url().startsWith(origin) && !request.url().startsWith("data:")) strangers.push(request.url()); });
    const link = origin + "/product/chair", field = h.box.getByRole("textbox", { name: h.w("رابط المنتج", "Product link") }), status = h.box.getByRole("status");
    const name = await h.main.locator("h1").innerText();
    await h.share.press("Enter");
    await until("the close button has the keyboard's place", () => focused(page), h.w("إغلاق", "Close"));
    assert.equal(await field.inputValue(), link, "neither the choice nor the tab goes along");
    const copy = h.button("نسخ الرابط", "Copy the link", h.box);
    await copy.click();
    await until("copied", () => status.innerText(), h.w("تم نسخ الرابط", "Link copied"));
    // These two take no link from a page.
    for (const [ar, en] of [["إنستغرام", "Instagram"], ["ماسنجر", "Messenger"]]) {
      await h.button(ar, en, h.box).click();
      await until("where to paste it", () => status.innerText(), h.w(`نُسخ الرابط، الصقه في ${ar}`, `Link copied, paste it in ${en}`));
    }
    assert.deepEqual(await page.evaluate(() => window.copied), [link, link, link]);
    const addresses = await h.box.getByRole("link").evaluateAll(all => all.map(a => [a.href, a.target, a.rel]));
    assert.deepEqual(addresses.map(([href]) => new URL(href).hostname), ["wa.me", "twitter.com", "www.facebook.com", "www.linkedin.com"]);
    for (const [href, target, rel] of addresses) {
      assert.ok([...new URL(href).searchParams.values()].join(" ").includes(link), href);
      assert.deepEqual([target, rel], ["_blank", "noopener noreferrer"]);
    }
    assert.equal(new URL(addresses[0][0]).searchParams.get("text"), `${name} ${link}`);
    await page.evaluate(() => { window.refuse = true; });
    await copy.click();
    await until("by hand", () => status.innerText(), h.w("حدّدنا الرابط، انسخه يدويًا", "Link selected, copy it by hand"));
    assert.equal(await field.evaluate(e => e === document.activeElement && e.value.slice(e.selectionStart, e.selectionEnd)), link);
    await healthy(page, width, errors);
    await page.waitForTimeout(1000);
    await page.keyboard.press("Escape");
    await h.box.waitFor({ state: "hidden" });
    await until("the keyboard is where it was", () => focused(page), h.w("مشاركة المنتج", "Share this product"));
    // A press beside the window closes it too.
    await page.waitForTimeout(1000);
    await h.share.click();
    await h.box.waitFor();
    await page.waitForTimeout(1000);
    await page.mouse.click(4, 4);
    await h.box.waitFor({ state: "hidden" });
    assert.deepEqual(strangers, [], "no network learns of it before a press");
    await context.close();
  })));

  await Promise.all(runs.slice(1, 3).map(([who, lang, width]) => step(`compare ${lang} ${width}`, async () => {
    const context = await device(who, lang, width), { page, errors } = await open(context, "/product/chair#compare"), h = hands(page, lang);
    const words = h.view.getByRole("searchbox"), found = h.view.getByRole("list").getByRole("button"), table = h.view.getByRole("table");
    const row = async label => (await table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: label, exact: true }) }).getByRole("cell").allInnerTexts()).map(cell => cell.trim());
    const names = async () => (await table.locator("thead tr:last-child th:not(:first-child)").allInnerTexts()).map(name => name.trim());
    // Rows that moved take no press in their first moment.
    const look = async text => { await words.fill(text); await page.waitForTimeout(300); };
    assert.equal(await h.tab("قارن", "Compare").getAttribute("aria-selected"), "true", "the address names the tab");
    await look("zzzz");
    await until("nothing", () => h.view.getByRole("status").innerText(), h.w("لا يوجد في المتجر ما يطابق هذه الكلمات.", "Nothing in the shop matches these words."));
    // This product itself is not offered.
    await look("Casa");
    await until("not itself", () => found.count(), 0);
    await look("Eufy");
    await found.first().click();
    await table.waitFor();
    assert.equal((await names()).length, 2);
    assert.deepEqual(await row(h.w("الارتفاع", "Height")), [h.w("90 سم", "90 cm"), h.w("10 سم", "10 cm")]);
    // What a store did not say is not "no".
    const silent = h.w("لم يذكره المتجر", "Not given by the store");
    assert.deepEqual(await row(h.w("يُطوى", "Folds")), [h.w("لا", "No"), silent]);
    assert.deepEqual(await row(h.w("اللون", "Colour")), [silent, h.w("أبيض", "White")]);
    assert.deepEqual(await row(h.w("السعر", "Price")), [sar(689), sar(1099)]);
    assert.notEqual(await page.evaluate(() => document.activeElement.tagName), "BODY", "the keyboard keeps a place");
    await shot(page, `W026-${lang}-${width}-built`);
    await healthy(page, width, errors);
    // The product with options has a price for each of them.
    await look("sweatshirt");
    await until("found", async () => await found.count() > 0, true);
    await found.filter({ hasText: h.w("كحلي", "Navy cotton") }).first().click();
    await until("three", async () => (await names()).length, 3);
    assert.equal((await row(h.w("السعر", "Price")))[2], h.w("من ", "From ") + sar(100));
    assert.equal(await words.count(), 0, "there is no room for a fourth");
    await healthy(page, width, errors);
    for (const left of [2, 1]) {
      await page.waitForTimeout(1000);
      await table.getByRole("button").first().click();
      await until("one less", async () => await table.count() ? (await names()).length : 1, left);
    }
    assert.notEqual(await page.evaluate(() => document.activeElement.tagName), "BODY");
    assert.deepEqual(errors, []);
    // One that is taken off the shop meanwhile, and one that cannot be read.
    const slug = lang === "ar" ? "snacks" : "produce", brand = lang === "ar" ? "Chips" : "oranges";
    await publish(slug, false);
    try {
      await look(brand);
      await found.first().click();
      await until("gone", h.alert, h.w("لم يعد هذا المنتج معروضًا للبيع. اختر غيره.", "This product is no longer for sale. Choose another one."));
    } finally { await publish(slug, true); }
    await page.route("**/api/catalog/options/**", route => route.abort(), { times: 1 });
    await page.waitForTimeout(1000);
    await found.first().click();
    await until("not read", h.alert, h.w("تعذّر تحميل هذا المنتج الآن. حاول مرة أخرى.", "This product could not be loaded now. Try again."));
    await page.waitForTimeout(1000);
    await found.first().click();
    await table.waitFor();
    assert.equal(await h.alert(), "", "the message is gone");
    await context.close();
  })));

  await Promise.all([["ar", 1440], ["en", 390]].map(([lang, width]) => step(`tabs and silence ${lang} ${width}`, async () => {
    const context = await device(null, lang, width), { page, errors } = await open(context, "/product/airpods"), h = hands(page, lang);
    const ahead = lang === "ar" ? "ArrowLeft" : "ArrowRight", back = lang === "ar" ? "ArrowRight" : "ArrowLeft";
    await h.tab("حول", "About").focus();
    for (const [key, ar, en, hash] of [[ahead, "المواصفات", "Specifications", "#specifications"], [ahead, "تحذيرات", "Warnings", "#warnings"], [back, "المواصفات", "Specifications", "#specifications"], ["End", "قارن", "Compare", "#compare"], [ahead, "حول", "About", ""]]) {
      await page.keyboard.press(key);
      await until(en, () => focused(page), h.w(ar, en));
      assert.deepEqual([await h.tab(ar, en).getAttribute("aria-selected"), new URL(page.url()).hash], ["true", hash]);
    }
    // Nobody wrote anything about this one, which is not the same as "none".
    await h.tab("المواصفات", "Specifications").click();
    assert.equal((await h.view.innerText()).trim(), h.w("لم يضف المتجر مواصفات لهذا المنتج بعد.", "The store has not added specifications for this product yet."));
    await h.tab("تحذيرات", "Warnings").click();
    assert.equal((await h.view.innerText()).trim(), h.w("لم يذكر المتجر شيئًا عن تحذيرات هذا المنتج. هذا لا يعني أنه بلا تحذيرات.", "The store has said nothing about warnings for this product. That does not mean that there are none."));
    await healthy(page, width, errors);
    await page.goto(origin + "/product/dove#warnings", { waitUntil: "networkidle" });
    await settle(page);
    await until("confirmed", async () => (await h.view.innerText()).trim(), h.w("أكّد المتجر أن هذا المنتج بلا تحذيرات.", "The store has confirmed that this product has no warnings."));
    await context.close();
  })));

  await Promise.all([["shopper", "ar", 1440], ["vendor", "en", 1440], ["twoStores", "ar", 360], ["closedStore", "en", 360]].map(([who, lang, width]) => step(`long words ${lang} ${width}`, async () => {
    await clean(who);
    const context = await device(who, lang, width), { page, errors } = await open(context, "/product/watch"), h = hands(page, lang);
    await healthy(page, width, errors);
    await shot(page, `long-${lang}-${width}`);
    await h.add.click();
    await h.box.waitFor();
    await settle(page);
    await healthy(page, width, errors);
    await shot(page, `long-added-${lang}-${width}`, false);
    await context.close();
  })));

  // Alone and last: for a moment the shop cannot be read.
  await step("a shop that cannot be read is not a missing product", async () => {
    const context = await device(null, "ar", 390), words = "تعذّر تحميل المنتج الآن.";
    const back = () => as(null, "ALTER FUNCTION souqak.public_product_away(text) RENAME TO public_product");
    await as(null, "ALTER FUNCTION souqak.public_product(text) RENAME TO public_product_away");
    let away = true;
    try {
      const { page, status } = await open(context, "/product/chair");
      assert.equal(status, 200);
      assert.equal((await page.getByRole("main").getByRole("alert").innerText()).trim(), words);
      await back();
      away = false;
      await page.getByRole("link", { name: "حاول مرة أخرى" }).click();
      await page.getByRole("heading", { level: 1, name: "كرسي" }).waitFor();
    } finally { if (away) await back(); }
    await context.close();
  });

  // An odd number of tabs in two columns: the last one takes its whole row, so no empty field stands beside it.
  await Promise.all([["ar", 390], ["en", 390], ["ar", 360], ["en", 360]].map(([lang, width]) => step(`last tab ${lang} ${width}`, async () => {
    const context = await device(null, lang, width), { page } = await open(context, "/product/airpods"), list = page.getByRole("tablist");
    await list.evaluate(box => box.scrollIntoView({ block: "center" }));
    await shot(page, `product-tabs-${width}-${lang}`, false);
    const [count, row, last] = await list.evaluate(box => {
      const all = [...box.querySelectorAll('[role="tab"]')].map(one => one.getBoundingClientRect());
      return [all.length, Math.max(all[0].right, all[1].right) - Math.min(all[0].left, all[1].left), all.at(-1).width];
    });
    assert.ok(count % 2 === 0 || Math.abs(row - last) <= 1, `the last of ${count} tabs is ${last} px wide, its row ${row} px`);
    await context.close();
  })));

  await browser.close();
  gallery.close();
  if (!ran) throw Error("No case has such a name: " + wanted);
  if (failures.length) throw Error(`${failures.length} failed: ${failures.join(", ")}`);
}
