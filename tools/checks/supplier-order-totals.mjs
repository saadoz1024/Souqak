// The drawer of a supplier's order shows the quantities and amounts that are stored, and nothing of the order before it.
// After a build: node tools/app-local.mjs <free port> tools/checks/supplier-order-totals.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readSellerOrder } from "../../lib/server/fulfilment.ts";
import { changeQuote } from "../../lib/server/quotes.ts";
import { countPieces, day, money } from "../../lib/supplier-format.ts";
import { pieces, stageWords } from "../../lib/supplier-orders.ts";
import { good } from "../../tests/fixtures/supplier-orders.mjs";
import { addSuppliers } from "../../tests/fixtures/supplier-people.mjs";
import { openBrowser } from "./supplier-browser.mjs";

const notes = "Synthetic note for the totals check";
const list = "/supplier/orders?store=sup-one";
const inDays = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

export default async function check({ origin, as, database }) {
  const world = await addSuppliers({ as, database });
  const seller = world.member("supplier", "sup-one");

  /** An order from an accepted quote with these prices, as the server reads it. */
  async function place(trader, { lines, discountMinor, shippingMinor }) {
    const buyer = world.member("trader", trader);
    const { quote: { id } } = await good(changeQuote(buyer, "vendor", null, { action: "send", key: randomUUID(), supplierId: "north-supply",
      request: { lines: lines.map(([productId, quantity]) => ({ productId, quantity })), wantedBy: inDays(20), deliveryAddress: "Riyadh 12345", notes } }));
    const step = async (who, side, action, more = {}) => good(changeQuote(who, side, id, { action, key: randomUUID(), revision: (await world.readQuote(id)).revision, ...more }));
    await step(seller, "supplier", "send", { offer: { lines: lines.map(([productId, quantity, unitPriceMinor]) => ({ productId, quantity, unitPriceMinor })),
      currency: "SAR", discountMinor, shippingMinor, validUntil: inDays(9), deliveryDaysMin: 5, deliveryDaysMax: 7, notes: "" } });
    await step(buyer, "vendor", "accept");
    return good(readSellerOrder(seller, "supplier", (await world.readQuote(id)).orderId));
  }
  const first = await place("trader-1", { lines: [["oak-chair", 12, 20050], ["linen-sheet", 1200, 9075]], discountMinor: 12850, shippingMinor: 5000 });
  const second = await place("trader-2", { lines: [["oak-chair", 7, 19900], ["desk-lamp", 4, 11925]], discountMinor: 0, shippingMinor: 0 });
  // What was offered is what is stored, so that a wrong read cannot agree with a wrong page.
  const amounts = order => [order.itemsMinor, order.discountMinor, order.shippingMinor, order.totalMinor, order.lines.map(line => [line.productId, line.quantity, line.unitPriceMinor, line.amountMinor])];
  assert.deepEqual(amounts(first), [11130600, 12850, 5000, 11122750, [["oak-chair", 12, 20050, 240600], ["linen-sheet", 1200, 9075, 10890000]]]);
  assert.deepEqual(amounts(second), [187000, 0, 0, 187000, [["oak-chair", 7, 19900, 139300], ["desk-lamp", 4, 11925, 47700]]]);

  const snapshot = async () => JSON.stringify([
    await as(null, "SELECT order_id, status, revision::text, received_at::text FROM souqak.wholesale_orders ORDER BY order_id"),
    await as(null, "SELECT (SELECT count(*) FROM souqak.parcels)::text AS parcels, (SELECT count(*) FROM souqak.fulfilment_actions)::text AS actions"),
  ]);
  const before = await snapshot();

  const { open, rest, sound, shot, run } = await openBrowser({ origin, world });
  // Signing in happens in a page of its own. HEAD is how the list asks whether the site can be reached.
  const watch = ({ page, errors }) => page.on("request", sent => { if (!["GET", "HEAD"].includes(sent.method())) errors.push(`This screen sent a change: ${sent.method()} ${sent.url()}`); });

  /** Everything the drawer has to say about an order, with its labels. */
  function expected(order, lang, withNotes) {
    const t = (ar, en) => lang === "ar" ? ar : en, amount = minor => money(minor, lang);
    return {
      number: order.number, stage: t(...stageWords[order.stage]), trader: order.partner.name[lang],
      facts: [
        [t("القيمة", "Value"), amount(order.totalMinor)],
        [t("تاريخ الطلب", "Order date"), day(order.placedAt, lang)],
        [t("عنوان الشحن", "Delivery address"), order.deliveryAddress],
        ...(withNotes ? [[t("ملاحظات التاجر", "The trader's notes"), notes]] : []),
      ],
      lines: order.lines.map(line => [t(line.nameAr, line.nameEn), `${t("الكمية:", "Quantity:")} ${line.quantity.toLocaleString("en-US")}`,
        `${amount(line.unitPriceMinor)} ${t("للقطعة", "each")}`, amount(line.amountMinor)]),
      sums: [
        [`${t("المجموع الفرعي", "Subtotal")} (${countPieces(pieces(order), lang)})`, amount(order.itemsMinor)],
        ...(order.discountMinor ? [[t("التوفير", "Savings"), "-" + amount(order.discountMinor)]] : []),
        [t("الشحن", "Shipping"), order.shippingMinor ? amount(order.shippingMinor) : t("مجاني", "Free")],
        [t("الإجمالي", "Total"), amount(order.totalMinor)],
      ],
    };
  }
  // Written out, because the texts above come from the same functions as the page.
  const firstText = expected(first, "en", false), secondText = expected(second, "en", false);
  assert.deepEqual([firstText.lines, firstText.sums], [
    [["Oak chair", "Quantity: 12", "200.50 SAR each", "2,406 SAR"], ["Linen sheet", "Quantity: 1,200", "90.75 SAR each", "108,900 SAR"]],
    [["Subtotal (1,212 pieces)", "111,306 SAR"], ["Savings", "-128.50 SAR"], ["Shipping", "50 SAR"], ["Total", "111,227.50 SAR"]]]);
  assert.deepEqual(secondText.sums, [["Subtotal (11 pieces)", "1,870 SAR"], ["Shipping", "Free"], ["Total", "1,870 SAR"]]);

  const shown = drawer => drawer.evaluate(box => {
    const text = e => e ? e.textContent.replace(/\s+/g, " ").trim() : null;
    const [facts, sums] = [...box.querySelectorAll("dl")].map(all => [...all.children].map(row => [text(row.querySelector("dt")), text(row.querySelector("dd"))]));
    return {
      number: text(box.querySelector("header p")), stage: text(box.querySelector("header > span")), trader: text(box.querySelector("section p:last-child")), facts,
      lines: [...box.querySelectorAll("ul li")].map(line => [text(line.querySelector("p")), ...["p + div > span", "small", "b"].map(part => text(line.querySelector(part)))]), sums,
    };
  });
  /** The words that only this order has. */
  const own = (order, other, lang) => {
    const words = one => { const { number, trader, lines, sums } = expected(one, lang, false); return [number, trader, ...lines.flat(), ...sums.flat()]; };
    const others = new Set(words(other));
    return words(order).filter(word => !others.has(word));
  };
  async function nothingOf(page, lang) {
    assert.equal(await page.locator("dialog, table").count(), 0, "no drawer and no list");
    const text = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    for (const word of [...own(first, second, lang), ...own(second, first, lang)]) assert.ok(!text.includes(word), "not in the page: " + word);
  }
  // Only after a full load: a page that was reached from the list still carries the list it began with.
  const nothingSent = async page => assert.ok(!(await page.content()).includes("totalMinor"), "no order data was sent to the browser");

  const compare = (lang, width, person) => async () => {
    const seen = await open(person, lang, width), { page, drawer, go, row } = seen;
    watch(seen);
    await go(list);
    for (const [order, other] of [[first, second], [second, first]]) {
      await rest(page);
      await row(order.id).click();
      await drawer.waitFor();
      assert.deepEqual(await shown(drawer), expected(order, lang, person === "supplier"));
      const text = (await drawer.evaluate(box => box.textContent)).replace(/\s+/g, " ");
      for (const word of own(other, order, lang)) assert.ok(!text.includes(word), "of the other order: " + word);
      assert.deepEqual([await drawer.locator("button").count(), await drawer.locator("a, form, input, select, textarea").count()], [1, 0], "nothing but closing");
      await rest(page);
      await sound(page, width, "dialog[open]");
      await shot(page, `totals-${order === first ? "first" : "second"}-${lang}-${width}`);
      await page.keyboard.press("Escape");
      await drawer.waitFor({ state: "detached" });
      await page.waitForURL(url => !url.searchParams.has("order"));
    }
    return seen;
  };

  await run({
    "totals ar 1366": compare("ar", 1366, "supplier"),
    "totals en 390": compare("en", 390, "supplierReads"),
    "no right to read orders": async () => {
      const seen = await open("supplierWithout", "en", 390), { page, go } = seen;
      watch(seen);
      for (const path of [list, `${list}&order=${first.id}`]) {
        await go(path);
        assert.match(await page.locator("main").innerText(), /You do not have the right to open this page/);
        await nothingOf(page, "en");
        await nothingSent(page);
      }
      return seen;
    },
  }, {
    // Last and alone: the whole app misses this function for a moment. The list reads with another one.
    "the order cannot be read": async () => {
      const seen = await open("supplier", "en", 1366), { page, drawer, go, ready, row } = seen;
      const failed = page.getByText("This page could not be loaded just now.", { exact: true });
      watch(seen);
      await go(list);
      await rest(page);
      await as(null, "ALTER FUNCTION souqak.read_fulfilment(text,text) RENAME TO read_fulfilment_off");
      try {
        await row(first.id).click();
        await failed.waitFor();
        await ready();
        await nothingOf(page, "en");
        await shot(page, "totals-failed-en-1366");
        await go(list);
        assert.equal(await page.locator("tbody tr").count(), 2, "only the one order cannot be read");
        await go(`${list}&order=${first.id}`);
        await failed.waitFor();
        await nothingOf(page, "en");
        await nothingSent(page);
      } finally {
        await as(null, "ALTER FUNCTION souqak.read_fulfilment_off(text,text) RENAME TO read_fulfilment");
      }
      await page.getByRole("link", { name: "Load the page again", exact: true }).click();
      await drawer.waitFor();
      assert.deepEqual(await shown(drawer), expected(first, "en", true), "the same address works again");
      return seen;
    },
  });
  assert.equal(await snapshot(), before, "reading changed no order, parcel or step");
  console.log("Order status, revisions, parcels and steps are the same before and after.");
}
