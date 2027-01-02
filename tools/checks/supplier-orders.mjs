// The supplier finds stored orders by text, product, period and status, and reads one of them.
// After a build: node tools/app-local.mjs <free port> tools/checks/supplier-orders.mjs
// Parts can run side by side on ports of their own: SOUQAK_PICTURES=ready SOUQAK_STEPS="journey ar" (or "journey en", "^(?!journey)").
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { readSellerOrder } from "../../lib/server/fulfilment.ts";
import { money } from "../../lib/supplier-format.ts";
import { stageWords } from "../../lib/supplier-orders.ts";
import { addSupplierOrders, good } from "../../tests/fixtures/supplier-orders.mjs";
import { openBrowser } from "./supplier-browser.mjs";

export default async function check({ origin, as, database }) {
  const world = await addSupplierOrders({ admin: (sql, values) => as(null, sql, values), db: database });
  const { orders, people, place, supplier, snapshot } = world;
  const { before: early, midnight, pair, prepared, otherTrader, shipped, completed, after } = orders;
  // Older ones with a product of their own, more than one page of them. The newest comes first.
  const linen = [];
  for (let n = 1; n <= 12; n++) linen.unshift(await place(`2026-01-${String(n).padStart(2, "0")}T09:00:00Z`, [{ productId: "linen-sheet", quantity: n }]));
  const totalOrders = Object.keys(orders).length + linen.length;
  const newest = [after, completed, shipped, otherTrader, prepared, pair, midnight, early, ...linen].slice(0, 10);
  const states = JSON.stringify(await snapshot());
  const read = async id => good(await readSellerOrder(supplier, "supplier", id));

  const { open, rest, sound, shot, run, settle } = await openBrowser({ origin, world });
  const heading = { ar: "الطلبات", en: "Orders" }, day = "2026-03-02";
  const watch = ({ page, errors }) => page.on("request", sent => { if (sent.method() !== "GET" && new URL(sent.url()).pathname.startsWith("/api/supplier/")) errors.push("This screen sent a change: " + sent.url()); });
  /** Waits until the list holds exactly these orders in this order, and the address these filters. */
  const shows = async (page, expected, filters, what) => {
    const now = () => page.evaluate(() => ({ busy: !!document.querySelector('main [aria-busy="true"]'), ids: [...document.querySelectorAll('tbody button[id^="open-"]')].map(e => e.id.slice(5)), query: Object.fromEntries(new URLSearchParams(location.search)) }));
    let seen;
    for (let tries = 0; tries < 80; tries++) {
      seen = await now();
      if (!seen.busy && seen.ids.join() === expected.join() && Object.entries(filters).every(([name, value]) => (seen.query[name] ?? "") === value)) return;
      await page.waitForTimeout(100);
    }
    assert.deepEqual(seen, { busy: false, ids: expected, query: filters }, what);
  };
  const field = (page, name) => page.locator(`main form[role="search"] input[name="${name}"]`);
  const dates = page => page.locator('main form[role="search"] input[type="date"]');

  const journey = (lang, width, person) => async () => {
    const seen = await open(null, lang, width), { page, drawer } = seen, side = lang === "ar" ? 0 : 1;
    watch(seen);
    const statusLabel = lang === "ar" ? "حالة الطلب" : "Order status";
    const tabs = page.locator("main").getByRole("radiogroup", { name: statusLabel, exact: true });
    const picker = page.locator('main form[role="search"]').getByRole("combobox", { name: statusLabel, exact: true });
    const status = page.locator(`main form[role="search"] select[aria-label="${statusLabel}"]`);
    const wide = width >= 1100;
    // Signing in leads back here, and the menu of the quotes leads here too.
    await page.goto(origin + "/supplier/orders");
    await page.waitForURL(url => url.pathname === "/sign-in");
    await settle(page);
    await page.fill("#email", people[person].email);
    await page.fill("#password", people[person].password);
    await page.press("#password", "Enter");
    await page.waitForURL(url => url.pathname === "/supplier/orders");
    await seen.ready();
    await seen.go("/supplier/quotes?store=sup-one");
    if (width < 1100) await page.locator('button[aria-controls="side-menu"]').click();
    await page.locator("#side-menu").getByRole("link", { name: heading[lang], exact: true }).click();
    await page.waitForURL(url => url.pathname === "/supplier/orders" && url.searchParams.get("store") === "sup-one");
    await seen.ready();
    assert.equal(await page.locator("main h1").innerText(), heading[lang]);
    await shows(page, newest, {}, "everything, the newest first");
    const orderCount = page.locator("#supplier-orders-total");
    const totalLabel = lang === "ar" ? "إجمالي الطلبات" : "Total orders";
    await expect(orderCount).toHaveText(`${totalLabel}: ${totalOrders}`);
    const figures = () => page.locator("main ul li[data-stage] b").allInnerTexts();
    assert.deepEqual(await figures(), ["1", "1", "1", "1"]);
    await sound(page, width, "main");
    await shot(page, `orders-${lang}-${width}`, true);

    // A product, in the language of the page, across all stages.
    await field(page, "product").fill(["بلوط", "OAK"][side]);
    await shows(page, [after, otherTrader, prepared, pair, midnight, early], { product: ["بلوط", "OAK"][side] }, "one product");
    // The period: the first and the last moment of a day in Riyadh. What lies a second before and after it is gone.
    await dates(page).nth(0).fill(day);
    await dates(page).nth(1).fill(day);
    await shows(page, [otherTrader, prepared, pair, midnight], { from: day, to: day }, "one day");
    const expected = [
      [lang === "ar" ? "الكل" : "All", 4],
      ...Object.entries(stageWords).map(([stage, words]) => [words[side], { new: 3, being_prepared: 1 }[stage] ?? 0]),
    ];
    assert.equal(await tabs.isVisible(), wide);
    assert.equal(await picker.isVisible(), !wide);
    assert.deepEqual(await figures(), ["1", "1", "1", "1"], "the figures stay those of the store");
    if (wide) {
      const radios = tabs.getByRole("radio");
      const labels = await radios.evaluateAll(inputs => inputs.map(input => input.labels[0].textContent.trim()));
      assert.deepEqual(labels, expected.map(([label, count]) => `${label} ${count}`), "a count for every status");
      assert.equal(await radios.first().isChecked(), true);
      await radios.first().press("ArrowDown");
      assert.equal(await radios.nth(1).evaluate(input => input === document.activeElement), true);
    } else {
      assert.deepEqual(await status.locator("option").allTextContents(), expected.map(([label, count]) => `${label} (${count})`), "a count for every status");
      await picker.press("Enter");
      const menu = page.getByRole("listbox", { name: statusLabel, exact: true });
      await menu.getByRole("option", { name: `${stageWords.new[side]} (3)`, exact: true }).click();
    }
    await shows(page, [otherTrader, pair, midnight], { stage: "new", from: day, to: day }, "and one status");
    await expect(orderCount).toHaveText(`${totalLabel}: ${totalOrders}`);
    await sound(page, width, "main");
    await shot(page, `found-${lang}-${width}`, true);

    // One order, compared with what is stored. Closing keeps every filter.
    const stored = await read(pair);
    await rest(page);
    await seen.row(pair).click();
    await drawer.waitFor();
    const text = await drawer.innerText();
    for (const part of [stored.number, stored.partner.name[lang], stageWords.new[side], money(stored.totalMinor, lang), ...stored.lines.flatMap(line => [lang === "ar" ? line.nameAr : line.nameEn, money(line.amountMinor, lang)])])
      assert.ok(text.includes(part), "the detail shows " + part);
    // The trader's notes belong to the quote, which needs a right of its own.
    assert.equal(text.includes("يرجى التغليف بعناية"), person === "supplier");
    const controls = [lang === "ar" ? "إغلاق" : "Close"];
    if (person === "supplier") controls.push(...(lang === "ar" ? ["تغيير الحالة", "رفض الطلب"] : ["Change status", "Reject order"]));
    await expect(drawer.getByRole("button")).toHaveCount(controls.length);
    for (const name of controls) await expect(drawer.getByRole("button", { name, exact: true })).toBeVisible();
    assert.equal(await drawer.locator("a").count(), 0, "the drawer has no unrelated links");
    await rest(page);
    await sound(page, width, "dialog[open]");
    await shot(page, `detail-${lang}-${width}`);
    if (side) await page.goBack(); else await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "detached" });
    await shows(page, [otherTrader, pair, midnight], { stage: "new", from: day, to: day, order: "" }, "closing keeps the filters");
    await page.reload();
    await seen.ready();
    assert.deepEqual([await field(page, "product").inputValue(), await dates(page).nth(0).inputValue(), await dates(page).nth(1).inputValue(), await (wide ? tabs.locator("input:checked") : status).inputValue()], [["بلوط", "OAK"][side], day, day, "new"], "a loaded page shows its filters");

    // No result, and the way back to everything.
    await rest(page);
    await field(page, "product").fill("walnut");
    await shows(page, [], { product: "walnut" }, "nothing");
    await shot(page, `empty-${lang}-${width}`, true);
    await rest(page);
    await page.locator("main section").getByRole("button").click();
    await shows(page, newest, { product: "", stage: "", from: "", to: "" }, "the reset takes every filter away");
    assert.deepEqual([await field(page, "search").inputValue(), await field(page, "product").inputValue(), await dates(page).nth(0).inputValue(), await dates(page).nth(1).inputValue()], ["", "", "", ""]);

    // Two fields changed at once both count, whichever comes first.
    const number = pair.slice(3);
    await field(page, "product").fill("oak");
    await field(page, "search").fill(number);
    await shows(page, [pair], { product: "oak", search: number }, "product, then search");
    await field(page, "search").fill("");
    await field(page, "product").fill("linen");
    await shows(page, linen.slice(0, 10), { product: "linen", search: "" }, "search, then product");
    // Pages belong to what was found, and another filter starts again at the first.
    await page.locator('main nav a[aria-label$=" 2"]').click();
    await shows(page, linen.slice(10), { product: "linen", page: "2" }, "the second page");
    await dates(page).nth(0).fill("2026-01-11");
    await shows(page, linen.slice(0, 2), { product: "linen", from: "2026-01-11", page: "" }, "a period starts at page 1");
    // A last day before the first is said and not used.
    await dates(page).nth(1).fill("2026-01-10");
    await page.locator("#period-error").waitFor();
    await shows(page, linen.slice(0, 2), { from: "2026-01-11", to: "" }, "a reversed period");
    await page.waitForTimeout(700);
    assert.equal(await dates(page).nth(1).inputValue(), "2026-01-10", "what was typed stays");
    await sound(page, width, "main");
    await shot(page, `reversed-${lang}-${width}`, true);
    await dates(page).nth(1).fill("2026-01-11");
    await shows(page, linen.slice(1, 2), { from: "2026-01-11", to: "2026-01-11" }, "a repaired period");
    assert.equal(await page.locator("#period-error").count(), 0);
    return seen;
  };

  const nothingOf = async page => {
    const text = await page.locator("main").innerText();
    for (const id of [pair, prepared, linen[0]]) assert.ok(!text.toLowerCase().includes(id), "no order in the page");
    assert.ok(!text.includes("متجر الخليج") && !text.includes("Najd"), "no trader in the page");
  };
  const denied = /You do not have the right to open this page/;

  const marketplace = (lang, width) => async () => {
    const seen = await open("supplier", lang, width), { page, go } = seen;
    const here = "/supplier/orders?store=sup-one";
    await go(here);
    const search = page.locator('header form[action="/search"]');
    const label = lang === "ar" ? "فئة البحث" : "Search category";
    const initial = lang === "ar" ? "جميع الفئات" : "All categories";
    const picker = search.getByRole("button", { name: label });
    const popup = search.getByRole("dialog", { name: label, exact: true });
    const category = search.locator('select option[value="electronics"]');
    const query = search.getByRole("searchbox");
    await category.waitFor({ state: "attached" });
    const electronics = await category.textContent();
    await expect(picker).toHaveAccessibleName(`${initial} (${label})`);
    await sound(page, width, "header");
    const target = await picker.boundingBox();
    assert.ok(target.width >= 44 && target.height >= 44);
    const menu = page.locator("#side-menu");
    const menuToggle = page.locator('button[aria-controls="side-menu"]');
    if (width < 1100) await menuToggle.click();
    const ordersLink = menu.getByRole("link", { name: heading[lang], exact: true });
    await expect(ordersLink).toHaveAccessibleDescription(`${lang === "ar" ? "إجمالي الطلبات" : "Total orders"}: ${totalOrders}`);
    if (width < 1100) await menuToggle.click();
    if (width >= 1100) {
      assert.ok(target.width <= 150, "the Orders category control leaves room for the search field");
      const lastLink = await menu.locator("li").last().boundingBox();
      const signOut = await menu.getByRole("button", { name: lang === "ar" ? "تسجيل الخروج" : "Log out", exact: true }).boundingBox();
      assert.ok(signOut.y > lastLink.y + lastLink.height && signOut.y < 1020, "sign-out follows the Orders rail items");
    }
    if (width === 390) await picker.tap(); else await picker.press("Enter");
    const filter = popup.getByRole("combobox");
    const options = popup.getByRole("listbox", { name: label, exact: true });
    await options.waitFor();
    assert.ok(await filter.evaluate(node => node === document.activeElement));
    await sound(page, width, "header");
    assert.ok(await popup.evaluate(node => {
      const { left, right, top, bottom } = node.getBoundingClientRect();
      return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight;
    }), "the open picker fits in the viewport");
    await filter.fill(electronics);
    const option = popup.getByRole("option", { name: electronics, exact: true });
    if (width === 390) await option.tap(); else {
      await filter.press("ArrowDown");
      await page.keyboard.press("Enter");
    }
    await popup.waitFor({ state: "hidden" });
    assert.equal(await picker.innerText(), electronics);
    await expect(picker).toHaveAccessibleName(`${electronics} (${label})`);
    await sound(page, width, "header");
    await picker.press("Enter");
    await options.getByRole("option", { name: electronics, exact: true, selected: true }).waitFor();
    await filter.press("Escape");
    await popup.waitFor({ state: "hidden" });
    await expect(picker).toBeFocused();
    await expect(picker).toHaveAccessibleName(`${electronics} (${label})`);
    const submit = async expected => {
      await query.fill("iPhone");
      await Promise.all([
        page.waitForURL(url => url.pathname === "/search" && url.searchParams.get("q") === "iPhone" &&
          url.searchParams.get("category") === expected),
        query.press("Enter"),
      ]);
    };
    await submit("electronics");
    await go(here);
    await picker.press("Enter");
    await options.getByRole("option", { name: electronics, exact: true }).click();
    await picker.press("Enter");
    await options.getByRole("option", { name: initial, exact: true }).click();
    await expect(picker).toHaveAccessibleName(`${initial} (${label})`);
    await submit(null);
    await page.route("**/api/catalog", route => route.fulfill({ json: { items: [], count: 0 } }));
    await go(here);
    await expect(picker).toHaveAccessibleName(`${initial} (${label})`);
    await picker.press("Enter");
    assert.equal(await popup.getByRole("option").count(), 1);
    await popup.getByRole("combobox").press("Escape");
    await popup.waitFor({ state: "hidden" });
    assert.ok(await picker.evaluate(node => node === document.activeElement && node.matches(":focus-visible")));
    await submit(null);
    return seen;
  };

  const responsiveStatus = lang => async () => {
    const seen = await open("supplier", lang, 390), { page, go } = seen;
    const side = lang === "ar" ? 0 : 1;
    const label = lang === "ar" ? "حالة الطلب" : "Order status";
    const stage = stageWords.being_prepared[side];
    const picker = page.locator("main").getByRole("combobox", { name: label, exact: true });
    const popup = page.getByRole("listbox", { name: label, exact: true });
    const radios = page.getByRole("radiogroup", { name: label, exact: true }).getByRole("radio");
    const checked = () => radios.and(page.locator("input:checked"));
    await go("/supplier/orders?store=sup-one&stage=being_prepared");
    assert.ok((await picker.boundingBox()).height >= 46);
    await expect(picker).toHaveAccessibleDescription(stage);
    await picker.press("Enter");
    await popup.getByRole("option", { name: stage + " (1)", exact: true, selected: true }).waitFor();
    assert.ok(await popup.evaluate(node => [...node.querySelectorAll('[role="option"]')].every(option => option.scrollWidth <= option.clientWidth + 1)));
    await page.setViewportSize({ width: 1099, height: 900 });
    await popup.waitFor();
    await page.setViewportSize({ width: 1100, height: 900 });
    await popup.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.matches('input[name="order-stage"]:checked'));
    await expect(checked()).toBeFocused();
    assert.equal(await checked().inputValue(), "being_prepared");
    await checked().press("ArrowDown");
    await page.waitForURL(url => url.searchParams.get("stage") === "ready_to_ship");
    await page.setViewportSize({ width: 1099, height: 900 });
    await expect(picker).toBeFocused();
    await expect(picker).toHaveAccessibleDescription(stageWords.ready_to_ship[side]);
    await picker.press("ArrowUp");
    await page.waitForURL(url => url.searchParams.get("stage") === "being_prepared");
    const search = field(page, "search");
    await search.focus();
    await page.setViewportSize({ width: 1100, height: 900 });
    await expect(search).toBeFocused();
    const category = page.locator('header form[action="/search"]').getByRole("button", {
      name: lang === "ar" ? "جميع الفئات (فئة البحث)" : "All categories (Search category)", exact: true,
    });
    for (const width of [1100, 1101]) {
      await page.setViewportSize({ width, height: 900 });
      const target = await category.boundingBox();
      assert.ok(target.width >= 44 && target.width <= 150 && target.height >= 44);
      assert.ok(await category.locator("span").evaluate(label => label.scrollWidth <= label.clientWidth + 1));
      await sound(page, width, "header");
      await sound(page, width, "main");
    }
    return seen;
  };

  await run({
    "responsive status ar": responsiveStatus("ar"),
    "responsive status en": responsiveStatus("en"),
    "marketplace picker ar 1366": marketplace("ar", 1366),
    "marketplace picker en 1366": marketplace("en", 1366),
    "marketplace picker ar 390": marketplace("ar", 390),
    "marketplace picker en 390": marketplace("en", 390),
    "journey ar 1366": journey("ar", 1366, "supplier"),
    "journey en 1366": journey("en", 1366, "supplierReads"),
    "journey ar 390": journey("ar", 390, "supplier"),
    "journey en 390": journey("en", 390, "supplierReads"),
    "a date typed on the keyboard": async () => {
      const seen = await open("supplier", "en", 1366), { page, go } = seen;
      await go("/supplier/orders?store=sup-one");
      await dates(page).nth(0).focus();
      // Slower than the pause, so that every half date is looked at once.
      await page.keyboard.type("03022026", { delay: 500 });
      const value = await dates(page).nth(0).inputValue();
      assert.ok(["2026-03-02", "2026-02-03"].includes(value), "the date is whole: " + value);
      await shows(page, value === day ? newest.slice(0, 7) : newest.slice(0, 8), { from: value }, "a typed day");
      return seen;
    },
    "another supplier": async () => {
      const seen = await open("supplierEmpty", "en", 1366), { page, go } = seen;
      await go("/supplier/orders?store=sup-empty");
      assert.match(await page.locator("main").innerText(), /No orders yet/);
      await expect(page.locator("#supplier-orders-total")).toHaveText("Total orders: 0");
      await go(`/supplier/orders?store=sup-empty&product=oak&from=${day}&to=${day}`);
      assert.match(await page.locator("main").innerText(), /No order matches/);
      await nothingOf(page);
      await go("/supplier/orders?store=sup-empty&order=" + pair);
      assert.match(await page.locator("main").innerText(), /We could not find this order in your store/);
      await nothingOf(page);
      await go("/supplier/orders?store=sup-one&order=" + pair);
      assert.match(await page.locator("main").innerText(), denied);
      assert.equal(await page.locator("dialog, table").count(), 0);
      return seen;
    },
    "no right to read orders": async () => {
      const seen = await open("supplierWithout", "en", 390), { page, go } = seen;
      for (const path of ["/supplier/orders", "/supplier/orders?store=sup-one&product=oak&order=" + pair]) {
        await go(path);
        assert.match(await page.locator("main").innerText(), denied);
        await expect(page.locator("#supplier-orders-total")).toHaveCount(0);
        await nothingOf(page);
      }
      await sound(page, 390, "main");
      return seen;
    },
    "two stores": async () => {
      const seen = await open("supplierTwo", "en", 390), { page, go } = seen;
      await go("/supplier/orders");
      assert.equal(await page.locator("main ul a").count(), 2);
      await page.locator('main ul a[href$="sup-empty"]').click();
      await page.waitForURL(url => url.searchParams.get("store") === "sup-empty");
      return seen;
    },
  }, {
    // Last and alone: the journeys use the same person.
    "a right withdrawn while the page is open": async () => {
      const seen = await open("supplier", "en", 1366), { page, go } = seen;
      await go("/supplier/orders");
      await page.locator("tbody tr").first().waitFor();
      await world.revoke();
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      await page.getByText(denied).waitFor();
      assert.equal(await page.locator("tbody tr").count(), 0);
      return seen;
    },
  });
  assert.equal(JSON.stringify(await snapshot()), states, "reading changed no order");
  console.log("Stored orders are the same before and after.");
}
