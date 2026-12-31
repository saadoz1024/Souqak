// VEN-064: choose a category, choose notices and mark them as read. After a build, run through tools/app-local.mjs on an
// unused loopback port. Needs Chrome. With SOUQAK_TEST_PG_BIN it runs on a temporary native PostgreSQL.
// SOUQAK_SHOTS=<folder> keeps pictures. Four people do the same journey side by side: Arabic and English, 1366 and 390.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";

const rights = ["vendor.order.read", "vendor.catalog.read"];
const words = {
  ar: { categories: "فئات الإشعارات", filters: "تصفية الإشعارات", orders: "الطلبات", stock: "المخزون", quotes: "عروض الأسعار", every: "كل الفئات",
    unread: "غير مقروءة", reset: "عرض كل الإشعارات", statusAll: "الكل",
    all: "اختيار غير المقروءة في هذه الصفحة", mark: "تحديد كمقروءة", clear: "إلغاء الاختيار",
    chosen: n => `${n} محدد`, one: "أصبح إشعار واحد مقروءًا.", two: "أصبح إشعاران مقروءين.", none: "لا توجد إشعارات مطابقة.",
    failed: "تعذّر تحديدها كمقروءة. ما زال اختيارك كما هو، حاول مرة أخرى.", unsure: "لم نتأكد من تحديدها كمقروءة. ما زال اختيارك كما هو، حاول مرة أخرى.",
    gone: "لم تعد هذه الإشعارات متاحة.", denied: "لا يمكنك عرض هذه اللوحة." },
  en: { categories: "Notification categories", filters: "Filter notifications", orders: "Orders", stock: "Stock", quotes: "Quotes", every: "All categories",
    unread: "Unread", reset: "Show all notifications", statusAll: "All",
    all: "Select unread on this page", mark: "Mark as read", clear: "Clear selection",
    chosen: n => `${n} selected`, one: "1 notification marked as read.", two: "2 notifications marked as read.", none: "No matching notifications.",
    failed: "Couldn’t mark them as read. Your selection is kept, so try again.", unsure: "We couldn’t confirm that they are marked. Your selection is kept, so try again.",
    gone: "These notifications are no longer available.", denied: "You can’t view this dashboard." },
};

