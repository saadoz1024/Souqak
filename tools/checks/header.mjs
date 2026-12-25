// The header's windows (W002 to W010) in a real browser, on real rows: languages, categories, search, basket, bell and account.
//   node tools/app-local.mjs 3180 tools/checks/header.mjs
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_PART=windows or steps runs one half, so that both can run side by side.
// SOUQAK_STEPS=<words> runs only the steps with these words in their name.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, part = process.env.SOUQAK_PART, wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
const basketApi = "/api/shopper/basket", searchApi = "/api/account/searches", unreadApi = "/api/notifications/unread";

export default async function check({ origin, as, addPerson }) {
  if (out) mkdirSync(out, { recursive: true });
  const browser = await launch(), failures = [];
  let ran = 0;
  async function step(name, work) {
    if (!wanted.test(name)) return;
    ran++;
    const devices = [];
    try { await work(async (...how) => { const one = await open(...how); devices.push(one.context); return one; }); console.log("ok   " + name); }
    catch (error) {
      failures.push(name);
      console.log(`FAIL ${name}\n     ${error.message.split("\n").slice(0, 6).join("\n     ")}\n     ${error.stack.match(/header\.mjs:\d+/g)?.slice(0, 3).join(" ")}`);
    } finally { await Promise.all(devices.map(one => one.close())); }
  }
  /** At most four pages at once: the app, its database and this check share one processor. */
  async function together(works) {
    await Promise.all([1, 2, 3, 4].map(async () => { for (let work; (work = works.shift());) await work(); }));
  }

  const headers = { Origin: origin };
  /** A device of its own. `person` signs in on it, null is a guest. `before` runs between that and the page. */
  async function open(person, { path = "/search", lang = "en", width = 1440, before } = {}) {
    const phone = width < 500;
    const context = await browser.newContext({ viewport: { width, height: phone ? 844 : 1024 }, reducedMotion: "reduce", ...(phone && { isMobile: true, hasTouch: true }) });
    context.setDefaultTimeout(10_000);
    await context.addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
    if (person) await signIn(context, person);
    await before?.();
    const page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(origin + path, { waitUntil: "load", timeout: 60_000 });
    await settle(page);
    const header = page.locator("header.store-header"), t = (ar, en) => lang === "ar" ? ar : en;
    const button = (ar, en) => header.getByRole("button", { name: new RegExp("^" + t(ar, en)) });
    const sheet = (ar, en) => header.getByRole("dialog", { name: t(ar, en), exact: true });
    /** `field`: the keyboard stays in it. `menu`: the keyboard stays on its button. `close`: the window has a button for it. */
    const windows = {
      language: { on: button("اختر اللغة", "Choose a language"), sheet: sheet("اختر اللغة", "Choose a language") },
      categories: { on: button("الفئة: ", "Category: "), sheet: sheet("الفئات", "Categories"), close: true },
      search: { on: header.getByRole("combobox", { name: t("البحث", "Search"), exact: true }), sheet: sheet("سجل البحث", "Search history"), field: true },
      basket: { on: button("السلة", "Cart"), sheet: sheet("عربة التسوق", "Shopping cart"), close: true },
      bell: { on: button("الإشعارات", "Notifications"), sheet: sheet("إشعار", "Notifications"), close: true },
      ...(person && { account: { on: button("قائمة الحساب", "Account menu"), sheet: header.locator("#account-panel"), menu: true } }),
    };
    return { page, context, header, windows, errors, width, lang, phone, t,
      press: target => phone ? target.tap() : target.click(),
      shot: name => out && page.screenshot({ path: `${out}/${name}-${lang}-${width}.png` }) };
  }
  async function signIn(context, { email, password }) {
    const answer = await context.request.post(origin + "/api/account/sign-in", { headers, data: { email, password } });
    assert.ok(answer.ok(), "the test person signs in: " + answer.status());
  }
  /** What the server says to the account of this device, not what the window shows. */
  async function server(context, path, account, body) {
    const how = { headers: { ...headers, ...(account && { "X-Souqak-Account": account }) } };
    const answer = await (body ? context.request.post(origin + path, { ...how, data: body }) : context.request.get(origin + path, how)).then(one => one.json());
    return answer.result ?? answer;
  }
  /** Presses do not count for a moment after something closed (question.ts), and a person is not that fast. */
  const calm = page => page.waitForFunction(() => !document.documentElement.hasAttribute("data-hold"));
  const has = target => target.evaluate(one => one.contains(document.activeElement));
  const lost = (page, address) => page.route(address, route => route.abort());
  const until = async (what, read, wish) => {
    let last;
    for (let n = 0; n < 60 && (last = await read()) !== wish; n++) await new Promise(done => setTimeout(done, 100));
    assert.equal(last, wish, what);
  };
  const tell = (person, kind, subject, { vals = {}, step = "", times = 1 } = {}) => as(null, `SELECT souqak.notify($1, $2, person => $3, vals => $4::jsonb,
    step => $5 || n) FROM generate_series(1, $6::integer) n`, [kind, subject, person.accountId, JSON.stringify(vals), step, times]);

  /** Signing in puts a notice of its own into the bell. */
  const emptyBell = async person => { for (const table of ["simulated_outbox", "notifications"]) await as(null, `DELETE FROM souqak.${table} WHERE person_id=$1`, [person.accountId]); };

  /** One open window: readable, reachable, big enough for a finger, and wholly on the screen. */
  async function sound({ page, header, width, phone, errors }, sheet) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width, "no sideways scrolling");
    const box = await sheet.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width + .5 && box.y >= 0, "the window lies on the screen: " + JSON.stringify(box));
    // The logo is 36 px high, and its ::after in base.css reaches the 44 px.
    if (phone) assert.deepEqual(await header.evaluate(one => [...one.querySelectorAll("a:not(.logo), button")].filter(e => e.checkVisibility()
      && (e.getBoundingClientRect().height < 43.9 || e.closest("[role=dialog], #account-panel") && e.getBoundingClientRect().width < 43.9)).map(e => e.outerHTML.slice(0, 90))), [], "at least 44 px");
    const { violations } = await new AxeBuilder({ page }).include("header.store-header").analyze();
    assert.deepEqual(violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 140)), []);
    assert.deepEqual(errors, []);
  }

  try {
    if (part !== "steps") await windows();
    if (part !== "windows") await steps();
  } finally { await browser.close(); }
  console.log(failures.length ? "FAILED: " + failures.join(", ") : "all passed");
  assert.ok(ran, "no step has these words");
  assert.deepEqual(failures, []);

  /** Every window in both languages and sizes, for a guest and for an account. */
  async function windows() {
    const person = await addPerson("headerLooks");
    await tell(person, "shop.order.shipped", "TEST-1", { vals: { number: "TEST-1" } });
    await together(["ar", "en"].flatMap(lang => [1440, 390].flatMap(width => [person, null].map(who => async () => {
      const name = `${lang}-${width}-${who ? "account" : "guest"}`;
      let one, only;
      // One page for all its windows, so that each also has to leave the page as it was.
      const page = async device => (one ??= await device(who, { lang, width }));
      for (only of ["language", "categories", "search", "basket", "bell", ...(who ? ["account"] : [])]) {
        const own = only;
        if (!wanted.test(`${name}: ${own}`)) continue;
        await step(`${name}: ${own}`, async () => opens(await page(open), own, name));
      }
      await one?.context.close();
    }))));
  }

  async function opens(shown, own, name) {
    const { page, windows, press } = shown, { on, sheet, close, field, menu } = windows[own];
    const gone = async (how, back = true) => {
      await sheet.waitFor({ state: "hidden" }).catch(() => assert.fail("closes by " + how));
      assert.equal(await on.getAttribute("aria-expanded"), "false", "says that it is closed: " + how);
      if (back) assert.ok(await has(on), "the keyboard is back after " + how);
      await calm(page);
    };
    await calm(page);
    // The keyboard: it opens, the keyboard is in it, and Escape brings it back.
    const byKeyboard = async () => {
      await on.focus();
      await page.keyboard.press(field ? "ArrowDown" : "Enter");
      await sheet.waitFor();
      assert.equal(await on.getAttribute("aria-expanded"), "true");
    };
    await byKeyboard();
    assert.ok(await has(field || menu ? on : sheet), "the keyboard is in the window");
    // The page finished loading before the window opened, so only the window itself says when its rows are there.
    await until("nothing is loading any more", () => sheet.getByText(shown.t("جارٍ التحميل…", "Loading…")).filter({ visible: true }).count(), 0);
    if (own === "categories") await sheet.locator("section a").first().waitFor();
    await settle(page);
    await shown.shot(`header-${own}-${name.endsWith("guest") ? "guest" : "account"}`);
    await sound(shown, sheet);
    await page.keyboard.press("Escape");
    await gone("Escape");
    // Leaving it with the Tab key.
    await byKeyboard();
    for (let n = 0; n < 60 && await sheet.isVisible(); n++) await page.keyboard.press("Tab");
    await gone("the Tab key", false);
    assert.ok(!await has(on), "the keyboard went on");
    // Its own button, which the search field is not.
    await press(on);
    await sheet.waitFor();
    if (field) await page.keyboard.press("Escape"); else await press(on);
    await gone("its button");
    if (close) {
      await press(on);
      await press(sheet.getByRole("button", { name: shown.t("إغلاق", "Close"), exact: true }));
      await gone("the close button");
    }
    // A press beside it.
    await press(on);
    await sheet.waitFor();
    const { height } = page.viewportSize();
    if (shown.phone) await page.touchscreen.tap(4, height - 4); else await page.mouse.click(4, height - 4);
    await gone("a press outside", false);
  }

  /** What each window does. Every step has a person of its own, so that they can run side by side. */
  async function steps() {
    const works = [
      ["the bell: rows, more, offers, one opened, all marked", bell], ["the bell: no answer, nothing yet, another account", bellFails],
      ["the search: suggestions, arrow keys, a word kept and removed", search], ["the search: no answer and another account", searchFails],
      ["the categories: brands, a press, no answer", categories], ["the language really changes", language],
      ["the basket: empty, filled elsewhere, no answer, then a link", basket], ["the account: who, and what it leads to", account],
      ["signing out asks first", leave], ["a guest is asked to sign in", guest],
    ];
    await together(works.map(([name, work]) => () => step(name, work)));
    // Alone, because it takes the database away from everybody.
    await step("an app without accounts", closed);
  }

  async function bell(device) {
    const person = await addPerson("headerBell");
    const { page, context, header, windows: { bell: { sheet } } } = await device(person, { before: async () => {
      await emptyBell(person);
      await tell(person, "shop.order.shipped", "TEST-7", { vals: { number: "TEST-7" }, times: 19 });
      await tell(person, "shop.offer.new", "test-offer", { times: 2 });
      await tell(person, "account.password.changed", person.accountId);
    } });
    const name = count => header.getByRole("button", { name: count ? `Notifications, ${count} unread` : "Notifications", exact: true });
    const rows = sheet.getByRole("listitem");
    await name(22).click();
    await rows.first().waitFor();
    assert.equal(await rows.count(), 20);
    assert.match(await rows.first().innerText(), /Password changed/, "the newest is first");
    await sheet.getByRole("button", { name: "Show more" }).click();
    await until("the older ones", () => rows.count(), 22);
    assert.equal(await sheet.getByRole("button", { name: "Show more" }).count(), 0);
    await sheet.getByRole("button", { name: "Offers" }).click();
    await until("only offers", () => rows.count(), 2);
    assert.equal(await sheet.getByRole("button", { name: "Offers" }).getAttribute("aria-pressed"), "true");
    await sheet.getByRole("button", { name: "All", exact: true }).click();
    await until("all again", () => rows.count(), 20);
    // Its order was never there.
    await sheet.getByRole("button", { name: /Order shipped/ }).first().click();
    await sheet.getByText("This is no longer available.").waitFor();
    await name(21).waitFor();
    // What comes while the window is open was not seen, so it stays unread.
    await tell(person, "account.sign-in.new", person.accountId);
    await sheet.getByRole("button", { name: "Mark all as read" }).click();
    await sheet.getByText("Marked as read.").waitFor();
    await name(1).waitFor();
    assert.equal((await server(context, unreadApi, person.accountId)).unread, 1, "the server says the same");
    await sheet.getByRole("button", { name: /New sign-in/ }).click();
    await page.waitForURL("**/account");
    assert.equal((await server(context, unreadApi, person.accountId)).unread, 0);
  }

  async function bellFails(device) {
    const [person, other] = [await addPerson("headerBellLost"), await addPerson("headerBellOther")];
    const { page, context, windows: { bell: { on, sheet } } } = await device(person, { before: () => emptyBell(person) });
    await lost(page, "**/api/notifications?*");
    await on.click();
    await sheet.getByRole("alert").getByText("This could not be loaded right now").waitFor();
    await page.unroute("**/api/notifications?*");
    await sheet.getByRole("button", { name: "Try again" }).click();
    await sheet.getByText("It looks like you have no notifications").waitFor();
    await tell(person, "account.password.changed", person.accountId);
    await sheet.getByRole("button", { name: "All", exact: true }).click();
    await sheet.getByRole("listitem").waitFor();
    await signIn(context, other);
    await sheet.getByRole("button", { name: "Mark all as read" }).click();
    await sheet.getByText("Another account is signed in in this browser. Reload the page.").waitFor();
    const [{ unread }] = await as(null, "SELECT count(*)::integer AS unread FROM souqak.notifications WHERE person_id=$1 AND read_at IS NULL", [person.accountId]);
    assert.equal(unread, 1, "nothing was marked");
  }

  async function search(device) {
    const person = await addPerson("headerSearch");
    const { page, context, header, windows: { search: { on: field } } } = await device(person);
    const panel = name => header.getByRole("dialog", { name });
    await field.click();
    await panel("Search history").getByText("You haven’t searched for anything yet").waitFor();
    await field.fill("Test product 3");
    const row = panel("Search suggestions").getByRole("link", { name: "Test product 3", exact: true });
    await row.waitFor();
    assert.equal(await row.getAttribute("href"), "/product/test-one-product-3");
    await field.press("ArrowDown");
    assert.ok(await panel("Search suggestions").getByRole("link").first().evaluate(one => one === document.activeElement), "down goes to the first row");
    await page.keyboard.press("ArrowUp");
    assert.ok(await has(field), "and up goes back");
    await field.fill("zzqx");
    await panel("Search suggestions").getByText("No product has these words.").waitFor();
    await field.fill("Test product 3");
    await field.press("Enter");
    await page.waitForURL(url => url.searchParams.get("q") === "Test product 3");
    await settle(page);
    await until("the word is kept", async () => JSON.stringify((await server(context, searchApi, person.accountId)).terms), '["Test product 3"]');
    await field.click();
    const word = panel("Search history").getByRole("link", { name: "Test product 3" });
    assert.equal(new URL(await word.getAttribute("href"), origin).searchParams.get("q"), "Test product 3");
    await panel("Search history").getByRole("button", { name: "Remove “Test product 3” from history" }).click();
    await panel("Search history").getByText("Removed “Test product 3” from your searches.").waitFor();
    assert.equal(await word.count(), 0);
    assert.ok(await has(field), "the keyboard is in the field");
    assert.deepEqual((await server(context, searchApi, person.accountId)).terms, []);
  }

  async function searchFails(device) {
    const [person, other] = [await addPerson("headerSearchLost"), await addPerson("headerSearchOther")];
    const { page, context, header, windows: { search: { on: field } } } = await device(person);
    const panel = name => header.getByRole("dialog", { name });
    await lost(page, "**" + searchApi);
    await field.click();
    await panel("Search history").getByRole("alert").getByText("This could not be loaded right now").waitFor();
    await page.unroute("**" + searchApi);
    await lost(page, "**/api/catalog?*");
    await field.fill("Test");
    await panel("Search suggestions").getByText("Suggestions are not available right now. Press Enter to search.").waitFor();
    await field.press("Enter");
    await page.waitForURL(url => url.searchParams.get("q") === "Test");
    await settle(page);
    await until("the word is kept", async () => (await server(context, searchApi, person.accountId)).terms?.length, 1);
    await field.click();
    const drop = panel("Search history").getByRole("button", { name: /^Remove “Test”/ });
    await drop.waitFor();
    await signIn(context, other);
    await drop.click();
    await panel("Search history").getByText("Another account is signed in in this browser. Reload the page.").waitFor();
    await signIn(context, person);
    assert.deepEqual((await server(context, searchApi, person.accountId)).terms, ["Test"], "nothing was removed");
  }

  async function categories(device) {
    const { page, header, windows: { categories: { on, sheet } } } = await device(null, { path: "/search?q=Test" });
    const home = sheet.locator('nav a[href*="category=home"]'), brand = sheet.locator("section a");
    const real = (await as(null, "SELECT DISTINCT brand FROM souqak.products WHERE category='home' AND published AND archived_at IS NULL")).map(one => one.brand)
      .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
    await lost(page, "**/api/catalog*");
    await on.click();
    await sheet.getByRole("alert").getByText("The brands could not be loaded right now.").waitFor();
    await page.unroute("**/api/catalog*");
    await sheet.getByRole("button", { name: "Try again" }).click();
    await until("the brands of the whole market", async () => await brand.count() > 1, true);
    await home.hover();
    await until("only the brands of this category", async () => (await brand.allInnerTexts()).join(), real.join());
    assert.equal(await brand.filter({ hasText: /^brand$/ }).getAttribute("href"), "/search?category=home&brand=brand");
    assert.equal(await home.getAttribute("href"), "/search?category=home&q=Test", "the words of the search stay");
    await home.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(url => url.searchParams.get("category") === "home" && url.searchParams.get("q") === "Test");
    await settle(page);
    const label = (await header.locator("button.category span").innerText()).trim();
    assert.equal(await on.getAttribute("aria-label"), "Category: " + label);
    assert.notEqual(label, "All categories");
    await on.click();
    assert.equal(await home.getAttribute("aria-current"), "true");
  }

  async function language(device) {
    const { page, context, header, windows: { language: { on, sheet } } } = await device(null, { path: "/search?q=Test" });
    const cookie = async () => (await context.cookies(origin)).find(one => one.name === "souqak-lang").value;
    assert.equal(await sheet.getByRole("button").count(), 0);
    await on.click();
    assert.deepEqual(await sheet.getByRole("button").evaluateAll(all => all.map(one => one.innerText.trim() + (one.ariaCurrent ? " now" : ""))), ["English (EN) now", "Arabic (AR)"]);
    await sheet.getByRole("button", { name: "Arabic (AR)" }).click();
    await page.locator('html[lang="ar"][dir="rtl"]').waitFor();
    assert.equal(await cookie(), "ar");
    assert.equal(new URL(page.url()).search, "?q=Test", "the page stays");
    const arabic = header.getByRole("button", { name: "اختر اللغة، العربية" }), list = header.getByRole("dialog", { name: "اختر اللغة" });
    await arabic.click();
    await list.getByRole("button", { name: "العربية (AR)" }).click();
    await list.waitFor({ state: "hidden" });
    assert.equal(await cookie(), "ar", "the language of now only closes the list");
  }

  async function basket(device) {
    const person = await addPerson("headerBasket"), { accountId } = person;
    const { page, context, header, windows: { basket: { on, sheet } } } = await device(person);
    await on.click();
    await sheet.getByText("No items yet.").waitFor();
    await sheet.getByText("SAR 0").waitFor();
    await sheet.getByRole("button", { name: "Keep shopping" }).click();
    await sheet.waitFor({ state: "hidden" });
    await lost(page, "**" + basketApi);
    await on.click();
    await sheet.getByText("Your cart could not be read right now").waitFor();
    assert.equal(await sheet.getByRole("link", { name: "View cart" }).getAttribute("href"), "/basket");
    await page.unroute("**" + basketApi);
    await page.keyboard.press("Escape");
    // The phone of the same person puts something in.
    const { revision } = await server(context, basketApi, accountId);
    const filled = await server(context, basketApi, accountId, { revision, change: { type: "quantity", slug: "test-one-product-3", quantity: 2 } });
    assert.ok(filled.items, "the basket is filled: " + JSON.stringify(filled));
    await on.click();
    await sheet.getByText("In your cart now: 2 items.").waitFor();
    assert.equal(await sheet.getByRole("link", { name: "View cart" }).count(), 1);
    await page.reload();
    const link = header.getByRole("link", { name: "Cart, 2", exact: true });
    await link.waitFor();
    assert.equal(await link.getAttribute("href"), "/basket", "with something in it the button is the way to the basket");
    assert.equal(await on.count(), 0);
  }

  async function account(device) {
    const person = await addPerson("headerAccount");
    const { page, windows: { account: { on, sheet } } } = await device(person);
    await lost(page, "**/api/account/profile");
    await on.click();
    await sheet.getByText("This could not be loaded right now. Try again.").waitFor();
    await page.unroute("**/api/account/profile");
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "hidden" });
    await calm(page);
    await on.click();
    await sheet.getByText(person.email).waitFor();
    assert.deepEqual(await sheet.getByRole("link").evaluateAll(all => all.map(one => one.getAttribute("href"))), ["/account", "/account/orders", "/account/payment", "/help"]);
    await sheet.getByRole("link", { name: "My orders", exact: true }).waitFor(); // no order, so no number
  }

  async function leave(device) {
    const person = await addPerson("headerLeave");
    const { page, context, header, windows: { account: { on, sheet } }, shot } = await device(person);
    const ask = sheet.getByRole("button", { name: "Sign out", exact: true }), question = page.getByRole("dialog", { name: "Leaving so soon?" });
    const stay = question.getByRole("button", { name: "No, stay here" }), yes = question.getByRole("button", { name: "Yes, sign out" });
    await on.click();
    await ask.click();
    await question.waitFor();
    assert.ok(await has(stay), "the keyboard is on the safe answer");
    await calm(page);
    await shot("header-leave");
    assert.deepEqual((await new AxeBuilder({ page }).include("dialog[open]").analyze()).violations.map(v => v.id), []);
    await page.keyboard.press("Escape");
    await question.waitFor({ state: "hidden" });
    assert.ok(await sheet.isVisible(), "Escape closes only the question");
    assert.ok(await has(ask), "the keyboard is back on the button that asked");
    await ask.click();
    await stay.click();
    await question.waitFor({ state: "hidden" });
    const still = await server(context, "/api/account", person.accountId);
    assert.ok(still.accountId, "still signed in: " + JSON.stringify(still));
    await lost(page, "**/api/account/sign-out");
    await ask.click();
    await yes.click();
    await question.getByRole("alert").getByText("Signing out could not be confirmed.").waitFor();
    await page.unroute("**/api/account/sign-out");
    await yes.click();
    await header.getByRole("link", { name: "Sign in", exact: true }).waitFor();
    assert.equal((await server(context, "/api/account", person.accountId)).error, "signed_out", "the server says the same");
  }

  async function guest(device) {
    const { page, header, windows: { bell, search } } = await device(null, { path: "/search?q=Test" });
    const back = "/sign-in?next=" + encodeURIComponent("/search?q=Test");
    assert.equal(await header.getByRole("link", { name: "Sign in", exact: true }).getAttribute("href"), back);
    await bell.on.click();
    await bell.sheet.getByText("Sign in to see your notifications.").waitFor();
    assert.equal(await bell.sheet.getByRole("link", { name: "Sign in" }).getAttribute("href"), back);
    await page.keyboard.press("Escape");
    await search.on.click();
    await search.sheet.getByText("Sign in to keep your searches here.").waitFor();
  }

  async function closed(device) {
    const real = globalThis.souqakDatabase, address = process.env.SOUQAK_DATABASE_URL;
    try {
      delete globalThis.souqakDatabase; delete process.env.SOUQAK_DATABASE_URL;
      const { header, windows: { language: { on, sheet } } } = await device(null);
      assert.ok(await header.getByRole("button", { name: "Notifications are not available yet" }).isDisabled());
      assert.ok(await header.getByRole("button", { name: "The account is not available yet" }).isDisabled());
      await on.click();
      await sheet.waitFor();
    } finally { globalThis.souqakDatabase = real; process.env.SOUQAK_DATABASE_URL = address; }
  }
}
