// VEN-013, and choosing several products (VEN-016). After a build, run through tools/app-local.mjs on an unused loopback port. Needs Chrome. With
// SOUQAK_TEST_PG_BIN it runs on a temporary native PostgreSQL. SOUQAK_SHOTS=<folder> keeps pictures.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";

const store = "test-one";
const rights = ["vendor.order.read", "vendor.catalog.read"];
const words = {
  title: "المنتجات", search: "ابحث باسم المنتج", submit: "بحث", clear: "مسح البحث والفلاتر", next: "التالي", previous: "السابق",
  empty: "لا توجد منتجات مطابقة.", denied: "لا يمكنك عرض هذه اللوحة.", allTime: "عرض كل الوقت",
};
const statusWords = { all: "الكل", published: "منشور", waiting: "بانتظار الموافقة", draft: "مسودة", archived: "مؤرشف" };
const periodWords = { all: "كل الوقت", "7d": "7 أيام", "30d": "30 يومًا", "90d": "90 يومًا" };
const longName = "طقم أكواب خزفية مصنوعة يدويًا ".repeat(6).trim();

function address({ search, status, period, page, product, choose } = {}, shop = store) {
  const params = new URLSearchParams({ tab: "products", store: shop });
  for (const [key, value] of Object.entries({ search, status, period, page, product, choose })) if (value) params.set(key, value);
  return "/vendor/home?" + params;
}

