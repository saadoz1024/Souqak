// VEN-005. A store opens one stored order from its list, and Back returns to the same list.
// After a build: node tools/app-local.mjs <free port> tools/checks/vendor-order-details.mjs
import assert from "node:assert/strict";
import { addChargedOrders } from "../../tests/fixtures/vendor-order-details.mjs";
import { secrets } from "../../tests/fixtures/vendor-orders.mjs";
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
    ["ordersLeaver", "shop-a", ["vendor.order.read", "vendor.catalog.read"]],
    ["withoutOrders", "shop-a", ["vendor.catalog.read"]],
    ["withoutProducts", "shop-a", ["vendor.order.read"]],
  ]) {
    people[name] = await addPerson(name);
    await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [people[name].accountId, store, rights]);
  }
  const customer = ({ accountId }) => ({ id: accountId, session: accountId });
  const world = await addChargedOrders({ admin, db: database, auth: { resolve: accountId => ({ accountId }) },
    a: customer(people.ordersOwner), b: customer(people.ordersOther) },
  { older: ["2025-06-03", "2025-06-02", "2025-06-01"].map(date => date + "T12:00:00+03:00") });
  const { orders: o, older, snapshot } = world;
  // The fixture has days of its own. The page counts from today, so every order moves by whole days.
  const days = riyadhDay(Date.now()) - riyadhDay(world.now);
  for (const table of ["shopper_orders", "shopper_order_stores"])
    await admin(`UPDATE souqak.${table} SET placed_at = placed_at + $1::int * interval '24 hours'`, [days]);
  const stored = JSON.stringify(await snapshot());

  const months = { ar: ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
    en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] };
  const dateWords = (at, lang) => {
    const [year, month, date] = new Date(Date.parse(at + "T00:00:00Z") + days * day).toISOString().slice(0, 10).split("-");
    return `${date} ${months[lang][month - 1]} ${year}`;
  };
  const words = {
    ar: { title: "تفاصيل الطلب", back: "العودة إلى الطلبات", next: "التالي", none: "لم نعثر على هذا الطلب.", denied: "لا يمكنك عرض هذه اللوحة.", oak: "بلوط",
      states: { new: "جديد", processing: "قيد التنفيذ", completed: "مكتمل", cancelled: "ملغى" }, sar: "ر.س",
      multi: ["المنتجات (2)", "كوب بلوط", "الكمية: 3", "1.01 ر.س للقطعة", "3.03 ر.س", "عريض", "مصباح زنك", "الكمية: 2", "1.01 ر.س للقطعة", "2.02 ر.س",
        "ملخص الطلب", "المجموع الفرعي (5 قطع)", "5.05 ر.س", "التوفير", "-1.01 ر.س", "الشحن", "7 ر.س", "الضريبة", "1.66 ر.س", "الإجمالي", "12.70 ر.س"], date: "تاريخ الطلب" },
    en: { title: "Order details", back: "Back to orders", next: "Next", none: "We couldn’t find this order.", denied: "You can’t view this dashboard.", oak: "OAK",
      states: { new: "New", processing: "Processing", completed: "Completed", cancelled: "Cancelled" }, sar: "SAR",
      multi: ["Products (2)", "Oak Cup", "Quantity: 3", "1.01 SAR each", "3.03 SAR", "Wide", "Zinc Lamp", "Quantity: 2", "1.01 SAR each", "2.02 SAR",
        "Order summary", "Subtotal (5 pieces)", "5.05 SAR", "Savings", "-1.01 SAR", "Shipping", "7 SAR", "Tax", "1.66 SAR", "Total", "12.70 SAR"], date: "Order date" },
  };
  // Of the customer, the payment and other stores.
  const hidden = [...Object.values(secrets), people.ordersOwner.email, "shipTo", "couponCode", "paymentMethod", "apple pay", "apple_pay", "apple-pay", "applepay",
    "أبل باي", "آبل باي", "Linen Cup", "كوب كتان"];
  const { open, sound, shot, run, settle } = await openBrowser({ origin, world: { people } });
  const base = "/vendor/home?tab=orders&store=shop-a";
  const at = (id, more = "") => `${base}${more}&order=${id}`;

  /** Neither the page as it stands nor the answer of the server holds these, in the text, the HTML or the data for React. */
  async function clean(page, more = []) {
    const bare = text => text.toLowerCase().replace(/\s+/g, "");
    const raw = await (await page.context().request.get(page.url())).text();
    const texts = [raw, await page.content(), await page.evaluate(() => document.body.textContent)].map(bare);
    // The address of the page itself stands in its data.
    for (const part of [...hidden, ...more]) for (const text of texts) assert.equal(text.includes(bare(part)), false, "the page holds " + part);
    return raw;
  }
  const dialog = page => page.getByRole("dialog");
  const lines = async page => (await dialog(page).innerText()).split("\n").map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);
  async function opened(page, lang) {
    await dialog(page).waitFor();
    await settle(page);
    assert.equal(await dialog(page).getAttribute("aria-labelledby").then(id => page.locator("#" + id).innerText()), words[lang].title);
  }
  /** The list with exactly these choices, no order open, and the keyboard on the row that was opened. */
  async function listed(page, choices, row) {
    await page.waitForFunction(id => !document.querySelector("dialog") && document.activeElement?.id === id, "order-" + row);
    assert.equal(await page.evaluate(() => history.state?.souqakPlace), undefined, "only a notice keeps its place");
    assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), { tab: "orders", store: "shop-a", ...choices });
    await settle(page);
  }

  const journey = (lang, width) => async () => {
    const seen = await open("ordersReader", lang, width), { page, go } = seen, w = words[lang];
    const row = id => page.locator("#order-" + id);
    await go(base);
    await page.getByRole("link", { name: w.next, exact: true }).click();
    await row(older[1]).waitFor();
    await settle(page);
    await row(older[1]).click();
    await opened(page, lang);
    await page.goBack();
    await listed(page, { page: "2" }, older[1]);

    const chosen = { period: "7d", status: "processing", search: w.oak };
    await go(`${base}&${new URLSearchParams(chosen)}`);
    await row(o.multi).click();
    await opened(page, lang);
    const all = [w.title, "#" + o.multi.toUpperCase(), w.states.processing, w.date, dateWords("2026-03-03", lang), ...w.multi];
    assert.deepEqual(await lines(page), all);
    assert.equal(await dialog(page).locator("button, input, form, select").count(), 0, "it is only to read");
    // It was the order itself that was searched, not a sign-in page.
    assert.match(await clean(page), /totalMinor.{1,5}1270|12\.70/, "the server's answer holds the order");
    await sound(page, width, "dialog");
    await shot(page, `details-${lang}-${width}`);
    // Coming back to the window hides the order until the right is checked again.
    assert.equal(await page.evaluate(() => { dispatchEvent(new Event("focus")); return document.querySelector("dialog"); }), null);
    await opened(page, lang);
    await page.reload();
    await opened(page, lang);
    assert.deepEqual(await lines(page), all, "a reload keeps the order");
    await page.keyboard.press("Escape");
    await listed(page, chosen, o.multi);
    await page.keyboard.press("Enter");
    await opened(page, lang);
    await dialog(page).getByRole("link", { name: w.back, exact: true }).click();
    await listed(page, chosen, o.multi);

    await go(at("ord-260101-00000000", "&status=new&page=1"));
    await opened(page, lang);
    assert.deepEqual(await lines(page), [w.title, w.none]);
    await sound(page, width, "dialog");
    await shot(page, `missing-${lang}-${width}`);
    return seen;
  };

  /** Every state, and the oldest: what the row says is what the details say. */
  const rows = lang => async () => {
    const seen = await open("ordersReader", lang, 1366), { page, go } = seen, w = words[lang];
    for (const [id, date, state, total] of [[o.completed, "2026-03-03", "completed", "9.21"], [o.multi, "2026-03-03", "processing", "12.70"],
      [o.shipped, "2026-03-02", "processing", "9.21"], [o.cancelled, "2026-03-01", "cancelled", "9.21"], [o.first7, "2026-02-25", "new", "9.21"]]) {
      await go(at(id));
      await opened(page, lang);
      const facts = ["#" + id.toUpperCase(), dateWords(date, lang), `${total} ${w.sar}`, w.states[state]];
      const cells = await page.locator(`tr[data-order="${id}"] td:not(:nth-child(2))`).evaluateAll(all => all.map(cell => cell.innerText.replace(/\s+/g, " ").trim()));
      assert.deepEqual(cells, facts, "the row");
      const said = await lines(page);
      assert.deepEqual([said[1], said[4], said.at(-1), said[2]], facts, "the details");
    }
    return seen;
  };

  async function refused(page, lang) {
    await page.getByRole("alert").filter({ hasText: words[lang].denied }).waitFor();
    assert.equal(await page.locator("table, dialog, form[role=search]").count(), 0);
    await clean(page, ["Oak Cup", "كوب بلوط", "12.70", "totalMinor"]);
  }
  const refusal = (name, lang, width) => async () => {
    const seen = await open(name, lang, width), { page, go } = seen;
    for (const id of [o.multi, o.otherOnly]) {
      await go(at(id));
      await refused(page, lang);
    }
    await go(base);
    await refused(page, lang);
    return seen;
  };

  await run({
    "journey ar 1366": journey("ar", 1366),
    "journey en 1366": journey("en", 1366),
    "journey ar 390": journey("ar", 390),
    "journey en 390": journey("en", 390),
    "rows ar": rows("ar"),
    "rows en": rows("en"),
    "the frame's size": async () => {
      const seen = await open("ordersReader", "ar", 1440);
      await seen.page.setViewportSize({ width: 1440, height: 1204 });
      await seen.go(at(o.multi));
      await opened(seen.page, "ar");
      await shot(seen.page, "details-ar-1440");
      return seen;
    },
    "not found": async () => {
      const seen = await open("ordersReader", "en", 1366), { page, go } = seen, answers = [];
      for (const id of [o.otherOnly, o.unpaid, "ord-260101-00000000", "ord-1", "", "%3Cb%3E", o.multi.toUpperCase(), `${o.multi}&order=${o.multi}`]) {
        await go(at(id));
        await opened(page, "en");
        assert.deepEqual(await lines(page), [words.en.title, words.en.none], id);
        answers.push(await dialog(page).evaluate(box => box.outerHTML));
        await clean(page);
      }
      assert.equal(new Set(answers).size, 1, "every reason looks the same");
      return seen;
    },
    "without the order right": refusal("withoutOrders", "ar", 390),
    "without the product right": refusal("withoutProducts", "en", 1366),
    "another store": async () => {
      const seen = await open("ordersReader", "en", 1366);
      await seen.go(at(o.multi).replace("shop-a", "shop-b"));
      await refused(seen.page, "en");
      return seen;
    },
    "signed out": async () => {
      const seen = await open(null, "en", 1366), path = at(o.multi, "&status=processing");
      await seen.page.goto(origin + path);
      await seen.page.waitForURL(url => url.pathname === "/sign-in" && url.searchParams.get("next") === path);
      return seen;
    },
    "a right withdrawn while the order is open": async () => {
      const seen = await open("ordersLeaver", "en", 1366), { page, go } = seen;
      await go(at(o.multi));
      await opened(page, "en");
      await admin("UPDATE souqak.memberships SET permissions = array_remove(permissions, 'vendor.catalog.read') WHERE user_id = $1", [people.ordersLeaver.accountId]);
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      await refused(page, "en");
      return seen;
    },
  });
  assert.equal(JSON.stringify(await snapshot()), stored, "reading changed no order");
  console.log("Stored orders are the same before and after.");
}
