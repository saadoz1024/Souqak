// The basket when something goes wrong: another person in another tab, lost answers, options, short lists, double clicks.
//   npm run build && node tools/app-local.mjs 3150 tools/checks/basket-safety.mjs
// Each case failed on 4853aa8e. With SOUQAK_SHOTS=<folder> it also keeps pictures there.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { asked, calm, dice, patient, place, pressAround, timed, wasDouble, watch } from "./quick-presses.mjs";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, api = "/api/shopper/basket";

export default async function check({ origin, people, as }) {
  if (out) mkdirSync(out, { recursive: true });
  const browser = await launch(), failures = [], cookies = new Map();
  const wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
  let ran = 0;
  async function step(name, work) {
    if (!wanted.test(name)) return;
    ran++;
    try { await work(); console.log("ok   " + name); } catch (error) {
      failures.push(name);
      console.log(`FAIL ${name}\n     ${error.message.split("\n").slice(0, 8).join("\n     ")}\n     ${error.stack.match(/basket-safety\.mjs:\d+/g)?.join(" ")}`);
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
  async function open(context, address = "/basket") {
    const page = await context.newPage();
    await page.goto(origin + address, { waitUntil: "networkidle" });
    await settle(page);
    return page;
  }
  const shot = (page, name, fullPage = true) => out && page.screenshot({ path: `${out}/${name}.png`, fullPage });
  /** In this size and in the other one. */
  async function shots(page, name, lang, width) {
    if (!out) return;
    await shot(page, `${name}-${lang}-${width}`);
    const now = page.viewportSize(), other = width === 390 ? 1440 : 390;
    await page.setViewportSize({ width: other, height: other === 390 ? 844 : 1024 });
    await settle(page);
    await shot(page, `${name}-${lang}-${other}`);
    await page.setViewportSize(now);
    await settle(page);
  }
  async function healthy(page) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    // While the page is read again Next takes the title away for up to 0.3 s and puts it back.
    await page.waitForFunction(() => document.title);
    assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id + ": " + v.nodes[0].target), []);
  }
  const focus = page => page.evaluate(() => dispatchEvent(new Event("focus")));

  // One store has one name, as in basket.mjs.
  await as(null, "UPDATE souqak.products SET store_label = 'Souqak Test Store' WHERE merchant_id = 'test-one'");
  await as(null, "UPDATE souqak.stores SET label = 'living' WHERE id = 'test-two'");
  await as(null, "UPDATE souqak.products SET store_label = 'living' WHERE merchant_id = 'test-two'");

  // Each person's own second device: it reads and changes the basket behind the page's back.
  const phones = new Map();
  await Promise.all(["shopper", "vendor", "twoStores", "closedStore"].map(async who => {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + "/sign-in?next=%2Fbasket", { waitUntil: "networkidle" });
    await page.fill("#email", people[who].email);
    await page.fill("#password", people[who].password);
    await page.press("#password", "Enter");
    await page.waitForURL(origin + "/basket");
    cookies.set(who, (await context.cookies()).filter(({ name }) => name !== "souqak-lang"));
    phones.set(who, page);
  }));
  const ask = (who, path, body) => phones.get(who).evaluate(async ([path, account, body]) => {
    const answer = await fetch(path, { headers: { "X-Souqak-Account": account, "Content-Type": "application/json" }, ...(body && { method: "POST", body: JSON.stringify(body) }) });
    if (!answer.ok) throw Error(`${path}: ${answer.status} ${await answer.text()}`);
    return (await answer.json()).result;
  }, [path, people[who].accountId, body]);
  const stored = async who => Object.fromEntries((await ask(who, api)).items.filter(({ quantity }) => quantity !== null).map(({ slug, quantity }) => [slug, quantity]));
  const change = async (who, wish) => ask(who, api, { revision: (await ask(who, api)).revision, change: wish });
  const put = (who, slug, quantity) => change(who, { type: "quantity", slug, quantity });
  const fill = async (who, items) => {
    await change(who, { type: "clear" });
    for (const [slug, quantity] of Object.entries(items)) await put(who, slug, quantity);
  };
  /** Both baskets are at the same revision, so the revision alone cannot notice the wrong person. */
  async function sameRevision(a, b) {
    for (let n = 0; n < 200; n++) {
      const [one, two] = [await ask(a, api), await ask(b, api)].map(({ revision }) => Number(revision));
      if (one === two) return;
      await change(one < two ? a : b, { type: "save", slug: "lamp", saved: n % 2 === 0 });
    }
    throw Error("the revisions never met");
  }
  const lines = page => page.getByTestId("basket-line");
  const plus = page => lines(page).first().getByRole("button", { name: "Increase quantity" });
  const badge = page => page.locator('a[href="/basket"] .badge').count();
  const add = page => page.getByTestId("product-card").getByRole("button", { name: "Add to basket" }).first();
  const lounge = "/search?q=lounge", other = "/search?q=" + encodeURIComponent("Test product 2");
  const alert = page => page.locator('main [role="alert"]');
  const box = page => page.getByRole("region", { name: "Products chosen on this device" });
  const join = page => box(page).getByRole("button", { name: "Add them to my basket" });
  /** What the guest puts into the basket of this device. */
  async function choose(context, ...addresses) {
    for (const address of addresses) {
      const page = await open(context, address);
      await add(page).click();
      await page.waitForTimeout(700);
      await page.close();
    }
  }
  await as(null, "INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) SELECT id, merchant_id, 50, 1 FROM souqak.products WHERE id = ANY($1) ON CONFLICT DO NOTHING", [["chair", "sweater", "perfume"]]);
  const home = who => ask(who, "/api/account/addresses", { key: crypto.randomUUID(), address: {
    country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null, building: null, buildingType: "villa", postalCode: "12345", phone: "0500000000", fullAddress: `The street of ${who}` } });

  // 1. A's page stays open, and B signs in in another tab of the same browser.
  const swap = (context, who) => context.addCookies(cookies.get(who));
  await step("1 another person signs in: nothing of the first one stays", async () => {
    await home("shopper");
    for (const [lang, width] of [["en", 1440], ["ar", 390]]) {
      await fill("shopper", { chair: 2 });
      await fill("vendor", { perfume: 1 });
      // A lower revision than the page has: it must not count as an old answer.
      while (Number((await ask("shopper", api)).revision) <= Number((await ask("vendor", api)).revision)) await put("shopper", "chair", 2);
      const context = await device("shopper", lang, width), page = await open(context);
      await page.getByText("The street of shopper").waitFor();
      assert.equal(await lines(page).count(), 1);
      await swap(context, "vendor");
      await focus(page);
      await until("the first person's products are gone", () => lines(page).count(), 0);
      assert.equal(await page.getByText("The street of shopper").count(), 0, "and the address");
      assert.equal(await badge(page), 0, "and the number in the header");
      const again = alert(page).getByRole("button", { name: lang === "ar" ? "حمّل الصفحة من جديد" : "Load the page again" });
      await again.waitFor();
      await settle(page);
      await shots(page, "other-account", lang, width);
      await healthy(page);
      await again.click();
      await lines(page).locator('a[href="/?product=perfume"]').waitFor();
      assert.equal(await lines(page).count(), 1, "the basket of the person who is signed in now");
      await context.close();
    }
  });
  await step("1 another person signs in: a press never reaches their basket", async () => {
    await fill("twoStores", { chair: 2 });
    await fill("closedStore", { chair: 7 });
    const context = await device("twoStores"), page = await open(context), search = await open(context, lounge);
    await sameRevision("twoStores", "closedStore");
    // The page of the first person knows this very revision.
    await focus(page);
    await focus(search);
    await page.waitForTimeout(500);
    await swap(context, "closedStore");
    const before = await ask("closedStore", api);
    await plus(page).click();
    await page.waitForTimeout(700);
    assert.deepEqual(await ask("closedStore", api), before, "plus wrote into the other person's basket");
    await until("the page is empty", () => lines(page).count(), 0);
    await alert(page).getByText("Another account is signed in on this browser now.").waitFor();
    await add(search).click();
    await search.getByRole("status").getByText("Another account is signed in on this browser now.").waitFor();
    await shot(search, "other-account-search-en-1440", false);
    assert.deepEqual(await ask("closedStore", api), before, "Add wrote into the other person's basket");
    assert.deepEqual(await stored("twoStores"), { chair: 2 });
    await swap(context, "twoStores");
    await focus(page);
    await until("the same person is back", () => lines(page).count(), 1);
    assert.equal((await alert(page).innerText()).trim(), "");
    await context.close();
  });
  await step("1 signed out in another tab: nothing stays", async () => {
    await home("vendor");
    await fill("vendor", { chair: 2 });
    const context = await device("vendor"), page = await open(context);
    await page.getByText("The street of vendor").waitFor();
    await context.clearCookies({ name: cookies.get("vendor")[0].name });
    await focus(page);
    await until("the products are gone", () => lines(page).count(), 0);
    assert.equal(await page.getByText("The street of vendor").count(), 0, "and the address");
    assert.equal(await page.getByText("SAR").count(), 0, "and the sums");
    await alert(page).getByRole("link", { name: "Sign in" }).waitFor();
    await context.close();
  });

  // 2. "Added" is only said when it lies in this account's basket.
  await step("2 a join whose answer was lost, then another person joins", async () => {
    await fill("shopper", {});
    await fill("vendor", {});
    const context = await device(null);
    await choose(context, lounge);
    await swap(context, "shopper");
    const page = await open(context);
    await join(page).waitFor();
    await page.route("**" + api, async route => {
      if (route.request().method() !== "POST") return route.continue();
      await route.fetch();
      await route.abort();
    }, { times: 1 });
    await join(page).click();
    await alert(page).getByText("The connection broke").waitFor();
    assert.equal(await page.getByText("The products were added to your basket.").count(), 0, "nobody confirmed it");
    await join(page).waitFor();
    assert.deepEqual(await stored("shopper"), { chair: 1 });
    await swap(context, "vendor");
    await page.reload({ waitUntil: "networkidle" });
    await join(page).click();
    await until("the products lie in the second person's basket", () => stored("vendor"), { chair: 1 });
    await box(page).waitFor({ state: "hidden" });
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await lines(page).count(), 1);
    assert.equal(await box(page).count(), 0, "and only then this device forgets them");
    await context.close();
  });
  await step("2 a join that the server did not take", async () => {
    await fill("closedStore", {});
    const context = await device(null);
    await choose(context, lounge);
    await swap(context, "closedStore");
    const page = await open(context);
    await page.route("**" + api, route => route.request().method() === "POST" ? route.fulfill({ status: 409, json: { error: "used" } }) : route.continue(), { times: 5 });
    await join(page).click();
    await page.waitForTimeout(900);
    assert.equal(await page.getByText("The products were added to your basket.").count(), 0, "it is not said");
    await page.unroute("**" + api);
    await page.reload({ waitUntil: "networkidle" });
    await join(page).click();
    await until("and nothing was lost", () => stored("closedStore"), { chair: 1 });
    await context.close();
  });

  // 3. One product that cannot join does not keep the others out.
  const combination = (slug, n) => as(null, `INSERT INTO souqak.product_combinations (id, product_id, merchant_id, value_key, price_halalas, original_halalas, currency, on_hand, position)
    SELECT 'v-00000000-0000-4000-8000-' || lpad($2::text, 12, '0'), id, merchant_id, 'x', 300, 300, 'SAR', 5, 1 FROM souqak.products WHERE id = $1`, [slug, String(n)]);
  await step("3 options and an older version do not block the join", async () => {
    for (const [who, lang, width] of [["twoStores", "en", 1440], ["closedStore", "ar", 390]]) {
      await fill(who, { perfume: 1 });
      // The basket holds another product under the name of the perfume, as after a name was given to a new product.
      await as(null, "UPDATE souqak.shopper_items SET product_id = 'sweater' WHERE slug = 'perfume' AND account_id = $1", [people[who].accountId]);
      const context = await device(null, "en");
      await choose(context, lounge, other, "/search?q=musk");
      // Its options come after the guest has chosen it.
      await combination("test-one-product-2", 902);
      await swap(context, who);
      await context.addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
      const page = await open(context), ar = lang === "ar";
      await page.setViewportSize({ width, height: width > 500 ? 1024 : 844 });
      const mine = page.getByRole("region", { name: ar ? "منتجات اخترتها على هذا الجهاز" : "Products chosen on this device" });
      await mine.getByRole("button", { name: ar ? "أضفها إلى سلتي" : "Add them to my basket" }).click();
      await until("the chair joined", async () => (await stored(who)).chair, 1);
      await mine.getByText(ar ? "اختر أولًا اللون أو المقاس" : "Choose an option first").waitFor();
      await mine.getByText(ar ? "منتج تجريبي 2" : "Test product 2", { exact: true }).waitFor();
      await mine.getByText(ar ? "في سلتك نسخة أقدم من هذا المنتج" : "Your basket holds an older version of this product").waitFor();
      await settle(page);
      await shots(page, "join-kept", lang, width);
      await healthy(page);
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(await mine.getByRole("listitem").count(), 2, "both still lie on this device");
      await as(null, "DELETE FROM souqak.product_combinations WHERE product_id = 'test-one-product-2'");
      await context.close();
    }
  });

  // 5. The page shows 2, and another device has put 9.
  await step("5 a press while a refusal is being read", async () => {
    await fill("shopper", { chair: 2 });
    const context = await device("shopper"), page = await open(context);
    await put("shopper", "chair", 9);
    await page.route("**" + api, async route => {
      if (route.request().method() === "GET") await new Promise(done => setTimeout(done, 900));
      await route.continue();
    });
    const refused = page.waitForResponse(answer => answer.request().method() === "POST");
    await plus(page).click();
    await refused;
    await plus(page).click();
    await alert(page).getByText("Your basket changed elsewhere.").waitFor();
    await page.waitForTimeout(1500);
    assert.deepEqual(await stored("shopper"), { chair: 9 }, "the other device's number stays");
    assert.match(await lines(page).first().getByRole("status").innerText(), /9/);
    await context.close();
  });

  // 7. This browser's storage cannot be read.
  await step("7 a guest's basket that cannot be read", async () => {
    for (const [lang, width] of [["en", 1440], ["ar", 390]]) {
      const context = await device(null, lang, width), ar = lang === "ar";
      const shop = await open(context, "/search?q=" + (ar ? encodeURIComponent("كرسي استرخاء") : "lounge"));
      await shop.getByTestId("product-card").getByRole("button", { name: ar ? "أضف إلى السلة" : "Add to basket" }).first().click();
      await shop.waitForTimeout(700);
      await shop.close();
      await context.addInitScript(() => {
        const real = IDBFactory.prototype.open;
        window.broken = true;
        IDBFactory.prototype.open = function (...given) { if (window.broken) throw new DOMException("closed", "UnknownError"); return real.apply(this, given); };
      });
      const page = await open(context), again = alert(page).getByRole("button", { name: ar ? "حاول مرة أخرى" : "Try again" });
      await page.waitForTimeout(500);
      assert.deepEqual([await page.getByText("0.00 SAR").count(), await badge(page), await page.getByRole("heading", { name: ar ? "لا توجد منتجات بعد" : "No products yet" }).count()], [0, 0, 0], "no zero is claimed");
      await again.waitFor();
      await shots(page, "device-unread", lang, width);
      await healthy(page);
      await page.evaluate(() => { window.broken = false; });
      await again.click();
      await until("it is there again", () => lines(page).count(), 1);
      await context.close();
    }
  });

  // From here on one after the other: these change what everybody sees.
  // 4 and 6. The server could not read the basket for the page.
  async function unread(work) {
    await as(null, "ALTER FUNCTION souqak.shopper_basket_availability() RENAME TO away");
    try { return await work(); } finally { await as(null, "ALTER FUNCTION souqak.away() RENAME TO shopper_basket_availability"); }
  }
  await step("4 Add on a page that could not read the basket", async () => {
    await fill("vendor", { chair: 5 });
    const context = await device("vendor"), page = await unread(() => open(context, lounge));
    assert.equal(await badge(page), 0, "the page does not know the basket");
    await add(page).click();
    await until("one more than what was there", () => stored("vendor"), { chair: 6 });
    // It still cannot be read when the press comes.
    const second = await unread(() => open(context, lounge));
    await second.route("**" + api, route => route.request().method() === "GET" ? route.abort() : route.continue());
    await add(second).click();
    await second.getByRole("status").getByText("The basket cannot be reached just now.").waitFor();
    assert.deepEqual(await stored("vendor"), { chair: 6 }, "nothing is written without having read it");
    await context.close();
  });
  await step("6 Try again fails too", async () => {
    await fill("vendor", { chair: 5 });
    for (const [lang, width] of [["en", 1440], ["ar", 390]]) {
      const context = await device("vendor", lang, width), page = await unread(() => open(context));
      const again = alert(page).getByRole("button", { name: lang === "ar" ? "حاول مرة أخرى" : "Try again" });
      await page.route("**" + api, route => route.abort());
      for (let n = 0; n < 2; n++) {
        await again.click();
        await page.waitForTimeout(700);
        assert.deepEqual([await again.count(), await again.isEnabled().catch(() => false)], [1, true], "the button is there again");
      }
      await shots(page, "failed-again", lang, width);
      await page.unroute("**" + api);
      await again.click();
      await until("the basket is here", () => lines(page).count(), 1);
      await context.close();
    }
  });
  // 8. One short answer of the shop.
  await step("8 a product that is missing from one answer stays on the device", async () => {
    const context = await device(null);
    await choose(context, lounge, "/search?q=" + encodeURIComponent("Test product 1"));
    const page = await open(context);
    assert.equal(await lines(page).count(), 2);
    const show = on => as(null, "UPDATE souqak.products SET published = $1 WHERE id LIKE 'test-one-product-%' AND id NOT IN ('test-one-product-11', 'test-one-product-12')", [on]);
    await show(false);
    try {
      await page.reload({ waitUntil: "networkidle" });
      await until("both stay to be seen", () => lines(page).count(), 2);
      assert.equal(await page.getByRole("region", { name: "No longer for sale" }).getByTestId("basket-line").count(), 1);
      await plus(page).click();
      await page.waitForTimeout(700);
    } finally { await show(true); }
    await page.reload({ waitUntil: "networkidle" });
    await until("both are there", () => lines(page).count(), 2);
    assert.equal(await page.getByRole("region", { name: "No longer for sale" }).count(), 0, "and both are for sale");
    // An explicit clear takes everything.
    await page.locator("main").getByRole("button", { name: "Clear all", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Clear all", exact: true }).click();
    await page.getByRole("heading", { name: "No products yet" }).waitFor();
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await lines(page).count(), 0);
    await context.close();
  });

  // Functional's findings. The second press of a double click must not answer a question that nobody has read.
  const press = async (page, at, touch) => touch ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y);
  const middle = async button => { const { x, y, width, height } = await button.boundingBox(); return { x: x + width / 2, y: y + height / 2 }; };
  for (const width of [1440, 390]) await step(`press ${width}: a double click does not go through the question`, async () => {
    const five = { chair: 1, sweater: 1, perfume: 1, "test-one-product-2": 1 };
    await fill("shopper", five);
    await as(null, "UPDATE souqak.products SET published = false WHERE id = 'perfume'");
    try {
      const context = await device("shopper", "en", width), page = await open(context), dialog = page.getByRole("dialog"), touch = width === 390;
      const last = lines(page).filter({ has: page.locator('a[href="/?product=test-one-product-2"]') });
      for (const [what, opener, words] of [
        ["the last minus", last.getByRole("button", { name: "Remove from the basket" }), "Remove"],
        ["Remove of a product that is no longer for sale", lines(page).getByRole("button", { name: "Remove", exact: true }), "Remove"],
        ["Clear all", page.locator("main").getByRole("button", { name: "Clear all", exact: true }), "Clear all"],
      ]) {
        await opener.click();
        const yes = dialog.getByRole("button", { name: words, exact: true });
        await calm(yes);
        const answer = await middle(yes);
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        for (const gap of [0, 100, 300, 500]) {
          await opener.scrollIntoViewIfNeeded();
          await calm(opener);
          await press(page, await middle(opener), touch);
          await page.waitForTimeout(gap);
          await press(page, answer, touch);
          await page.waitForTimeout(400);
          assert.deepEqual(await stored("shopper"), five, `${what} at ${width}: gone after ${gap} ms`);
          assert.equal(await dialog.count(), 1, `${what} at ${width}: the question stays to be read, ${gap} ms`);
          await page.keyboard.press("Escape");
          await dialog.waitFor({ state: "hidden" });
        }
      }
      // And the second press on "Remove" does not reach what lies under the question.
      const first = lines(page).first(), more = first.getByRole("button", { name: "Increase quantity" });
      await last.getByRole("button", { name: "Remove from the basket" }).click();
      const yes = dialog.getByRole("button", { name: "Remove", exact: true });
      await calm(yes);
      await page.evaluate(() => scrollTo(0, 0));
      const [under, answer] = [await middle(more), await middle(yes)];
      await press(page, answer, touch);
      await page.waitForTimeout(90);
      await press(page, under, touch);
      await page.waitForTimeout(700);
      assert.deepEqual(await stored("shopper"), { chair: 1, sweater: 1, perfume: 1 }, `at ${width}: a press went through the closing question`);
      await context.close();
    } finally { await as(null, "UPDATE souqak.products SET published = true WHERE id = 'perfume'"); }
  });

  await step("foreign: a 200 that is not a basket is not a yes, and the next press is sent", async () => {
    await fill("vendor", { chair: 1 });
    const context = await device("vendor"), page = await open(context), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    let real = 1;
    for (const answer of [{ json: {} }, { json: { result: {} } }, { json: { result: "ok" } }, { contentType: "text/html", body: "<html>Welcome to the hotel</html>" }]) {
      await page.route("**" + api, route => route.request().method() === "POST" ? route.fulfill(answer) : route.continue());
      await plus(page).click();
      await alert(page).getByText("may have been saved").waitFor();
      assert.deepEqual(await stored("vendor"), { chair: real });
      await until("the page shows what is saved", () => lines(page).first().locator('[role="status"]').innerText().then(words => words.match(/\d+/)[0]), String(real));
      await page.unroute("**" + api);
      await plus(page).click();
      await until("the next press is sent", () => stored("vendor"), { chair: ++real });
      await page.waitForTimeout(300);
    }
    assert.deepEqual(errors, []);
    await context.close();
  });

  for (const [width, seed] of [[1440, 5], [390, 6]]) await step(`quick ${width}: random quick presses take nothing out without an answer`, async () => {
    const who = width === 390 ? "twoStores" : "closedStore", random = dice(seed), touch = width === 390, context = await device(who, "en", width), seen = [];
    await watch(context);
    const page = await context.newPage(), dialog = page.getByRole("dialog"), main = page.locator("main");
    let losses = [];
    page.on("request", request => {
      if (request.method() !== "POST" || !request.url().endsWith(api)) return;
      const wish = request.postDataJSON().change;
      if (wish.type === "clear" || wish.type === "quantity" && wish.quantity === null) losses.push({ at: Date.now(), what: wish.slug ?? "all" });
    });
    await page.route("**" + api, async route => { const response = await route.fetch(); await new Promise(done => setTimeout(done, 50 + random() * 550)); await route.fulfill({ response }).catch(() => {}); });
    for (let round = 0; round < 3; round++) {
      await as(null, "UPDATE souqak.products SET published = true WHERE id = 'perfume'");
      await fill(who, { chair: 1, sweater: 1, perfume: 1, "test-one-product-2": 1 });
      await as(null, "UPDATE souqak.products SET published = false WHERE id = 'perfume'");
      losses = [];
      await page.goto(origin + "/basket", { waitUntil: "networkidle" });
      const out = lines(page).getByRole("button", { name: "Remove from the basket" }), gone = lines(page).getByRole("button", { name: "Remove", exact: true }), all = main.getByRole("button", { name: "Clear all", exact: true });
      const answers = [];
      for (const [opener, words] of [[out.first(), "Remove"], [all, "Clear all"]]) {
        await opener.click();
        const yes = dialog.getByRole("button", { name: words, exact: true });
        await yes.waitFor();
        const at = await place(yes);
        answers.push(() => at);
        await page.keyboard.press("Escape");
        await page.waitForTimeout(900);
      }
      const minus = async () => place(out.nth(Math.floor(random() * Math.max(1, await out.count()))));
      await pressAround({ page, random, touch, aims: [minus, minus, () => place(gone.first()), () => place(all), () => place(lines(page).first().getByRole("button", { name: "Increase quantity" })), ...answers, ...answers] });
      await page.waitForTimeout(1500);
      seen.push(await asked(page, losses, ["Remove", "Clear all"]));
    }
    await as(null, "UPDATE souqak.products SET published = true WHERE id = 'perfume'");
    console.log("     " + JSON.stringify(seen));
    await context.close();
  });

  /** Enter twice, or held down: the browser then sends it again and again. */
  const enter = async (page, held) => {
    await page.keyboard.down("Enter");
    for (let n = 0; n < (held ? 12 : 1); n++) { await page.waitForTimeout(held ? 35 : 60); if (!held) await page.keyboard.up("Enter"); await page.keyboard.down("Enter"); }
    await page.keyboard.up("Enter");
    await page.waitForTimeout(400);
  };
  await step("enter: pressed twice or held, it answers no question", async () => {
    const all = { chair: 1, sweater: 1, perfume: 1 };
    await fill("shopper", all);
    const context = await device("shopper"), page = await open(context), dialog = page.getByRole("dialog");
    const minus = lines(page).first().getByRole("button", { name: "Remove from the basket" }), clear = page.locator("main").getByRole("button", { name: "Clear all", exact: true });
    for (const [what, opener] of [["the last minus", minus], ["Clear all", clear]]) for (const held of [false, true]) {
      if (await dialog.count()) { await page.keyboard.press("Escape"); await dialog.waitFor({ state: "hidden" }); }
      await opener.focus();
      await enter(page, held);
      assert.deepEqual(await stored("shopper"), all, `${what}, ${held ? "held" : "twice"}`);
    }
    if (await dialog.count()) await page.keyboard.press("Escape");
    // The answer itself, held: what was asked for goes, and nothing else.
    await minus.click();
    await dialog.getByRole("button", { name: "Remove", exact: true }).focus();
    await page.waitForTimeout(900);
    await enter(page, true);
    await until("one is gone", async () => Object.keys(await stored("shopper")).length, 2);
    await page.waitForTimeout(500);
    assert.deepEqual([Object.keys(await stored("shopper")).length, await dialog.count()], [2, 0]);
    await context.close();
  });

  // "Add them to my basket" becomes "Remove them from this device" in the same place when none of them could be added.
  for (const how of ["click", "tap", "enter"]) await step(`device ${how}: a second press on Add does not remove them from the device`, async () => {
    const who = { click: "closedStore", tap: "twoStores", enter: "vendor" }[how], touch = how === "tap";
    await fill(who, {});
    const context = await device(null, "en", touch ? 390 : 1440);
    await choose(context, other);
    await combination("test-one-product-2", { click: 911, tap: 912, enter: 913 }[how]).catch(() => {});
    await swap(context, who);
    const page = await open(context), gone = box(page).getByRole("button", { name: "Remove them from this device" });
    for (const gap of how === "enter" ? [0, 200, "held"] : [0, 100, 300]) {
      await join(page).waitFor();
      await join(page).scrollIntoViewIfNeeded();
      await calm(join(page));
      const at = await middle(join(page));
      if (how === "enter") { await join(page).focus(); await page.keyboard.down("Enter"); if (gap !== "held") await page.keyboard.up("Enter"); } else await press(page, at, touch);
      await gone.waitFor();
      if (gap === "held") await enter(page, true);
      else { await page.waitForTimeout(gap); if (how === "enter") await page.keyboard.press("Enter"); else await press(page, at, touch); }
      await page.waitForTimeout(500);
      assert.equal(await box(page).count(), 1, `removed without a question, ${gap} after the button changed`);
      await page.reload({ waitUntil: "networkidle" });
    }
    // Pressed on purpose it does remove them, after a question.
    await join(page).click();
    await gone.click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
    await box(page).waitFor({ state: "hidden" });
    await context.close();
    // The other cases choose this product without options.
    await as(null, "DELETE FROM souqak.product_combinations WHERE product_id = 'test-one-product-2'");
  });
  for (const width of [1440, 390]) await step(`later ${width}: a second press on Not now reaches nothing below it`, async () => {
    const who = width === 390 ? "twoStores" : "closedStore", all = { chair: 3, sweater: 3, perfume: 3 };
    await fill(who, all);
    const context = await device(null, "en", width);
    await choose(context, other);
    await swap(context, who);
    const page = await open(context), later = box(page).getByRole("button", { name: "Not now" });
    const state = () => page.evaluate(() => [document.querySelectorAll("dialog[open]").length, location.pathname + location.search, ...[...document.querySelectorAll("main input")].map(input => input.checked)]);
    await later.waitFor();
    const before = await state();
    for (const gap of [60, 250]) {
      await later.scrollIntoViewIfNeeded();
      await calm(later);
      const at = await middle(later);
      // The worst place: a button of the basket comes to lie exactly under the finger.
      await press(page, at, width === 390);
      await box(page).waitFor({ state: "hidden" });
      const under = await middle(lines(page).first().getByRole("button", { name: "Decrease quantity" }));
      await page.waitForTimeout(gap);
      await press(page, under.y > 0 && under.y < page.viewportSize().height ? under : at, width === 390);
      await page.waitForTimeout(500);
      assert.deepEqual([await stored(who), await state()], [all, before], `${gap} ms`);
      await page.reload({ waitUntil: "networkidle" });
    }
    await context.close();
  });
  // More than two: the first one closes the box, and none of the others may reach what comes to lie there, however long they go on.
  for (const width of [1440, 390]) await step(`later run ${width}: six quick presses on Not now reach nothing below it, and one after a pause does`, () => patient(async () => {
    const who = width === 390 ? "twoStores" : "closedStore", touch = width === 390;
    await fill(who, { chair: 3 });
    const context = await device(null, "en", width);
    try {
      await choose(context, other);
      await swap(context, who);
      const page = await open(context), later = box(page).getByRole("button", { name: "Not now" });
      await later.scrollIntoViewIfNeeded();
      await calm(later);
      const at = await middle(later);
      // The worst place: "+" comes to lie exactly under the finger.
      await page.addStyleTag({ content: `main:not(:has(#device-title)) [aria-label="Increase quantity"] { position: fixed; z-index: 9; left: ${at.x - 40}px; top: ${at.y - 25}px; width: 80px; height: 50px; }` });
      await timed(page);
      for (let n = 0; n < 6; n++) { if (n) await page.waitForTimeout(230); await press(page, at, touch); }
      await page.waitForTimeout(700);
      const found = await stored(who);
      await wasDouble(page, found.chair !== 3, 6);
      assert.deepEqual([found, await box(page).count()], [{ chair: 3 }, 0], "the run went on to what lay below");
      await page.waitForTimeout(900);
      await press(page, at, touch);
      await until("a press on purpose counts", () => stored(who), { chair: 4 });
    } finally { await context.close(); }
  }));

  // Code Review's gaps.
  await step("gap gone: products that left the shop leave the device only after a question", async () => {
    await fill("closedStore", {});
    const context = await device(null);
    await choose(context, other);
    await as(null, "UPDATE souqak.products SET published = false WHERE id = 'test-one-product-2'");
    try {
      await swap(context, "closedStore");
      const page = await open(context), dialog = page.getByRole("dialog"), gone = box(page).getByRole("button", { name: "Remove them from this device" });
      await gone.click();
      await page.waitForTimeout(400);
      assert.deepEqual([await box(page).count(), await dialog.count()], [1, 1], "removed without a question");
      await dialog.getByText("1 item. This cannot be undone.").waitFor();
      assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), "No, keep it");
      await shot(page, "device-question-en-1440", false);
      await healthy(page);
      await dialog.getByRole("button", { name: "No, keep it" }).click();
      await page.reload({ waitUntil: "networkidle" });
      await gone.click();
      await dialog.getByRole("button", { name: "Remove", exact: true }).click();
      await box(page).waitFor({ state: "hidden" });
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(await box(page).count(), 0);
    } finally { await as(null, "UPDATE souqak.products SET published = true WHERE id = 'test-one-product-2'"); }
    await context.close();
  });
  for (const key of ["Enter", "Space"]) await step(`gap key ${key}: no question of the basket is answered by a second or held key`, async () => {
    const all = { chair: 1, sweater: 1 };
    await fill("vendor", all);
    const context = await device(null);
    await choose(context, other);
    await as(null, "UPDATE souqak.products SET published = false WHERE id = 'test-one-product-2'");
    try {
      await swap(context, "vendor");
      const page = await open(context, lounge), dialog = page.getByRole("dialog");
      // Loaded in full, and drawn by the browser itself after another page.
      for (const drawn of [false, true]) {
        if (drawn) { await page.goto(origin + lounge, { waitUntil: "networkidle" }); await page.evaluate(() => { window.same = true; window.next.router.push("/basket"); }); }
        else await page.goto(origin + "/basket", { waitUntil: "networkidle" });
        await box(page).waitFor();
        assert.equal(await page.evaluate(() => !!window.same), drawn, "the way there");
        for (const [what, opener] of [["the last minus", lines(page).first().getByRole("button", { name: "Remove from the basket" })],
          ["Clear all", page.locator("main").getByRole("button", { name: "Clear all", exact: true })], ["this device", box(page).getByRole("button", { name: "Remove them from this device" })]]) for (const held of [false, true]) {
          await page.waitForTimeout(900);
          await opener.focus();
          for (let n = 0; n < (held ? 25 : 2); n++) { await page.keyboard.down(key); if (!held) await page.keyboard.up(key); await page.waitForTimeout(held ? 35 : 150); }
          if (held) await page.keyboard.up(key);
          await page.waitForTimeout(300);
          assert.deepEqual([await stored("vendor"), await box(page).count()], [all, 1], `${what}, ${held ? "held" : "twice"}, ${drawn ? "drawn" : "loaded"}`);
          if (await dialog.count()) {
            assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), "No, keep it", what);
            await page.keyboard.press("Escape");
            await dialog.waitFor({ state: "hidden" });
          }
        }
      }
    } finally { await as(null, "UPDATE souqak.products SET published = true WHERE id = 'test-one-product-2'"); }
    await context.close();
  });
  await step("gap part: only what the join did not take is asked about and removed", async () => {
    await fill("twoStores", {});
    const context = await device(null);
    await choose(context, lounge, other);
    await combination("test-one-product-2", 921);
    try {
      await swap(context, "twoStores");
      const page = await open(context), dialog = page.getByRole("dialog"), gone = box(page).getByRole("button", { name: "Remove them from this device" });
      await page.route("**" + api, async route => { const response = await route.fetch(); await new Promise(done => setTimeout(done, 600)); await route.fulfill({ response }).catch(() => {}); });
      await join(page).click();
      await gone.waitFor();
      await gone.click();
      await page.waitForTimeout(400);
      assert.deepEqual([await box(page).count(), await dialog.count()], [1, 1], "removed without a question");
      await dialog.getByText("Test product 2", { exact: true }).waitFor();
      await dialog.getByRole("button", { name: "Remove", exact: true }).click();
      await box(page).waitFor({ state: "hidden" });
      assert.deepEqual(await stored("twoStores"), { chair: 1 }, "what joined stays in the basket");
    } finally { await as(null, "DELETE FROM souqak.product_combinations WHERE product_id = 'test-one-product-2'"); }
    await context.close();
  });
  await step("gap clear: what another device added under the question is not cleared", async () => {
    await fill("vendor", { chair: 1 });
    const context = await device("vendor"), page = await open(context), dialog = page.getByRole("dialog");
    const clear = page.locator("main").getByRole("button", { name: "Clear all", exact: true }), yes = dialog.getByRole("button", { name: "Clear all", exact: true });
    await clear.click();
    await put("vendor", "sweater", 1);
    await focus(page);
    await until("the page shows it", () => page.getByTestId("basket-line").count(), 2);
    await yes.click();
    await page.waitForTimeout(700);
    assert.deepEqual(await stored("vendor"), { chair: 1, sweater: 1 }, "cleared unseen");
    await alert(page).getByText("Your basket changed elsewhere.").waitFor();
    // What this page itself is still saving when the question opens does not stop it.
    await page.route("**" + api, async route => { const response = await route.fetch(); await new Promise(done => setTimeout(done, 600)); await route.fulfill({ response }).catch(() => {}); });
    await plus(page).click();
    await clear.click();
    await yes.click();
    await until("all are gone", () => stored("vendor"), {});
    await context.close();
  });
  await step("gap clear guest: what another tab added under the question is not cleared", async () => {
    const context = await device(null);
    await choose(context, lounge);
    const page = await open(context), dialog = page.getByRole("dialog"), clear = page.locator("main").getByRole("button", { name: "Clear all", exact: true }), yes = dialog.getByRole("button", { name: "Clear all", exact: true });
    await clear.click();
    await choose(context, other);
    await focus(page);
    await until("the page shows it", () => lines(page).count(), 2);
    await yes.click();
    await page.waitForTimeout(700);
    assert.equal(await lines(page).count(), 2, "cleared unseen");
    await alert(page).getByText("Your basket changed elsewhere.").waitFor();
    await clear.click();
    await yes.click();
    await page.getByRole("heading", { name: "No products yet" }).waitFor();
    await context.close();
  });
  await step("gap box: a double click on + while the box of this device arrives joins nothing", () => patient(async () => {
    await fill("shopper", { chair: 1 });
    const context = await device(null);
    await choose(context, other);
    await swap(context, "shopper");
    const page = await open(context);
    await join(page).waitFor();
    const { x, y } = await middle(join(page));
    let free;
    const gate = new Promise(done => { free = done; });
    await page.route("**/listings?**", async route => { await gate; await route.continue(); });
    await page.reload({ waitUntil: "load" });
    await lines(page).first().waitFor();
    // The worst place: "+" lies exactly where "Add them" comes.
    await page.addStyleTag({ content: `main:not(:has(#device-title)) [aria-label="Increase quantity"] { position: fixed; z-index: 9; left: ${x - 40}px; top: ${y - 25}px; width: 80px; height: 50px; }` });
    await page.waitForTimeout(500);
    await timed(page);
    await page.mouse.click(x, y);
    free();
    await join(page).waitFor();
    await page.waitForTimeout(60);
    await page.mouse.click(x, y);
    await page.waitForTimeout(900);
    await wasDouble(page, await join(page).count() === 0).catch(async error => { await context.close(); throw error; });
    assert.deepEqual([await stored("shopper"), await box(page).count()], [{ chair: 2 }, 1]);
    // And on purpose it joins.
    await join(page).click();
    await until("it joined", () => stored("shopper"), { chair: 2, "test-one-product-2": 1 });
    await context.close();
  }));
  await step("gap rows: a double click while the rows move up changes no other product, and quick presses on + all count", async () => {
    await fill("closedStore", { chair: 1, sweater: 1, perfume: 1 });
    const context = await device("closedStore"), page = await open(context), slug = async n => (await lines(page).nth(n).locator('a[href^="/?product="]').first().getAttribute("href")).split("=")[1];
    const [first, second] = [await slug(0), await slug(1)], tick = lines(page).first().getByRole("checkbox");
    await put("closedStore", first, null);
    let free;
    const gate = new Promise(done => { free = done; });
    await page.route("**" + api, async route => { await gate; await route.continue(); }, { times: 1 });
    await focus(page);
    const at = await middle(tick);
    await page.mouse.click(at.x, at.y);
    free();
    await until("the row left", () => lines(page).count(), 2);
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(300);
    assert.equal(await slug(0), second);
    assert.equal(await tick.isChecked(), true, "the second press changed the next product");
    await page.waitForTimeout(600);
    const more = await middle(plus(page));
    for (let n = 0; n < 5; n++) { await page.mouse.click(more.x, more.y); await page.waitForTimeout(90); }
    await until("each one counts", async () => (await stored("closedStore"))[second], 6);
    await context.close();
  });

  /** From now on every click that the page takes, with its product. */
  const heard = page => page.evaluate(() => { window.pressed = []; document.addEventListener("click", ({ target }) => window.pressed.push([target.closest("button,a,label")?.getAttribute("aria-label") ?? target.closest("button,a,label")?.tagName ?? target.tagName, target.closest("li")?.querySelector("h3")?.id].join(" of "))); });
  // A notice above the products comes with a refused press and leaves with the next good one, and the products move under the pointer.
  for (const width of [1440, 390]) for (const count of [2, 4]) await step(`gap notice ${width}: ${count} quick presses on + while a notice comes or goes press that button only`, async () => {
    const context = await device("closedStore", "en", width), wrong = [];
    for (const way of ["comes", "goes"]) for (const gap of [200, 400]) await patient(async () => {
      await fill("closedStore", { chair: 1, sweater: 1, perfume: 1 });
      const page = await open(context), notice = () => alert(page).locator("p").count();
      try {
        if (way === "goes") { await page.route("**" + api, route => route.abort(), { times: 1 }); await plus(page).click(); await until("a notice", notice, 1); }
        await page.waitForTimeout(1000);
        if (way === "comes") await page.route("**" + api, route => route.abort(), { times: 1 });
        const at = await middle(plus(page));
        await timed(page);
        await heard(page);
        await page.mouse.click(at.x, at.y);
        let moved = 0;
        for (let n = 1; n < count; n++) {
          await page.waitForTimeout(gap);
          if (n === 1) moved = Math.round((await middle(plus(page))).y - at.y);
          await page.mouse.click(at.x, at.y);
        }
        await page.waitForTimeout(700);
        const pressed = await page.evaluate(() => window.pressed), other = pressed.filter(x => x !== pressed[0]);
        await wasDouble(page, other.length, count);
        console.log(`     ${way}, ${gap} ms: moved ${moved}, pressed ${pressed.join(", ")}`);
        if (other.length) wrong.push(`${way} ${gap}`);
        if (!moved) wrong.push(`${way} ${gap}: nothing moved`);
      } finally { await page.close(); }
    });
    assert.deepEqual(wrong, []);
    await context.close();
  });
  // The next product comes to exactly the same place, so a third press would be the second one on ITS button.
  for (const gap of [150, 250, 400]) await step(`gap burst ${gap}: four quick presses while a row goes reach no other product`, () => patient(async () => {
    await fill("closedStore", { chair: 1, sweater: 1, perfume: 1 });
    const context = await device("closedStore"), page = await open(context);
    try {
      const first = (await lines(page).first().locator('a[href^="/?product="]').first().getAttribute("href")).split("=")[1];
      await put("closedStore", first, null);
      let free;
      const gate = new Promise(done => { free = done; });
      await page.route("**" + api, async route => { await gate; await route.continue(); }, { times: 1 });
      await focus(page);
      const at = await middle(lines(page).first().getByRole("checkbox"));
      await page.waitForTimeout(900);
      await timed(page);
      await heard(page);
      await page.mouse.click(at.x, at.y);
      free();
      await until("the row left", () => lines(page).count(), 2);
      for (let n = 0; n < 3; n++) { if (n) await page.waitForTimeout(gap); await page.mouse.click(at.x, at.y); }
      await page.waitForTimeout(500);
      const pressed = await page.evaluate(() => window.pressed), other = pressed.filter(x => !x.endsWith(first));
      await wasDouble(page, other.length, 4);
      console.log(`     pressed ${pressed.join(", ")}`);
      assert.deepEqual(other, [], "a press reached the next product");
      // After a pause it is a press on purpose.
      await page.waitForTimeout(900);
      await page.mouse.click(at.x, at.y);
      await page.waitForTimeout(200);
      assert.ok((await page.evaluate(() => window.pressed)).some(x => !x.endsWith(first)), "a press on purpose counts");
    } finally { await context.close(); }
  }));

  await step("keyboard: its place is kept after Remove, Clear all, Add and at 99", async () => {
    await as(null, "UPDATE inventory.stock SET on_hand = 500 WHERE product_id = 'chair'");
    await fill("vendor", { chair: 98 });
    const context = await device("vendor"), page = await open(context), shop = await open(context, lounge);
    const place = tab => tab.evaluate(() => { const at = document.activeElement; return at === document.body ? "nowhere" : at.getAttribute("aria-label") ?? at.innerText; });
    await plus(page).focus();
    await page.keyboard.press("Enter");
    await until("99", () => stored("vendor"), { chair: 99 });
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
    assert.equal(await place(page), "Increase quantity", "at 99");
    assert.equal(await plus(page).getAttribute("aria-disabled"), "true");
    assert.deepEqual(await stored("vendor"), { chair: 99 });
    await put("vendor", "chair", 98);
    await focus(shop);
    await until("98", async () => (await stored("vendor")).chair, 98);
    await shop.waitForTimeout(400);
    await add(shop).focus();
    await shop.keyboard.press("Enter");
    await until("99 again", () => stored("vendor"), { chair: 99 });
    await shop.waitForTimeout(300);
    assert.equal(await place(shop), "Add to basket", "on the search page at 99");
    await fill("vendor", { chair: 1, sweater: 1 });
    // Going back to this tab, as a person must before a key can reach it. Behind the other tab Chrome draws it once a second
    // only, so the question was not on the screen yet when the key came, and the page rightly did not take it.
    await page.bringToFront();
    await focus(page);
    await until("two products", () => lines(page).count(), 2);
    // A key counts once the change is on the screen.
    await page.waitForTimeout(300);
    const title = /^Your basket/;
    await lines(page).first().getByRole("button", { name: "Remove from the basket" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).focus();
    await page.waitForTimeout(900);
    await page.keyboard.press("Enter");
    await until("one is gone", () => lines(page).count(), 1);
    await page.waitForTimeout(500);
    assert.match(await place(page), title, "after Remove");
    // Right after a question closes a key needs 0.8 s after the one before it. Nobody walks to another button faster than that.
    await page.waitForTimeout(400);
    await page.locator("main").getByRole("button", { name: "Clear all", exact: true }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("dialog").getByRole("button", { name: "Clear all", exact: true }).focus();
    await page.waitForTimeout(900);
    await page.keyboard.press("Enter");
    await until("all are gone", () => lines(page).count(), 0);
    await page.waitForTimeout(500);
    assert.match(await place(page), title, "after Clear all");
    await context.close();
    // Joining, and trying again.
    await fill("vendor", {});
    const guest = await device(null);
    await choose(guest, lounge);
    await swap(guest, "vendor");
    const joined = await open(guest);
    await join(joined).focus();
    await joined.keyboard.press("Enter");
    await box(joined).waitFor({ state: "hidden" });
    await joined.waitForTimeout(500);
    assert.match(await place(joined), title, "after joining");
    const lost = await unread(() => open(guest)), again = alert(lost).getByRole("button", { name: "Try again" });
    await lost.route("**" + api, async route => { await new Promise(done => setTimeout(done, 300)); await route.abort(); }, { times: 1 });
    await again.focus();
    await lost.keyboard.press("Enter");
    await lost.waitForTimeout(900);
    assert.equal(await place(lost), "Try again", "after a try that failed");
    await lost.keyboard.press("Enter");
    await until("the basket is here", () => lines(lost).count(), 1);
    await lost.waitForTimeout(500);
    assert.match(await place(lost), title, "after a try that worked");
    await guest.close();
  });

  await step("said: nothing is said before it is saved", async () => {
    /** Everything the page has ever said since now. */
    const listen = page => page.evaluate(() => {
      window.heard = [];
      new MutationObserver(() => { for (const at of document.querySelectorAll('[role="status"], [role="alert"]')) if (at.textContent.trim()) window.heard.push(at.textContent.trim()); })
        .observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    const heard = async (page, words) => (await page.evaluate(() => window.heard)).some(text => text.includes(words));
    const take = async (page, all) => {
      if (all) await page.locator("main").getByRole("button", { name: "Clear all", exact: true }).click();
      else await lines(page).first().getByRole("button", { name: "Remove from the basket" }).click();
      await page.getByRole("dialog").getByRole("button", { name: all ? "Clear all" : "Remove", exact: true }).click();
    };
    for (const all of [false, true]) {
      const words = all ? "The basket is empty now." : "Removed from the basket: ";
      await fill("twoStores", { chair: 1, sweater: 1 });
      const context = await device("twoStores"), page = await open(context);
      await listen(page);
      await page.route("**" + api, route => route.request().method() === "POST" ? route.abort() : route.continue(), { times: 1 });
      await take(page, all);
      await alert(page).getByText("The connection broke").waitFor();
      await page.waitForTimeout(500);
      assert.equal(await lines(page).count(), 2, "both are still there");
      assert.equal(await heard(page, words), false, `"${words}" although the connection broke`);
      // A slow answer: it is said when it is true.
      await page.route("**" + api, async route => { if (route.request().method() === "POST") await new Promise(done => setTimeout(done, 900)); await route.continue(); });
      await take(page, all);
      await page.waitForTimeout(500);
      assert.equal(await heard(page, words), false, `"${words}" before the answer`);
      await until("then it is said", () => heard(page, words), true);
      assert.deepEqual(Object.keys(await stored("twoStores")).length, all ? 0 : 1);
      await context.close();
    }
    // The same for a guest whose browser stops saving.
    const context = await device(null);
    await context.addInitScript(() => {
      const real = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (...given) { if (window.broken) throw new DOMException("closed", "UnknownError"); return real.apply(this, given); };
    });
    await choose(context, lounge);
    for (const [address, act, words] of [["/basket", take, "Removed from the basket: "], [lounge, page => add(page).click(), "Added to the basket"]]) {
      const page = await open(context, address);
      await listen(page);
      await page.evaluate(() => { window.broken = true; });
      await act(page);
      await until("that it could not be saved", () => heard(page, "This could not be saved on this device."), true);
      await page.waitForTimeout(300);
      assert.equal(await heard(page, words), false, `a guest: "${words}" although nothing was saved`);
      await page.close();
    }
    await context.close();
  });

  await step("left: a guest's product that left the shop", async () => {
    const context = await device(null), one = "/search?q=" + encodeURIComponent("Test product 1");
    await choose(context, lounge, one);
    const slug = await (async () => { const page = await open(context); const [, name] = (await lines(page).filter({ hasText: "Test product" }).locator('a[href^="/?product="]').first().getAttribute("href")).split("="); await page.close(); return name; })();
    const show = on => as(null, "UPDATE souqak.products SET published = $2 WHERE slug = $1", [slug, on]);
    await show(false);
    for (const [lang, width] of [["en", 1440], ["ar", 390]]) {
      await context.addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
      const page = await open(context), ar = lang === "ar";
      await page.setViewportSize({ width, height: width > 500 ? 1024 : 844 });
      const gone = page.getByRole("region", { name: ar ? "لم تعد معروضة للبيع" : "No longer for sale" });
      await until(`it is told (${lang})`, () => gone.getByTestId("basket-line").count(), 1);
      await gone.getByText(ar ? "لا تدخل في الإجمالي." : "Not in the total.", { exact: true }).waitFor();
      assert.equal(await page.locator('a[href="/basket"] .badge').first().innerText(), "2");
      await settle(page);
      await shots(page, "guest-left", lang, width);
      await healthy(page);
      await page.close();
    }
    await context.addCookies([{ name: "souqak-lang", value: "en", url: origin }]);
    const shop = await open(context, lounge);
    assert.equal(await shop.locator('a[href="/basket"] .badge').first().innerText(), "2", "the same number on every page");
    // Before joining an account.
    await fill("closedStore", {});
    const joining = await open(context);
    await swap(context, "closedStore");
    await joining.reload({ waitUntil: "networkidle" });
    await box(joining).getByText("Other products are no longer for sale").waitFor();
    await join(joining).click();
    await until("the other one joined", () => stored("closedStore"), { chair: 1 });
    await box(joining).getByText("They are no longer for sale, so they cannot be added to your basket.").waitFor();
    await context.clearCookies({ name: cookies.get("closedStore")[0].name });
    // It leaves only when the person says so.
    const page = await open(context);
    assert.equal(await lines(page).count(), 1);
    await lines(page).getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByRole("heading", { name: "No products yet" }).waitFor();
    await show(true);
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await lines(page).count(), 0);
    await context.close();
  });

  await step("many: joining 120 products does not ask for the list again and again", async () => {
    await as(null, `INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar, description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      SELECT 'many-' || n, merchant_id, 'many-' || n, true, 'منتج ' || n, 'Many ' || n, description_ar, description_en, category, brand, 100, 100, 4, store_label, 1 FROM souqak.products, generate_series(1, 120) n WHERE id = 'chair'`);
    await fill("shopper", {});
    const context = await device(null), page = await open(context);
    await page.evaluate(() => new Promise((done, fail) => {
      const request = indexedDB.open("souqak.demo.v1", 1);
      request.onerror = fail;
      request.onsuccess = () => {
        const work = request.result.transaction("guest", "readwrite");
        work.objectStore("guest").put(JSON.stringify({ items: Object.fromEntries(Array.from({ length: 120 }, (_, i) => ["many-" + (i + 1), 1])), saved: [], revision: "x" }), "souqak.demo.v1");
        work.oncomplete = () => { request.result.close(); done(); };
      };
    }));
    await swap(context, "shopper");
    await page.reload({ waitUntil: "networkidle" });
    let asked = 0;
    page.on("request", request => { if (request.url().includes("/listings")) asked++; });
    await join(page).click();
    await until("the first hundred", async () => Object.keys(await stored("shopper")).length, 100);
    await page.waitForLoadState("networkidle");
    await until("the rest is offered", () => box(page).getByRole("listitem").count(), 20);
    await join(page).click();
    await until("all", async () => Object.keys(await stored("shopper")).length, 120);
    await box(page).waitFor({ state: "hidden" });
    assert.ok(asked <= 3, `${asked} requests for the list`);
    await context.close();
    await as(null, "UPDATE souqak.products SET published = false WHERE id LIKE 'many-%'");
  });

  await step("number: the same on the dashboard when only the public list is missing", async () => {
    await fill("vendor", { chair: 2, perfume: 3, sweater: 4 });
    await as(null, "UPDATE souqak.products SET published = false WHERE id = 'perfume'");
    const real = await globalThis.souqakDatabase, context = await device("vendor");
    let stopped = 0;
    globalThis.souqakDatabase = Promise.resolve({ ...real, query(person, sql, ...rest) {
      if (person === null && /public_catalog/.test(sql)) { stopped++; return Promise.reject(Error("the list is away")); }
      return real.query(person, sql, ...rest);
    } });
    try {
      const page = await open(context, "/vendor/products");
      assert.ok(stopped, "the list was missing");
      assert.equal(await page.locator('a[href="/basket"] .badge').first().innerText(), "9");
    } finally {
      globalThis.souqakDatabase = Promise.resolve(real);
      await as(null, "UPDATE souqak.products SET published = true WHERE id = 'perfume'");
    }
    const page = await open(context, "/vendor/products");
    assert.equal(await page.locator('a[href="/basket"] .badge').first().innerText(), "9", "and with the list");
    await context.close();
  });

  await browser.close();
  if (!ran) throw Error("No case has such a name: " + wanted);
  if (failures.length) throw Error(`${failures.length} failed: ${failures.join(", ")}`);
}