export default async function check({ origin, as, addPerson, people }) {
  // Products 1 to 10 are published, 11 is archived and 12 is a draft. Here 10 waits for approval. 1, 2 and 12 are from before
  // the history was kept, and 1 was edited today, which does not date it.
  const id = n => `${store}-product-${n}`;
  await as(null, "UPDATE souqak.products SET published=false, waiting=true, sent_at=now() WHERE id=$1", [id(10)]);
  await as(null, "UPDATE souqak.products SET name_ar=$2 WHERE id=$1", [id(9), longName]);
  await as(null, "DELETE FROM souqak.product_history WHERE product_id=ANY($1)", [[id(1), id(2), id(12)]]);
  await as(null, "UPDATE souqak.products SET rating=3 WHERE id=$1", [id(1)]);
  for (const [n, days] of [[3, 100], [4, 60], [5, 20]])
    await as(null, "UPDATE souqak.product_history SET at=now() - make_interval(days => $2::int) WHERE product_id=$1 AND action='create'", [id(n), days]);
  const all = { all: 11, published: 9, waiting: 1, draft: 1, archived: 1 };
  const everything = [12, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];

  const catalogOnly = await addPerson("productsCatalogOnly");
  const ordersOnly = await addPerson("productsOrdersOnly");
  const split = await addPerson("productsSplit");
  for (const [person, shop, names] of [[catalogOnly, store, [rights[1]]], [ordersOnly, store, [rights[0]]],
    [split, store, [rights[0]]], [split, "test-two", [rights[1]]]])
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [person.accountId, shop, names]);

  // Two people of the same store. The first also has a store with more products than can be chosen, and a place in its team.
  const many = "test-many";
  const chooser = await addPerson("productsChooser");
  const colleague = await addPerson("productsColleague");
  await as(null, "INSERT INTO souqak.stores VALUES ($1,true)", [many]);
  for (const [person, shop] of [[chooser, store], [chooser, many], [colleague, store]])
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [person.accountId, shop, rights]);
  await as(null, "INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [many,
    JSON.stringify({ members: [[chooser.accountId, { membershipVersion: "v1", permissions: rights }]], pending: [], events: [] })]);
  /** As the team does it: every change of a right has a new version. */
  const giveRights = (version, permissions) => as(null, "UPDATE team_private.state SET payload=jsonb_set(payload,'{members,0,1}',$2::jsonb) WHERE merchant_id=$1",
    [many, JSON.stringify({ membershipVersion: version, permissions })]);
  await as(null, `INSERT INTO souqak.products SELECT 'many-' || n, $1, 'many-' || n, true, 'منتج كثير ' || n, 'Many product ' || n,
    'وصف تجريبي', 'Test description', 'home', 'brand', 1000, 1500, 4, 'store', 1 FROM generate_series(1,112) n ORDER BY n`, [many]);
  const numbers = Object.fromEntries((await as(null, "SELECT id, number::integer FROM souqak.products")).map(row => [row.id, row.number]));

  const stored = async () => JSON.stringify(await as(null, `SELECT
    (SELECT jsonb_agg(p ORDER BY p.id) FROM souqak.products p) AS products,
    (SELECT jsonb_agg(h ORDER BY h.id) FROM souqak.product_history h) AS history,
    (SELECT jsonb_agg(s ORDER BY s.product_id) FROM inventory.stock s) AS stock`));
  const before = await stored();

  const browser = await chromium.launch({ channel: "chrome" });
  const shots = process.env.SOUQAK_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const step = text => console.log("ok - " + text);

  async function visitor(lang = "ar", viewport = { width: 390, height: 844 }) {
    const phone = viewport.width < 700;
    const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone });
    await context.addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const problems = [];
    page.on("pageerror", error => problems.push(error.message));
    page.on("console", message => { if (message.type() === "error" && !/Failed to load resource/.test(message.text())) problems.push(message.text()); });
    return { context, page, problems };
  }
  async function signIn(page, person) {
    await page.locator("#email").fill(person.email);
    await page.locator("#password").fill(person.password);
    await page.locator("#password").press("Enter");
  }
  /** What the page shows: its rows, the total, the number at each status, and the products without a date. */
  async function shows(page, { rows, total = rows.length, counts, undated = 0 }) {
    await expect(page.locator("[data-product]")).toHaveCount(rows.length);
    assert.deepEqual(await page.locator("[data-product]").evaluateAll(nodes => nodes.map(node => node.dataset.product)), rows.map(id));
    await expect(page.getByTestId("product-total")).toHaveAttribute("data-total", String(total));
    const numbers = Object.fromEntries(await page.locator("[data-count]").evaluateAll(nodes => nodes.map(node => [node.dataset.count, Number(node.textContent)])));
    for (const [name, count] of Object.entries(counts)) assert.equal(numbers[name] ?? 0, count, "the number at " + name);
    assert.equal(numbers.all, (numbers.published ?? 0) + (numbers.waiting ?? 0) + (numbers.draft ?? 0));
    if (undated) await expect(page.getByTestId("undated")).toHaveAttribute("data-undated", String(undated));
    else await expect(page.getByTestId("undated")).toHaveCount(0);
    if (!rows.length) await expect(page.getByText(words.empty, { exact: true })).toBeVisible();
  }
  async function detailsLinks(page) {
    const current = new URL(page.url());
    const rows = await page.locator("[data-product]").evaluateAll(nodes => nodes.map(row => ({
      product: row.dataset.product,
      links: [...row.querySelectorAll("a")].map(link => link.href),
    })));
    for (const { product, links } of rows) {
      assert.equal(links.length, 1, product);
      const expected = new URL(current);
      expected.hash = "";
      expected.searchParams.set("product", product);
      const actual = new URL(links[0]);
      actual.searchParams.sort();
      expected.searchParams.sort();
      assert.equal(actual.href, expected.href, product);
    }
  }
  async function fits(page, label) {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(wide, 0, label + " scrolls sideways");
    const small = await page.locator("main :is(a, button, input:not([type=hidden]))").evaluateAll(nodes => nodes
      .map(node => [node.textContent || node.name, node.getBoundingClientRect()])
      .filter(([, box]) => box.width && (box.height < 44 || box.width < 44)).map(([name]) => name));
    assert.deepEqual(small, [], label + " has buttons that are too small");
  }

  /** The person comes back to the window. Answers whether the search is still in the page at that moment. */
  const comesBack = page => page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    return document.getElementById("product-search") !== null;
  });

  try {
    const outcomes = await Promise.allSettled([find(), english(), refuse(), choose()]);
    for (const { status, reason } of outcomes) if (status === "rejected") throw reason;
    await withdraw();
    assert.equal(await stored(), before, "products, history or stock changed");
    step("no product, no history line and no stock number changed in any journey");
  } finally {
    await browser.close();
  }

  async function find() {
    const { context, page, problems } = await visitor();
    const shot = name => shots && page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
    const status = name => page.getByRole("navigation", { name: "تصفية حسب الحالة" }).getByRole("link", { name: statusWords[name] });
    const period = name => page.getByRole("navigation", { name: "تصفية حسب تاريخ الإنشاء" }).getByRole("link", { name: periodWords[name], exact: true });
    const field = page.getByLabel(words.search, { exact: true });
    // A form puts the search last in the address, a link puts it first.
    const choices = url => JSON.stringify([url.pathname, ...[...url.searchParams].sort()]);
    const at = wanted => expect(page).toHaveURL(url => choices(url) === choices(new URL(address(wanted), origin)));

    // Signed out: the address leads to sign-in, holds no product, and comes back with every choice.
    const chosen = { search: "Test product 1", status: "waiting", period: "30d" };
    const closed = await page.goto(origin + address(chosen));
    await expect(page).toHaveURL(url => url.pathname === "/sign-in" && url.searchParams.get("next") === address(chosen));
    assert.equal((await closed.text()).includes(id(1)), false);
    await signIn(page, people.vendor);
    await expect(page.getByRole("heading", { level: 1, name: words.title })).toBeVisible({ timeout: 30_000 });
    await at(chosen);
    await expect(field).toHaveValue(chosen.search);
    await shows(page, { rows: [10], counts: { all: 1, published: 0, waiting: 1, draft: 0, archived: 1 }, undated: 0 });
    step("signed out, the address asks for sign-in and then opens the same search, status and period");

    await page.getByRole("link", { name: words.clear }).click();
    await at({});
    await shows(page, { rows: everything.slice(0, 10), total: 11, counts: all });
    await fits(page, "the phone page");
    await shot("products-phone");
    await page.getByRole("link", { name: words.next, exact: true }).click();
    await at({ page: "2" });
    await shows(page, { rows: everything.slice(10), total: 11, counts: all });
    await expect(page.getByRole("link", { name: words.next, exact: true })).toHaveCount(0);
    await page.goBack();
    await at({});
    await page.goto(origin + address({ page: "9" }));
    await at({ page: "2" });
    await page.getByRole("link", { name: words.previous, exact: true }).click();
    await at({});
    // The address VEN-003 links to from its figure.
    await page.goto(origin + address({ status: "published", period: "all" }));
    await shows(page, { rows: [9, 8, 7, 6, 5, 4, 3, 2, 1], counts: all });
    step("all time holds every stored product, and pages and Back keep their place");

    for (const [name, rows] of [["waiting", [10]], ["draft", [12]], ["archived", [11]], ["published", [9, 8, 7, 6, 5, 4, 3, 2, 1]]]) {
      await status(name).click();
      await at({ status: name });
      await expect(status(name)).toHaveAttribute("aria-current", "true");
      await shows(page, { rows, counts: all });
    }
    await status("all").click();
    await at({});
    step("draft, published, waiting and archived each show their own products, as many as their number says");

    const week = { all: 5, published: 4, waiting: 1, draft: 0, archived: 1 };
    await period("7d").click();
    await at({ period: "7d" });
    await expect(period("7d")).toHaveAttribute("aria-current", "true");
    await shows(page, { rows: [10, 9, 8, 7, 6], counts: week, undated: 3 });
    await fits(page, "the page with a period");
    await shot("products-period-phone");
    await status("draft").click();
    await at({ status: "draft", period: "7d" });
    await shows(page, { rows: [], counts: week, undated: 1 });
    await shot("products-empty-period-phone");
    await page.getByRole("link", { name: words.allTime }).click();
    await at({ status: "draft" });
    await shows(page, { rows: [12], counts: all });
    await status("all").click();
    await period("30d").click();
    await shows(page, { rows: [10, 9, 8, 7, 6, 5], counts: { ...week, all: 6, published: 5 }, undated: 3 });
    await period("90d").click();
    await shows(page, { rows: [10, 9, 8, 7, 6, 5, 4], counts: { ...week, all: 7, published: 6 }, undated: 3 });
    step("a period shows dated products only, says how many have no date, and leads to all time");

    await field.fill("PRODUCT 1");
    await field.press("Enter");
    await at({ search: "PRODUCT 1", period: "90d" });
    await shows(page, { rows: [10], counts: { all: 1, published: 0, waiting: 1, draft: 0, archived: 1 }, undated: 2 });
    await period("all").click();
    await at({ search: "PRODUCT 1" });
    await shows(page, { rows: [12, 10, 1], counts: { all: 3, published: 1, waiting: 1, draft: 1, archived: 1 } });
    await field.fill("منتج تجريبي ٣");
    await page.locator("main").getByRole("button", { name: words.submit, exact: true }).click();
    await shows(page, { rows: [3], counts: { all: 1, published: 1 } });
    await field.fill("<b>%_nothing</b>");
    await field.press("Enter");
    await shows(page, { rows: [], counts: { all: 0 } });
    await page.goto(origin + address({ search: "a\u0001b" }));
    await expect(page.getByRole("alert").filter({ hasText: "احذف الرموز" })).toBeVisible();
    await expect(page.locator("[data-product]")).toHaveCount(0);
    step("search finds names in both languages, keeps the period, and refuses unreadable characters with a message");

    // Coming back to the window takes the page away until the session is checked. What was typed must come back with it.
    await page.goto(origin + address({ search: "PRODUCT 1" }));
    await field.fill("not sent yet");
    assert.equal(await comesBack(page), false, "the page was not taken away for the check");
    await expect(field).toHaveValue("not sent yet");
    await expect(field).toBeFocused();
    await shows(page, { rows: [12, 10, 1], counts: { all: 3 } });
    await field.fill("PRODUCT 12");
    await field.press("Enter");
    await at({ search: "PRODUCT 12" });
    await shows(page, { rows: [12], counts: { all: 1, draft: 1 } });
    step("words that were typed but not sent stay when the window loses focus and comes back");

    // Each stored row offers the selection checkbox and a read-only details link.
    await page.goto(origin + address());
    await shows(page, { rows: everything.slice(0, 10), total: 11, counts: all });
    assert.equal(await page.locator("[data-product] :is(button, select, textarea, input:not([type=checkbox]))").count(), 0);
    assert.equal(await page.locator("[data-product] input[type=checkbox]").count(), 10);
    await detailsLinks(page);
    assert.deepEqual(await page.locator("main a").evaluateAll(links => links.map(link => new URL(link.href).pathname).filter(path => path === "/vendor")), []);
    assert.deepEqual(await page.locator("main form").evaluateAll(forms => forms.map(form => form.method)), ["get"]);
    step("no stored row leads to the sample product or offers a change");
    assert.deepEqual(problems, []);
    await context.close();
  }

  async function english() {
    const { context, page, problems } = await visitor("en", { width: 1366, height: 900 });
    await page.goto(origin + "/vendor/home?tab=notifications&store=" + store);
    await signIn(page, people.vendor);
    await page.getByRole("navigation", { name: "Dashboard", exact: true }).getByRole("link", { name: "Products", exact: true }).click({ timeout: 30_000 });
    await expect(page).toHaveURL(origin + address());
    await expect(page.getByRole("heading", { level: 1, name: "Products" })).toBeVisible();
    await shows(page, { rows: everything.slice(0, 10), total: 11, counts: all });
    await expect(page.getByTestId("product-total")).toContainText("Showing 1 to 10 of 11 products");
    await fits(page, "the computer page");
    await page.getByRole("link", { name: "7 days", exact: true }).click();
    await expect(page.getByTestId("undated")).toContainText("Left out of this period because no creation date is recorded: 3 products.");
    if (shots) await page.screenshot({ path: `${shots}/products-computer.png`, fullPage: true });
    assert.equal(await page.locator("main > div").getAttribute("dir"), "ltr");
    step("the navigation opens the products in English on a computer");

    // The two sizes that the other journeys do not have.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(origin + address({ period: "7d" }));
    await shows(page, { rows: [10, 9, 8, 7, 6], counts: { all: 5, published: 4, waiting: 1, archived: 1 }, undated: 3 });
    await fits(page, "the phone page in English");
    if (shots) await page.screenshot({ path: `${shots}/products-phone-en.png`, fullPage: true });
    await page.setViewportSize({ width: 1366, height: 900 });
    await context.addCookies([{ url: origin, name: "souqak-lang", value: "ar" }]);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: words.title })).toBeVisible();
    await shows(page, { rows: [10, 9, 8, 7, 6], counts: { all: 5, published: 4, waiting: 1, archived: 1 }, undated: 3 });
    await fits(page, "the computer page in Arabic");
    if (shots) await page.screenshot({ path: `${shots}/products-computer-ar.png`, fullPage: true });
    step("the page also fits a phone in English and a computer in Arabic");
    assert.deepEqual(problems, []);
    await context.close();
  }

  async function choose() {
    const word = { page: "اختر كل ما في الصفحة", clear: "إلغاء الاختيار", hidden: "يخفيها البحث أو الفلتر", most: "هذا أقصى عدد يمكن اختياره" };
    const { context, page, problems } = await visitor("ar", { width: 1366, height: 900 });
    const shot = (target, name) => shots && target.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
    const tick = (key, target = page) => target.locator(`[data-product="${key}"] input[type=checkbox]`);
    const pageBox = (target = page) => target.locator("#choose-page");
    const clear = (target = page) => target.getByTestId("choice-clear");
    const inAddress = target => (new URL(target.url()).searchParams.get("choose") ?? "").split(".").slice(1).map(Number);
    /** The number, how many of them are hidden, the words for both, the address and the boxes of this page say the same. */
    async function chosen(keys, hidden = 0, target = page) {
      const count = target.getByTestId("choice-count");
      await expect(count).toHaveAttribute("data-chosen", String(keys.length), { timeout: 30_000 });
      await expect(count).toHaveAttribute("data-hidden", String(hidden));
      await expect(count).toHaveRole("status");
      const text = await count.innerText();
      assert.ok(text.startsWith(String(keys.length)), text);
      assert.equal(/يخفيها البحث|hidden by the search/.test(text), hidden > 0, text);
      assert.deepEqual(inAddress(target).sort(), keys.map(key => numbers[key]).sort());
      const boxes = await target.locator("[data-product]").evaluateAll(rows => rows.map(row => [row.dataset.product, row.querySelector("input").checked]));
      assert.deepEqual(boxes.filter(([, on]) => on).map(([key]) => key).sort(), boxes.map(([key]) => key).filter(key => keys.includes(key)).sort());
      await expect(clear(target)).toHaveCount(keys.length ? 1 : 0);
      if (boxes.length) {
        const on = boxes.filter(([, on]) => on).length;
        assert.deepEqual(await pageBox(target).evaluate(node => [node.checked, node.indeterminate]), [on === boxes.length, on > 0 && on < boxes.length]);
      } else await expect(pageBox(target)).toHaveCount(0);
    }
    async function accessible(target, what) {
      const { violations } = await new AxeBuilder({ page: target }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      assert.deepEqual(violations.map(({ id, nodes }) => [id, nodes[0].html.slice(0, 160)]), [], what);
    }
    const status = name => page.getByRole("navigation", { name: "تصفية حسب الحالة" }).getByRole("link", { name: statusWords[name] });
    const field = page.getByLabel(words.search, { exact: true });

    await page.goto(origin + address());
    await signIn(page, chooser);
    await chosen([]);
    assert.deepEqual(await page.locator("main button").allInnerTexts(), [words.submit], "with nothing chosen there is no action");
    await fits(page, "the page with nothing chosen");
    await shot(page, "choice-none-computer");
    await page.getByRole("checkbox", { name: "منتج تجريبي 12", exact: true }).check();
    await tick(id(10)).check();
    await chosen([id(12), id(10)]);
    assert.deepEqual(await page.locator("main button").allInnerTexts(), [words.submit, word.clear], "a choice offers only its end");
    await accessible(page, "two chosen");
    await shot(page, "choice-two-computer");
    step("a product is chosen by the box with its name, and a choice offers no action but its end");

    await status("published").click();
    await chosen([id(12), id(10)], 2);
    await tick(id(9)).check();
    await chosen([id(12), id(10), id(9)], 2);
    await expect(page.getByTestId("choice-count")).toContainText("2 منها " + word.hidden);
    await fits(page, "the page with hidden ones");
    await shot(page, "choice-hidden-computer");
    await field.fill("PRODUCT 1");
    await field.press("Enter");
    await expect(page.locator("[data-product]")).toHaveCount(1);
    await chosen([id(12), id(10), id(9)], 3);
    await detailsLinks(page);
    await page.getByRole("link", { name: words.clear }).click();
    await expect(page.locator("[data-product]")).toHaveCount(10);
    await chosen([id(12), id(10), id(9)]);
    step("the choice stays through a status and a search, and the page says how many of it they hide");

    await page.getByRole("link", { name: words.next, exact: true }).click();
    await expect(page.locator("[data-product]")).toHaveCount(1);
    await chosen([id(12), id(10), id(9)]);
    await pageBox().check();
    const four = [id(12), id(10), id(9), id(1)];
    await chosen(four);
    await detailsLinks(page);
    await page.getByRole("link", { name: words.previous, exact: true }).click();
    await expect(page.locator("[data-product]")).toHaveCount(10);
    await chosen(four);
    await page.goBack();
    await expect(page.locator("[data-product]")).toHaveCount(1);
    await chosen(four);
    await page.reload();
    await chosen(four);
    await tick(id(1)).focus();
    assert.equal(await comesBack(page), false, "the page was not taken away for the check");
    await chosen(four);
    await expect(tick(id(1))).toBeFocused();
    await page.goto(origin + address({ page: "9", choose: new URL(page.url()).searchParams.get("choose") }));
    await expect(page).toHaveURL(url => url.searchParams.get("page") === "2");
    await chosen(four);
    step("it stays through pages, Back, a reload and another window, and another page does not count as hidden");

    const written = new URL(page.url()).searchParams.get("choose");
    const holder = written.split(".")[0];
    await page.goto(origin + address({ product: "nothing", choose: written }));
    await page.getByTestId("back").click();
    await chosen(four);

    await page.goto(origin + address({ search: "nothing like this", choose: written }));
    await expect(page.getByText(words.empty, { exact: true })).toBeVisible();
    await chosen(four, 4);
    await shot(page, "choice-no-results-computer");
    await clear().focus();
    await page.keyboard.press("Enter");
    await chosen([]);
    await expect(page.getByTestId("choice-count")).toBeFocused();
    await page.goto(origin + address({ search: "a\u0001b", choose: written }));
    await expect(page.getByRole("alert").filter({ hasText: "احذف الرموز" })).toBeVisible();
    await chosen(four, 4);
    await page.goto(origin + address());
    await pageBox().focus();
    await page.keyboard.press("Space");
    const first = everything.slice(0, 10).map(id);
    await chosen(first);
    await tick(first[3]).press("Space");
    await chosen(first.filter(key => key !== first[3]));
    await pageBox().press("Space");
    await chosen(first);
    await pageBox().press("Space");
    await chosen([]);
    await tick(first[0]).press("Space");
    await clear().press("Enter");
    await chosen([]);
    await expect(pageBox()).toBeFocused();
    step("without a result the choice still shows and can be ended, and the keyboard alone does all of it");

    // What this person did not choose here: numbers of another store, unknown ones, another store's address, broken ones.
    for (const [what, where] of [["a number of another store", address({ choose: `${holder}.${numbers["many-1"]}.999999` })],
      ["the choice in another store", address({ choose: written }, many)], ["another holder", address({ choose: written.replace(holder, "0123456789abcdef") })],
      ["two choices", address({ choose: written }) + "&choose=" + written], ["no choice", address({ choose: "1,2" })]]) {
      await page.goto(origin + where);
      await expect(page.getByTestId("choice-count"), what).toHaveAttribute("data-chosen", "0", { timeout: 30_000 });
      await expect(page.locator("[data-product] input:checked"), what).toHaveCount(0);
      await expect(clear(), what).toHaveCount(0);
    }
    await page.goto(origin + address({ choose: `${holder}.${numbers["many-1"]}.${numbers[id(8)]}` }));
    await expect(page.getByTestId("choice-count")).toHaveAttribute("data-chosen", "1", { timeout: 30_000 });
    const other = await visitor();
    await other.page.goto(origin + address({ choose: written }));
    await signIn(other.page, colleague);
    await expect(other.page.getByTestId("choice-count")).toHaveAttribute("data-chosen", "0", { timeout: 30_000 });
    assert.deepEqual(other.problems, []);
    await other.context.close();
    step("a product of another store, another store and another person of the same store have no part in it");

    // The same person signs in on a phone with the address, in both languages.
    const phone = await visitor();
    await phone.page.goto(origin + address({ status: "published", choose: written }));
    await signIn(phone.page, chooser);
    await chosen(four, 2, phone.page);
    for (const lang of ["ar", "en"]) {
      await phone.context.addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
      await phone.page.goto(origin + address({ status: "published", choose: written }));
      await chosen(four, 2, phone.page);
      if (lang === "en") for (const text of ["Select all on this page", "4 selected", "2 of them hidden by the search or filter", "Clear selection"])
        await expect(phone.page.getByTestId("choice-bar")).toContainText(text);
      await fits(phone.page, "the phone page with a choice, " + lang);
      await accessible(phone.page, "the phone page with a choice, " + lang);
      const [count, end] = [await phone.page.getByTestId("choice-count").boundingBox(), await clear(phone.page).boundingBox()];
      assert.ok(count.y < end.y + end.height && end.y < count.y + count.height, "the number and the end of the choice share a line");
      await shot(phone.page, "choice-hidden-phone-" + lang);
    }
    await tick(id(8), phone.page).tap();
    await chosen([...four, id(8)], 2, phone.page);
    await clear(phone.page).tap();
    await chosen([], 0, phone.page);
    assert.deepEqual(phone.problems, []);
    await phone.context.close();
    step("sign-in brings the choice back, and it fits a phone in Arabic and English");

    await context.addCookies([{ url: origin, name: "souqak-lang", value: "en" }]);
    await page.goto(origin + address({ status: "published", choose: written }));
    await chosen(four, 2);
    await fits(page, "the computer page in English with a choice");
    await accessible(page, "the computer page in English with a choice");
    await shot(page, "choice-hidden-computer-en");
    await context.addCookies([{ url: origin, name: "souqak-lang", value: "ar" }]);

    // The newest of the 112 come first. 93 are chosen, and page 11 has ten others.
    const of = (from, to) => Array.from({ length: to - from + 1 }, (_, n) => "many-" + (113 - from - n));
    await page.goto(origin + address({}, many));
    await tick("many-112").check();
    const here = new URL(page.url()).searchParams.get("choose").split(".")[0];
    const at = keys => address({ page: "11", choose: [here, ...keys.map(key => numbers[key])].join(".") }, many);
    await page.goto(origin + at(of(1, 93)));
    await chosen(of(1, 93));
    await pageBox().click();
    await expect(page.getByTestId("choice-count")).toContainText("لم نضف شيئًا");
    await chosen(of(1, 93));
    await shot(page, "choice-page-refused-computer");
    for (const key of of(101, 107)) await tick(key).check();
    const full = [...of(1, 93), ...of(101, 107)];
    await expect(page.getByTestId("choice-count")).toContainText("100 محدد · " + word.most);
    await expect(page.getByTestId("choice-count")).not.toContainText("لم نضف شيئًا");
    await chosen(full);
    for (const key of of(108, 110)) await expect(tick(key)).toBeDisabled();
    await expect(pageBox()).toBeDisabled();
    // The mark of a closed box is grey, also with the dash of a page that is chosen in part.
    await expect(page.locator("#choose-page + span")).toHaveCSS("background-color", "rgb(236, 238, 242)");
    await accessible(page, "at the limit");
    await shot(page, "choice-full-computer");
    await tick("many-12").uncheck();
    await chosen(full.filter(key => key !== "many-12"));
    await expect(page.getByTestId("choice-count")).not.toContainText(word.most);
    for (const key of of(108, 110)) await expect(tick(key)).toBeEnabled();
    await expect(pageBox()).toBeEnabled();
    await page.goto(origin + at(of(1, 110)));
    await chosenAtMost();
    // The page never writes these. An unknown number and one of another store take two of the hundred places, and many-1 has the 101st.
    const inPart = "في الرابط أكثر من 100 اختيار، وقُرئ أول 100 منها فقط";
    const long = [999999, numbers[id(1)], ...[...of(1, 98), "many-1"].map(key => numbers[key])];
    assert.equal(new Set(long).size, 101);
    const over = address({ page: "12", choose: [here, ...long].join(".") }, many);
    await page.goto(origin + over);
    await expect(page.getByTestId("choice-count")).toHaveAttribute("data-chosen", "98", { timeout: 30_000 });
    await expect(page.getByTestId("choice-count")).toContainText("98 محدد · " + inPart);
    await expect(page.getByTestId("choice-count")).not.toContainText(word.most);
    await expect(tick("many-1")).not.toBeChecked();
    await fits(page, "the page with an address over the limit");
    await shot(page, "choice-over-computer");
    await context.addCookies([{ url: origin, name: "souqak-lang", value: "en" }]);
    await page.reload();
    await expect(page.getByTestId("choice-count")).toContainText("98 selected · The link has more than 100 choices, and only the first 100 were read", { timeout: 30_000 });
    await context.addCookies([{ url: origin, name: "souqak-lang", value: "ar" }]);
    await page.reload();
    await tick("many-1").check();
    await expect(page.getByTestId("choice-count")).not.toContainText(inPart);
    await chosen([...of(1, 98), "many-1"]);
    step("an address with more than a hundred says that only the first hundred were read, also when some of them are not of this store");
    step("a hundred can be chosen, the page box adds all of its page or nothing and says so, and one less opens the boxes again");

    /** An address with more than the limit counts its first hundred. The address itself is written again with the next change. */
    async function chosenAtMost() {
      await expect(page.getByTestId("choice-count")).toHaveAttribute("data-chosen", "100", { timeout: 30_000 });
      await expect(page.getByTestId("choice-count")).toContainText(word.most);
      await expect(page.getByTestId("choice-count")).toContainText("وقُرئ أول 100 منها فقط");
      await expect(page.locator("[data-product] input:checked")).toHaveCount(0);
    }

    // Another right changes while the page is open: the page stays open, is loaded again once, and the choice is over.
    let loads = 0;
    page.on("load", () => { loads++; });
    const shown = page.getByTestId("choice-count"), three = of(1, 3);
    const write = [...rights, "vendor.catalog.write"];
    const empty = async what => {
      await expect(shown, what).toHaveAttribute("data-chosen", "0", { timeout: 30_000 });
      await expect(page.locator("[data-product] input:checked"), what).toHaveCount(0);
      await expect(clear(), what).toHaveCount(0);
    };
    await giveRights("v1-write", write);
    for (const [what, version, next] of [["a right taken away", "v1-less", rights], ["a right given", "v1-more", write]]) {
      await page.goto(origin + address({}, many));
      for (const key of three) await tick(key).check();
      const old = page.url();
      // One page further, so that Back has the choice in its address.
      await page.goto(origin + address({ page: "2", choose: new URL(old).searchParams.get("choose") }, many));
      await expect(shown).toHaveAttribute("data-chosen", "3", { timeout: 30_000 });
      loads = 0;
      assert.equal(await comesBack(page), false, "the page was not taken away for the check");
      await expect(shown).toHaveAttribute("data-chosen", "3");
      assert.equal(loads, 0, "without a change of rights the page is not loaded again");
      await giveRights(version, next);
      assert.equal(await comesBack(page), false, "the page was not taken away for the check");
      await empty(what);
      await expect(page.locator("[data-product]")).toHaveCount(10);
      assert.equal(await comesBack(page), false, "the page was not taken away for the check");
      await empty(what);
      assert.equal(loads, 1, what + ": loaded again once");
      await page.goBack();
      await expect(page).toHaveURL(old);
      await empty(what + ", then Back");
      await page.goto(old);
      await empty(what + ", then the old address");
    }
    step("the choice ends when another right is taken or given, with one new load, and neither Back nor the old address returns it");

    // Another stored page of the vendor home does not ask for the same rights.
    await page.goto(origin + "/vendor/home?tab=orders&store=" + many);
    const orders = page.locator("main p bdi").first();
    await expect(orders).toBeVisible({ timeout: 30_000 });
    loads = 0;
    await giveRights("v1-orders", rights);
    await comesBack(page);
    await expect(orders).toBeVisible();
    assert.equal(loads, 0, "the orders were loaded again");
    step("the stored orders stay as they are when a right changes that they do not need");

    // A right of the page itself is taken away while it is open, and given back.
    // Chosen anew: the choice from before the changes above is over.
    await page.goto(origin + address({}, many));
    for (const key of three) await tick(key).check();
    await chosen(three);
    const before = page.url();
    await giveRights("v2", rights.slice(1));
    assert.equal(await comesBack(page), false, "the page was not taken away for the check");
    await expect(page.getByRole("alert").filter({ hasText: words.denied })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("[data-product], [data-testid=choice-bar]")).toHaveCount(0);
    await giveRights("v3", rights);
    await page.goto(before);
    await expect(page.getByTestId("choice-count")).toHaveAttribute("data-chosen", "0", { timeout: 30_000 });
    await expect(page.locator("[data-product] input:checked")).toHaveCount(0);
    step("the choice ends when a right is withdrawn, and does not come back with the right");

    // ACC-002 uses the already signed-in two-store vendor and the protected chooser.
    await page.goto(origin + address());
    await chosen([]);
    await tick(id(12)).check();
    await chosen([id(12)]);
    const oldAddress = page.url();

    async function openStoreChooser() {
      await page.locator("#vendor-frame-account").click();
      await page.getByRole("link", { name: "اختر متجرًا آخر", exact: true }).click();
      await expect(page.getByRole("heading", { name: "اختر المتجر", exact: true })).toBeVisible();
    }
    async function switchStore(nextStore) {
      await openStoreChooser();
      await page.locator(`main a[href="${address({}, nextStore)}"]`).click();
      await expect(page).toHaveURL(url => url.searchParams.get("store") === nextStore);
      await chosen([]);
    }
    async function selectionEnded(target, why) {
      await expect(target.getByTestId("choice-count"), why).toHaveAttribute("data-chosen", "0");
      await expect(target.locator("[data-product] input:checked"), why).toHaveCount(0);
    }
    async function backTo(expected) {
      await Promise.all([
        page.waitForURL(expected, { waitUntil: "domcontentloaded" }),
        page.evaluate(() => setTimeout(() => history.back(), 0)),
      ]);
    }

    const otherTab = await context.newPage();
    await otherTab.goto(oldAddress);
    await chosen([id(12)], 0, otherTab);
    await page.bringToFront();
    await switchStore(many);
    await tick("many-112").check();
    await chosen(["many-112"]);
    const oldManyAddress = page.url();
    await switchStore(store);
    await backTo(url => url.searchParams.get("from") === many);
    await backTo(oldManyAddress);
    await selectionEnded(page, "Back does not restore the other store's selection");
    await backTo(url => url.searchParams.get("from") === store);
    await backTo(oldAddress);
    await selectionEnded(page, "Back does not restore the original selection");
    await page.goto(oldAddress);
    await selectionEnded(page, "the original selection stays invalid after switching back");
    await shot(page, "choice-after-switch-ar-computer");
    await page.goto(oldManyAddress);
    await selectionEnded(page, "the selection from the other store also ended");
    await otherTab.reload();
    await chosen([id(12)], 0, otherTab);
    await otherTab.close();
    step("switching stores retires old selections on Back and old addresses in the switching tab");

    await page.goto(oldAddress);
    await tick(id(12)).check();
    await chosen([id(12)]);
    const freshAddress = page.url();
    assert.notEqual(freshAddress, oldAddress);
    await page.reload();
    await chosen([id(12)]);
    await status("published").click();
    await chosen([id(12)], 1);
    await switchStore(store);
    await page.goto(freshAddress);
    await chosen([id(12)]);
    step("a fresh selection survives reload, filtering and choosing the same store");

    await openStoreChooser();
    await giveRights("v4-denied-switch", rights.slice(1));
    await page.locator(`main a[href="${address({}, many)}"]`).click();
    await expect(page.getByRole("alert").filter({ hasText: words.denied })).toBeVisible();
    await expect(page.locator("[data-product], [data-testid=choice-bar]")).toHaveCount(0);
    await giveRights("v5-after-denial", rights);
    await page.goto(origin + address({}, many));
    await chosen([]);
    await page.goto(freshAddress);
    await chosen([id(12)]);
    step("a denied switch does not retire a selection on a later ordinary store visit");

    const independent = await visitor("en");
    await independent.page.goto(oldAddress);
    await signIn(independent.page, chooser);
    await chosen([id(12)], 0, independent.page);
    await independent.page.addInitScript(() => {
      Object.defineProperty(window, "sessionStorage", { get() { throw new DOMException("Storage blocked", "SecurityError"); } });
    });
    await independent.page.reload();
    await selectionEnded(independent.page, "an address selection is unavailable when tab storage is blocked");
    await tick(id(12), independent.page).tap();
    await chosen([id(12)], 0, independent.page);
    await shot(independent.page, "choice-without-storage-en-phone");
    assert.deepEqual(independent.problems, []);
    await independent.context.close();
    step("a separate sign-in can open the original choice and blocked tab storage allows fresh choices only");
    assert.deepEqual(problems, []);
    await context.close();
  }

  async function refuse() {
    for (const [person, label] of [[catalogOnly, "without the order grant"], [ordersOnly, "without the product grant"],
      [split, "with the two grants in two stores"], [people.twoStores, "with grants for other stores only"]]) {
      const { context, page } = await visitor();
      await page.goto(origin + address());
      await signIn(page, person);
      await expect(page.getByRole("alert").filter({ hasText: words.denied })).toBeVisible({ timeout: 30_000 });
      const html = await page.content() + await (await context.request.get(origin + address())).text();
      for (const text of [id(1), "منتج تجريبي", "Test product", "data-count"]) assert.equal(html.includes(text), false, `${label} the page shows ${text}`);
      await context.close();
    }
    step("a missing grant refuses the whole page, and its answer holds no product and no number");
  }

  async function withdraw() {
    const { context, page } = await visitor();
    await page.goto(origin + address());
    await signIn(page, people.vendor);
    await expect(page.locator("[data-product]")).toHaveCount(10, { timeout: 30_000 });
    const messages = page.locator("#vendor-frame-messages");
    await expect(messages).toHaveCount(0);
    await as(null, "UPDATE souqak.memberships SET permissions=array_append(permissions,'business.message.read') WHERE user_id=$1 AND merchant_id=$2", [people.vendor.accountId, store]);
    await page.reload();
    if (process.env.SOUQAK_MESSAGES === "1") {
      await page.getByRole("button", { name: "قائمة المتجر" }).click();
      await expect(messages).toBeVisible();
      await expect(messages).toHaveAttribute("href", "/vendor/conversations?lang=ar&store=" + store, { timeout: 30_000 });
      step("the enabled Messages link names the store only for a person who may read its messages");
    } else {
      await expect(messages).toHaveCount(0);
      step("the Messages link stays unavailable while the service is disabled");
    }

    await page.locator("#product-search").fill("not sent yet");
    await as(null, "UPDATE souqak.memberships SET permissions=array_remove(permissions,$2) WHERE user_id=$1", [people.vendor.accountId, rights[0]]);
    assert.equal(await comesBack(page), false, "the page was not taken away for the check");
    await expect(page.getByRole("alert").filter({ hasText: words.denied })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("[data-product], #product-search")).toHaveCount(0);
    assert.equal(await page.evaluate(() => document.documentElement.outerHTML.includes("not sent yet")), false);
    step("a grant withdrawn while the page is open removes the products and the typed words");
    await context.close();
  }
}
