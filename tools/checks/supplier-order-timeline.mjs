// The drawer of a supplier's order says what happened and when, only from the stored times of that order.
// After a build: node tools/app-local.mjs <free port> tools/checks/supplier-order-timeline.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { changeSellerOrder, readSellerOrder, receivePurchase } from "../../lib/server/fulfilment.ts";
import { moment } from "../../lib/supplier-alerts.ts";
import { good } from "../../tests/fixtures/supplier-orders.mjs";
import { addSuppliers } from "../../tests/fixtures/supplier-people.mjs";
import { openBrowser } from "./supplier-browser.mjs";

const list = "/supplier/orders?store=sup-one", reason = "Synthetic reason for the timeline check";
const none = { ar: "الوقت غير متاح هنا", en: "Time not available here" };
const gap = { ar: "إن حدثت خطوات أخرى قبل الإلغاء فهي غير متاحة هنا.", en: "Any other steps before the cancellation are not available here." };
const words = {
  placed: { ar: "وصل الطلب", en: "Order placed" }, accepted: { ar: "قُبل الطلب", en: "Order accepted" },
  made: { ar: "جُهّز الطرد", en: "Parcel prepared" }, sent: { ar: "شُحن الطرد", en: "Parcel shipped" },
  received: { ar: "أكّد التاجر الاستلام", en: "Trader confirmed receipt" }, cancelled: { ar: "أُلغي الطلب", en: "Order cancelled" },
};

