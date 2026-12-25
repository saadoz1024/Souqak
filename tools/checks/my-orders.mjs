// One order of the shopper (W047, W048) in a real browser, on the embedded database. The stores act through their own pages' addresses.
//   npm run build && node tools/app-local.mjs 3150 tools/checks/my-orders.mjs
// SOUQAK_SHOTS and SOUQAK_STEPS as in payment.mjs.
import assert from "node:assert/strict";
import { runs, sar, stage } from "./payment.mjs";
import { patient, place, timed, wasDouble } from "./quick-presses.mjs";

const sellers = { "test-one": "vendor", "test-two": "twoStores" };

export default async function check(app) {
  const on = await stage(app, "my-orders");
  const { origin, one, step, until, device, open, shot, approved, healthy, ask, order, press, focus, heading } = on;

  /** What a store does with its part, on its own device. */
  async function store(name, id, action, more = {}) {
    const path = `/api/vendor/orders/${name}/${id}`;
    return ask(sellers[name], path, { action, key: crypto.randomUUID(), revision: (await ask(sellers[name], path)).revision, ...more });
  }
  const ship = async (name, id) => { for (const action of ["accept", "pack", "ship"]) await store(name, id, action); };
  const partOf = async (id, name) => (await one("SELECT status FROM souqak.shopper_order_stores WHERE order_id = $1 AND merchant_id = $2", [id, name])).status;
  function hands(page, lang) {
    const w = (ar, en) => lang === "ar" ? ar : en, box = page.getByRole("dialog"), button = (ar, en, inside = page) => inside.getByRole("button", { name: w(ar, en), exact: true });
    return {
      w, box, told: page.locator('main p[role="status"]'), step: () => page.locator('main li[aria-current="step"]').first().innerText(),
      cancel: button("إلغاء الطلب", "Cancel order"), received: button("استلمت الطلب", "Order received"),
      yesCancel: button("نعم، ألغِ الطلب", "Yes, cancel the order", box), noCancel: button("لا، احتفظ بالطلب", "No, keep the order", box),
      yesReceived: button("نعم، استلمته", "Yes, I received it", box),
      // The exact word: "Subtotal" also has "total" in it.
      fact: async name => (await page.locator("main dl > div").filter({ has: page.getByText(name, { exact: true }) }).locator("dd").first().innerText()).trim(),
    };
  }

  const look = ([who, lang, width]) => step(`look ${lang} ${width}: two stores, one of them has sent its part`, async () => {
    const name = `${lang}-${width}`, { id, number, totalMinor, stores } = await order(who, { chair: 1, sweater: 2, "test-one-product-1": 1 });
    assert.deepEqual(stores.map(({ status }) => status), ["new", "new"]);
    await ship("test-two", id);
    const context = await device(who, lang, width), { page, errors } = await open(context, "/account/orders/" + id), h = hands(page, lang);
    assert.equal(await heading(page), h.w("تفاصيل الطلب", "Order details"));
    assert.equal(await page.title(), h.w("سوقك | تفاصيل الطلب", "Souqak | Order details"));
    await page.getByText(number, { exact: true }).waitFor();
    assert.equal(await h.fact(h.w("الإجمالي", "Total")), sar(totalMinor));
    assert.equal(await page.locator("main ol").count(), 2, "each store has its own progress");
    assert.deepEqual([await h.received.count(), await page.getByRole("button", { name: h.w("إلغاء طلب", "Cancel the order from") }).count()], [1, 1], "one part is on its way, the other can be cancelled");
    const ids = await page.evaluate(() => [...document.querySelectorAll("[id]")].map(({ id }) => id));
    assert.equal(new Set(ids).size, ids.length, "every id once");
    await shot(page, `W047-${name}-built`);
    await healthy(page, errors);
    // The part that is on its way: asked first, and then it is received.
    await press(h.received);
    await h.box.waitFor();
    await healthy(page, errors);
    await shot(page, `W048-question-${name}-built`, false);
    await page.keyboard.press("Escape");
    await h.box.waitFor({ state: "hidden" });
    assert.equal(await partOf(id, "test-two"), "shipped", "looking at the question changes nothing");
    await press(h.received);
    await press(h.yesReceived);
    await h.told.getByText(h.w("سجّلنا أن الطلب وصلك.", "It is saved that you received the order.")).waitFor();
    await until("nothing is left to receive", () => h.received.count(), 0);
    assert.equal(await partOf(id, "test-two"), "completed");
    assert.equal(await page.evaluate(() => document.activeElement.tagName), "H1", "the keyboard goes on at the title");
    await shot(page, `W048-${name}-built`);
    await healthy(page, errors);
    for (const frame of ["W047", "W048"]) await approved(frame, lang, width);
    await context.close();
  });

  const cancel = (who, lang, width) => step(`cancel ${width}: asked first, once, and only until the store has confirmed`, async () => {
    const context = await device(who, lang, width);
    const { page, h } = await patient(async () => {
      const { id } = await order(who, { chair: 1 }), { page, errors } = await open(context, "/account/orders/" + id), h = hands(page, lang), sent = [];
      page.on("request", request => { if (request.method() === "POST" && request.url().endsWith("/cancel")) sent.push(request.postDataJSON()); });
      assert.equal(await h.step(), h.w("بانتظار التأكيد", "Awaiting confirmation"));
      await press(h.cancel);
      await healthy(page, errors);
      await press(h.noCancel);
      await h.box.waitFor({ state: "hidden" });
      assert.deepEqual([await partOf(id, "test-two"), sent.length], ["new", 0]);
      await timed(page);
      await press(h.cancel);
      await h.yesCancel.waitFor();
      // Both presses begin before anybody can have read the question. By the bare pointer, because Playwright's own click waits, like a person who reads.
      const at = await place(h.yesCancel);
      for (let n = 0; n < 2; n++) await (width < 500 ? page.touchscreen.tap(...at) : page.mouse.click(...at));
      await page.waitForTimeout(300);
      const now = [await partOf(id, "test-two"), sent.length];
      await wasDouble(page, sent.length > 0, 3);
      assert.deepEqual(now, ["new", 0], "a quick double press answers nothing");
      await page.waitForTimeout(900);
      await press(h.yesCancel);
      await h.told.getByText(h.w("أُلغي الطلب.", "The order is cancelled.")).waitFor();
      assert.deepEqual([await partOf(id, "test-two"), sent.length], ["cancelled", 1]);
      assert.equal(await h.cancel.count(), 0);
      await healthy(page, errors);
      return { page, h };
    });
    // The store was faster.
    const { id: late } = await order(who, { chair: 1 });
    await page.goto(origin + "/account/orders/" + late, { waitUntil: "networkidle" });
    await store("test-two", late, "accept");
    await press(h.cancel);
    await press(h.yesCancel);
    await h.told.getByText(h.w("أكّد المتجر هذا الطلب قبل قليل", "The store has just confirmed this order")).waitFor();
    assert.deepEqual([await partOf(late, "test-two"), await h.step(), await h.cancel.count()], ["accepted", h.w("قيد التجهيز", "Packing"), 0]);
    await context.close();
  });

  let turn = Promise.resolve();
  /** Its digital code went out: the part is still new, and the server lets it go no more. Here for one order, whatever else the two functions ask. */
  // The two functions are read, changed and written again: two cases at once would take each other's change away.
  const goesOut = id => turn = turn.catch(() => {}).then(async () => {
    for (const [name, place, rule] of [
      ["order_returns_view(text)", "'canCancel', ", `target <> '${id}' AND `],
      ["cancel_order(text,text,bigint)", "IF NOT souqak.shopper_allowed('shopper.order.cancel') THEN", `IF target = '${id}' THEN RETURN jsonb_build_object('outcome', 'too_late'); END IF; `],
    ]) {
      const { words } = await one("SELECT pg_get_functiondef($1::text::regprocedure) AS words", ["souqak." + name]), parts = words.split(place);
      assert.equal(parts.length, 2, name);
      await one(parts.join(rule.startsWith("IF") ? rule + place : place + rule));
    }
  });
  const gone = (who, lang, width) => step(`gone ${lang} ${width}: a new part that cannot be cancelled any more says so and has no button for it`, async () => {
    const context = await device(who, lang, width), { id } = await order(who, { chair: 1 }), { page, errors } = await open(context, "/account/orders/" + id), h = hands(page, lang);
    const note = page.getByText(h.w("يمكن إلغاء الطلب قبل أن يؤكده المتجر.", "Orders can be cancelled before the store confirms."));
    assert.deepEqual([await h.cancel.count(), await note.count()], [1, 1]);
    // While the page is open.
    await goesOut(id);
    await press(h.cancel);
    await healthy(page, errors);
    await press(h.yesCancel);
    await h.told.getByText(h.w("لم يعد إلغاء هذا الطلب ممكنًا.", "This order cannot be cancelled any more.")).waitFor();
    await until("the button goes away", () => h.cancel.count(), 0);
    assert.deepEqual([await partOf(id, "test-two"), await h.step(), await note.count()], ["new", h.w("بانتظار التأكيد", "Awaiting confirmation"), 0]);
    await shot(page, `W047-gone-${lang}-${width}-built`);
    // And for who opens it later.
    const later = await open(context, "/account/orders/" + id), then = hands(later.page, lang);
    assert.deepEqual([await then.step(), await then.cancel.count()], [then.w("بانتظار التأكيد", "Awaiting confirmation"), 0]);
    await healthy(later.page, later.errors);
    await context.close();
  });

  const lost = (who, lang, width) => step(`lost ${lang} ${width}: a lost answer is looked up, and a refusal by the store is explained`, async () => {
    const { id } = await order(who, { chair: 1 }), context = await device(who, lang, width), { page } = await open(context, "/account/orders/" + id), h = hands(page, lang);
    // Saved, but nobody heard it: the order itself tells, also when the person comes back to the page and that newer read is quicker.
    await page.route("**/cancel", async route => { await route.fetch(); await route.abort(); }, { times: 1 });
    let reads = 0;
    await page.route("**/api/shopper/orders/" + id, async route => {
      if (++reads === 1) { await focus(page); await page.waitForTimeout(1000); }
      await route.continue();
    });
    await press(h.cancel);
    await press(h.yesCancel);
    await h.told.getByText(h.w("أُلغي الطلب.", "The order is cancelled.")).waitFor();
    assert.ok(reads >= 2, "a newer read began");
    // Saved, nobody heard it, and the order cannot be read either: nobody knows yet. The next read tells.
    const { id: dark } = await order(who, { chair: 1 });
    await page.goto(origin + "/account/orders/" + dark, { waitUntil: "networkidle" });
    await page.route("**/cancel", async route => { await route.fetch(); await route.abort(); }, { times: 1 });
    await page.route("**/api/shopper/orders/" + dark, route => route.abort(), { times: 1 });
    await press(h.cancel);
    await press(h.yesCancel);
    await h.told.getByText(h.w("لا نعرف بعد هل أُلغي الطلب.", "We do not know yet whether the order was cancelled.")).waitFor();
    await healthy(page);
    await press(page.locator('main [role="alert"]').getByRole("button", { name: h.w("حاول مرة أخرى", "Try again") }));
    await h.told.getByText(h.w("أُلغي الطلب.", "The order is cancelled.")).waitFor();
    // Received: the server's yes is enough, whatever becomes of the read after it.
    const { id: got } = await order(who, { chair: 1 });
    for (const act of ["accept", "pack", "ship"]) await store("test-two", got, act);
    await page.goto(origin + "/account/orders/" + got, { waitUntil: "networkidle" });
    await page.route("**/api/shopper/orders/" + got, route => route.abort(), { times: 1 });
    await press(h.received);
    await press(h.yesReceived);
    await h.told.getByText(h.w("سجّلنا أن الطلب وصلك.", "It is saved that you received the order.")).waitFor();
    assert.equal(await partOf(got, "test-two"), "completed");
    // Never arrived.
    const { id: other } = await order(who, { chair: 1 });
    await page.goto(origin + "/account/orders/" + other, { waitUntil: "networkidle" });
    await page.route("**/cancel", route => route.abort(), { times: 1 });
    await press(h.cancel);
    await press(h.yesCancel);
    await h.told.getByText(h.w("لم يُلغَ الطلب. حاول مرة أخرى.", "The order was not cancelled. Try again.")).waitFor();
    assert.equal(await partOf(other, "test-two"), "new");
    // The page cannot be read again: it says that it may be old.
    await page.route("**/api/shopper/orders/" + other, route => route.abort());
    await focus(page);
    await page.getByText(h.w("تعذّر تحديث الطلب الآن", "The order could not be read again just now")).waitFor();
    await healthy(page);
    await page.unroute("**/api/shopper/orders/" + other);
    // The store refuses its part and says why. The reason comes when the person looks again.
    await store("test-two", other, "decline", { reason: "Broken in the store" });
    await focus(page);
    await page.getByText("Broken in the store").waitFor();
    assert.equal(await page.locator("main ol").count(), 0, "a cancelled part has no progress");
    await healthy(page);
    await context.close();
  });

  const unpaid = who => step("unpaid: an order without its payment goes to the payment", async () => {
    const { id } = await order(who, { chair: 1 }, { result: null }), context = await device(who), { page } = await open(context, "/account/orders/" + id);
    assert.equal(page.url(), origin + "/checkout/payment/" + id);
    await ask(who, `/api/shopper/orders/${id}/payment`, { result: "failed" });
    await page.goto(origin + "/account/orders/" + id, { waitUntil: "networkidle" });
    assert.equal(await heading(page), "The payment did not go through");
    const nobody = await device(null), { page: guest } = await open(nobody, "/account/orders/" + id);
    assert.equal(guest.url(), origin + "/sign-in?next=" + encodeURIComponent("/account/orders/" + id));
    await nobody.close();
    await context.close();
  });

  const [ar, en, arPhone, enPhone] = runs;
  await Promise.all([
    [() => look(ar), () => lost(...ar)],
    [() => look(en), () => unpaid("vendor"), () => cancel(...en), () => gone(...en)],
    [() => look(arPhone), () => cancel(...arPhone), () => gone(...arPhone)],
    [() => look(enPhone), () => lost(...enPhone)],
  ].map(async cases => { for (const run of cases) await run(); }));
  await on.end();
}
