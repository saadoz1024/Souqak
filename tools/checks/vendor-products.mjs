// VEN-013. After a build, run through tools/app-local.mjs on an unused loopback port. Needs Chrome. With
// SOUQAK_TEST_PG_BIN it runs on a temporary native PostgreSQL. SOUQAK_SHOTS=<folder> keeps pictures.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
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

function address({ search, status, period, page } = {}) {
  const params = new URLSearchParams({ tab: "products", store });
  for (const [key, value] of Object.entries({ search, status, period, page })) if (value) params.set(key, value);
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
    const outcomes = await Promise.allSettled([find(), english(), refuse()]);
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
    await page.getByRole("button", { name: words.submit, exact: true }).click();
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

    // The stored rows are no way to the sample product, and nothing on the page can change one.
    await page.goto(origin + address());
    assert.deepEqual(await page.locator("[data-product] :is(a, button, input)").count(), 0);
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
    await page.getByRole("navigation", { name: "Vendor dashboard navigation" }).getByRole("link", { name: "Products", exact: true }).click({ timeout: 30_000 });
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
    const messages = page.getByRole("link", { name: "الرسائل", exact: true });
    await expect(messages).toHaveAttribute("href", "/vendor/conversations?lang=ar");
    await as(null, "UPDATE souqak.memberships SET permissions=array_append(permissions,'business.message.read') WHERE user_id=$1 AND merchant_id=$2", [people.vendor.accountId, store]);
    await page.reload();
    await expect(messages).toHaveAttribute("href", "/vendor/conversations?lang=ar&store=" + store, { timeout: 30_000 });
    step("the Messages link names the store only for a person who may read its messages");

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
