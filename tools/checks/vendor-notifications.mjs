// VEN-031. After a build or with --dev, run through tools/app-local.mjs on an unused loopback port. Needs Chrome.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const rights = ["vendor.order.read", "vendor.catalog.read"];

export default async function check({ origin, as, addPerson }) {
  const join = (person, store, names) =>
    as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [person.accountId, store, names]);
  const reader = await addPerson("noticeReader");
  const colleague = await addPerson("noticeColleague");
  const outsider = await addPerson("noticeOutsider");
  const withoutOrders = await addPerson("noticeWithoutOrders");
  const withoutProducts = await addPerson("noticeWithoutProducts");
  for (const person of [reader, colleague]) await join(person, "test-one", rights);
  await join(outsider, "test-two", rights);
  await join(withoutOrders, "test-one", ["vendor.catalog.read"]);
  await join(withoutProducts, "test-one", ["vendor.order.read"]);

  /** One notice for one person. The order number is what tells the texts apart on the page. */
  async function order(person, store, number) {
    const subject = randomUUID();
    await as(null, `SELECT souqak.notify('vendor.order.new', $1, person => $2, business => $3,
      permission => 'vendor.order.read', vals => jsonb_build_object('number', $4::text))`,
    [subject, person.accountId, store, number]);
    return (await as(null, "SELECT id FROM souqak.notifications WHERE subject_id=$1", [subject]))[0].id;
  }
  const oldest = await order(reader, "test-one", "7000");
  for (let n = 1; n <= 20; n++) await order(reader, "test-one", String(7000 + n));
  await as(null, `SELECT souqak.notify('vendor.stock.low', 'test-one-product-1', person => $1, business => 'test-one',
    permission => 'vendor.catalog.read', vals => '{"count":"3"}')`, [reader.accountId]);
  const [{ id: stock }] = await as(null, "SELECT id FROM souqak.notifications WHERE subject_id='test-one-product-1'");
  const newest = await order(reader, "test-one", "7100");
  const readBefore = await order(reader, "test-one", "7101");
  await as(null, "UPDATE souqak.notifications SET read_at=now() WHERE id=$1", [readBefore]);
  const ofColleague = await order(colleague, "test-one", "8001");
  const ofOtherStore = await order(outsider, "test-two", "9001");
  await as(null, `SELECT souqak.notify('vendor.stock.low', 'test-one-product-2', person => $1, business => 'test-one',
    permission => 'vendor.catalog.read', vals => '{"count":"4"}')`, [withoutOrders.accountId]);
  await order(withoutProducts, "test-one", "8003");
  const [{ told }] = await as(null, "SELECT count(DISTINCT person_id)::int AS told FROM souqak.notifications WHERE person_id = ANY($1)",
    [[withoutOrders.accountId, withoutProducts.accountId]]);
  assert.equal(told, 2, "each refused person must have a notice that could leak");

  const marks = async () => JSON.stringify(await as(null, "SELECT id, read_at::text FROM souqak.notifications ORDER BY id"));
  const browser = await chromium.launch({ channel: "chrome" });
  const shots = process.env.SOUQAK_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const words = { alert: "لا يمكنك عرض هذه اللوحة.", entry: "الإشعارات", menu: "التنقل في لوحة التاجر", missing: "هذا الإشعار غير متاح." };
  const list = "/vendor/home?tab=notifications&store=test-one";

  async function visitor(person) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await context.addCookies([{ url: origin, name: "souqak-lang", value: "ar" }]);
    const page = await context.newPage();
    page.setDefaultNavigationTimeout(150_000);
    const problems = [];
    page.on("pageerror", error => problems.push(error.message));
    context.on("request", request => {
      if (/^\/api\/(?:notifications|vendor\/notices)/.test(new URL(request.url()).pathname)) problems.push("Asked " + request.url());
    });
    await page.goto(origin + "/vendor/home?tab=notifications");
    await expect(page).toHaveURL(url => url.pathname === "/sign-in");
    await page.locator("#email").fill(person.email);
    await page.locator("#password").fill(person.password);
    await page.locator("#password").press("Enter");
    await expect(page).toHaveURL(url => url.pathname === "/vendor/home", { timeout: 90_000 });
    return { context, page, problems, shot: name => shots && page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }) };
  }
  const step = text => console.log("ok - " + text);

  try {
    // Signing in stores a notice of its own, so everybody signs in before the marks are noted.
    const [own, ...refused] = await Promise.all([reader, withoutOrders, withoutProducts].map(visitor));
    const stored = await marks();
    const journeys = await Promise.allSettled([readOwn(own, stored), ...refused.map(refuse)]);
    for (const { status, reason } of journeys) if (status === "rejected") throw reason;
    assert.equal(await marks(), stored, "a stored read mark changed");
    step("no stored read mark changed in any journey");
  } finally {
    await browser.close();
  }

  async function readOwn({ page, problems, shot }, stored) {
    const rows = page.locator('main li[data-read]');
    const unread = page.getByTestId("unread-count");
    const heading = page.locator("#vendor-notification");
    const filter = name => page.getByRole("navigation", { name: "تصفية الإشعارات" }).getByRole("link", { name, exact: true });

    await page.goto(origin + "/vendor/home");
    await page.getByRole("navigation", { name: words.menu }).getByRole("link", { name: words.entry, exact: true }).click();
    await expect(page).toHaveURL(origin + list);
    await expect(rows).toHaveCount(20);
    // The new sign-in, then the newest order.
    await expect(rows.nth(1)).toContainText("7101");
    await expect(unread).toHaveText("24");
    for (const foreign of ["8001", "9001"]) assert.equal((await page.content()).includes(foreign), false);
    const bell = page.locator("#vendor-frame-notifications");
    await expect(bell).toHaveAttribute("aria-current", "page");
    await expect(bell).toHaveAttribute("href", list);
    await expect(page.locator("#vendor-frame-messages")).toHaveCount(0);
    await shot("list");
    step("the link in the menu opens the person's own notices, newest first");

    await filter("مقروءة").click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("7101");
    await filter("غير مقروءة").click();
    await expect(rows).toHaveCount(20);
    await expect(page.locator('main li[data-read="true"]')).toHaveCount(0);
    await expect(unread).toHaveText("24");
    await shot("unread");
    step("read shows the one read notice, unread shows only unread ones");

    await page.locator(`#notice-${newest}`).click();
    await expect(heading).toBeFocused();
    const event = page.getByRole("region", { name: await heading.innerText() });
    await expect(event).toContainText("7100");
    await expect(event).toContainText("غير مقروء");
    await expect(event.locator("time")).toBeVisible();
    await expect(event).toContainText("غير متاح هنا");
    await expect(unread).toHaveText("24");
    await shot("opened");
    await page.reload();
    await expect(event).toContainText("غير مقروء");
    await page.getByRole("link", { name: "إغلاق الإشعار" }).click();
    await expect(page).toHaveURL(url => url.searchParams.get("status") === "unread" && !url.searchParams.has("notice"));
    await expect(page.locator(`#notice-${newest}`)).toBeFocused();
    await page.locator(`#notice-${stock}`).click();
    await expect(page.getByRole("definition").filter({ hasText: "منتج" })).toBeVisible();
    step("opening shows the event, which stays unread after a reload, and closing returns to the row and filter");

    await filter("الكل").click();
    await page.getByRole("link", { name: "الإشعارات الأقدم" }).click();
    await expect(rows).toHaveCount(5);
    await expect(page.locator(`#notice-${oldest}`)).toBeVisible();
    await page.goto(`${origin}${list}&notice=${oldest}`);
    await expect(page.locator("section").filter({ has: heading })).toContainText("7000");
    step("older notices page, and a direct link opens one that is not on the first page");

    // The browser's Back, not the close link: it has to find the opened row by itself, on both pages of a filtered list.
    // Rows in the middle, cut off rows and changed lists are in vendor-notice-back.mjs.
    for (const [lang, older, pages] of [["ar", "الإشعارات الأقدم", "صفحات الإشعارات"], ["en", "Older notifications", "Notification pages"]]) {
      await page.context().addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
      for (const [last, count] of [[false, 20], [true, 2]]) {
        await page.goto(`${origin}${list}&status=unread&topic=orders`);
        if (last) await page.getByRole("link", { name: older, exact: true }).press("Enter");
        await expect(rows).toHaveCount(count);
        const before = page.url(), row = rows.last().locator("a[id^=notice-]"), id = await row.getAttribute("id");
        // What follows the last row: the first link to another page of the list.
        const next = await page.getByRole("navigation", { name: pages, exact: true }).getByRole("link").first().getAttribute("href");
        await row.focus();
        const place = await page.evaluate(() => scrollY);
        // The two rows of the older page can fit on one screen. There only the row, the focus and the address count.
        if (!last) assert.ok(place > 0, "the row must be below the first screen, or this proves nothing");
        await page.keyboard.press("Enter");
        await expect(heading).toBeFocused();
        await page.goBack();
        await expect(page.locator("#" + id)).toBeFocused();
        await expect(page.locator("#" + id)).toBeInViewport({ ratio: 1 });
        assert.equal(page.url().split("#")[0], before.split("#")[0], "Back lost a filter or the page");
        await expect(rows).toHaveCount(count);
        const after = await page.evaluate(() => scrollY);
        console.log(`   ${lang}, ${count} rows: scroll ${place} before, ${after} after Back`);
        assert.ok(Math.abs(after - place) <= 1, `scroll ${place} before, ${after} after Back`);
        await page.keyboard.press("Tab");
        assert.equal(await page.evaluate(() => document.activeElement.getAttribute("href")), next, "the next Tab must go on from the row");
      }
    }
    await page.context().addCookies([{ url: origin, name: "souqak-lang", value: "ar" }]);
    step("Back from an opened notice returns to its row, with the filters, the page and the keyboard");

    for (const id of [ofColleague, ofOtherStore, randomUUID()]) {
      await page.goto(`${origin}${list}&notice=${id}`);
      await expect(heading).toHaveText(words.missing);
      for (const foreign of ["8001", "9001"]) assert.equal((await page.content()).includes(foreign), false);
    }
    await page.goto(origin + "/vendor/home?tab=notifications&store=test-two");
    await expect(page.getByRole("alert").filter({ hasText: words.alert })).toBeVisible();
    await expect(rows).toHaveCount(0);
    step("a colleague's notice, another store's notice and another store are refused");

    const small = async () => page.locator("main a, main button").evaluateAll(nodes => nodes.filter(node => {
      const box = node.getBoundingClientRect();
      return box.width < 44 || box.height < 44;
    }).map(node => node.textContent));
    await page.goto(origin + list);
    await expect(rows).toHaveCount(20);
    assert.deepEqual(await small(), []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

    assert.equal(await marks(), stored, "a stored read mark changed");
    step("no stored read mark changed");

    await as(null, "UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [reader.accountId, [rights[0]]]);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByRole("alert").filter({ hasText: words.alert })).toBeVisible({ timeout: 30_000 });
    await expect(rows).toHaveCount(0);
    step("a grant withdrawn while the page is open removes the notices");
    assert.deepEqual(problems, []);
  }

  async function refuse({ page, problems, shot }, index) {
    // The home itself is a stored page too, behind the same two rights. Its menu names the pages, also for who is refused.
    for (const path of ["/vendor/home?tab=notifications", list, list + "&status=unread", "/vendor/home"]) {
      await page.goto(origin + path);
      await expect(page.getByRole("alert").filter({ hasText: words.alert })).toBeVisible();
      const html = await page.content();
      for (const text of ["8001", "8003", "7100", "مخزون منخفض", "data-read", "unread-count"])
        assert.equal(html.includes(text), false, `${path} shows ${text}`);
    }
    await shot("denied-" + index);
    assert.deepEqual(problems, []);
    step(`without ${["the order", "the product"][index]} list grant the whole page is refused, and so is the home`);
  }
}
