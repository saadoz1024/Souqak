// The payment (W041 to W044) in a real browser, on the embedded database, with the SIMULATED payment.
//   npm run build && node tools/app-local.mjs 3150 tools/checks/payment.mjs
// With SOUQAK_SHOTS=<folder> it also keeps pictures there, beside the approved pages. SOUQAK_STEPS=<pattern> runs only the cases with such a name.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { inflateSync } from "node:zlib";
import AxeBuilder from "@axe-core/playwright";
import { launch, openFrame, serve, settle } from "../frames/gallery.mjs";
import { calm } from "./quick-presses.mjs";

// The app runs in this process and asks for it with every request. Without it nobody can pay here.
process.env.SOUQAK_SIMULATED_PAYMENT = "1";

const ordersApi = "/api/shopper/orders", triesApi = "/api/shopper/checkout/", basketApi = "/api/shopper/basket", bookApi = "/api/account/addresses";
export const runs = [["shopper", "ar", 1440], ["vendor", "en", 1440], ["twoStores", "ar", 390], ["closedStore", "en", 390]];
export const sar = halalas => (halalas / 100).toLocaleString("en-US", { minimumFractionDigits: 2 }) + " SAR";

/** What this check and the one of the order page (my-orders.mjs) share: people who are signed in, their baskets and orders, and the looks. */
export async function stage({ origin, people, as }, file) {
  const out = process.env.SOUQAK_SHOTS, wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
  if (out) mkdirSync(out, { recursive: true });
  const [gallery, browser] = [await serve(), await launch()], failures = [], cookies = new Map(), phones = new Map();
  let ran = 0;
  async function step(name, work) {
    if (!wanted.test(name)) return;
    ran++;
    try { await work(); console.log("ok   " + name); } catch (error) {
      failures.push(name);
      console.log(`FAIL ${name}\n     ${error.message.split("\n").slice(0, 8).join("\n     ")}\n     ${error.stack.match(/(payment|my-orders)\.mjs:\d+/g)?.join(" ")}`);
    }
  }
  async function until(what, read, wanted) {
    let last;
    for (let n = 0; n < 80; n++) {
      last = await read().catch(error => error.message.split("\n")[0]);
      try { assert.deepEqual(last, wanted); return; } catch { await new Promise(done => setTimeout(done, 100)); }
    }
    assert.deepEqual(last, wanted, what);
  }
  async function device(who, lang = "en", width = 1440) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...(who ? cookies.get(who) : []), { name: "souqak-lang", value: lang, url: origin }]);
    context.setDefaultTimeout(10_000);
    return context;
  }
  async function open(context, address) {
    const page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    // With the address it is about, so that a case can expect one refusal and still see every other.
    page.on("console", entry => entry.type() === "error" && errors.push(`${entry.text()} ${entry.location().url}`));
    await page.goto(origin + address, { waitUntil: "networkidle" });
    await settle(page);
    return { page, errors };
  }
  async function shot(page, name, fullPage = true) {
    if (!out) return;
    await settle(page);
    await page.screenshot({ path: `${out}/${name}.png`, fullPage });
  }
  async function approved(frame, lang, width) {
    if (!out) return;
    const { page } = await openFrame(browser, gallery.origin, frame, lang, width);
    await page.screenshot({ path: `${out}/${frame}-${lang}-${width}-approved.png`, fullPage: true });
    await page.close();
  }
  async function healthy(page, errors = []) {
    await settle(page);
    // While a page reads itself again its title is gone for a moment. It must come back.
    await page.waitForFunction(() => document.title !== "");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    if (page.viewportSize().width < 500) assert.deepEqual(await page.evaluate(() => [...(document.querySelector("dialog[open]") ?? document.querySelector("main")).querySelectorAll("button,label:has(input),a,select,input:not(.spoken)")].filter(e => e.checkVisibility())
      .map(e => [e.textContent.trim().slice(0, 20) || e.getAttribute("aria-label") || e.name, (e.closest("label") ?? e).getBoundingClientRect()]).filter(([, b]) => b.width < 43.5 || b.height < 43.5).map(([n, b]) => `${n} ${Math.round(b.width)}x${Math.round(b.height)}`)), [], "44 px to touch");
    assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id + ": " + v.nodes[0].target), []);
    assert.deepEqual(errors, []);
  }

  // Each person's own second device.
  await Promise.all(runs.map(async ([who]) => {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + "/sign-in?next=%2Fbasket", { waitUntil: "networkidle" });
    await page.fill("#email", people[who].email);
    await page.fill("#password", people[who].password);
    await page.press("#password", "Enter");
    await page.waitForURL(origin + "/basket");
    cookies.set(who, (await context.cookies()).filter(({ name }) => name !== "souqak-lang"));
    phones.set(who, page);
  }));
  const ask = (who, path, body) => phones.get(who).evaluate(async ([path, account, body]) => {
    const answer = await fetch(path, { headers: { "X-Souqak-Account": account, "Content-Type": "application/json" }, ...(body && { method: "POST", body: JSON.stringify(body) }) });
    if (!answer.ok) throw Error(`${path}: ${answer.status} ${await answer.text()}`);
    return (await answer.json()).result;
  }, [path, people[who].accountId, body]);
  async function fill(who, items) {
    const change = async wish => ask(who, basketApi, { revision: (await ask(who, basketApi)).revision, change: wish });
    await change({ type: "clear" });
    for (const [slug, quantity] of Object.entries(items)) await change({ type: "quantity", slug, quantity });
  }
  const address = (street, more = {}) => ({ country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null, building: null, buildingType: "villa",
    postalCode: "12345", phone: "0500000000", fullAddress: street, ...more });
  const live = (who, street, more) => ask(who, bookApi, { key: crypto.randomUUID(), address: address(street, more) });
  await Promise.all(runs.map(async ([who]) => { await live(who, "The first street"); await live(who, "The second street", { firstName: "Other", city: "Dammam", region: "eastern" }); }));
  // Enough for every case, and codes of the store test-two.
  await as(null, "INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) SELECT id, merchant_id, 500, 1 FROM souqak.products WHERE id = ANY($1) ON CONFLICT DO NOTHING", [["chair", "sweater", "perfume"]]);
  await as(null, "UPDATE inventory.stock SET on_hand = 500, revision = revision + 1 WHERE product_id = 'test-one-product-1'");
  for (const [code, more] of [["SAVE", {}], ["OVER", { starts_on: "2026-01-01", ends_on: "2026-01-02" }]])
    await as(null, "INSERT INTO souqak.coupons SELECT * FROM jsonb_populate_record(NULL::souqak.coupons, $1::jsonb)", [JSON.stringify({ id: "c-" + code.toLowerCase(), merchant_id: "test-two", name: "Offer", code,
      kind: "amount", value: 1000, currency: "SAR", every_product: true, starts_on: "2026-01-01", ends_on: "2099-12-31", state: "active", revision: 1, created_at: "2026-01-01", ...more })]);

  const one = async (sql, values) => (await as(null, sql, values))[0];
  return {
    origin, people, as, one, browser, cookies, step, until, device, open, shot, approved, healthy, ask, fill, live,
    /** How many orders this person ever made. */
    made: async who => (await one("SELECT count(*)::int AS n FROM souqak.shopper_orders WHERE account_id = $1", [people[who].accountId])).n,
    /** An order without the page. `result` null: it stays unpaid. */
    async order(who, items, { result = "succeeded", ...more } = {}) {
      await fill(who, items);
      const [{ id, revision }] = (await ask(who, bookApi)).addresses, choice = { delivery: "standard", address: { id, revision }, method: "card", ...more };
      const { review } = await ask(who, "/api/shopper/checkout", choice), placed = await ask(who, ordersApi, { key: crypto.randomUUID(), review, ...choice });
      return result ? ask(who, `${ordersApi}/${placed.id}/payment`, { result }) : placed;
    },
    /** A press as a person makes it: only after the page has shown what is there now. */
    press: async found => { await calm(found); await found.click(); },
    focus: page => page.evaluate(() => dispatchEvent(new Event("focus"))),
    heading: page => page.locator("main h1").innerText(),
    async end() {
      await browser.close();
      gallery.close();
      if (!ran) throw Error("No case has such a name: " + wanted);
      if (failures.length) throw Error(`${file}: ${failures.length} of ${ran} failed: ${failures.join(", ")}`);
      console.log(`${file}: ${ran} cases ok`);
    },
  };
}

