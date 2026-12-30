// VEN-054. The vendor reads its stock and sets from how many pieces down a product is low: one connected journey, refusals,
// two people at once, another account in the same browser, and rights that end while a page is open.
// After a build: node tools/app-local.mjs <free port> tools/checks/vendor-stock.mjs. SOUQAK_TEST_PG_BIN=<folder> uses native PostgreSQL.
import assert from "node:assert/strict";
import { openBrowser } from "./supplier-browser.mjs";

const home = ["vendor.order.read", "vendor.catalog.read"], writer = [...home, "vendor.stock.write"];
const missing = { ar: "لم تُدخل كميتها", en: "No quantity entered" };
const refusal = { ar: "لا يمكنك رؤية مخزون هذا المتجر.", en: "You can’t see this store’s stock." };
const stockPage = (store, more = "") => `/vendor/home?tab=stock&store=${store}${more}`;
const settingsPage = store => `/vendor/home?tab=settings&store=${store}`;
const api = store => `/api/vendor/stock-threshold/${store}`;

export default async function check({ origin, as, database, addPerson }) {
  const admin = (sql, values) => as(null, sql, values), people = {};
  /** Pieces of the products, the newest last. null: nobody entered a quantity. */
  const pieces = [70, 71, 72, 73, 74, 75, 76, null, 6, 5, 1, 0];
  /** A store with people of its own. `entitled` false: no right to stock numbers. */
  async function shop(name, cast) {
    const store = "stk-" + name, members = [];
    await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,'vendor',$2)", [store, "متجر " + name]);
    for (const [who, { rights = writer, entitled = true }] of Object.entries(cast)) {
      people[who] ??= await addPerson(who);
      await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [people[who].accountId, store, rights]);
      if (entitled) await admin("INSERT INTO inventory.entitlements VALUES ($1,$2,'v1','inventory.read')", [people[who].accountId, store]);
      members.push([people[who].accountId, { membershipVersion: "v1" }]);
    }
    await admin("INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [store, JSON.stringify({ members, pending: [], events: [] })]);
    for (const [n, units] of pieces.entries()) {
      const id = `${store}-${n}`;
      await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar, description_en, category, brand, price_halalas,
        original_halalas, rating, store_label, cost_halalas) VALUES ($1,$2,$1,true,$3,$4,'وصف','Text','home','brand',12050,12050,4,'store',100)`, [id, store, `سلعة ${n} ${name}`, `Item ${n} ${name}`]);
      if (units !== null) await admin("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,$2,$3,1)", [id, store, units]);
    }
    return store;
  }
  const journeys = [["ar", 1366], ["en", 1366], ["ar", 390], ["en", 390]];
  for (const [lang, width] of journeys) await shop(`${lang}-${width}`, { [`first-${lang}-${width}`]: {}, [`second-${lang}-${width}`]: {} });
  await shop("rights", { reader: { rights: home }, unentitled: { entitled: false }, catalog: { rights: [home[1], writer[2]] }, keeper: {} });
  await shop("other", { stranger: {}, next: {} });
  await shop("apart", { twice: {} });
  await shop("twice", { twice: {} });
  await shop("switch", { before: {}, next: {} });
  await shop("open", { ends: {}, stops: {} });
  await shop("load", { unread: {}, unsaved: {} });
  await shop("sends", { sends: {} });
  await shop("cut", { cut: {} });
  await shop("ended", { ended: {} });

  const facts = async store => (await admin(`SELECT (SELECT units FROM souqak.stock_thresholds WHERE merchant_id=$1) AS units,
    (SELECT revision::int FROM souqak.stock_thresholds WHERE merchant_id=$1) AS revision`, [store]))[0];
  /** Somebody of the store saves, past the page. */
  const saves = async (store, who, units) => {
    const { rows: [{ answer }] } = await database.query({ personId: people[who].accountId, businessId: store }, "SELECT souqak.save_vendor_threshold($1,$2) AS answer", [units, (await facts(store)).revision ?? 0]);
    assert.equal(answer.outcome, "ok", JSON.stringify(answer));
  };
  const stored = async () => JSON.stringify([await admin("SELECT * FROM inventory.stock ORDER BY product_id"), await admin("SELECT id, revision::text, published FROM souqak.products ORDER BY id"),
    await admin("SELECT * FROM souqak.memberships WHERE merchant_id NOT IN ('stk-open','stk-load') ORDER BY 1,2")]);
  const before = await stored();

  const { open, sound, shot, run, settle } = await openBrowser({ origin, world: { people } });
  const box = page => page.locator("#low-units"), alert = page => page.locator('main form [role="alert"]');
  const press = (page, type) => page.locator(`main form button[type="${type}"]`).click();
  const shownNow = (page, units) => page.waitForFunction(units => document.querySelector("#low-now")?.dataset.units === units && !document.querySelector('main form[aria-busy="true"]'), String(units));
  const rows = page => page.locator("tr[data-product]").evaluateAll(all => all.map(one => one.dataset.product.split("-").at(-1) + " " + one.dataset.state));
  const counts = async page => Object.fromEntries(await page.locator("[data-count]").evaluateAll(all => all.map(one => [one.dataset.count, one.textContent])));
  const comesBack = page => page.evaluate(() => dispatchEvent(new Event("focus")));
  const list = page => page.locator("tr[data-product]").first().waitFor();
  /** The keyboard is where it was after the session was checked, which takes the page away and brings it back. */
  const keepsFocus = async (page, id) => {
    await settle(page);
    const old = await page.locator("#" + id).elementHandle();
    await old.focus();
    await comesBack(page);
    await page.waitForFunction(([id, old]) => !old.isConnected && document.activeElement?.id === id, [id, old]);
  };
  /** What a filter or a link of the list leads to: its address, and then exactly these rows. */
  const leads = async (page, where, wanted) => {
    await page.waitForURL(url => Object.entries(where).every(([key, value]) => (url.searchParams.get(key) ?? "") === value));
    await page.waitForFunction(wanted => JSON.stringify([...document.querySelectorAll("tr[data-product]")].map(one => one.dataset.product.split("-").at(-1) + " " + one.dataset.state)) === wanted, JSON.stringify(wanted));
  };
  /** Holds the first check of the session back until `change` is done. The page has been read by then, and shows nothing yet. */
  async function beforeShown(page, path, change) {
    let held = false;
    await page.route("**/vendor/home**", async route => {
      if (held || route.request().method() !== "POST" || !route.request().headers()["next-action"]) return route.fallback();
      held = true;
      assert.equal(await page.locator("tr[data-product], [data-count], #low-now, #low-units").count(), 0, "nothing is shown before the check");
      await change();
      await route.fallback();
    });
    await page.goto(origin + path);
    return () => assert.ok(held, "the check of the session was held back");
  }
  /** A refused save is also written down by the browser itself. Nothing else may be. */
  const expected = seen => { assert.deepEqual(seen.errors.filter(one => !/^Failed to load resource/.test(one)), []); seen.errors.length = 0; };
  /** The page, what stays in it and what the server sends hold no product and no number of the store. */
  async function nothingOf(seen, path, marks) {
    const sent = await (await seen.context.request.get(origin + path)).text();
    for (const html of [await seen.page.content(), sent]) for (const mark of [...marks, "data-count", "low-units", "data-threshold", "mayEdit"]) assert.ok(!html.includes(mark), `${path} holds ${mark}`);
  }

  const journey = (lang, width) => async () => {
    const store = `stk-${lang}-${width}`, second = `second-${lang}-${width}`, ar = lang === "ar", seen = await open(null, lang, width), { page } = seen;
    const picture = name => shot(page, `${name}-${lang}-${width}`, true), t = (a, b) => ar ? a : b;
    const filter = name => page.getByRole("navigation", { name: t("تصفية حسب المخزون", "Filter by stock") }).getByRole("link", { name });
    // Signed out, the address asks for sign-in and comes back.
    await page.goto(origin + stockPage(store));
    await page.waitForURL(url => url.pathname === "/sign-in" && url.searchParams.get("next") === stockPage(store));
    await settle(page);
    await page.fill("#email", people[`first-${lang}-${width}`].email);
    await page.fill("#password", people[`first-${lang}-${width}`].password);
    await page.press("#password", "Enter");
    await page.waitForURL(origin + stockPage(store));
    await list(page);
    // Between the products and the stock by the links of the page.
    const link = name => page.getByRole("navigation", { name: t("التنقل في لوحة التاجر", "Vendor dashboard navigation") }).getByRole("link", { name, exact: true });
    await link(t("المنتجات", "Products")).click();
    await page.waitForURL(url => url.searchParams.get("tab") === "products");
    await list(page);
    const menu = page.getByRole("button", { name: t("قائمة المتجر", "Store menu") });
    if (await menu.isVisible()) await menu.click();
    await page.locator("#vendor-frame-stock").click();
    await page.waitForURL(origin + stockPage(store));
    await list(page);

    // No number yet: nothing is low, and a missing quantity is no zero.
    assert.deepEqual(await rows(page), ["11 out", "10 in", "9 in", "8 in", "7 unknown", "6 in", "5 in", "4 in", "3 in", "2 in"]);
    assert.deepEqual(await counts(page), { all: "12", in: "10", low: t("مخزون منخفض: لم يُحدد", "Low stock: not set"), out: "1", unknown: "1" });
    const zero = await page.locator('tr[data-state="out"]').innerText(), none = await page.locator('tr[data-state="unknown"]').innerText();
    assert.ok(zero.includes(t("0 قطعة", "0 pieces")) && !zero.includes(missing[lang]), zero);
    assert.ok(none.includes(missing[lang]) && !none.includes(t("0 قطعة", "0 pieces")) && !none.includes(t("نفد", "Out")), none);
    assert.ok((await filter(missing[lang]).innerText()).startsWith(missing[lang]), "the filter and the row say the same");
    assert.equal(await page.locator("main table :is(a, button, input, select)").count(), 0, "nothing in the list can be changed");
    await sound(page, width, "main");
    await picture("stock-unset");
    await page.getByRole("link", { name: t("التالي", "Next"), exact: true }).click();
    await page.waitForURL(url => url.searchParams.get("page") === "2");
    await list(page);
    assert.deepEqual(await rows(page), ["1 in", "0 in"]);
    const firstPage = ["11 out", "10 in", "9 in", "8 in", "7 unknown", "6 in", "5 in", "4 in", "3 in", "2 in"];
    await page.goBack();
    await leads(page, { tab: "stock", page: "", stock: "", search: "" }, firstPage);
    // The keyboard stays on a link of the list while the session is checked.
    for (const id of ["stock-find", "stock-filter-out", "stock-next"]) await keepsFocus(page, id);
    // An old address with the low filter, while nothing counts as low.
    await page.goto(origin + stockPage(store, "&stock=low"));
    await page.getByText(t("لا توجد منتجات مطابقة.", "No matching products.")).waitFor();
    assert.equal(await page.locator('span[data-count="low"]').getAttribute("aria-current"), "true");
    assert.equal(await page.locator("a:has([data-count])[aria-current]").count(), 0);
    await page.locator("#stock-clear").click();
    await leads(page, { stock: "", search: "" }, firstPage);
    await page.goto(origin + stockPage(store, "&page=9"));
    await list(page);
    assert.deepEqual(await rows(page), ["1 in", "0 in"], "a page past the end shows the last one");
    // A search with a second page has every link of the list at once.
    await page.goto(origin + stockPage(store, `&search=${encodeURIComponent(t("سلعة", "Item"))}&page=2`));
    await list(page);
    assert.equal(await page.locator("#stock-previous, #stock-clear").count(), 2);
    await sound(page, width, "main");

    // The settings: wrong numbers keep what was typed, also while the session is checked.
    await page.locator("[data-threshold] a").click();
    await page.waitForURL(origin + settingsPage(store));
    await shownNow(page, "none");
    await sound(page, width, "main");
    await picture("settings-unset");
    for (const [typed, text] of [["", t(/اكتب عدد القطع/, /Write a number of pieces/)], ["0", t(/أصغر عدد هو 1/, /smallest number is 1/)], ["1.5", t(/عددًا صحيحًا/, /whole number/)], ["1000001", /1,000,000/]]) {
      await box(page).fill(typed);
      await press(page, "submit");
      assert.match(await alert(page).innerText(), text);
      assert.equal(await box(page).inputValue(), typed);
    }
    await sound(page, width, "main");
    await picture("settings-wrong");
    await box(page).fill(t("٥", "5"));
    await comesBack(page);
    await box(page).waitFor();
    assert.equal(await box(page).inputValue(), t("٥", "5"), "typed words outlive the check of the session");
    await press(page, "submit");
    await shownNow(page, 5);
    assert.equal((await facts(store)).units, 5);
    await sound(page, width, "main");
    await picture("settings-saved");
    for (const id of ["low-save", "low-remove"]) await keepsFocus(page, id);

    // The list with the number: 1 to 5 is low, 6 is not.
    await link(t("المخزون", "Stock")).click();
    await list(page);
    assert.deepEqual((await rows(page)).slice(0, 5), ["11 out", "10 low", "9 low", "8 in", "7 unknown"]);
    assert.deepEqual(await counts(page), { all: "12", in: "8", low: "2", out: "1", unknown: "1" });
    await sound(page, width, "main");
    await picture("stock");
    for (const [stock, name, wanted] of [["low", t("مخزون منخفض", "Low stock"), ["10 low", "9 low"]], ["out", t("نفد المخزون", "Out of stock"), ["11 out"]], ["unknown", missing[lang], ["7 unknown"]]]) {
      await filter(name).click();
      await leads(page, { stock }, wanted);
      assert.equal(await page.locator("#stock-filter-" + stock).getAttribute("aria-current"), "true");
    }
    await page.goBack();
    await leads(page, { stock: "out" }, ["11 out"]);
    await page.goForward();
    await leads(page, { stock: "unknown" }, ["7 unknown"]);
    const whole = page.getByText(t("الأعداد بجانب الفلاتر لكل منتجات المتجر", "The numbers beside the filters count the whole store"));
    assert.equal(await whole.count(), 0);
    await page.locator("#stock-search").fill(t("سلعة 7", "ITEM 7"));
    await page.press("#stock-search", "Enter");
    await page.waitForURL(url => url.searchParams.get("search") === t("سلعة 7", "ITEM 7") && url.searchParams.get("stock") === "unknown");
    await list(page);
    assert.deepEqual(await rows(page), ["7 unknown"]);
    await whole.waitFor();
    await page.locator("#stock-clear").click();
    await leads(page, { stock: "", search: "" }, ["11 out", "10 low", "9 low", "8 in", "7 unknown", "6 in", "5 in", "4 in", "3 in", "2 in"]);
    await page.goto(origin + stockPage(store, "&search=nothing-like-it"));
    await page.getByText(t("لا توجد منتجات مطابقة.", "No matching products.")).waitFor();
    await picture("stock-empty");

    // Somebody else of the store was faster. Then the number is taken away.
    await page.goto(origin + settingsPage(store));
    await shownNow(page, 5);
    await settle(page);
    await saves(store, second, 8);
    await box(page).fill("12");
    await press(page, "submit");
    await shownNow(page, 8);
    assert.match(await alert(page).innerText(), t(/ظاهر أعلاه/, /shown above/));
    assert.deepEqual([await box(page).inputValue(), (await facts(store)).units], ["12", 8]);
    await sound(page, width, "main");
    await picture("settings-stale");
    await press(page, "submit");
    await shownNow(page, 12);
    await press(page, "button");
    await shownNow(page, "none");
    assert.deepEqual([await box(page).inputValue(), (await facts(store)).units], ["", null]);
    expected(seen);
    return seen;
  };

  /** Stock and settings are refused at their own address, whatever else the person may open. */
  const refused = (who, store, lang, text) => async () => {
    const seen = await open(who, lang, 390), { page } = seen;
    for (const path of [stockPage(store), stockPage(store, "&stock=out&page=2"), settingsPage(store)]) {
      await page.goto(origin + path);
      await page.getByRole("alert").filter({ hasText: text }).waitFor();
      await nothingOf(seen, path, [store + "-1", "Item 1 ", "سلعة 1 "]);
    }
    await sound(page, 390, "main");
    await shot(page, `refused-${who}-${lang}-390`, true);
    return seen;
  };
  /** Straight to the server, as this person. */
  const send = (seen, who, store, method, data) => seen.context.request.fetch(origin + api(store), { method, headers: { origin, "x-souqak-account": people[who].accountId }, ...(data && { data }) });

  await run({
    ...Object.fromEntries(journeys.map(([lang, width]) => [`journey ${lang} ${width}`, journey(lang, width)])),
    "no right to stock: Stock and the settings are refused": refused("unentitled", "stk-rights", "ar", refusal.ar),
    "another store in the address": refused("stranger", "stk-rights", "en", "You can’t view this dashboard."),
    "without the order right the whole home is refused": refused("catalog", "stk-rights", "ar", "لا يمكنك عرض هذه اللوحة."),
    "no right to stock: Products still opens": async () => {
      const seen = await open("unentitled", "en", 1366), { page } = seen;
      await page.goto(origin + "/vendor/home?tab=products&store=stk-rights");
      await list(page);
      assert.equal(await page.locator("tr[data-product]").count(), 10);
      await page.goto(origin + stockPage("stk-rights"));
      await page.getByRole("alert").filter({ hasText: refusal.en }).waitFor();
      await shot(page, "refused-unentitled-en-1366", true);
      return seen;
    },
    "a reader sees the number and cannot change it": async () => {
      await saves("stk-rights", "keeper", 5);
      const seen = await open("reader", "en", 1366), { page } = seen, start = await facts("stk-rights");
      await page.goto(origin + settingsPage("stk-rights"));
      await shownNow(page, 5);
      assert.equal(await page.locator("main :is(form, input, button)").count(), 0);
      assert.ok((await (await seen.context.request.get(origin + settingsPage("stk-rights"))).text()).includes("mayEdit"), "an allowed answer holds the mark that a refused one must not");
      await sound(page, 1366, "main");
      await shot(page, "settings-reader-en-1366", true);
      assert.equal((await send(seen, "reader", "stk-rights", "POST", { units: 9, revision: String(start.revision) })).status(), 403);
      assert.deepEqual(await facts("stk-rights"), start);
      return seen;
    },
    "one store neither reads nor changes another": async () => {
      await saves("stk-other", "stranger", 437);
      const seen = await open("before", "en", 1366), start = await facts("stk-other");
      for (const answer of [await send(seen, "before", "stk-other", "GET"), await send(seen, "before", "stk-other", "POST", { units: 9, revision: String(start.revision) })]) {
        assert.equal(answer.status(), 403);
        assert.ok(!(await answer.text()).includes("437"));
      }
      assert.deepEqual(await facts("stk-other"), start);
      await seen.page.goto(origin + stockPage("stk-switch"));
      await list(seen.page);
      assert.ok(!(await seen.page.content()).includes("stk-other"), "nothing of the other store is in the list");
      return seen;
    },
    "two stores of one person keep their own number": async () => {
      await saves("stk-apart", "twice", 437);
      const seen = await open("twice", "en", 390), { page } = seen, start = await facts("stk-apart");
      await page.goto(origin + "/vendor/home?tab=settings");
      await page.locator('main a[href*="store=stk-twice"]').filter({ hasText: "متجر twice" }).click();
      await shownNow(page, "none");
      await settle(page);
      await box(page).fill("77");
      await page.goto(origin + settingsPage("stk-apart"));
      await shownNow(page, 437);
      assert.equal(await box(page).inputValue(), "437", "what was typed for one store is not in the other");
      await page.goto(origin + settingsPage("stk-twice"));
      await shownNow(page, "none");
      await settle(page);
      await box(page).fill("3");
      await press(page, "submit");
      await shownNow(page, 3);
      assert.equal((await facts("stk-twice")).units, 3);
      assert.deepEqual(await facts("stk-apart"), start);
      return seen;
    },
    "another account signs in in the same browser": async () => {
      await saves("stk-switch", "before", 6);
      const store = "stk-switch", seen = await open("before", "en", 1366), { page, context } = seen, start = await facts(store);
      await page.goto(origin + settingsPage(store));
      await shownNow(page, 6);
      await settle(page);
      await box(page).fill("12");
      const other = await open("next", "en", 1366);
      await context.addCookies((await other.context.cookies()).filter(one => one.name !== "souqak-lang"));
      await other.context.close();
      await press(page, "submit");
      await page.waitForFunction(() => /Another account is signed in/.test(document.querySelector("main")?.textContent ?? "") || document.querySelector("#low-units")?.value === "6");
      assert.deepEqual(await facts(store), start, "nothing is saved for the wrong person");
      await comesBack(page);
      await page.waitForFunction(() => document.querySelector("#low-units")?.value === "6");
      expected(seen);
      return seen;
    },
    "two presses save once, and an answer that got lost is read back": async () => {
      const store = "stk-sends", seen = await open("sends", "en", 390), { page } = seen;
      let sent = 0, lose = false;
      await page.route("**" + api(store), async route => {
        if (route.request().method() !== "POST") return route.fallback();
        sent++;
        const answer = await route.fetch();
        if (lose) return route.abort();
        await new Promise(done => setTimeout(done, 400));
        await route.fulfill({ response: answer });
      });
      await page.goto(origin + settingsPage(store));
      await shownNow(page, "none");
      await settle(page);
      await box(page).fill("4");
      await page.locator('main form button[type="submit"]').evaluate(button => { button.click(); button.click(); });
      await shownNow(page, 4);
      assert.deepEqual([sent, await facts(store)], [1, { units: 4, revision: 1 }]);
      lose = true;
      await box(page).fill("9");
      await press(page, "submit");
      await shownNow(page, 9);
      await page.getByRole("status").filter({ hasText: "The number is saved." }).waitFor();
      assert.deepEqual([sent, await facts(store)], [2, { units: 9, revision: 2 }]);
      expected(seen);
      return seen;
    },
    "a save that never arrives keeps what was typed": async () => {
      await saves("stk-cut", "cut", 6);
      const store = "stk-cut", seen = await open("cut", "ar", 390), { page } = seen, start = await facts(store);
      await page.goto(origin + settingsPage(store));
      await shownNow(page, 6);
      await settle(page);
      await box(page).fill("12");
      await page.route("**" + api(store), route => route.abort());
      await press(page, "submit");
      await shownNow(page, "unknown");
      await alert(page).getByText("لم يصلنا رد").waitFor();
      assert.deepEqual([await box(page).inputValue(), await facts(store)], ["12", start]);
      await comesBack(page);
      await box(page).waitFor();
      assert.equal(await box(page).inputValue(), "12", "also after the check of the session");
      await sound(page, 390, "main");
      await page.unroute("**" + api(store));
      await press(page, "submit");
      await shownNow(page, 12);
      assert.equal((await facts(store)).units, 12);
      expected(seen);
      return seen;
    },
    "the session ends before saving, and the page says what happens to the number": async () => {
      await saves("stk-ended", "ended", 6);
      const store = "stk-ended", seen = await open("ended", "en", 390), { page, context } = seen, start = await facts(store);
      await page.goto(origin + settingsPage(store));
      await shownNow(page, 6);
      await settle(page);
      await box(page).fill("12");
      await context.clearCookies({ name: /session/ });
      await press(page, "submit");
      await alert(page).getByText("Sign in, then write the number again and save it.").waitFor();
      assert.ok(!(await page.locator("main").innerText()).includes("stays here"));
      await sound(page, 390, "main");
      await shot(page, "settings-signed-out-en-390", true);
      const [other] = await Promise.all([context.waitForEvent("page"), alert(page).getByRole("link").click()]);
      await other.waitForURL(url => url.pathname === "/sign-in");
      await settle(other);
      await other.fill("#email", people.ended.email);
      await other.fill("#password", people.ended.password);
      await other.press("#password", "Enter");
      await other.waitForURL(url => url.pathname !== "/sign-in");
      await other.close();
      await comesBack(page);
      await page.waitForFunction(() => document.querySelector("#low-units")?.value === "6");
      assert.deepEqual(await facts(store), start);
      await settle(page);
      await box(page).fill("12");
      await press(page, "submit");
      await shownNow(page, 12);
      expected(seen);
      return seen;
    },
  }, {
    // Last and alone: the database and the rights belong to every case.
    "the right to change ends before saving": async () => {
      await saves("stk-open", "ends", 6);
      const store = "stk-open", seen = await open("stops", "ar", 390), { page } = seen, start = await facts(store);
      await page.goto(origin + settingsPage(store));
      await shownNow(page, 6);
      await settle(page);
      await box(page).fill("12");
      await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [people.stops.accountId, home]);
      await press(page, "submit");
      await alert(page).getByText("لم تعد لديك صلاحية لتغيير هذا العدد.").waitFor();
      assert.equal(await box(page).inputValue(), "12");
      assert.deepEqual(await facts(store), start);
      await sound(page, 390, "main");
      await shot(page, "settings-denied-ar-390", true);
      expected(seen);
      return seen;
    },
    "a right that ends after the page was read and before it is shown": async () => {
      const store = "stk-load";
      let two;
      const one = await open("unsaved", "en", 390), wasHeld = await beforeShown(one.page, settingsPage(store), () =>
        admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [people.unsaved.accountId, home]));
      await one.page.getByText("You can see this setting but not change it.").waitFor();
      wasHeld();
      assert.equal(await one.page.locator("main :is(form, input, button)").count(), 0, "nothing offers the change");
      for (const [path, n] of [[stockPage(store), 0], [settingsPage(store), 1]]) {
        if (n) await admin("INSERT INTO inventory.entitlements VALUES ($1,$2,'v1','inventory.read')", [people.unread.accountId, store]);
        const page = n ? await two.context.newPage() : (two = await open("unread", "en", 1366)).page;
        const held = await beforeShown(page, path, () => admin("DELETE FROM inventory.entitlements WHERE user_id=$1", [people.unread.accountId]));
        await page.getByRole("alert").filter({ hasText: refusal.en }).waitFor();
        held();
        await nothingOf({ ...two, page }, path, [store + "-1", "Item 1 "]);
      }
      await one.context.close();
      return two;
    },
    "a failed read, and the way back": async () => {
      const seen = await open("ends", "en", 390), { page } = seen, name = "souqak.list_vendor_stock";
      await admin(`ALTER FUNCTION ${name}(text,text,integer,integer) RENAME TO list_vendor_stock_away`);
      try {
        await page.goto(origin + stockPage("stk-open"));
        await page.getByRole("alert").filter({ hasText: "Couldn’t load the stock." }).waitFor();
        assert.equal(await page.locator("tr[data-product], [data-count]").count(), 0);
        await settle(page);
        await sound(page, 390, "main");
        await shot(page, "failed-en-390", true);
      } finally { await admin(`ALTER FUNCTION ${name}_away(text,text,integer,integer) RENAME TO list_vendor_stock`); }
      await page.getByRole("button", { name: "Retry" }).click();
      await list(page);
      return seen;
    },
    "the right to stock ends while a page is open": async () => {
      const seen = await open("ends", "en", 1366), { page, context } = seen, settings = await context.newPage();
      await page.goto(origin + stockPage("stk-open"));
      await list(page);
      await settings.goto(origin + settingsPage("stk-open"));
      await shownNow(settings, 6);
      await settings.locator("#settings-preferences").waitFor();
      await admin("DELETE FROM inventory.entitlements WHERE user_id=$1", [people.ends.accountId]);
      for (const one of [page, settings]) {
        await comesBack(one);
        await one.getByRole("alert").filter({ hasText: refusal.en }).waitFor();
        assert.equal(await one.locator("tr[data-product], [data-count], #low-now, #low-units, #settings-preferences").count(), 0);
        assert.equal(await one.locator("main :is(form, input, select, textarea, [role=switch])").count(), 0, "no form of any kind");
      }
      return seen;
    },
  });
  assert.equal(await stored(), before, "no product, stock number or right changed");
  console.log("Products, stock and rights are the same before and after.");
}