export default async function check({ origin, as, database }) {
  const world = await addSuppliers({ as, database });
  const seller = world.member("supplier", "sup-one");
  const chairs = quantity => ({ lines: [{ line: 1, quantity }] });
  const read = id => good(readSellerOrder(seller, "supplier", id));
  const move = async (id, action, extra = {}) => good(changeSellerOrder(seller, "supplier", id, { action, key: randomUUID(), revision: (await read(id)).revision, ...extra }));
  /** A new order, placed at a time of its own so that no two orders share a word of the timeline. */
  async function place(n) {
    const { orderId } = await world.readQuote(await world.quote("accepted", n, [{ productId: "oak-chair", quantity: 6 }]));
    const placed = `2026-03-${String(n + 1).padStart(2, "0")}T21:30:00.000Z`;
    await as(null, "UPDATE souqak.wholesale_orders SET placed_at = $2::timestamptz WHERE order_id = $1", [orderId, placed]);
    return { id: orderId, placed };
  }
  const timed = async (number, made, sent = null) => as(null, "UPDATE souqak.parcels SET made_at = $2::timestamptz, shipped_at = $3::timestamptz WHERE number = $1", [number, made, sent]);
  const newest = order => order.parcels.at(-1).number;

  const fresh = await place(0), accepted = await place(1), parcels = await place(2), done = await place(3), cancelled = await place(4);
  await move(accepted.id, "accept");

  // Steps as the app allows them: "ship" sends every parcel that waits. One parcel left alone, two left together at the
  // same time, and the fourth one waits.
  await move(parcels.id, "accept");
  const p1 = newest(await move(parcels.id, "pack", chairs(1)));
  await move(parcels.id, "ship");
  await timed(p1, "2026-03-10T06:00:00Z", "2026-03-11T06:00:00Z");
  const p2 = newest(await move(parcels.id, "pack", chairs(2)));
  await timed(p2, "2026-03-12T06:00:00Z");
  const p3 = newest(await move(parcels.id, "pack", chairs(1)));
  await move(parcels.id, "ship");
  await timed(p2, "2026-03-12T06:00:00Z", "2026-03-14T06:00:00Z");
  await timed(p3, "2026-03-13T06:00:00Z", "2026-03-14T06:00:00Z");
  const waits = newest(await move(parcels.id, "pack", chairs(1)));
  await timed(waits, "2026-03-15T06:00:00Z");
  assert.equal((await read(parcels.id)).parcels.filter(({ shippedAt }) => shippedAt).length, 3);
  const [low, high] = [p2, p3].sort();

  await move(done.id, "accept");
  const p4 = newest(await move(done.id, "ship"));
  await timed(p4, "2026-03-16T06:00:00Z", "2026-03-16T07:15:00Z");
  await good(receivePurchase(world.member("trader", "trader-4"), done.id, { revision: (await read(done.id)).revision }));
  const [{ at: received }] = await as(null, `SELECT to_char(received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at FROM souqak.wholesale_orders WHERE order_id = $1`, [done.id]);

  // Accepted and packed before it was cancelled: neither may be claimed, and the parcel is gone.
  await move(cancelled.id, "accept");
  const lost = newest(await move(cancelled.id, "pack"));
  await move(cancelled.id, "decline", { reason });

  // Written by hand from the steps above, newest first.
  const expected = new Map([
    [fresh, [["placed", fresh.placed]]],
    [accepted, [["accepted", null], ["placed", accepted.placed]]],
    [parcels, [["made", "2026-03-15T06:00:00.000Z", waits], ["sent", "2026-03-14T06:00:00.000Z", high], ["sent", "2026-03-14T06:00:00.000Z", low],
      ["made", "2026-03-13T06:00:00.000Z", p3], ["made", "2026-03-12T06:00:00.000Z", p2], ["sent", "2026-03-11T06:00:00.000Z", p1],
      ["made", "2026-03-10T06:00:00.000Z", p1], ["accepted", null], ["placed", parcels.placed]]],
    [done, [["received", received], ["sent", "2026-03-16T07:15:00.000Z", p4], ["made", "2026-03-16T06:00:00.000Z", p4], ["accepted", null], ["placed", done.placed]]],
    [cancelled, [["cancelled", null], ["placed", cancelled.placed]]],
  ]);
  assert.equal(moment(parcels.placed, "en"), "04 March 2026 at 00:30", "the time is that of Riyadh");

  // What the server answers, before any screen. The times and the people exist in tables that the app cannot read.
  const actors = (await as(null, "SELECT DISTINCT actor FROM souqak.fulfilment_actions")).map(({ actor }) => actor);
  assert.ok(actors.includes(world.people.supplier.accountId));
  const hidden = [...actors, ...Object.values(world.people).flatMap(({ accountId, email }) => [accountId, email]), "يرجى التغليف بعناية"];
  for (const { id } of expected.keys()) {
    const answer = JSON.stringify(await read(id));
    for (const word of [...hidden, '"actor"', '"madeBy"', '"made_by"', '"notes"']) assert.ok(!answer.includes(word), "not in the answer: " + word);
  }
  const refused = await readSellerOrder(world.member("supplierWithout", "sup-one"), "supplier", parcels.id);
  assert.deepEqual([refused.ok, refused.code], [false, "denied"]);
  const strange = await readSellerOrder(world.member("supplierTwo", "sup-empty"), "supplier", parcels.id);
  assert.deepEqual([strange.ok, strange.code], [false, "missing"]);

  const snapshot = async () => JSON.stringify([
    await as(null, "SELECT order_id, status, revision::text FROM souqak.wholesale_orders ORDER BY order_id"),
    await as(null, "SELECT number, made_at::text, shipped_at::text FROM souqak.parcels ORDER BY number"),
    await as(null, "SELECT count(*)::text AS actions FROM souqak.fulfilment_actions"),
  ]);
  const before = await snapshot();

  const { open, rest, sound, shot, run } = await openBrowser({ origin, world });
  const watch = ({ page, errors }) => page.on("request", sent => { if (!["GET", "HEAD"].includes(sent.method())) errors.push(`This screen sent a change: ${sent.method()} ${sent.url()}`); });
  const events = page => page.locator("dialog[open] section[aria-labelledby=order-timeline]");
  const texts = section => section.evaluate(box => [...box.querySelectorAll("li")].map(row => [row.children[0].textContent, row.children[1].textContent, row.querySelector("time")?.dateTime ?? null]));
  const rows = (order, lang) => expected.get(order).map(([kind, at, parcel]) => [words[kind][lang] + (parcel ? " " + parcel : ""), at ? moment(at, lang) : none[lang], at]);
  async function compare(page, order, lang) {
    await events(page).waitFor();
    assert.deepEqual(await texts(events(page)), rows(order, lang));
    const text = await events(page).innerText();
    assert.equal(text.includes(gap[lang]), order === cancelled, "only a cancelled order says that steps may be missing");
    for (const word of [reason, lost, ...hidden]) assert.ok(!text.includes(word), "not in the timeline: " + word);
    assert.equal(await events(page).locator("a, button, input, textarea, select").count(), 0, "nothing to write or press");
  }

  const every = (lang, width, person) => async () => {
    const seen = await open(person, lang, width), { page, drawer, go, row } = seen;
    watch(seen);
    await go(list);
    // What a press on a row brings, whether the screen shows it or not.
    const answers = [];
    page.on("response", answer => { if (answer.request().method() === "GET" && answer.url().includes("order=so-")) answers.push(answer.text().catch(() => "")); });
    for (const order of expected.keys()) {
      await rest(page);
      await row(order.id).click();
      await compare(page, order, lang);
      await rest(page);
      await sound(page, width, "dialog[open]");
      await events(page).scrollIntoViewIfNeeded();
      await events(page).evaluate(box => box.scrollIntoView({ block: "end" }));
      await shot(page, `timeline-${["new", "accepted", "parcels", "completed", "cancelled"][[...expected.keys()].indexOf(order)]}-${lang}-${width}`);
      await page.keyboard.press("Escape");
      await drawer.waitFor({ state: "detached" });
      await page.waitForURL(url => !url.searchParams.has("order"));
    }
    const brought = (await Promise.all(answers)).filter(text => text.includes("placedAt"));
    assert.ok(brought.length >= expected.size, "the answers were read");
    // The trader's note needs a right on quotes, which only the first person has.
    for (const text of brought) for (const word of [...actors, '"actor"', '"madeBy"', '"made_by"', ...(person === "supplierReads" ? ["يرجى التغليف بعناية"] : [])]) assert.ok(!text.includes(word), "not sent to the browser: " + word);
    return seen;
  };
  const nothing = async page => {
    assert.equal(await page.locator("dialog, #order-timeline").count(), 0);
    const sent = await page.content();
    for (const word of [p1, p2, p3, waits, "madeAt"]) assert.ok(!sent.includes(word), "not sent to the browser: " + word);
  };

  await run({
    "timeline ar 1366": every("ar", 1366, "supplier"),
    "timeline en 390": every("en", 390, "supplierReads"),
    "two orders in quick turn": async () => {
      const seen = await open("supplierReads", "en", 1366), { page, go } = seen;
      watch(seen);
      await go(`${list}&order=${parcels.id}`);
      await compare(page, parcels, "en");
      await go(`${list}&order=${done.id}`);
      await compare(page, done, "en");
      // Every state of the drawer is kept, so that a wrong mix for one moment is seen too.
      await page.evaluate(() => {
        window.mixes = [];
        const look = () => { const box = document.querySelector("dialog[open]"); if (box) window.mixes.push([box.querySelector("header p").textContent, box.querySelector("section[aria-labelledby=order-timeline]").textContent]); };
        new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
      });
      for (const order of [parcels, done, parcels, done]) {
        await page.keyboard.press("Escape");
        await page.locator("dialog[open]").waitFor({ state: "detached" });
        await page.waitForURL(url => !url.searchParams.has("order"));
        await page.locator("#open-" + order.id).focus();
        // The page ignores a press right after closing, on purpose.
        await rest(page);
        await page.keyboard.press("Enter");
        await compare(page, order, "en");
      }
      await page.goBack({ waitUntil: "commit" });
      await page.goForward({ waitUntil: "commit" });
      await compare(page, done, "en");
      const mixes = await page.evaluate(() => window.mixes);
      assert.deepEqual([...new Set(mixes.map(([number]) => number))].sort(), [parcels, done].map(({ id }) => "#" + id.toUpperCase()).sort(), "both orders were watched");
      for (const [number, text] of mixes) {
        const mine = number === "#" + done.id.toUpperCase();
        for (const word of mine ? [p1, p2, p3, waits] : [p4]) assert.ok(!text.includes(word), `${number} showed ${word}`);
      }
      return seen;
    },
    "the first order answers after the second": async () => {
      const seen = await open("supplierReads", "en", 1366), { page, go, row } = seen;
      watch(seen);
      await go(list);
      let asked = 0, late;
      const passed = new Promise(done => { late = done; });
      await page.route(url => url.searchParams.get("order") === parcels.id, async route => {
        if (route.request().method() !== "GET") return route.continue();
        asked++;
        await new Promise(done => setTimeout(done, 3_000));
        await route.continue().catch(() => {});
        late();
      });
      await rest(page);
      await row(parcels.id).click();
      await rest(page);
      assert.equal(await page.locator("dialog[open]").count(), 0, "the first one is still on its way");
      await row(done.id).click();
      await compare(page, done, "en");
      assert.ok(asked > 0, "the first one was asked for");
      await passed;
      await rest(page);
      await compare(page, done, "en");
      assert.equal(new URL(page.url()).searchParams.get("order"), done.id);
      return seen;
    },
    "another store": async () => {
      const seen = await open("supplierTwo", "en", 1366), { page, go } = seen;
      watch(seen);
      await go(`/supplier/orders?store=sup-empty&order=${parcels.id}`);
      await page.getByText("We could not find this order in your store.", { exact: true }).waitFor();
      await nothing(page);
      return seen;
    },
    "no right to read orders": async () => {
      const seen = await open("supplierWithout", "en", 390), { page, go } = seen;
      watch(seen);
      await go(`${list}&order=${parcels.id}`);
      assert.match(await page.locator("main").innerText(), /You do not have the right to open this page/);
      await nothing(page);
      return seen;
    },
  }, {
    // Last and alone: the whole app misses this function for a moment.
    "the order cannot be read": async () => {
      const seen = await open("supplier", "en", 1366), { page, go } = seen;
      watch(seen);
      await as(null, "ALTER FUNCTION souqak.read_fulfilment(text,text) RENAME TO read_fulfilment_off");
      try {
        await go(`${list}&order=${parcels.id}`);
        await page.getByText("This page could not be loaded just now.", { exact: true }).waitFor();
        await nothing(page);
      } finally {
        await as(null, "ALTER FUNCTION souqak.read_fulfilment_off(text,text) RENAME TO read_fulfilment");
      }
      await page.getByRole("link", { name: "Load the page again", exact: true }).click();
      await compare(page, parcels, "en");
      return seen;
    },
  });
  assert.equal(await snapshot(), before, "reading changed no order, parcel or step");
}
