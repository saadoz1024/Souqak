// The checkout (W039) and the address form over it (W040) in a real browser, on the embedded database.
//   npm run build && node tools/app-local.mjs 3150 tools/checks/checkout.mjs
// With SOUQAK_SHOTS=<folder> it also keeps pictures there, beside the approved pages.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { calm } from "./quick-presses.mjs";
import { launch, openFrame, serve, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, basketApi = "/api/shopper/basket", reviewApi = "/api/shopper/checkout", bookApi = "/api/account/addresses";
const runs = [["shopper", "ar", 1440], ["vendor", "en", 1440], ["twoStores", "ar", 390], ["closedStore", "en", 390]];

export default async function check({ origin, people, as }) {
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
      console.log(`FAIL ${name}\n     ${error.message.split("\n").slice(0, 8).join("\n     ")}\n     ${error.stack.match(/checkout\.mjs:\d+/g)?.join(" ")}`);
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
  async function open(context, address = "/checkout") {
    const page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    await page.goto(origin + address, { waitUntil: "networkidle" });
    await settle(page);
    return { page, errors };
  }
  const shot = (page, name, fullPage = true) => out && page.screenshot({ path: `${out}/${name}.png`, fullPage });
  async function healthy(page, width, errors = []) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    if (width < 500) assert.deepEqual(await page.evaluate(() => [...(document.querySelector("dialog[open]") ?? document.querySelector("main")).querySelectorAll("button,label:has(input),a,select,input:not(.spoken)")].filter(e => e.checkVisibility())
      .map(e => [e.textContent.trim().slice(0, 20) || e.getAttribute("aria-label") || e.name, (e.closest("label") ?? e).getBoundingClientRect()]).filter(([, b]) => b.width < 43.5 || b.height < 43.5).map(([n, b]) => `${n} ${Math.round(b.width)}x${Math.round(b.height)}`)), [], "44 px to touch");
    // While the page is read again Next takes the title away for up to 0.3 s and puts it back.
    await page.waitForFunction(() => document.title);
    assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id + ": " + v.nodes[0].target), []);
    assert.deepEqual(errors, []);
  }
  const focus = page => page.evaluate(() => dispatchEvent(new Event("focus")));

  // Each person's own second device.
  await Promise.all(runs.map(async ([who]) => {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + "/sign-in?next=%2Fbasket", { waitUntil: "networkidle" });
    await page.fill("#email", people[who].email);
    await page.fill("#password", people[who].password);
    await page.press("#password", "Enter");
    await page.waitForURL(origin + "/basket");
    cookies.set(who, (await context.cookies()).filter(({ name }) => name !== "souqak-lang"));
    phones.set(who, page);
  }));
  await as(null, "INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) SELECT id, merchant_id, 50, 1 FROM souqak.products WHERE id = ANY($1) ON CONFLICT DO NOTHING", [["chair", "sweater", "perfume"]]);
  const ask = (who, path, body) => phones.get(who).evaluate(async ([path, account, body]) => {
    const answer = await fetch(path, { headers: { "X-Souqak-Account": account, "Content-Type": "application/json" }, ...(body && { method: "POST", body: JSON.stringify(body) }) });
    if (!answer.ok) throw Error(`${path}: ${answer.status} ${await answer.text()}`);
    return (await answer.json()).result;
  }, [path, people[who].accountId, body]);
  const change = async (who, wish) => ask(who, basketApi, { revision: (await ask(who, basketApi)).revision, change: wish });
  async function fill(who, items) {
    await change(who, { type: "clear" });
    for (const [slug, quantity] of Object.entries(items)) await change(who, { type: "quantity", slug, quantity });
  }
  const book = async who => (await ask(who, bookApi)).addresses;
  const place = (street, more = {}) => ({ country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null, building: null, buildingType: "villa",
    postalCode: "12345", phone: "0500000000", fullAddress: street, ...more });
  const live = (who, street, more) => ask(who, bookApi, { key: crypto.randomUUID(), address: place(street, more) });
  await Promise.all(runs.map(async ([who]) => { await live(who, "The first street"); await live(who, "The second street", { firstName: "Other", city: "Jeddah", region: "makkah" }); }));

  /** What a page of one language offers. */
  function hands(page, lang) {
    const w = (ar, en) => lang === "ar" ? ar : en, form = page.getByRole("dialog");
    const row = name => page.locator("main dl > div").filter({ hasText: name }).locator("dd");
    return {
      w, form, alert: page.locator('main > div[role="alert"]'),
      total: async () => (await row(w("الإجمالي المقدر", "Estimated total")).innerText()).trim(),
      shipping: async () => (await row(w("الشحن", "Shipping")).first().innerText()).trim(),
      service: (ar, en) => page.locator("label").filter({ hasText: w(ar, en) }),
      places: page.getByRole("radiogroup", { name: w("اختر عنوان الشحن", "Choose a shipping address") }).getByRole("radio"),
      add: page.getByRole("button", { name: w("عنوان جديد", "New address") }),
      save: form.getByRole("button", { name: w("تأكيد وحفظ", "Confirm and save") }),
      type: async (street, more = {}) => {
        const words = { firstName: "New", lastName: "Person", city: "Dammam", postalCode: "54321", phone: "501234567", fullAddress: street, ...more };
        for (const [name, value] of Object.entries(words)) await form.locator(name === "city" ? '[id$="city"]' : `[name="${name}"]`).fill(value);
        await form.locator('[name="region"]').selectOption("eastern");
        await form.locator('[name="buildingType"]').selectOption("villa");
      },
    };
  }
  const sar = n => n.toLocaleString("en-US", { minimumFractionDigits: 2 }) + " SAR";

  await Promise.all(runs.map(([who, lang, width]) => step(`look ${lang} ${width}`, async () => {
    const file = `${lang}-${width}`;
    await fill(who, { chair: 1, sweater: 2 });
    const context = await device(who, lang, width), { page, errors } = await open(context), h = hands(page, lang);
    await until("the sum", h.total, sar(689 + 2 * 249));
    assert.equal(await h.places.count(), 2);
    await settle(page);
    await shot(page, `W039-${file}-built`);
    await healthy(page, width, errors);
    await h.add.click();
    await h.form.waitFor();
    await settle(page);
    await shot(page, `W040-${file}-built`, false);
    await healthy(page, width, errors);
    await h.save.click();
    await until("what is missing is marked", async () => await h.form.locator('[aria-invalid="true"]').count() >= 6, true);
    await until("the first of them has the keyboard's place", () => page.evaluate(() => document.activeElement.name), "firstName");
    await shot(page, `address-missing-${file}`, false);
    await page.keyboard.press("Escape");
    await h.form.waitFor({ state: "hidden" });
    await until("the place comes back", () => page.evaluate(() => document.activeElement.textContent.trim()), h.w("عنوان جديد", "New address"));
    if (out) for (const frame of ["W039", "W040"]) {
      const { page: approved } = await openFrame(browser, gallery.origin, frame, lang, width);
      await approved.screenshot({ path: `${out}/${frame}-${file}-approved.png`, fullPage: frame === "W039" });
      await approved.close();
    }
    await context.close();
  })));

  await Promise.all(runs.slice(1, 3).map(([who, lang, width]) => step(`work ${lang} ${width}`, async () => {
    await fill(who, { chair: 1, sweater: 2 });
    const context = await device(who, lang, width), { page, errors } = await open(context, "/basket"), h = hands(page, lang);
    // Only what is ticked goes on.
    await page.getByTestId("basket-line").filter({ has: page.locator('a[href="/?product=sweater"]') }).locator("label").click();
    const go = page.getByRole("button", { name: h.w("المتابعة إلى الدفع", "Continue to payment") });
    await settle(page);
    await shot(page, `basket-continue-${lang}-${width}`);
    await go.click();
    await page.waitForURL(origin + "/checkout");
    await until("only the chair", h.total, sar(689));
    // Another shipping type asks the server again.
    const [, express] = (await page.evaluate(async ([path, account]) => (await (await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "X-Souqak-Account": account },
      body: JSON.stringify({ lines: [{ slug: "chair", optionId: null }], delivery: "express" }) })).json()).result.deliveries, [reviewApi, people[who].accountId]));
    await h.service("شحن سريع", "Express shipping").click();
    await until("with express shipping", h.total, sar(689 + express.shippingMinor / 100));
    await h.places.nth(1).locator("xpath=..").click();
    assert.equal(await h.places.nth(1).isChecked(), true);
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await h.places.nth(1).isChecked(), true, "the choice stays in this tab");
    await until("and the shipping type", h.total, sar(689 + express.shippingMinor / 100));
    // A new address: a double click adds one.
    const before = (await book(who)).length;
    await h.add.click();
    await h.type("A brand new street");
    await h.save.dblclick();
    await h.form.waitFor({ state: "hidden" });
    await page.waitForTimeout(500);
    assert.equal((await book(who)).length, before + 1, "one address");
    await until("it is chosen", async () => (await page.locator("label").filter({ hasText: "A brand new street" }).getByRole("radio").isChecked()), true);
    await page.locator('main > p[role="status"]').getByText(h.w("حُفظ العنوان.", "The address is saved.")).waitFor({ state: "attached" });
    // Changing it.
    const edit = page.locator("button").filter({ hasText: h.w("تعديل", "Edit") }).last();
    await edit.click();
    await h.form.locator('[name="fullAddress"]').fill("A better street");
    await h.save.click();
    await h.form.waitFor({ state: "hidden" });
    await page.getByText("A better street").waitFor();
    assert.equal((await book(who)).length, before + 1);
    assert.deepEqual(errors, []);
    await context.close();
  })));

  await step("guest: signs in first and comes back to the basket", async () => {
    await fill("shopper", {});
    const context = await device(null), { page: shop } = await open(context, "/search?q=lounge");
    await shop.getByTestId("product-card").getByRole("button", { name: "Add to basket" }).first().click();
    await shop.waitForTimeout(700);
    const { page } = await open(context, "/basket");
    await page.getByRole("button", { name: "Continue to payment" }).click();
    await page.waitForURL(origin + "/sign-in?next=%2Fbasket");
    await page.fill("#email", people.shopper.email);
    await page.fill("#password", people.shopper.password);
    await page.press("#password", "Enter");
    await page.waitForURL(origin + "/basket");
    await page.getByRole("button", { name: "Add them to my basket" }).click();
    await until("it joined", () => page.getByTestId("basket-line").count(), 1);
    // Without an account the page itself asks too.
    const nobody = await device(null), { page: direct } = await open(nobody);
    assert.equal(direct.url(), origin + "/sign-in?next=%2Fcheckout");
    await nobody.close();
    await context.close();
  });

  await step("refused: the last press was refused, so the payment waits", async () => {
    await fill("shopper", { chair: 1 });
    const context = await device("shopper"), { page } = await open(context, "/basket");
    await change("shopper", { type: "quantity", slug: "chair", quantity: 7 });
    await page.route("**" + basketApi, async route => { await new Promise(done => setTimeout(done, 400)); await route.continue(); });
    await page.getByRole("button", { name: "Increase quantity" }).click();
    await page.getByRole("button", { name: "Continue to payment" }).click();
    await page.locator('main [role="alert"]').getByText("Your basket changed elsewhere.").waitFor();
    await page.waitForTimeout(600);
    assert.equal(page.url(), origin + "/basket");
    await page.unroute("**" + basketApi);
    await page.getByRole("button", { name: "Continue to payment" }).click();
    await page.waitForURL(origin + "/checkout");
    await until("what the server has", hands(page, "en").total, sar(7 * 689));
    await page.goBack();
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: "Continue to payment" }).click();
    await page.waitForURL(origin + "/checkout");
    await context.close();
  });

  // Every button of the address form pressed twice: one address is saved, and nothing on the page below changes.
  for (const [who, lang, width] of [runs[0], runs[3]]) await step(`press ${width}: a second press saves nothing twice and changes nothing below`, async () => {
    await fill(who, { chair: 1 });
    const touch = width < 500, context = await device(who, lang, width), { page } = await open(context), h = hands(page, lang);
    const press = at => touch ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y);
    const middle = async (button, rested = true) => { if (rested) await calm(button); const { x, y, width: w, height } = await button.boundingBox(); return { x: x + w / 2, y: y + height / 2 }; };
    const chosen = () => page.evaluate(() => [...document.querySelectorAll('input[type="radio"]:checked')].map(({ value }) => value));
    const held = async () => { for (let n = 0; n < 12; n++) { await page.keyboard.down("Enter"); await page.waitForTimeout(35); } await page.keyboard.up("Enter"); };
    const close = h.form.getByRole("button", { name: h.w("إغلاق", "Close") });
    await until("the sum", h.total, sar(689));
    let made = (await book(who)).length;
    for (const gap of [0, 100, 300, 500]) {
      // The button that opens the form, then the close button of the form in the place where it appears.
      const opener = await middle(h.add);
      await h.add.click();
      const shut = await middle(close);
      await page.keyboard.press("Escape");
      await h.form.waitFor({ state: "hidden" });
      await page.waitForTimeout(900);
      await press(opener);
      await h.form.waitFor();
      await page.waitForTimeout(gap);
      await press(shut);
      await page.waitForTimeout(300);
      assert.equal(await h.form.count(), 1, `the form stays open, ${gap} ms`);
      // Save, and once more where the other shipping type comes to lie.
      await h.type(`Pressed twice ${width} ${gap}`);
      const save = await middle(h.save);
      await press(save);
      await press(save);
      await h.form.waitFor({ state: "hidden" });
      made++;
      const before = await chosen();
      await page.waitForTimeout(gap);
      const other = await middle(h.service("شحن سريع", "Express shipping"), false);
      await press(other);
      await page.waitForTimeout(900);
      assert.deepEqual([(await book(who)).length, await chosen()], [made, before], `saved once, nothing chosen below, ${gap} ms`);
    }
    // Enter held in the form saves it once.
    await h.add.click();
    await h.type(`Held ${width}`);
    await h.form.locator('[name="phone"]').focus();
    await page.waitForTimeout(900);
    await held();
    await page.waitForTimeout(1200);
    assert.equal((await book(who)).filter(({ fullAddress }) => fullAddress === `Held ${width}`).length, 1);
    assert.equal((await book(who)).length, made + 1);
    await context.close();
  });

  // Only the first moment of the form is guarded. A button that does nothing and says nothing looks as if it had saved.
  for (const [who, lang, width] of [runs[1], runs[2]]) await step(`form ${width}: Save and the switch count soon after another press`, async () => {
    await fill(who, { chair: 1 });
    const touch = width < 500, context = await device(who, lang, width), { page } = await open(context), h = hands(page, lang);
    const middle = async button => { const { x, y, width: w, height } = await button.boundingBox(); return [x + w / 2, y + height / 2]; };
    const press = at => touch ? page.touchscreen.tap(...at) : page.mouse.click(...at);
    const standard = h.form.getByRole("switch"), before = (await book(who)).length;
    await h.add.click();
    await h.type(`Soon ${width}`);
    await calm(h.save);
    await page.waitForTimeout(900);
    assert.equal(await standard.isChecked(), false);
    // Read first: the form closes as soon as the first press on Save is answered.
    const [flip, save] = [await middle(standard), await middle(h.save)];
    await press(flip);
    await page.waitForTimeout(150);
    await press(flip);
    assert.equal(await standard.isChecked(), false, "both presses on the switch count");
    await page.waitForTimeout(150);
    await press(flip);
    await page.waitForTimeout(300);
    await press(save);
    await press(save);
    await h.form.waitFor({ state: "hidden" });
    await page.waitForTimeout(500);
    const now = await book(who);
    assert.deepEqual([now.length, now.filter(({ fullAddress, isDefault }) => fullAddress === `Soon ${width}` && isDefault).length], [before + 1, 1], "saved once, as chosen");
    await context.close();
  });

  await step("person: somebody else signs in in another tab", async () => {
    await fill("shopper", { chair: 1 });
    // Another basket, so that nothing chosen by the first person can pass for the second person's.
    await fill("vendor", { sweater: 2 });
    const context = await device("shopper"), { page } = await open(context), { page: typing } = await open(context), h = hands(typing, "en");
    await page.getByText("The first street").waitFor();
    await h.add.click();
    await h.type("The street of the first person");
    const theirs = await book("vendor");
    await context.addCookies(cookies.get("vendor"));
    await h.save.click();
    await h.alert.getByText("Another account is signed in on this browser now.").waitFor();
    assert.deepEqual(await book("vendor"), theirs, "nothing was written into the other person's book");
    assert.equal(await h.form.count(), 0, "and what was typed is gone");
    await focus(page);
    await hands(page, "en").alert.getByText("Another account is signed in on this browser now.").waitFor();
    assert.equal(await page.getByText("The first street").count(), 0, "nothing of the first person stays");
    assert.equal(await page.getByText("SAR").count(), 0);
    await settle(page);
    await shot(page, "other-account-en-1440");
    await healthy(page, 1440);
    const asked = [];
    page.on("request", request => { if (request.method() === "POST" && request.url().endsWith(reviewApi)) asked.push(...request.postDataJSON().lines.map(({ slug }) => slug)); });
    await page.getByRole("button", { name: "Load the page again" }).click();
    await until("the second person's own sum", hands(page, "en").total, sar(2 * 249));
    await page.getByText("The first street").waitFor();
    assert.deepEqual([...new Set(asked)], ["sweater"], "only what the second person has is asked about");
    await context.close();
  });

  await step("lost: answers that do not arrive", async () => {
    await fill("shopper", { chair: 1 });
    const context = await device("shopper"), { page } = await open(context), h = hands(page, "en");
    await until("the sum", h.total, sar(689));
    await page.route("**" + reviewApi, route => route.abort());
    await h.service("", "Express shipping").click();
    await h.alert.getByText("Souqak cannot be reached just now.").waitFor();
    assert.equal(await page.locator("main dl").getByText("SAR").count(), 0, "no old sum stays");
    await settle(page);
    await shot(page, "unreachable-en-1440");
    const again = h.alert.getByRole("button", { name: "Try again" });
    await again.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Try again", "the keyboard keeps its place");
    await page.unroute("**" + reviewApi);
    await again.click();
    await until("a sum again", async () => /SAR/.test(await h.total()), true);
    // The address was saved, but nobody heard it.
    const before = (await book("shopper")).length;
    await h.add.click();
    await h.type("The unheard street");
    await page.route("**" + bookApi, async route => { if (route.request().method() !== "POST") return route.continue(); await route.fetch(); await route.abort(); }, { times: 1 });
    await h.save.click();
    await h.form.getByText("The connection broke, so the address may have been saved.").waitFor();
    assert.equal(await page.getByText("The address is saved.").count(), 0, "nobody has confirmed it");
    await h.save.click();
    await h.form.waitFor({ state: "hidden" });
    assert.equal((await book("shopper")).length, before + 1, "saved once");
    // An address that changed on another device.
    const mine = (await book("shopper")).find(({ fullAddress }) => fullAddress === "The first street");
    await ask("shopper", `${bookApi}/${mine.id}`, { action: "edit", revision: mine.revision, address: place("The moved street") });
    await page.getByRole("button", { name: /^Edit the address of Test Person/ }).first().click();
    await h.form.locator('[name="fullAddress"]').fill("My own words");
    await h.save.click();
    await h.form.getByText("What you typed is still here.").waitFor();
    assert.equal(await h.form.locator('[name="fullAddress"]').inputValue(), "My own words");
    await h.save.click();
    await h.form.waitFor({ state: "hidden" });
    await page.getByText("My own words").waitFor();
    await context.close();
  });

  await step("states: an unpaid order, an empty choice, nothing left in stock", async () => {
    const context = await device("closedStore");
    for (const [name, answer, words] of [
      ["open", { status: 409, json: { error: "open", order: { number: "100001", heldUntil: new Date(Date.now() + 6e5).toISOString() } } }, "You have an order that is not paid yet: 100001."],
      ["empty", { status: 409, json: { error: "empty" } }, "What you chose is no longer in your basket."],
      ["cannot-order", { status: 409, json: { error: "cannot_order" } }, "This store cannot take your order now."],
    ]) {
      await fill("closedStore", { chair: 1 });
      const page = await context.newPage();
      await page.route("**" + reviewApi, route => route.fulfill(answer));
      await page.goto(origin + "/checkout", { waitUntil: "networkidle" });
      await page.getByText(words).waitFor();
      await page.locator('main > div[role="alert"]').getByRole("link", { name: "Back to the basket" }).waitFor();
      await settle(page);
      await shot(page, `${name}-en-1440`);
      await healthy(page, 1440);
      await page.close();
    }
    await as(null, "UPDATE inventory.stock SET on_hand = 0, revision = revision + 1 WHERE product_id = 'chair'");
    try {
      const { page } = await open(context);
      await page.getByRole("link", { name: "Back to the basket" }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Continue to payment" }).isDisabled().catch(() => true), true);
      await shot(page, "sold-out-en-1440");
    } finally { await as(null, "UPDATE inventory.stock SET on_hand = 50, revision = revision + 1 WHERE product_id = 'chair'"); }
    await context.close();
  });

  await browser.close();
  gallery.close();
  if (!ran) throw Error("No case has such a name: " + wanted);
  if (failures.length) throw Error(`${failures.length} failed: ${failures.join(", ")}`);
}
