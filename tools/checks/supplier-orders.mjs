// The supplier finds stored orders by text, product, period and status, and reads one of them.
// After a build: node tools/app-local.mjs <free port> tools/checks/supplier-orders.mjs
// Parts can run side by side on ports of their own: SOUQAK_PICTURES=ready SOUQAK_STEPS="journey ar" (or "journey en", "^(?!journey)").
import assert from "node:assert/strict";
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
  const field = (page, name) => page.locator(`form[role="search"] input[name="${name}"]`);
  const dates = page => page.locator('form[role="search"] input[type="date"]');
  const status = page => page.locator('form[role="search"] select');

  const journey = (lang, width, person) => async () => {
    const seen = await open(null, lang, width), { page, drawer } = seen, side = lang === "ar" ? 0 : 1;
    watch(seen);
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
    const options = await status(page).locator("option").allInnerTexts();
    assert.deepEqual(options.slice(1), Object.entries(stageWords).map(([stage, words]) => `${words[side]} (${{ new: 3, being_prepared: 1 }[stage] ?? 0})`), "a count for every status");
    assert.deepEqual(await figures(), ["1", "1", "1", "1"], "the figures stay those of the store");
    await status(page).selectOption("new");
    await shows(page, [otherTrader, pair, midnight], { stage: "new", from: day, to: day }, "and one status");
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
    assert.deepEqual([await drawer.locator("a").count(), await drawer.locator("button").count()], [0, 1], "nothing but closing");
    await rest(page);
    await sound(page, width, "dialog[open]");
    await shot(page, `detail-${lang}-${width}`);
    if (side) await page.goBack(); else await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "detached" });
    await shows(page, [otherTrader, pair, midnight], { stage: "new", from: day, to: day, order: "" }, "closing keeps the filters");
    await page.reload();
    await seen.ready();
    assert.deepEqual([await field(page, "product").inputValue(), await dates(page).nth(0).inputValue(), await dates(page).nth(1).inputValue(), await status(page).inputValue()], [["بلوط", "OAK"][side], day, day, "new"], "a loaded page shows its filters");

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

  await run({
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