export default async function check(app) {
  const on = await stage(app, "payment");
  const { origin, people, as, one, step, until, device, open, shot, approved, healthy, fill, made, order, press, focus, heading } = on;

  /** What the payment pages offer in one language. */
  function hands(page, lang) {
    const w = (ar, en) => lang === "ar" ? ar : en, button = (ar, en) => page.getByRole("button", { name: w(ar, en), exact: true });
    return {
      w, button, next: button("المتابعة إلى الدفع", "Continue to payment"), pay: button("تأكيد الدفع", "Confirm payment"), add: button("عنوان جديد", "New address"),
      code: page.getByRole("textbox", { name: w("رمز الترويج", "Promo code") }), apply: button("تطبيق الرمز", "Apply code"), remove: button("إزالة الرمز", "Remove code"),
      total: async () => (await page.locator("main dl > div").filter({ hasText: w("الإجمالي المقدر", "Estimated total") }).locator("dd").innerText()).trim(),
      alert: page.locator('main [role="alert"]'),
      ends: { succeeded: button("نجح الدفع", "It succeeds"), failed: button("فشل الدفع", "It fails"), abandoned: button("أوقفه المشتري", "The shopper stops it") },
      again: page.getByRole("link", { name: w("حاول مرة أخرى", "Try again") }),
    };
  }
  const atPayment = page => page.waitForURL(url => url.pathname.startsWith("/checkout/payment/ord-")).then(() => page.url().split("/").at(-1));
  const atDone = page => page.waitForURL(url => url.pathname.startsWith("/checkout/done/ord-"));
  const chairs = 68900, both = 68900 + 2 * 24900;

  const look = ([who, lang, width]) => step(`look ${lang} ${width}: from the shipping to the receipt`, async () => {
    const name = `${lang}-${width}`;
    await fill(who, { chair: 1, sweater: 2 });
    const context = await device(who, lang, width), { page, errors } = await open(context, "/checkout"), h = hands(page, lang);
    await until("the sum", h.total, sar(both));
    await press(h.next);
    await page.waitForURL(origin + "/checkout?step=payment");
    await until("the keyboard goes on at the title", () => page.evaluate(() => document.activeElement.textContent), h.w("طريقة الدفع", "Payment method"));
    await until("the title", () => page.title(), h.w("سوقك | الدفع", "Souqak | Payment"));
    assert.equal(await h.total(), sar(both), "the same sum, without a moment of nothing");
    await shot(page, `W041-${name}-built`);
    await healthy(page, errors);
    await h.code.fill("save");
    await press(h.apply);
    await until("with the code", h.total, sar(both - 1000));
    await h.remove.waitFor();
    await shot(page, `W042-${name}-built`);
    await healthy(page, errors);
    await press(h.add);
    await page.getByRole("dialog").waitFor();
    await healthy(page, errors);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    // What was chosen is still there after a reload.
    await page.reload({ waitUntil: "networkidle" });
    await until("the code still counts", h.total, sar(both - 1000));
    assert.equal(await h.code.inputValue(), "save");
    await press(h.pay);
    const id = await atPayment(page);
    await until("a test payment says so", () => heading(page), h.w("دفعة تجريبية", "Test payment"));
    await shot(page, `W043-test-${name}-built`);
    await healthy(page, errors);
    await press(h.ends.succeeded);
    await atDone(page);
    for (const again of [false, true]) {
      if (again) await page.reload({ waitUntil: "networkidle" });
      await until("it is paid", () => heading(page), h.w("تم الدفع بنجاح!", "Payment successful!"));
      await page.getByText(sar(both - 1000)).waitFor();
      await page.getByText(h.w("دفعة تجريبية: لم يُدفع أي مبلغ.", "Test payment: no money was taken.")).waitFor();
    }
    await shot(page, `W044-${name}-built`);
    await healthy(page, errors);
    // The page of the payment sends a paid order on.
    await page.goto(origin + "/checkout/payment/" + id);
    await atDone(page);
    assert.equal(await page.getByRole("link", { name: h.w("تتبع الطلب", "Track order") }).getAttribute("href"), "/account/orders/" + id);
    for (const frame of ["W041", "W042", "W043", "W044"]) await approved(frame, lang, width);
    await context.close();
  });

  const work = who => step("work: what was chosen is what is ordered, once, and a failed payment is no end", async () => {
    await fill(who, { chair: 1 });
    const context = await device(who), { page, errors } = await open(context, "/checkout?step=payment"), h = hands(page, "en"), before = await made(who), sent = [];
    page.on("request", request => { if (request.method() === "POST" && new URL(request.url()).pathname === ordersApi) sent.push(request.postDataJSON()); });
    await until("the sum", h.total, sar(chairs));
    await page.locator("label").filter({ hasText: "PayPal" }).click();
    await page.locator("label").filter({ hasText: "The second street" }).click();
    // Codes that do not work are said, and the order goes on without them.
    for (const [code, words] of [["NOSUCH", "We do not know this code."], ["OVER", "This code has ended."]]) {
      await h.code.fill(code);
      await press(h.apply);
      // At the button too, until the sum without the code is there. Then only at the code.
      await page.getByText(words).first().waitFor();
      await until("the button is on again", () => h.pay.getAttribute("aria-disabled"), null);
      await until("said once", () => page.getByText(words).count(), 1);
      assert.deepEqual([await h.total(), await h.code.inputValue()], [sar(chairs), code]);
    }
    await healthy(page, errors);
    await calm(h.pay);
    // While the order is on its way the choice stands still, and looks so.
    let arrive;
    const held = new Promise(done => { arrive = done; }), chosen = () => page.locator("main input:checked").evaluateAll(all => all.map(({ value }) => value).join()), choice = await chosen();
    await page.route("**" + ordersApi, async route => { if (route.request().method() === "POST") await held; await route.continue(); });
    await h.pay.dblclick();
    await h.button("جارٍ الإرسال…", "Sending…").waitFor();
    for (const other of [...["Google Pay", "The first street"].map(hasText => page.locator("main label").filter({ hasText })), h.button("عنوان جديد", "New address")]) await other.click({ force: true });
    assert.deepEqual([await chosen(), await page.locator("dialog[open]").count(), await page.locator('main [type="radio"]:not([aria-disabled="true"])').count()], [choice, 0, 0], "the choice stands still");
    arrive();
    const first = await atPayment(page);
    assert.deepEqual([await made(who), sent.length, "coupon" in sent[0]], [before + 1, 1, false], "one order, asked for once");
    const kept = await one("SELECT p.method, o.ship_to->>'fullAddress' AS ship, o.bill_to->>'fullAddress' AS bill FROM souqak.shopper_orders o JOIN souqak.shopper_order_payments p ON p.order_id = o.id WHERE o.id = $1", [first]);
    assert.deepEqual({ ...kept }, { method: "paypal", ship: "The first street", bill: "The second street" });
    for (const [end, words] of [["failed", "The payment did not go through"], ["abandoned", "The payment was stopped"]]) {
      await press(h.ends[end]);
      await until(end, () => heading(page), words);
      await healthy(page, errors);
      await press(h.again);
      await page.waitForURL(origin + "/checkout?step=payment");
      await until("the basket is as it was", h.total, sar(chairs));
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("input:checked")].map(({ value }) => value).includes("paypal")), true, "and so is the choice");
      if (end === "abandoned") break;
      await press(h.pay);
      assert.notEqual(await atPayment(page), first, "a new try is a new order");
    }
    assert.equal(await made(who), before + 2);
    await context.close();
  });

  const lost = (who, lang, width) => step(`lost ${width}: answers that do not arrive never make a second order`, async () => {
    await fill(who, { chair: 1 });
    const context = await device(who, lang, width), { page } = await open(context, "/checkout?step=payment"), h = hands(page, lang), before = await made(who);
    await until("the sum", h.total, sar(chairs));
    // It never reached the server, and the server says so.
    await page.route("**" + ordersApi, route => route.abort(), { times: 1 });
    await press(h.pay);
    await h.alert.getByText(h.w("لم يُطلب شيء ولم يُدفع شيء", "Nothing was ordered and nothing was paid.")).waitFor();
    assert.equal(await made(who), before);
    // It was saved, but nobody heard it, and looking does not work either.
    await page.route("**" + ordersApi, async route => { await route.fetch(); await route.abort(); }, { times: 1 });
    await page.route("**" + triesApi + "*", route => route.abort(), { times: 1 });
    await press(h.pay);
    await h.alert.getByText(h.w("لا نعرف بعد هل سُجّل طلبك", "we do not know yet whether your order was made")).waitFor();
    await healthy(page);
    await press(h.button("تحقق الآن", "Look now"));
    const id = await atPayment(page);
    assert.equal(await made(who), before + 1);
    // The time is over. Nothing tells the page, so it looks when the person comes back to it.
    await as(null, "UPDATE souqak.shopper_orders SET held_until = clock_timestamp() - interval '1 second' WHERE id = $1", [id]);
    await as(null, "SELECT souqak.expire_unpaid_orders(20)");
    await focus(page);
    await until("it is over", () => heading(page), h.w("انتهى وقت الدفع", "The time to pay is over"));
    await shot(page, `W043-expired-${lang}-${width}-built`);
    await healthy(page);
    // Real money can still come too late, a test payment takes none.
    const back = page.getByText(h.w("وإذا خُصم منك مبلغ فسيعود إليك.", "If money was taken, it goes back to you."));
    assert.equal(await back.count(), 0, "a test payment takes no money");
    await as(null, "UPDATE souqak.shopper_order_payments SET provider = 'company' WHERE order_id = $1", [id]);
    await focus(page);
    await back.waitFor();
    await context.close();
  });

  const changed = (who, lang, width) => step(`changed ${width}: a new price and an order in the way are said before anything is ordered`, async () => {
    await fill(who, { perfume: 1 });
    const { price } = await one("SELECT price_halalas::int AS price FROM souqak.products WHERE id = 'perfume'");
    const context = await device(who, lang, width), { page } = await open(context, "/checkout?step=payment"), h = hands(page, lang), before = await made(who);
    await until("the sum", h.total, sar(price));
    await as(null, "UPDATE souqak.products SET price_halalas = price_halalas + 500, original_halalas = greatest(original_halalas, price_halalas + 500) WHERE id = 'perfume'");
    await press(h.pay);
    await h.alert.getByText(h.w("تغيّر شيء في طلبك منذ أن رأيته.", "Something in your order changed since you saw it.")).waitFor();
    await until("the new total", h.total, sar(price + 500));
    assert.equal(await made(who), before);
    await healthy(page);
    // An order from another device that is not paid yet.
    const other = await order(who, { perfume: 1 }, { result: null });
    await press(h.pay);
    await h.alert.getByRole("link", { name: h.w("أكمل دفع ذلك الطلب", "Go on to pay for that order") }).first().waitFor();
    const { page: later } = await open(context, "/checkout"), way = later.getByRole("link", { name: h.w("أكمل دفع ذلك الطلب", "Go on to pay for that order") });
    await healthy(later);
    await press(way);
    assert.equal(await atPayment(later), other.id);
    await press(hands(later, lang).ends.succeeded);
    await atDone(later);
    assert.equal(await made(who), before + 1);
    await context.close();
  });

  const company = (who, lang, width) => step(`company ${lang} ${width}: the page waits for the payment company and never says more than the server`, async () => {
    const { id } = await order(who, { chair: 1 }, { result: null, method: "apple_pay" });
    await as(null, "UPDATE souqak.shopper_order_payments SET provider = 'company' WHERE order_id = $1", [id]);
    const context = await device(who, lang, width), here = "/checkout/payment/" + id, { page } = await open(context, here), h = hands(page, lang);
    const go = h.button("المتابعة إلى الدفع", "Go on to payment"), started = [];
    assert.equal(await heading(page), h.w("لم يُدفع ثمن هذا الطلب بعد", "This order is not paid yet"));
    await healthy(page);
    // What the server sends, before the page runs. It cannot know who has just paid, so it must not say "not paid yet".
    const early = await (await context.request.get(origin + here)).text();
    assert.deepEqual([["لحظة واحدة!", "One moment!"], ["لم يُدفع ثمن هذا الطلب بعد", "This order is not paid yet"]].map(words => early.includes(h.w(...words))), [true, false], "the first moment");
    // SIMULATED company: its page is the basket, and its start is answered here.
    let answers = false;
    await page.route("**/payment/start", route => { started.push(route.request().url()); return answers ? route.fulfill({ json: { result: { url: origin + "/basket?company" } } }) : route.abort(); });
    await press(go);
    await h.alert.getByText(h.w("تعذّر فتح صفحة الدفع الآن.", "The payment page could not be opened just now.")).waitFor();
    answers = true;
    await press(go);
    await page.waitForURL(origin + "/basket?company");
    await page.goto(origin + here, { waitUntil: "load" });
    await until("just back", () => heading(page), h.w("لحظة واحدة!", "One moment!"));
    await shot(page, `W043-${lang}-${width}-built`);
    await healthy(page);
    assert.equal(started.length, 2);
    // Another tab that has been waiting for a while.
    const late = await context.newPage(), looks = [];
    late.on("request", request => { if (request.url() === `${origin}${ordersApi}/${id}`) looks.push(request.method()); });
    await late.clock.install();
    await late.addInitScript(id => sessionStorage.setItem("souqak.paying", id), id);
    await late.goto(origin + here, { waitUntil: "load" });
    // Every look asks the real server, and a busy PC needs longer for that than one step of the clock. So the end is real time, and the looks are counted.
    for (const end = Date.now() + 30_000; Date.now() < end && await heading(late) === h.w("لحظة واحدة!", "One moment!");) { await late.clock.runFor(5000); await late.waitForTimeout(250); }
    assert.equal(await heading(late), h.w("لم تصل نتيجة الدفع بعد", "No result has come yet"), `after ${looks.length} looks`);
    assert.ok(looks.length >= 7 && looks.length <= 10, `it says so after about 25 seconds, which are 8 looks, not ${looks.length}`);
    await hands(late, lang).button("المتابعة إلى الدفع", "Go on to payment").waitFor();
    await shot(late, `W043-late-${lang}-${width}-built`);
    await late.close();
    // SIMULATED: nobody can pay on this server any more. The page says so, and no button offers to try again.
    const shut = await context.newPage(), says = hands(shut, lang);
    await shut.route("**/payment/start", route => route.fulfill({ status: 503, json: { error: "payment_closed" } }));
    await shut.goto(origin + here, { waitUntil: "load" });
    await press(says.button("المتابعة إلى الدفع", "Go on to payment"));
    await says.alert.getByText(h.w("الدفع غير متاح هنا بعد.", "Payment is not available here yet.")).waitFor();
    assert.deepEqual([await shut.locator("main button").count(), await shut.getByText(h.w("حاول مرة أخرى", "Try again")).count()], [0, 0]);
    await shot(shut, `W043-closed-${lang}-${width}-built`);
    await healthy(shut);
    await shut.close();
    // Now the company tells the server, and nobody touches the page.
    await on.ask(who, `${ordersApi}/${id}/payment`, { result: "succeeded" });
    await atDone(page);
    await page.getByText(h.w("أبل باي", "Apple Pay")).waitFor();
    assert.equal(await page.getByText(h.w("دفعة تجريبية", "Test payment")).count(), 0, "a real payment is no test");
    await context.close();
  });

  const person = who => step("person: an order belongs to one account", async () => {
    const { id } = await order(who, { chair: 1 }, { result: null }), here = "/checkout/payment/" + id;
    const context = await device(who), { page } = await open(context, here);
    assert.equal(await heading(page), "Test payment");
    await context.addCookies(on.cookies.get("shopper"));
    await focus(page);
    await until("it is hidden", () => heading(page), "Another account is signed in on this browser now, so the order is hidden.");
    await healthy(page);
    for (const address of [here, "/checkout/done/" + id, "/account/orders/" + id, "/checkout/payment/ord-261225-00000000"]) {
      await page.goto(origin + address, { waitUntil: "networkidle" });
      assert.equal(await heading(page), "We cannot find this order in your account.", address);
      assert.equal(await page.locator("main").getByText("SAR").count(), 0);
    }
    await healthy(page);
    const nobody = await device(null), { page: guest } = await open(nobody, here);
    assert.equal(guest.url(), origin + "/sign-in?next=" + encodeURIComponent(here));
    await guest.goto(origin + "/checkout?step=payment", { waitUntil: "networkidle" });
    assert.equal(guest.url(), origin + "/sign-in?next=" + encodeURIComponent("/checkout?step=payment"));
    await nobody.close();
    await on.ask(who, `${ordersApi}/${id}/payment`, { result: "abandoned" });
    await context.close();
  });

  /** The server's part is lib/server/addresses.ts, and shortAddressRequired in lib/server/checkout-submission.ts. */
  const code = { ar: "العنوان المختصر أربعة أحرف إنجليزية", en: "A short address has four letters" };
  const form = page => { const box = page.locator("dialog[open]"); return { box, short: box.locator('[name="shortAddress"]'), label: () => box.locator('label[for$="shortAddress"]').innerText(), save: box.locator('[type="submit"]') }; };
  const short = (who, lang, width) => step(`short ${lang} ${width}: a short National Address is checked, kept with its address and copied into the order`, async () => {
    const book = async () => (await on.ask(who, bookApi)).addresses, street = "The short street", mine = async () => (await book()).find(({ fullAddress }) => fullAddress === street);
    assert.ok("shortAddress" in (await book())[0], "this server does not keep a short address: 2027-01-10-12-short-address.sql and its lib/server/addresses.ts come first");
    await fill(who, { chair: 1 });
    const context = await device(who, lang, width), { page, errors } = await open(context, "/checkout?step=payment"), h = hands(page, lang), f = form(page), sent = [];
    page.on("request", request => { if (request.method() === "POST" && new URL(request.url()).pathname.startsWith(bookApi)) sent.push(request.postDataJSON().address.shortAddress); });
    await until("the sum", h.total, sar(chairs));
    await press(h.add);
    for (const [name, value] of Object.entries({ firstName: "Short", lastName: "Address", city: "Jeddah", postalCode: "23456", phone: "501234567", fullAddress: street, shortAddress: "ABC1234" })) await f.box.locator(`[name="${name}"]`).fill(value);
    for (const [name, value] of [["region", "makkah"], ["buildingType", "villa"]]) await f.box.locator(`[name="${name}"]`).selectOption(value);
    assert.equal(await f.label(), h.w("العنوان الوطني المختصر (اختياري)", "Short National Address (optional)"));
    // Three letters: said at the field, and nothing is sent.
    await press(f.save);
    await f.box.getByText(code[lang]).waitFor();
    assert.deepEqual([await f.short.getAttribute("aria-invalid"), await f.short.evaluate(field => field === document.activeElement), sent], ["true", true, []]);
    await shot(page, `W040-short-${lang}-${width}-built`);
    await healthy(page, errors);
    // Pasted, with the marks of a text's direction around it: nobody sees them.
    await f.short.fill("\u2067abcd ١٢٣٤\u2069");
    await press(f.save);
    await f.box.waitFor({ state: "detached" });
    assert.deepEqual([sent, (await mine()).shortAddress], [["ABCD1234"], "ABCD1234"]);
    // The new address is the billing one now. The order copies it, and the parcel goes to an address without one.
    await press(h.pay);
    const id = await atPayment(page), copied = await one("SELECT bill_to->>'fullAddress' AS bill, bill_to->>'shortAddress' AS short, ship_to->>'shortAddress' AS ship FROM souqak.shopper_orders WHERE id = $1", [id]);
    assert.deepEqual({ ...copied }, { bill: street, short: "ABCD1234", ship: null });
    await on.ask(who, `${ordersApi}/${id}/payment`, { result: "failed" });
    // Opened again it is there, and it can be taken away.
    await page.goto(origin + "/checkout", { waitUntil: "networkidle" });
    await press(page.getByRole("button", { name: h.w("تعديل عنوان Short Address", "Edit the address of Short Address") }));
    assert.equal(await f.short.inputValue(), "ABCD1234");
    await f.short.fill("");
    await press(f.save);
    await f.box.waitFor({ state: "detached" });
    assert.deepEqual([sent, (await mine()).shortAddress], [["ABCD1234", ""], null]);
    await context.close();
  });

  /** The colour a person sees in the middle of something: a picture of one point, read from its PNG. */
  async function middle(page, what) {
    await what.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await what.boundingBox();
    const png = await page.screenshot({ clip: { x: Math.floor(x + width / 2), y: Math.floor(y + height / 2), width: 1, height: 1 } }), data = [];
    for (let at = 8, size; at < png.length; at += size + 12) {
      size = png.readUInt32BE(at);
      if (png.toString("latin1", at + 4, at + 8) === "IDAT") data.push(png.subarray(at + 8, at + 8 + size));
    }
    return [...inflateSync(Buffer.concat(data)).subarray(1, 4)];
  }
  const knob = ([who, lang, width]) => step(`knob ${lang} ${width}: the switch "default" shows its white knob off, on and where it is locked`, async () => {
    await fill(who, { chair: 1 });
    const context = await device(who, lang, width), { page, errors } = await open(context, "/checkout"), h = hands(page, lang), { box } = form(page), control = box.getByRole("switch"), thumb = box.locator('[role="switch"] + span');
    const seen = async () => {
      const [around, inside] = [await control.boundingBox(), await thumb.boundingBox()];
      return [await control.isChecked(), await control.isDisabled(), inside.x - around.x > (around.width - inside.width) / 2 ? "right" : "left", await middle(page, thumb)];
    };
    const white = [255, 255, 255];
    await press(h.add);
    assert.deepEqual(await seen(), [false, false, "left", white]);
    await press(control);
    assert.deepEqual(await seen(), [true, false, "right", white]);
    await page.keyboard.press("Escape");
    await box.waitFor({ state: "detached" });
    // The default address stays the default until another one is chosen.
    await press(page.getByRole("button", { name: h.w("تعديل عنوان Test Person", "Edit the address of Test Person") }));
    assert.deepEqual(await seen(), [true, true, "right", white]);
    await shot(page, `W040-locked-${lang}-${width}-built`, false);
    await healthy(page, errors);
    await context.close();
  });

  await as(null, "ALTER TABLE souqak.shopper_order_payments DROP CONSTRAINT shopper_order_payments_provider_check");
  // One unpaid order for each person, so the cases of one person follow each other.
  const [ar, en, arPhone, enPhone] = runs;
  await Promise.all([
    [() => knob(ar), () => look(ar), () => company(...ar)],
    [() => knob(en), () => look(en), () => work("vendor"), () => person("vendor"), () => short(...en)],
    [() => knob(arPhone), () => look(arPhone), () => lost(...arPhone), () => short(...arPhone)],
    [() => knob(enPhone), () => look(enPhone), () => changed(...enPhone), () => company(...enPhone)],
  ].map(async cases => { for (const run of cases) await run(); }));

  // The whole server without a payment, so nothing else may run beside it.
  await step("closed: where nobody can pay both buttons are off and say why", async () => {
    const context = await device("vendor"), { id } = await order("vendor", { chair: 1 }, { result: null });
    const nobodyPays = async work => {
      delete process.env.SOUQAK_SIMULATED_PAYMENT;
      try { await work(); } finally { process.env.SOUQAK_SIMULATED_PAYMENT = "1"; }
    };
    // An order from before that waits for its payment. The server's own refusal, and no button that offers to try again.
    await nobodyPays(async () => {
      const { page } = await open(context, "/checkout/payment/" + id), h = hands(page, "en");
      const [answer] = await Promise.all([page.waitForResponse(`${origin}${ordersApi}/${id}/payment`), press(h.ends.succeeded)]);
      assert.deepEqual([answer.status(), (await answer.json()).error], [503, "payment_closed"]);
      await h.alert.getByText("Payment is not available here yet.").waitFor();
      assert.deepEqual([await heading(page), await page.locator("main button").count(), await page.getByText("Try again").count()], ["This order is not paid yet", 0, 0]);
      assert.equal(await page.getByRole("link", { name: "Back to the basket" }).count(), 1);
      await shot(page, "W043-refused-en-1440-built");
      await healthy(page);
    });
    // While that order waits, the checkout speaks of it first. So it ends before the rest.
    await on.ask("vendor", `${ordersApi}/${id}/payment`, { result: "failed" });
    await fill("vendor", { chair: 1 });
    await nobodyPays(async () => {
      for (const [address, name] of [["/checkout", "next"], ["/checkout?step=payment", "pay"]]) {
        const { page, errors } = await open(context, address), button = hands(page, "en")[name], before = await made("vendor");
        await page.getByText("Payment is not available here yet.").waitFor();
        assert.equal(await button.getAttribute("aria-disabled"), "true");
        await calm(button);
        await button.click({ force: true });
        await page.waitForTimeout(500);
        assert.deepEqual([page.url(), await made("vendor")], [origin + address, before]);
        await healthy(page, errors);
      }
    });
    await context.close();
  });
  // The setting is the whole server's, so nothing else may run beside it either.
  await step("needed: where every address needs its short address, an old one is said and opened, and then the payment goes on", async () => {
    await fill("vendor", { chair: 1 });
    process.env.SOUQAK_NATIONAL_ADDRESS_REQUIRED = "1";
    try {
      const context = await device("vendor"), { page, errors } = await open(context, "/checkout"), h = hands(page, "en"), f = form(page), before = await made("vendor");
      await h.alert.getByText("The shipping address has no short National Address").waitFor();
      assert.equal(await h.next.getAttribute("aria-disabled"), "true");
      await shot(page, "W039-short-needed-en-1440-built");
      await healthy(page);
      await press(h.button("تعديل هذا العنوان", "Edit this address"));
      assert.equal(await f.label(), "Short National Address");
      await press(f.save);
      await f.box.getByText("Enter the short National Address.").waitFor();
      await healthy(page);
      await f.short.fill("WXYZ5678");
      await press(f.save);
      await f.box.waitFor({ state: "detached" });
      await until("the payment is open again", () => h.next.getAttribute("aria-disabled"), null);
      assert.deepEqual([await h.alert.innerText(), await made("vendor")], ["", before]);
      await press(h.next);
      await page.waitForURL(origin + "/checkout?step=payment");
      await until("the sum", h.total, sar(chairs));
      await until("the button is on", () => h.pay.getAttribute("aria-disabled"), null);
      await press(h.pay);
      const copied = await one("SELECT ship_to->>'shortAddress' AS ship FROM souqak.shopper_orders WHERE id = $1", [await atPayment(page)]);
      assert.equal(copied.ship, "WXYZ5678");
      // The browser itself names every answer that is a refusal. Only the look at an address without its short one is meant here.
      assert.deepEqual([...new Set(errors)], [`Failed to load resource: the server responded with a status of 400 (Bad Request) ${origin}/api/shopper/checkout`]);
      await context.close();
    } finally { delete process.env.SOUQAK_NATIONAL_ADDRESS_REQUIRED; }
  });
  await on.end();
}