export default async function check({ origin, as, addPerson }) {
  const shots = process.env.SOUQAK_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const join = (person, store) => as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [person.accountId, store, rights]);
  async function notice(person, store, kind, permission, vals) {
    const subject = randomUUID();
    await as(null, "SELECT souqak.notify($1, $2, person => $3, business => $4, permission => $5, vals => $6::jsonb)",
      [kind, subject, person.accountId, store, permission, JSON.stringify(vals)]);
    return (await as(null, "SELECT id FROM souqak.notifications WHERE subject_id=$1", [subject]))[0].id;
  }
  const order = (person, store, number) => notice(person, store, "vendor.order.new", rights[0], { number });

  const colleague = await addPerson("markColleague");
  await join(colleague, "test-one");
  await order(colleague, "test-one", "8001");
  await notice(colleague, null, "account.sign-in.new", null, {});
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const runs = [["ar", 1366], ["ar", 390], ["en", 1366], ["en", 390]];
    // One after another: addPerson() keeps one confirmation code at a time, so two at once can take each other's.
    for (const run of runs) run.push(await addPerson("mark" + run.join("")));
    const done = await Promise.allSettled(runs.map(run => journey(...run)));
    const failed = done.filter(({ status }) => status === "rejected").map(({ reason }) => reason);
    if (failed.length) throw new AggregateError(failed, failed.map(String).join("\n"));
    const [{ marked }] = await as(null, "SELECT count(read_at)::int AS marked FROM souqak.notifications WHERE person_id=$1", [colleague.accountId]);
    assert.equal(marked, 0, "a colleague's notice was marked");
    console.log("ok - nothing of a colleague in the same store was marked by anybody");
  } finally {
    await browser.close();
  }

  async function journey(lang, width, person) {
    const w = words[lang], phone = width < 500, name = `${lang}-${width}`;
    const step = text => console.log(`ok - ${name}: ${text}`);
    for (const store of ["test-one", "test-two"]) await join(person, store);
    const orders = [];
    for (const number of ["7001", "7002", "7003", "7004"]) orders.push(await order(person, "test-one", number));
    const stock = await notice(person, "test-one", "vendor.stock.low", rights[1], { count: "3" });
    // Another product with the same quantity in the same minute: the two notices say exactly the same.
    const twin = await notice(person, "test-one", "vendor.stock.low", rights[1], { count: "3" });
    await as(null, "UPDATE souqak.notifications SET at=(SELECT at FROM souqak.notifications WHERE id=$1) WHERE id=$2", [stock, twin]);
    await order(person, "test-two", "9001");
    const read = async () => (await as(null, "SELECT id FROM souqak.notifications WHERE person_id=$1 AND read_at IS NOT NULL ORDER BY id",
      [person.accountId])).map(({ id }) => id);
    const expectRead = async ids => assert.deepEqual(await read(), [...ids].sort());
    const readMarks = () => as(null, "SELECT id, read_at::text AS read_at FROM souqak.notifications WHERE person_id=$1 AND read_at IS NOT NULL ORDER BY id",
      [person.accountId]);

    const context = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone });
    await context.addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
    const page = await context.newPage();
    page.setDefaultNavigationTimeout(90_000);
    const problems = [], sent = [], readPosts = [];
    page.on("pageerror", error => problems.push(error.message));
    context.on("request", request => {
      const { pathname } = new URL(request.url());
      if (request.method() === "POST" &&
          (pathname === "/api/notifications/read" || /^\/api\/vendor\/notices\/[^/]+\/read$/.test(pathname))) {
        readPosts.push(pathname);
      }
      if (pathname === "/api/vendor/notices/test-one/read") sent.push(JSON.parse(request.postData()).ids);
    });
    const write = "**/api/vendor/notices/*/read";
    const list = "/vendor/home?tab=notifications&store=test-one";
    const rows = page.locator("main li[data-read]"), unreadRows = page.locator('main li[data-read="false"]');
    const box = id => page.locator("#choose-" + id), all = page.locator("#choose-all");
    const bar = page.getByTestId("notice-bar"), mark = page.getByRole("button", { name: w.mark });
    const status = page.locator("main section").getByRole("status"), alert = page.locator("main section").getByRole("alert");
    const count = page.getByTestId("unread-count");
    const category = text => page.getByRole("navigation", { name: w.categories }).getByRole("link", { name: text, exact: true });
    const readStatus = text => page.getByRole("navigation", { name: w.filters }).getByRole("link", { name: text, exact: true });
    const reset = page.getByRole("link", { name: w.reset, exact: true });
    const shot = part => shots && page.screenshot({ path: `${shots}/${part}-${name}.png`, fullPage: true });
    // Touch on the phone, the space bar on the computer.
    async function choose(id) {
      if (phone) return page.locator("label").filter({ has: box(id) }).tap();
      await box(id).focus();
      await page.keyboard.press("Space");
    }
    async function press() {
      if (phone) return mark.tap();
      await mark.focus();
      await page.keyboard.press("Enter");
    }

    await page.goto(origin + list);
    await page.locator("#email").fill(person.email);
    await page.locator("#password").fill(person.password);
    await page.locator("#password").press("Enter");
    // Four orders, two of the stock and the new sign-in.
    await expect(rows).toHaveCount(7, { timeout: 90_000 });
    await expect(count).toHaveText("7");
    // The shared `font: inherit` once made these larger than drawn, which cost a row on a phone.
    await page.evaluate(async () => { await document.fonts.ready; });
    const links = page.getByRole("navigation", { name: w.categories }).getByRole("link");
    const shellBell = page.locator("#vendor-frame-notifications");
    await expect(shellBell).toHaveAttribute("aria-current", "page");
    await expect(shellBell).toHaveAttribute("href", list);
    await expect(page.locator('#vendor-frame-menu [aria-current]')).toHaveCount(0);
    const widths = phone ? [width] : [760, 761, 1099, 1100, width];
    for (const size of widths) {
      await page.setViewportSize({ width: size, height: phone ? 844 : 900 });
      expect(new Set(await links.evaluateAll(all => all.map(link => getComputedStyle(link).fontSize))))
        .toEqual(new Set([size >= 1100 ? "13px" : "14px"]));
      const boxes = await links.evaluateAll(elements => elements.map(link => {
        const { left, right, width, height } = link.getBoundingClientRect();
        return { left, right, width, height };
      }));
      assert.ok(boxes.every(box => box.width >= 44 && box.height >= 44 && box.left >= 0 && box.right <= size),
        `${name}: a category target is undersized or outside the viewport at ${size}px`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true,
        `${name}: shell and inbox overflow at ${size}px`);
    }
    await shot("start");
    await expect(reset).toHaveCount(0);
    for (const query of ["&status=read", "&topic=quotes", "&status=unread&topic=quotes&before=" + orders[0]]) {
      await page.goto(origin + list + query);
      await expect(page).toHaveURL(origin + list + query);
      await expect(rows).toHaveCount(0);
      await expect(page.getByText(w.none, { exact: true })).toBeVisible();
      await expect(reset).toHaveAttribute("href", list);
      const target = await reset.boundingBox();
      assert.ok(target && target.width >= 44 && target.height >= 44 && target.x >= 0 && target.x + target.width <= width,
        name + ": the empty-state reset is undersized or outside the viewport");
      if (phone) await reset.tap();
      else await reset.press("Enter");
      await expect(page).toHaveURL(origin + list);
      await expect(readStatus(w.statusAll)).toHaveAttribute("aria-current", "true");
      await expect(category(w.every)).toHaveAttribute("aria-current", "true");
      await expect(rows).toHaveCount(7);
      await expect(rows.filter({ hasText: "9001" })).toHaveCount(0);
      await expect(count).toHaveText("7");
      await expect(page.locator("main input:checked")).toHaveCount(0);
      await expect(reset).toHaveCount(0);
      assert.deepEqual(sent, []);
      assert.deepEqual(readPosts, [], "viewing and resetting empty results sends no read POST");
      await expectRead([]);
    }
    step("empty-state reset clears either filter or both and the cursor, keeps the store, and marks nothing");
    const choices = await page.locator("main li input").all();
    for (const choice of choices) {
      await expect(choice).toHaveAccessibleName(/\S/);
      await expect(choice).not.toBeChecked();
    }
    const named = await Promise.all(choices.map(choice => choice.ariaSnapshot()));
    assert.equal(named.length, 7);
    assert.equal(new Set(named).size, 7, "two tick boxes have the same name:\n" + named.join("\n"));
    assert.equal(await page.locator("#text-" + stock).textContent(), await page.locator("#text-" + twin).textContent());
    assert.equal(await page.locator("#time-" + stock).textContent(), await page.locator("#time-" + twin).textContent());
    step("every tick box has a name of its own, also for two notices with the same words and minute");
    await category(w.orders).click();
    await expect(page).toHaveURL(url => url.searchParams.get("topic") === "orders");
    await expect(category(w.orders)).toHaveAttribute("aria-current", "true");
    await expect(rows).toHaveCount(4);
    await expect(count).toHaveText("7");
    await expect(page.locator("#notice-count")).toContainText(lang === "ar" ? "في كل الفئات" : "in all categories");
    step("a category shows only its own notices");

    await expect(mark).toHaveAttribute("aria-disabled", "true");
    await mark.click({ force: true });
    assert.deepEqual(sent, []);
    const names = await Promise.all(orders.map(id => page.getByRole("checkbox", { name: new RegExp("700" + (orders.indexOf(id) + 1)) }).getAttribute("id")));
    assert.deepEqual(names, orders.map(id => "choose-" + id), "each tick box says which order it is");
    for (const target of await page.locator("main label:has(input), main a, main button").all()) {
      const { width: wide, height } = await target.boundingBox();
      assert.ok(wide >= 44 && height >= 44, `${await target.textContent()} is ${wide} x ${height}`);
    }

    await choose(orders[1]);
    await expect(all).toHaveJSProperty("indeterminate", true);
    await expect(all).toHaveAccessibleName(w.all);
    expect(await all.ariaSnapshot()).toContain("[checked=mixed]");
    await choose(orders[2]);
    await expect(bar).toContainText(w.chosen(2));
    await shot("chosen");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "the page is too wide");
    assert.deepEqual((await new AxeBuilder({ page }).include("main section").analyze()).violations.map(({ id, nodes }) => [id, nodes[0].html]), []);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(rows).toHaveCount(4);
    await expect(box(orders[1])).toBeChecked();
    step("nothing chosen sends nothing, two rows can be told apart, and the choice outlives a check of the session");

    await page.getByRole("button", { name: w.clear }).click();
    await expect(all).toBeFocused();
    await expect(all).not.toBeChecked();
    await expect(all).toHaveJSProperty("indeterminate", false);
    await choose(orders[1]);
    await category(w.every).click();
    await expect(rows).toHaveCount(7);
    await expect(page.locator("main input:checked")).toHaveCount(0);
    await page.goBack();
    await expect(rows).toHaveCount(4);
    await expect(page.locator("main input:checked")).toHaveCount(0);
    assert.deepEqual(sent, []);
    await expectRead([]);
    step("clearing, another category and Back end the choice without marking anything");

    await choose(orders[1]);
    await choose(orders[2]);
    // A screen reader knows the line before anything is said in it. By role, only what is in the accessibility tree is found.
    await expect(status).toHaveCount(1);
    await expect(status).toHaveText("");
    const region = await status.elementHandle();
    assert.equal((await region.boundingBox())?.height ?? 0, 0, "the empty line takes room");
    await page.route(write, route => route.fulfill({ status: 503, json: { error: "unavailable" } }));
    await press();
    await expect(alert).toHaveText(w.failed);
    await shot("failed");
    await page.unroute(write);
    await page.route(write, route => route.abort());
    await press();
    await expect(alert).toHaveText(w.unsure);
    await page.unroute(write);
    await expect(bar).toContainText(w.chosen(2));
    // "Gone" for notices that are still there: the list is loaded again and they stay chosen.
    await page.route(write, route => route.fulfill({ status: 404, json: { error: "missing" } }));
    await press();
    await expect(alert).toHaveText(w.gone);
    await expect(mark).toHaveAttribute("aria-disabled", "false");
    await expect(bar).toContainText(w.chosen(2));
    for (const id of [orders[1], orders[2]]) await expect(box(id)).toBeChecked();
    // One of the two leaves the unread ones and comes back: it is not chosen any more.
    const setRead = at => as(null, "UPDATE souqak.notifications SET read_at=$2::timestamptz WHERE id=$1", [orders[2], at]);
    await setRead(new Date().toISOString());
    await press();
    await expect(box(orders[2])).toHaveCount(0);
    await expect(bar).toContainText(w.chosen(1));
    await expect(mark).toHaveAttribute("aria-disabled", "false");
    await setRead(null);
    await press();
    await expect(box(orders[2])).toBeVisible();
    await expect(box(orders[2])).not.toBeChecked();
    await expect(box(orders[1])).toBeChecked();
    await expect(bar).toContainText(w.chosen(1));
    await page.unroute(write);
    await choose(orders[2]);
    await expect(bar).toContainText(w.chosen(2));
    await expectRead([]);
    step("a failure, a broken connection and a wrong \"gone\" are told and keep the choice, but not of one that had left the list");

    const selected = [orders[1], orders[2]];
    const expectBellCount = async expectedUnread => {
      const label = lang === "ar" ? `الإشعارات، ${expectedUnread} غير مقروءة` : `Notifications, ${expectedUnread} unread`;
      await expect(count).toHaveText(String(expectedUnread));
      await expect(shellBell).toHaveAccessibleName(label);
      await expect(shellBell.locator("bdi")).toHaveText(String(expectedUnread));
    };

    await expect(count).toHaveText("7");
    const unreadBefore = Number(await count.textContent());
    const expectedUnread = unreadBefore - selected.length;

    // Another tab has marked one of the two in the meantime.
    await as(null, "UPDATE souqak.notifications SET read_at=now() WHERE id=$1", [orders[2]]);
    await expectRead([orders[2]]);
    await expectBellCount(unreadBefore);
    await press();
    await expect(status).toHaveText(w.one);
    assert.equal(await region.evaluate(line => line.isConnected && line.textContent), w.one, "told in another line than the known one");
    await expect(alert).toHaveCount(0);
    await expect(unreadRows).toHaveCount(2);
    await expect(count).toHaveText("5");
    await expectBellCount(expectedUnread);
    if (!phone) await expect(mark).toBeFocused();
    assert.deepEqual(sent.at(-1).toSorted(), selected.toSorted(), "only what was chosen is sent");
    await expectRead(selected);
    await shot("marked");
    await page.reload();
    await expect(unreadRows).toHaveCount(2);
    await expectBellCount(expectedUnread);
    for (const id of orders) await expect(page.locator("main li", { has: page.locator("#notice-" + id) }))
      .toHaveAttribute("data-read", String(id === orders[1] || id === orders[2]));
    await category(w.stock).click();
    await expect(rows).toHaveCount(2);
    await expect(unreadRows).toHaveCount(2);
    await page.goto(origin + "/vendor/home?tab=notifications&store=test-two&topic=orders");
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("9001");
    await expect(unreadRows).toHaveCount(1);
    step("the server reports one newly marked notice, the inbox and bell drop by two, and reload keeps both totals current");

    await page.goto(origin + list + "&topic=orders");
    await page.getByRole("navigation", { name: w.filters }).getByRole("link", { name: w.unread, exact: true }).click();
    await expect(page).toHaveURL(url => url.searchParams.get("topic") === "orders" && url.searchParams.get("status") === "unread");
    await expect(rows).toHaveCount(2);
    if (phone) await page.locator("label").filter({ has: all }).tap();
    else {
      await all.focus();
      await page.keyboard.press("Space");
    }
    await expect(all).toBeChecked();
    // With the last row of the card.
    await shot("all");
    await press();
    await expect(status).toHaveText(w.two);
    await expect(rows).toHaveCount(0);
    await expect(page.getByText(w.none)).toBeVisible();
    await expect(reset).toBeVisible();
    if (!phone) {
      await expect(page.locator("#notice-count")).toBeFocused();
      // The ring around the number does not touch the line that says what was marked.
      const room = await page.locator("#notice-count").evaluate(element => {
        const { outlineOffset, outlineWidth } = getComputedStyle(element);
        const line = element.parentElement.querySelector('[role="status"]');
        return line.getBoundingClientRect().top - element.getBoundingClientRect().bottom - parseFloat(outlineOffset) - parseFloat(outlineWidth);
      });
      expect(room).toBeGreaterThan(0);
    }
    await expect(count).toHaveText("3");
    await expectRead(orders);
    await shot("emptied");
    const filteredUrl = page.url();
    const markedBeforeReset = await readMarks();
    const readPostsBeforeReset = [...readPosts];
    await expect(reset).toHaveAttribute("href", list);
    if (phone) await reset.tap();
    else await reset.press("Enter");
    await expect(page).toHaveURL(origin + list);
    await expect(rows).toHaveCount(7);
    await expect(unreadRows).toHaveCount(3);
    await expect(count).toHaveText("3");
    await expect(reset).toHaveCount(0);
    assert.deepEqual(readPosts, readPostsBeforeReset, "resetting after marking sends no read POST");
    assert.deepEqual(await readMarks(), markedBeforeReset, "resetting preserves existing read timestamps");
    await page.goto(filteredUrl);
    await expect(rows).toHaveCount(0);
    await category(w.quotes).click();
    await expect(page.getByText(w.none)).toBeVisible();
    step("all unread ones of a category can be chosen, and the keyboard stays on the page when they go");

    // The recorded exception: a notice of the account belongs to no store, so it is read in every store of this person.
    const [{ id: signIn }] = await as(null, "SELECT id FROM souqak.notifications WHERE person_id=$1 AND kind='account.sign-in.new'", [person.accountId]);
    const other = "/vendor/home?tab=notifications&store=test-two";
    await page.goto(origin + other);
    await expect(unreadRows).toHaveCount(2);
    await page.goto(origin + list + "&topic=security");
    await choose(signIn);
    await press();
    await expect(status).toHaveText(w.one);
    await page.goto(origin + other);
    await expect(rows).toHaveCount(2);
    await expect(unreadRows).toHaveCount(1);
    await expect(unreadRows).toContainText("9001");
    await expect(count).toHaveText("1");
    await expectRead([...orders, signIn]);
    step("an account notice is read in both stores of the person, and the other store's own notice stays unread");

    await page.goto(origin + list + "&topic=stock");
    await choose(stock);
    await as(null, "DELETE FROM souqak.simulated_outbox WHERE notification_id=$1", [stock]);
    await as(null, "DELETE FROM souqak.notifications WHERE id=$1", [stock]);
    await press();
    await expect(alert).toHaveText(w.gone);
    await expect(rows).toHaveCount(1);
    await expect(page.locator("main input:checked")).toHaveCount(0);
    step("a notice that is gone is told, and the one with the same words stays as it was");

    const late = await order(person, "test-one", "7005");
    const hold = names => as(null, "UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1 AND merchant_id='test-one'", [person.accountId, names]);
    // The right behind the chosen notice itself is kept each time: only the other right of the home is gone.
    for (const [kept, id, topic] of [[rights[0], late, "orders"], [rights[1], twin, "stock"]]) {
      await page.goto(`${origin}${list}&topic=${topic}&status=unread`);
      await choose(id);
      await expect(box(id)).toBeChecked();
      const before = sent.length;
      await hold([kept]);
      await press();
      await expect(page.getByRole("alert").filter({ hasText: w.denied })).toBeVisible({ timeout: 30_000 });
      await expect(rows).toHaveCount(0);
      assert.deepEqual(sent.slice(before), [[id]], "the press reached the server");
      await expectRead([...orders, signIn]);
      await hold(rights);
    }
    step("either right of the home withdrawn before the press marks and shows nothing");

    await page.goto(`${origin}${list}&topic=orders&status=unread`);
    await choose(late);
    await expect(box(late)).toBeChecked();
    const beforeStock = sent.length;
    await category(w.stock).click();
    await expect(page).toHaveURL(url => url.searchParams.get("topic") === "stock");
    await expect(page.locator("main input:checked")).toHaveCount(0);
    await expect(mark).toHaveAttribute("aria-disabled", "true");
    await choose(twin);
    await expect(box(twin)).toBeChecked();
    await choose(twin);
    await expect(box(twin)).not.toBeChecked();
    await expect(mark).toHaveAttribute("aria-disabled", "true");
    await choose(twin);
    await expect(bar).toContainText(w.chosen(1));
    assert.equal(sent.length, beforeStock, "changing category and toggling selection sent no request");
    await press();
    await expect(status).toHaveText(w.one);
    assert.deepEqual(sent.slice(beforeStock), [[twin]], "only the selected stock notice was sent");
    await expectRead([...orders, signIn, twin]);
    step("choosing an order, switching to Stock and toggling a stock notice sends only that stock notice");

    assert.deepEqual(problems, []);
    await context.close();
  }
}
