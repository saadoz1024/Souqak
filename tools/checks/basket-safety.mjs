// The basket when something goes wrong: another person in another tab, lost answers, options, short lists.
//   npm run build && node tools/app-local.mjs 3150 tools/checks/basket-safety.mjs
// Each case failed on 4853aa8e. With SOUQAK_SHOTS=<folder> it also keeps pictures there.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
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
  async function healthy(page) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id + ": " + v.nodes[0].target), []);
  }
  const focus = page => page.evaluate(() => dispatchEvent(new Event("focus")));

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
      await shot(page, `other-account-${lang}-${width}`);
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
      await fill(who, { sweater: 1 });
      // The basket holds another product under the name of the sweater, as after a name was given to a new product.
      await as(null, "UPDATE souqak.shopper_items SET product_id = 'perfume' WHERE slug = 'sweater' AND account_id = $1", [people[who].accountId]);
      const context = await device(null, "en");
      await choose(context, lounge, other, "/search?q=sweater");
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
      await shot(page, `join-kept-${lang}-${width}`);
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
      await shot(page, `device-unread-${lang}-${width}`);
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
      await shot(page, `failed-again-${lang}-${width}`);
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
      await until("the page knows one of them", () => lines(page).count(), 1);
      await plus(page).click();
      await page.waitForTimeout(700);
    } finally { await show(true); }
    await page.reload({ waitUntil: "networkidle" });
    await until("both are there", () => lines(page).count(), 2);
    // An explicit clear takes everything.
    await page.locator("main").getByRole("button", { name: "Clear all", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Clear all", exact: true }).click();
    await page.getByRole("heading", { name: "No products yet" }).waitFor();
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await lines(page).count(), 0);
    await context.close();
  });

  await browser.close();
  if (!ran) throw Error("No case has such a name: " + wanted);
  if (failures.length) throw Error(`${failures.length} failed: ${failures.join(", ")}`);
}
