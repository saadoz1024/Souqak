// VEN-004. A store finds its stored orders by text, period and status.
// After a build: node tools/app-local.mjs <free port> tools/checks/vendor-orders.mjs
import assert from "node:assert/strict";
import { readSellerOrder } from "../../lib/server/fulfilment.ts";
import { good } from "../../tests/fixtures/supplier-orders.mjs";
import { addVendorOrders, secrets } from "../../tests/fixtures/vendor-orders.mjs";
import { openBrowser } from "./supplier-browser.mjs";

const day = 86_400_000;
const riyadhDay = at => Math.floor((at + 3 * 3_600_000) / day);

export default async function check({ origin, as, addPerson, database }) {
  const admin = (sql, values) => as(null, sql, values);
  const people = {};
  for (const [name, store, rights] of [
    ["ordersOwner", "shop-a", ["vendor.catalog.read"]],
    ["ordersOther", "shop-b", ["vendor.catalog.read"]],
    ["ordersReader", "shop-a", ["vendor.order.read", "vendor.catalog.read"]],
    ["withoutOrders", "shop-a", ["vendor.catalog.read"]],
    ["withoutProducts", "shop-a", ["vendor.order.read"]],
  ]) {
    people[name] = await addPerson(name);
    await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [people[name].accountId, store, rights]);
  }
  // The fixture works through the services. Its session is the account itself.
  const customer = ({ accountId }) => ({ id: accountId, session: accountId });
  const world = await addVendorOrders({ admin, db: database, auth: { resolve: accountId => ({ accountId }) },
    a: customer(people.ordersOwner), b: customer(people.ordersOther),
    // Three more than one page holds, the oldest of all.
    older: ["2025-06-03", "2025-06-02", "2025-06-01"].map(date => date + "T12:00:00+03:00") });
  const { orders: o, older, seller, snapshot } = world;
  // The fixture has days of its own. The page counts from today, so every order moves by whole days.
  const days = riyadhDay(Date.now()) - riyadhDay(world.now);
  for (const table of ["shopper_orders", "shopper_order_stores"])
    await admin(`UPDATE souqak.${table} SET placed_at = placed_at + $1::int * interval '24 hours'`, [days]);

  const week = [o.completed, o.multi, o.shipped, o.cancelled, o.first7];
  const all = [...week, o.before7, o.first30, o.before30, o.first90, o.before90, ...older];
  const stored = JSON.stringify(await snapshot());
  const numbers = {};
  for (const id of all) ({ number: numbers[id] } = await good(readSellerOrder(seller, "vendor", id)));
  const multi = { number: numbers[o.multi] };
  // What the fixture put in each order, and the day in Riyadh on which it did.
  const cup = { ar: ["كوب بلوط × 1"], en: ["Oak Cup × 1"] };
  const facts = new Map([
    [o.completed, "2026-03-03", "completed", cup],
    [o.multi, "2026-03-03", "processing", { ar: ["كوب بلوط × 3", "مصباح زنك · عريض × 2"], en: ["Oak Cup × 3", "Zinc Lamp · Wide × 2"] }],
    [o.shipped, "2026-03-02", "processing", { ar: ["لفافة خاصة × 1"], en: ["Meter 50%_ Roll × 1"] }],
    [o.cancelled, "2026-03-01", "cancelled", { ar: ["لفافة عادية × 1"], en: ["Meter 50AX Roll × 1"] }],
    ...[[o.first7, "2026-02-25"], [o.before7, "2026-02-24"], [o.first30, "2026-02-02"], [o.before30, "2026-02-01"], [o.first90, "2025-12-04"],
      [o.before90, "2025-12-03"], [older[0], "2025-06-03"], [older[1], "2025-06-02"], [older[2], "2025-06-01"]].map(([id, at]) => [id, at, "new", cup]),
  ].map(([id, ...rest]) => [id, rest]));
  // Written out here, not with the page's own functions, so that a mistake in those shows. Each piece costs 1.01, and the coupon
  // takes 20% off the five pieces of `multi`: 5.05 - 1.01.
  const months = { ar: ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
    en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] };
  const dateWords = (at, lang) => {
    const [year, month, date] = new Date(Date.parse(at + "T00:00:00Z") + days * day).toISOString().slice(0, 10).split("-");
    return `${date} ${months[lang][month - 1]} ${year}`;
  };
  const totalWords = (id, lang) => (id === o.multi ? "4.04" : "1.01") + (lang === "ar" ? " ر.س" : " SAR");
  // Of the customer and the payment. A store sees none of it in this list.
  const hidden = [...Object.values(secrets), "shipTo", "couponCode", "paymentMethod", "apple pay", "apple_pay", "apple-pay", "applepay", "أبل باي", "آبل باي",
    o.unpaid, o.otherOnly, "Linen Cup", "كوب كتان"];
  const { open, sound, shot, run, settle } = await openBrowser({ origin, world: { people } });
  const base = "/vendor/home?tab=orders&store=shop-a";
  const words = {
    ar: { title: "الطلبات", navigation: "التنقل في لوحة التاجر", heads: ["رقم الطلب", "المنتجات", "التاريخ", "الإجمالي", "الحالة"], period: "الفترة", status: "الحالة", week: "آخر 7 أيام", next: "التالي", clear: "مسح البحث والفلاتر", none: "لا توجد طلبات مطابقة.",
      oak: "بلوط", cup: "كوب بلوط", denied: "لا يمكنك عرض هذه اللوحة.", states: { all: "الكل", new: "جديد", processing: "قيد التنفيذ", completed: "مكتمل", cancelled: "ملغى" } },
    en: { title: "Orders", navigation: "Vendor dashboard navigation", heads: ["Order number", "Products", "Date", "Total", "Status"], period: "Period", status: "Status", week: "Last 7 days", next: "Next", clear: "Clear search and filters", none: "No matching orders.",
      oak: "OAK", cup: "Oak Cup", denied: "You can’t view this dashboard.", states: { all: "All", new: "New", processing: "Processing", completed: "Completed", cancelled: "Cancelled" } },
  };

  /** In the HTML, and in its text without spaces, where a word cut over several elements is whole again. */
  async function clean(page) {
    const bare = text => text.toLowerCase().replace(/\s+/g, "");
    const html = (await page.content()).toLowerCase(), text = bare(await page.evaluate(() => document.body.textContent));
    for (const part of hidden) assert.equal(html.includes(part.toLowerCase()) || text.includes(bare(part)), false, "the page holds " + part);
  }

  /** Exactly these orders in this order, and exactly these choices in the address. */
  async function shows(page, expected, choices, what) {
    const now = () => page.evaluate(() => ({ ids: [...document.querySelectorAll("tr[data-order]")].map(row => row.dataset.order),
      choices: Object.fromEntries([...new URLSearchParams(location.search)].filter(([name, value]) => value && name !== "tab" && name !== "store")) }));
    let seen;
    for (let tries = 0; tries < 100; tries++) {
      // The page can be on its way to the next address.
      seen = await now().catch(() => undefined);
      if (seen && JSON.stringify([seen.ids, Object.entries(seen.choices).sort()]) === JSON.stringify([expected, Object.entries(choices).sort()])) {
        await settle(page);
        return clean(page);
      }
      await page.waitForTimeout(100);
    }
    assert.deepEqual(seen, { ids: expected, choices }, what);
  }

  /** Every heading and every cell, word for word, and nothing more. */
  async function rows(page, lang, ids) {
    const seen = await page.evaluate(() => {
      const lines = cell => cell.innerText.split("\n").map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);
      return { heads: [...document.querySelectorAll("main th")].map(lines), cells: [...document.querySelectorAll("main tbody tr")].map(row => [...row.children].map(lines)) };
    });
    assert.deepEqual(seen, { heads: words[lang].heads.map(head => [head]), cells: ids.map(id => {
      const [at, state, products] = facts.get(id);
      return [[numbers[id]], products[lang], [dateWords(at, lang)],
        [totalWords(id, lang)], [words[lang].states[state]]];
    }) });
  }

  /** From a tablet to a small laptop no number, date, total or status breaks into two lines. */
  const widths = lang => async () => {
    const seen = await open("ordersReader", lang, 768), { page, go } = seen;
    for (const width of [761, 768, 820, 900, 1000, 1080, 1081, 1100, 1200]) {
      await page.setViewportSize({ width, height: 900 });
      await go(base);
      await rows(page, lang, all.slice(0, 10));
      const broken = await page.evaluate(() => [...document.querySelectorAll("tr[data-order] td:not(:nth-child(2))")].filter(cell => {
        const range = document.createRange();
        range.selectNodeContents([...cell.querySelectorAll("*")].findLast(e => !e.children.length));
        // One line has one place from the top, however many pieces its text has.
        return new Set([...range.getClientRects()].map(box => Math.round(box.top))).size !== 1;
      }).map(cell => cell.innerText));
      assert.deepEqual(broken, [], `broken at ${width}`);
      await sound(page, width, "main");
      if (width === 768 || width === 1081) await shot(page, `orders-${lang}-${width}`, true);
    }
    return seen;
  };

  const journey = (lang, width) => async () => {
    const seen = await open("ordersReader", lang, width), { page, go } = seen, w = words[lang];
    const link = (group, name) => page.getByRole("navigation", { name: w[group], exact: true }).getByRole("link", { name });
    const counts = async expected => assert.deepEqual(await page.getByRole("navigation", { name: w.status, exact: true }).getByRole("link").allInnerTexts()
      .then(texts => texts.map(text => text.replace(/\s+/g, " ").trim())), Object.entries(w.states).map(([key, word]) => `${word} ${expected[key] ?? 0}`));

    await go("/vendor/home?tab=notifications&store=shop-a");
    await page.getByRole("navigation", { name: w.navigation, exact: true })
      .getByRole("link", { name: w.title, exact: true }).click();
    await shows(page, all.slice(0, 10), {}, "everything, the newest first");
    await counts({ all: 13, new: 9, processing: 2, completed: 1, cancelled: 1 });
    await rows(page, lang, all.slice(0, 10));
    await sound(page, width, "main");
    await shot(page, `orders-${lang}-${width}`, true);
    await page.getByRole("link", { name: w.next, exact: true }).click();
    await shows(page, all.slice(10), { page: "2" }, "the second page");
    await rows(page, lang, all.slice(10));

    await link("period", w.week).click();
    await shows(page, week, { period: "7d" }, "seven days, from the first page");
    await counts({ all: 5, new: 1, processing: 2, completed: 1, cancelled: 1 });
    for (const [status, ids] of [["new", [o.first7]], ["processing", [o.multi, o.shipped]], ["completed", [o.completed]], ["cancelled", [o.cancelled]]]) {
      await link("status", w.states[status]).click();
      await shows(page, ids, { period: "7d", status }, status);
      assert.deepEqual(await page.locator("tr[data-order] td:last-child").allInnerTexts().then(texts => texts.map(t => t.trim().split("\n").at(-1))), ids.map(() => w.states[status]));
    }
    await link("status", w.states.processing).click();
    await shows(page, [o.multi, o.shipped], { period: "7d", status: "processing" }, "processing");
    const box = page.getByRole("searchbox");
    await box.fill(w.oak);
    await box.press("Enter");
    const chosen = { period: "7d", status: "processing", search: w.oak };
    await shows(page, [o.multi], chosen, "the search keeps the period and the status");
    assert.equal(await box.inputValue(), w.oak);
    await counts({ all: 3, new: 1, processing: 1, completed: 1 });
    await sound(page, width, "main");
    await shot(page, `found-${lang}-${width}`, true);
    await page.reload();
    await shows(page, [o.multi], chosen, "a reload keeps every choice");
    // Coming back to the window hides the page until the right is checked again. What was typed but not sent stays.
    await box.fill("half typed");
    assert.equal(await page.evaluate(() => { dispatchEvent(new Event("focus")); return document.querySelector("#order-search"); }), null, "hidden while it is checked");
    await box.waitFor();
    assert.equal(await box.inputValue(), "half typed");
    await shows(page, [o.multi], chosen, "nothing was sent");
    await box.fill(multi.number);
    await box.press("Enter");
    await shows(page, [o.multi], { ...chosen, search: multi.number }, "the order number");
    await page.goBack();
    await shows(page, [o.multi], chosen, "Back returns to the search before");

    await box.fill("walnut");
    await box.press("Enter");
    await shows(page, [], { ...chosen, search: "walnut" }, "nothing");
    await page.getByText(w.none, { exact: true }).waitFor();
    await counts({});
    await sound(page, width, "main");
    await shot(page, `empty-${lang}-${width}`, true);
    assert.equal(await page.getByRole("link", { name: w.clear, exact: true }).count(), 1);
    await page.getByRole("link", { name: w.clear, exact: true }).click();
    await shows(page, all.slice(0, 10), {}, "the filters are cleared");
    assert.equal(await box.inputValue(), "");
    assert.equal(new URL(page.url()).searchParams.get("store"), "shop-a");

    await go(base + "&status=processing&period=all");
    await shows(page, [o.multi, o.shipped], { status: "processing", period: "all" }, "a link from the overview");
    await go(base + "&status=accepted&period=14d&page=0");
    await shows(page, all.slice(0, 10), { status: "accepted", period: "14d", page: "0" }, "unknown choices are left out");
    await go(base + "&page=99");
    await shows(page, all.slice(10), { page: "2" }, "a page after the last");
    return seen;
  };

  async function refused(page, lang) {
    await page.getByRole("alert").filter({ hasText: words[lang].denied }).waitFor();
    assert.equal(await page.locator("table, form[role=search]").count(), 0);
    const html = await page.content();
    for (const part of [o.multi, multi.number, words[lang].cup]) assert.equal(html.includes(part), false, "the refusal holds " + part);
  }
  const refusal = (name, lang, width) => async () => {
    const seen = await open(name, lang, width), { page, go } = seen;
    for (const path of ["/vendor/home?tab=orders", base, base + "&status=new&period=7d&search=oak", "/vendor/home?tab=notifications&store=shop-a"]) {
      await go(path);
      await refused(page, lang);
    }
    await sound(page, width, "main");
    await shot(page, "refused-" + name, true);
    return seen;
  };

  await run({
    "journey ar 1366": journey("ar", 1366),
    "journey en 1366": journey("en", 1366),
    "journey ar 390": journey("ar", 390),
    "journey en 390": journey("en", 390),
    "widths ar": widths("ar"),
    "widths en": widths("en"),
    "without the order right": refusal("withoutOrders", "ar", 390),
    "without the product right": refusal("withoutProducts", "en", 1366),
    "another store": async () => {
      const seen = await open("ordersReader", "en", 1366);
      await seen.go("/vendor/home?tab=orders&store=shop-b");
      await refused(seen.page, "en");
      return seen;
    },
    "signed out": async () => {
      const seen = await open(null, "en", 1366);
      await seen.page.goto(origin + base + "&status=new&search=oak");
      await seen.page.waitForURL(url => url.pathname === "/sign-in" && url.searchParams.get("next") === base + "&status=new&search=oak");
      return seen;
    },
  }, {
    // Last and alone: the journeys use the same person.
    "a right withdrawn while the page is open": async () => {
      const seen = await open("ordersReader", "en", 1366), { page, go } = seen;
      await go(base);
      await shows(page, all.slice(0, 10), {}, "before");
      await admin("UPDATE souqak.memberships SET permissions = array_remove(permissions, 'vendor.catalog.read') WHERE user_id = $1", [people.ordersReader.accountId]);
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      await refused(page, "en");
      return seen;
    },
  });
  assert.equal(JSON.stringify(await snapshot()), stored, "reading changed no order");
  console.log("Stored orders are the same before and after.");
}
