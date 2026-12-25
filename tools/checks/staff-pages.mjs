// The pages of Souqak's team in a real browser, signed in, on invented rows. The store applications have staff-applications.mjs.
//   node tools/app-local.mjs 3150 tools/checks/staff-pages.mjs      (after a build, without SOUQAK_TEST_UPLOADS)
// SOUQAK_STEPS, SOUQAK_SHOTS: see supplier-browser.mjs. Parts can run side by side: look, act, enter, state, keyboard.
// The payment problems need the payments migration and a GRANT of its three staff functions to the app: without the GRANT the list
// says that it did not load, and its cases turn red.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { entries } from "../../lib/data.ts";
import { staffActions } from "../../lib/membership.ts";
import { addContent, saveContent } from "../../lib/server/content.ts";
import { decideListing, setListingReview } from "../../lib/server/listings.ts";
import { changeProduct, createProduct } from "../../lib/server/products.ts";
import { answerReview, writeReview } from "../../lib/server/reviews.ts";
import { placeKeys, staffPlaces } from "../../lib/staff-pages.ts";
import { openBrowser } from "./supplier-browser.mjs";

const all = [...staffActions], home = "/staff", payments = "/staff/money?part=payments";
// Every page, with what it says when nothing is there. The start page shows zeros instead, and the list of people is never empty.
const nothing = { [home]: null, "/staff/listings": "No product is waiting for approval", "/staff/reviews": "There are no reviews yet", "/staff/people": null,
  "/staff/money": "No withdrawal request is open", "/staff/money?part=late": "No payment has to be given back", [payments]: "No payment has a problem", "/staff/money?part=check": "The ledger matches",
  "/staff/content": "There is no content for the home page yet", "/staff/content?part=topics": "There are no help topics yet", "/staff/content?part=articles": "There are no articles yet", "/staff/content?part=contacts": "There is no way to reach Souqak yet" };
const paths = Object.keys(nothing), halves = [["lists", paths.slice(0, 6)], ["more", paths.slice(6)]];
const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };

export default async function check({ origin, people, as, addPerson, database }) {
  // The lists of one person can be slow, broken or changed on the way, while everybody else sees the real ones.
  const tricks = new Map();
  globalThis.souqakDatabase = Promise.resolve({ ...database, async query(identity, sql, values, ...rest) {
    const trick = tricks.get(identity?.personId), hit = trick?.on.test(sql);
    if (hit && trick.slow) await new Promise(done => setTimeout(done, trick.slow));
    if (hit && trick.broken) throw Object.assign(Error("made to fail by the check"), { code: "XX000" });
    const found = await database.query(identity, sql, values, ...rest);
    return hit && trick.change ? { ...found, rows: found.rows.map(row => ({ ...row, answer: trick.change(row.answer, values) })) } : found;
  } });
  // The app has to take this database, also when a page was asked for before.
  delete globalThis.souqakAccounts;
  const emptied = value => Array.isArray(value) ? [] : value && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, key === "total" ? 0 : emptied(one)])) : value;

  // ---------------------------------------------------------------- People and rows
  const id = name => people[name].accountId;
  const reach = (name, more) => ({ accountId: id(name), query: (sql, values) => database.query({ personId: id(name), ...more }, sql, values) });
  const staff = name => ({ ...reach(name), granted: all });
  const cast = { chief: all, second: all, unlucky: all, fresh: all, patient: all, many: all, leaver: all, insider: ["staff.listing.review"], reader: ["staff.money.read"],
    switcher: ["staff.listing.manage"], helper: ["staff.rights.manage"], supporter: ["staff.support.read", "staff.dispute.read"], nothing: [], target: ["staff.support.read"], ended: ["staff.support.read"] };
  for (const key of placeKeys) cast["only-" + key] = [staffPlaces[key].needs[0]];
  for (const [name, granted] of Object.entries(cast)) {
    await addPerson(name);
    await as(null, "INSERT INTO souqak.staff VALUES ($1,true,$2)", [id(name), granted]);
  }
  await addPerson("applicant");
  await as(null, "INSERT INTO souqak.memberships VALUES ($1,'test-two',true,'{}')", [id("insider")]);
  const setRights = (name, granted) => as(null, "UPDATE souqak.staff SET permissions=$2 WHERE user_id=$1", [id(name), granted]);
  const rightsOf = async name => (await as(null, "SELECT active, permissions FROM souqak.staff WHERE user_id=$1", [id(name)]))[0];

  good(await setListingReview(staff("chief"), true));
  const seller = { ...reach("twoStores", { businessId: "test-two" }), merchantId: "test-two", memberships: [{ userId: id("twoStores"), merchantId: "test-two", active: true,
    permissions: ["vendor.catalog.read", "vendor.catalog.write", "vendor.catalog.publish", "vendor.review.answer"] }] };
  async function waiting(nameEn, nameAr = "كوب " + nameEn) {
    const made = good(await createProduct(seller, { nameAr, nameEn, descriptionAr: "كوب مثال للفحص", descriptionEn: "An invented cup", priceMinor: 1200, currency: "SAR" }, randomUUID()));
    return good(await changeProduct(seller, made.id, "publish", made.revision));
  }
  const product = async ({ id }) => (await as(null, "SELECT published, waiting FROM souqak.products WHERE id=$1", [id]))[0];
  for (let n = 1; n <= 3; n++) await waiting("Shown cup " + n);

  let orders = 0;
  async function order(name, status) {
    const letters = "abcdefghjkmnpqrstvwxyz", key = "ord-261223-000000" + letters[Math.floor(orders / letters.length)] + letters[orders++ % letters.length];
    await as(null, `INSERT INTO souqak.shopper_orders (id, account_id, request_key, request_digest, basket_revision, status, held_until, delivery, ship_to, bill_to, items_minor, savings_minor,
      discount_minor, shipping_minor, tax_minor, total_minor, paid_at) VALUES ($1,$2,$3,'d',1,$4,now(),'standard','{}','{}',700,0,0,0,0,700,CASE WHEN $4='paid' THEN now() END)`, [key, id(name), randomUUID(), status]);
    return key;
  }
  const said = n => `The colour is as in the picture, number ${n}.`, goods = entries.filter(one => one.published && one.activeStore).slice(0, 12);
  const stores = process.env.SOUQAK_PUBLIC_STORES;
  process.env.SOUQAK_PUBLIC_STORES = "1"; // only to write the reviews
  for (const [n, { slug }] of goods.entries()) {
    const key = await order("shopper", "paid");
    await as(null, `INSERT INTO souqak.shopper_order_stores (order_id, merchant_id, store_name_ar, store_name_en, status, items_minor, savings_minor, discount_minor, shipping_minor, tax_minor, total_minor,
      expected_on, received_at, placed_at) VALUES ($1,'test-two','s','s','completed',700,0,0,0,0,700,'2026-12-30',now(),now())`, [key]);
    await as(null, `INSERT INTO souqak.shopper_order_lines (order_id, merchant_id, line, product_id, slug, name_ar, name_en, quantity, unit_price_minor, original_price_minor, discount_minor)
      VALUES ($1,'test-two',1,$2,$2,'a','b',1,700,700,0)`, [key, slug]);
    const { review } = good(await writeReview(reach("shopper"), slug, { stars: n % 5 + 1, text: said(n) }));
    if (n === 5) good(await answerReview(seller, review.id, { revision: review.revision, text: "Thank you." }));
  }
  if (stores === undefined) delete process.env.SOUQAK_PUBLIC_STORES; else process.env.SOUQAK_PUBLIC_STORES = stores;

  // Not booked on purpose: so the ledger check has something to show.
  for (const [store, lastFour] of [["test-one", "1111"], ["test-three", "3333"], ["test-two", "2222"]])
    await as(null, `INSERT INTO money.withdrawals (merchant_id, request_key, amount_minor, fee_minor, label, bank_name, last_four, requested_by) VALUES ($1,$2,5000,100,'Example shop','Example bank',$3,$4)`,
      [store, randomUUID(), lastFour, id("twoStores")]);
  const withdrawal = async store => (await as(null, "SELECT state, closed_by FROM money.withdrawals WHERE merchant_id=$1", [store]))[0];
  const late = [await order("shopper", "expired"), await order("shopper", "expired")];
  for (const key of late) await as(null, "INSERT INTO souqak.late_payments VALUES ($1,'expired','card',700,'SAR')", [key]);

  // Payments at the test company that only a person can sort out, one order for each. The orders are over, so no other list shows them.
  async function payment(result, days = 0) {
    const key = await order("shopper", "expired");
    await as(null, `INSERT INTO souqak.shopper_order_payments (order_id, provider, method, amount_minor, status, started_at, ended_at, reference, page_url, next_look_at, company_result)
      VALUES ($1,'test','card',700,'expired',now()-make_interval(days => $2),now(),'pay-'||$1,'http://127.0.0.1:4010/pay',now(),$3)`, [key, days, result]);
    return key;
  }
  const goesBack = (key, source, state, amount = 700, days = 0) => as(null, `INSERT INTO souqak.payment_refunds (source, order_id, amount_minor, state, asked_at, ended_at)
    VALUES ($1,$2,$3,$4::text,now()-make_interval(days => $5),CASE WHEN $4::text<>'waiting' THEN now() END)`, [source + key, key, amount, state, days]);
  const came = (key, amount, currency) => as(null, "INSERT INTO souqak.payment_events VALUES ('test',$1,$2,'succeeded',$3,$4,'mismatch')", ["event-" + key, key, amount, currency]);
  const tries = key => as(null, "SELECT source, again, amount_minor::int AS amount, currency, state, asked_by FROM souqak.payment_refunds WHERE order_id=$1 ORDER BY again", [key]);
  const refused = [await payment("succeeded"), await payment("succeeded")], other = [await payment(null), await payment(null)];
  for (const key of refused) await goesBack(key, "refund:cancel:", "failed");
  await came(other[0], 1250, "USD"); await came(other[1], 900, "SAR");
  // No step for these: 0 came, another amount went back before, no answer about a refund, no answer about the payment.
  const zero = await payment(null), again = await payment(null), silent = await payment("succeeded", 2), unknown = await payment(null, 4);
  await came(zero, 0, "SAR"); await goesBack(again, "other:", "succeeded", 801); await came(again, 802, "SAR"); await goesBack(silent, "refund:cancel:", "waiting", 700, 2);

  const words = title => ({ position: 0, title: { ar: "عنوان " + title, en: title } });
  const add = async (kind, title, more) => good(await addContent(staff("chief"), kind, randomUUID(), { ...words(title), ...more }));
  const topicOf = title => add("topic", title, { icon: "truck", text: null }), shownTopic = await topicOf("Delivery");
  await add("article", "When does it arrive?", { topicId: shownTopic.id, body: { ar: "خلال أيام", en: "Within days" } });
  const contact = { slot: "help-email", eyebrow: null, text: null, button: null, pictureFileId: null, targetKind: null, targetId: null, products: [], startsAt: null, endsAt: null, contact: "help@example.com" };
  await add("content", "Write to us", contact);
  await add("content", "Winter offers", { ...contact, slot: "hero", contact: null });

  // ---------------------------------------------------------------- What every case uses
  const { open, rest, sound, shot, run, sessions } = await openBrowser({ origin, world: { people } });
  const cases = {}, last = {};
  /** The place in this file goes in front, because the shared runner knows only the supplier's checks. */
  const on = (list, name, work) => { list[name] = async () => { try { return await work(); } catch (error) {
    error.message = (error.stack?.match(/checks\/staff-pages\.mjs:\d+/)?.[0] ?? "") + " " + error.message; throw error; } }; };
  /** Refused requests are part of these cases, and the browser writes them to its console. */
  const quiet = window => { window.errors.splice(0, Infinity, ...window.errors.filter(one => !/Failed to load resource|net::ERR/.test(one))); return window; };
  const button = (where, name) => where.getByRole("button", { name, exact: typeof name === "string" });
  const press = async (page, target, how) => { await rest(page); await target.click(how); };
  const twice = { clickCount: 2, delay: 40 };
  const box = page => page.locator("dialog[open]"), main = page => page.locator("main");
  const told = (page, sentence) => main(page).locator('[role="status"]').getByText(sentence).waitFor();
  const alert = (page, sentence) => page.locator('[role="alert"]').getByText(sentence).first().waitFor();
  const posts = page => { const sent = []; page.on("request", request => request.method() === "POST" && sent.push(request.postDataJSON())); return sent; };
  const at = async (name, path, lang = "en", width = 1440) => { const window = await open(name, lang, width); await window.go(path); return { ...window, sent: posts(window.page) }; };

  // ---------------------------------------------------------------- Pictures
  for (const lang of ["ar", "en"]) for (const width of [1440, 390]) for (const [part, chosen] of halves)
    on(cases, `look-${part}-${lang}-${width}`, async () => {
      const window = await open("chief", lang, width), { page, go } = window, t = (ar, en) => lang === "ar" ? ar : en;
      const opens = { "/staff/listings": /^(مراجعة|Review): /, "/staff/money": /^(إغلاق طلب السحب|Close the withdrawal): /, "/staff/reviews": /^(إخفاء|Hide): /, "/staff/content": t("إضافة إلى الصفحة الرئيسية", "Add to the home page"),
        "/staff/content?part=articles": t("إضافة مقال", "Add an article"), "/staff/people": t("إضافة عضو", "Add a member"), "/staff/money?part=late": /^(أُعيد المبلغ للطلب|Given back, order) /,
        [payments]: /^(اطلب الإعادة مجددًا، الطلب|أعد المبلغ، الطلب|Ask again, order|Send it back, order) / };
      for (const path of chosen) {
        await go(path);
        const name = `${path.replace(/\W+/g, "-").slice(1)}-${lang}-${width}`;
        assert.equal(await page.locator("html").getAttribute("dir"), t("rtl", "ltr"));
        await sound(page, width, "main"); await shot(page, name, true);
        if (path.startsWith("/staff/money")) await main(page).getByText(path === payments ? t("الدفعات لدى الشركة test تجريبية، ولا يتحرك فيها مال حقيقي.", "Payments at the company “test” are simulated: no real money moves.")
          : t("لا يوجد بنك ولا شركة دفع متصلة بعد.", "No bank and no payment company is connected yet.")).waitFor();
        if (!opens[path]) continue;
        await press(page, button(main(page), opens[path]).first());
        await box(page).waitFor(); await sound(page, width, "dialog[open]"); await shot(page, name + "-open");
        await rest(page); await page.keyboard.press("Escape"); await box(page).waitFor({ state: "detached" });
      }
      return window;
    });

  // ---------------------------------------------------------------- Who gets in
  on(cases, "enter-404", async () => {
    const seen = async (name, path) => { const { context, page } = await open(name), answer = await page.goto(origin + path, { waitUntil: "load" });
      const found = [answer.status(), await page.title(), await page.locator("body").innerText()], html = await answer.text(); await context.close(); return { found, html }; };
    for (const name of [null, "shopper", "nothing"]) {
      const unknown = await seen(name, "/there-is-nothing");
      assert.equal(unknown.found[0], 404);
      for (const path of paths.filter(path => !path.includes("?"))) {
        const { found, html } = await seen(name, path);
        assert.deepEqual(found, unknown.found, `${name} ${path}`);
        for (const secret of ["فريق سوقك", "Shown cup", "help@example.com", id("chief")]) assert.ok(!html.includes(secret), `${name} ${path}: ${secret}`);
      }
    }
  });
  for (const key of placeKeys) on(cases, "enter-" + key, async () => {
    const { page, go, ...window } = await at("only-" + key, home), { href } = staffPlaces[key], denied = main(page).getByText("You do not have the right to see this page");
    assert.deepEqual(await main(page).locator("h2 a").evaluateAll(all => all.map(a => a.getAttribute("href"))), [href], "one card, for the one place");
    for (const other of placeKeys) { await go(staffPlaces[other].href); assert.equal(await denied.count(), other === key ? 0 : 1, other); }
    return { ...window, page };
  });
  on(cases, "enter-support", async () => { const window = await at("supporter", home); await main(window.page).getByText("There is no page for your rights yet").waitFor(); return window; });
  on(cases, "enter-switcher", async () => { const window = await at("switcher", "/staff/listings"); await main(window.page).getByText("You cannot see the waiting products").waitFor(); return window; });

  // ---------------------------------------------------------------- Products
  const listings = "/staff/listings", publish = "Approve and publish";
  on(cases, "act-listing-approve", async () => {
    const one = await waiting("Blue cup"), window = await at("chief", listings), { page, sent } = window;
    await press(page, button(page, "Review: Blue cup"));
    await box(page).getByText("This product has no pictures.").waitFor();
    await press(page, button(box(page), publish), twice);
    await told(page, "“Blue cup” is published, and shoppers can see it now.");
    await button(page, "Review: Blue cup").waitFor({ state: "detached" });
    assert.deepEqual([sent.length, await product(one)], [1, { published: true, waiting: false }]);
    return window;
  });
  on(cases, "act-listing-refuse", async () => {
    const one = await waiting("Red cup"), window = await at("chief", listings, "en", 390), { page, sent } = window, reason = box(page).getByLabel("Reason for the refusal");
    await press(page, button(page, "Review: Red cup")); await press(page, button(box(page), "Refuse")); await press(page, button(box(page), "Refuse the product"));
    await alert(page, "Write the reason first.");
    assert.ok(await reason.evaluate(e => e === document.activeElement), "the field has the keyboard");
    await reason.fill("The picture shows a plate.");
    await press(page, button(box(page), "Close")); await press(page, button(page, "Review: Red cup")); await press(page, button(box(page), "Refuse"));
    assert.equal(await reason.inputValue(), "The picture shows a plate.", "what was typed stays when the window closes");
    assert.deepEqual(sent, [], "nothing leaves before the reason is there");
    await press(page, button(box(page), "Refuse the product"), twice);
    await told(page, "“Red cup” was refused.");
    assert.deepEqual([sent.map(({ action, reason }) => [action, reason]), await product(one)], [[["refuse", "The picture shows a plate."]], { published: false, waiting: false }]);
    return window;
  });
  on(cases, "act-listing-stale", async () => {
    const one = await waiting("Old cup"), window = await at("chief", listings), { page } = window;
    await press(page, button(page, "Review: Old cup"));
    good(await decideListing(staff("second"), one.id, one.revision, "refuse", "Too late"));
    await press(page, button(box(page), publish));
    await alert(page, "Nothing was saved, because this changed after you opened the page.");
    await press(page, button(box(page), "Refresh the list"));
    await button(page, "Review: Old cup").waitFor({ state: "detached" });
    assert.equal((await product(one)).published, false);
    return quiet(window);
  });
  on(cases, "act-listing-lost", async () => {
    const one = await waiting("Lost cup"), window = await at("chief", listings), { page } = window;
    // The server saves it, and the answer never arrives.
    await page.route("**/api/staff/listings/" + one.id, async route => { await route.fetch(); await route.abort(); }, { times: 1 });
    await press(page, button(page, "Review: Lost cup")); await press(page, button(box(page), publish));
    await alert(page, "We do not know whether this was saved.");
    await press(page, button(box(page), "Refresh the list"));
    await button(page, "Review: Lost cup").waitFor({ state: "detached" });
    assert.equal((await product(one)).published, true);
    return quiet(window);
  });
  on(cases, "act-listing-own", async () => {
    const window = await at("insider", listings), { page } = window;
    await press(page, button(page, "Review: Shown cup 1"));
    await box(page).getByText("This product belongs to a store you work for.").waitFor();
    assert.equal(await button(box(page), publish).count(), 0);
    return window;
  });
  on(cases, "act-listing-more", async () => {
    // 53 rows for this person alone, made of the first real one.
    const copies = (answer, from, to) => ({ ...answer, products: Array.from({ length: to - from }, (_, n) => ({ ...answer.products[0], id: "copy-" + (from + n), nameEn: "Copy " + (from + n) })) });
    let first;
    tricks.set(id("many"), { on: /waiting_listings/, change: (answer, [after]) => { first ??= answer; return after === null ? copies(first, 0, 50) : after === "copy-49" ? copies(first, 50, 53) : { ...answer, products: [] }; } });
    const window = await at("many", listings, "en", 390), { page } = window, rows = button(main(page), /^Review: /);
    assert.equal(await rows.count(), 50);
    await press(page, button(main(page), "Show the next ones"), twice);
    await page.waitForFunction(() => document.querySelectorAll("main li").length > 50);
    assert.equal(new Set(await rows.evaluateAll(all => all.map(e => e.getAttribute("aria-label")))).size, 53, "each row once");
    assert.equal(await button(main(page), "Show the next ones").count(), 0);
    return window;
  });
  on(last, "act-listing-switch", async () => {
    const window = await at("chief", listings), { page, sent } = window, toggle = main(page).getByRole("switch", { name: "Check before publishing" });
    const isOn = async () => (await as(null, "SELECT is_on FROM souqak.listing_review_switch"))[0].is_on;
    await press(page, toggle); await press(page, button(box(page), "Back"));
    assert.deepEqual([sent, await toggle.isChecked()], [[], true], "a question first");
    await press(page, toggle); await press(page, button(box(page), "Yes, turn it off"), twice); await told(page, "The check is off now.");
    assert.deepEqual([sent.length, await isOn(), await toggle.isChecked()], [1, false, false]);
    await press(page, toggle); await press(page, button(box(page), "Yes, turn it on")); await told(page, "The check is on now.");
    assert.equal(await isOn(), true);
    return window;
  });

  // ---------------------------------------------------------------- Reviews
  const review = (page, n) => main(page).locator("li").filter({ hasText: said(n) }).first();
  on(cases, "act-review-hide", async () => {
    const window = await at("chief", "/staff/reviews"), { page, go, sent } = window;
    await press(page, button(review(page, 11), /^Hide: /)); await press(page, button(box(page), "Hide the review")); await alert(page, "Write the reason first.");
    await box(page).getByLabel("Reason for hiding it").fill("It names a person.\nPlease write about the cup.");
    await press(page, button(box(page), "Hide the review"), twice); await told(page, "The review is hidden from shoppers.");
    assert.deepEqual(sent.map(({ action, reason }) => [action, reason]), [["hide", "It names a person. Please write about the cup."]]);
    await go("/staff/reviews?state=hidden");
    await review(page, 11).getByText("It names a person. Please write about the cup.").waitFor();
    await press(page, button(review(page, 11), /^Show again: /)); await press(page, button(box(page), "Yes, show it")); await told(page, "Shoppers see the review again.");
    await go("/staff/reviews");
    await press(page, button(review(page, 11), /^History: /));
    for (const line of ["The buyer wrote the review", "The review was hidden", "The review was shown again"]) await review(page, 11).getByText(line).waitFor();
    return window;
  });
  on(cases, "act-review-stale", async () => {
    const [one, other] = [await at("chief", "/staff/reviews"), await at("second", "/staff/reviews")];
    for (const { page } of [one, other]) { await press(page, button(review(page, 10), /^Hide: /)); await box(page).getByLabel("Reason for hiding it").fill("Not about the product."); }
    await press(other.page, button(box(other.page), "Hide the review")); await told(other.page, "The review is hidden from shoppers.");
    await press(one.page, button(box(one.page), "Hide the review")); await alert(one.page, "Nothing was saved, because this changed after you opened the page.");
    await other.context.close();
    return quiet(one);
  });
  on(cases, "act-review-pages", async () => {
    const window = await at("chief", "/staff/reviews?state=all", "en", 390), { page, go } = window, rows = button(main(page), /^(Hide|Show again): /);
    assert.equal(await rows.count(), 10);
    await go("/staff/reviews?page=2"); assert.equal(await rows.count(), goods.length - 10);
    await go("/staff/reviews?state=answered"); assert.equal(await rows.count(), 1); await main(page).getByText("Thank you.").waitFor();
    await go("/staff/reviews?page=9"); await main(page).getByText("Nothing is left on this page").waitFor();
    return window;
  });

  // ---------------------------------------------------------------- People
  /** The label begins with the name, or with the account number of somebody without one, and ends in the email. */
  const card = async (page, name) => { const opener = button(page, RegExp("^Rights and history: .+, " + people[name].email.replaceAll(".", "\\.") + "$")); await press(page, opener); return main(page).locator("li").filter({ has: opener }).first(); };
  const turn = (where, name) => where.getByRole("switch", { name, exact: true });
  on(cases, "act-people-rights", async () => {
    const window = await at("chief", "/staff/people"), { page, sent } = window, theirs = await card(page, "target");
    await press(page, turn(theirs, "Read the money lists"), twice); await told(page, "The right “Read the money lists” was given.");
    assert.deepEqual([sent.length, (await rightsOf("target")).permissions.toSorted()], [1, ["staff.money.read", "staff.support.read"]]);
    await press(page, turn(theirs, "Give and withdraw the team's rights")); await box(page).getByText("Allow managing the team?").waitFor(); await press(page, button(box(page), "Back"));
    assert.equal(sent.length, 1, "nothing is given without the answer");
    const mine = await card(page, "chief");
    await mine.getByText("You cannot change your own rights.").waitFor();
    assert.deepEqual([await mine.getByRole("switch").evaluateAll(all => all.every(e => e.disabled)), await button(mine, "End all rights").count()], [true, 0]);
    return window;
  });
  on(cases, "act-people-beyond", async () => {
    const window = await at("helper", "/staff/people", "en", 390), { page, sent } = window, theirs = await card(page, "supporter");
    assert.ok(await turn(theirs, "Answer support requests").isDisabled());
    await theirs.getByText("You do not have this right, so you cannot give it.").first().waitFor();
    await press(page, turn(theirs, "Read support requests")); await box(page).getByText("You do not have this right yourself, so you cannot give it back afterwards.").waitFor(); await press(page, button(box(page), "Back"));
    assert.deepEqual([sent, (await rightsOf("supporter")).permissions], [[], cast.supporter]);
    return window;
  });
  on(cases, "act-people-end", async () => {
    const window = await at("chief", "/staff/people"), { page, sent } = window, theirs = await card(page, "ended");
    await press(page, button(theirs, "End all rights")); assert.deepEqual(sent, []); await press(page, button(box(page), "Yes, end them"), twice); await told(page, "All rights of this member have ended.");
    assert.deepEqual([sent.length, (await rightsOf("ended")).active], [1, false]);
    return window;
  });
  on(cases, "act-people-add", async () => {
    const window = await at("chief", "/staff/people"), { page, sent } = window, email = box(page).getByLabel("Email"), find = button(box(page), "Find the account"), add = button(box(page), "Add the member");
    await press(page, button(main(page), "Add a member"));
    for (const [typed, says] of [["", "Write the email."], ["team", "Write the whole email, like name@example.com."], ["nobody@example.test", "No confirmed account has this email."],
      [people.chief.email, "This is your own account."], [people.second.email, "This account is in the list already."]]) {
      await email.fill(typed); await press(page, find); await box(page).getByText(says).waitFor(); assert.equal(await add.count(), 0, says);
    }
    await email.fill(people.applicant.email); await press(page, find); await box(page).getByText(id("applicant"), { exact: true }).waitFor();
    assert.ok(await box(page).getByLabel("First right").evaluate(e => e === document.activeElement), "the keyboard is at the next thing to do");
    assert.equal(await rightsOf("applicant"), undefined, "a search gives nobody a right");
    await press(page, add); await box(page).getByText("Choose the first right.").waitFor();
    // Another email starts again, so that nobody gives a right to the account found before.
    await email.fill(people.target.email); await add.waitFor({ state: "detached" });
    await email.fill(people.applicant.email); await press(page, find); await box(page).getByLabel("First right").selectOption("staff.support.read");
    const before = sent.length; await press(page, add, twice); await told(page, "The member was added and is in the list now.");
    assert.deepEqual([sent.slice(before).map(({ personId, action, permission }) => [personId, action, permission]), await rightsOf("applicant")],
      [[[id("applicant"), "give", "staff.support.read"]], { active: true, permissions: ["staff.support.read"] }]);
    await (await card(page, "applicant")).getByText("This account was found by its email").first().waitFor();
    return quiet(window);
  });

  // ---------------------------------------------------------------- Money
  for (const [store, first, sure, says, state] of [["test-one", "The money arrived", "Yes, it arrived", "It is recorded that the store has the money.", "paid"],
    ["test-three", "Cancel the request", "Yes, cancel it", "The request was cancelled, and the amount is back in the store's balance.", "cancelled"]])
    on(cases, "act-money-" + state, async () => {
      const window = await at("chief", "/staff/money", "en", state === "paid" ? 1440 : 390), { page, sent } = window;
      await press(page, button(page, "Close the withdrawal: " + store)); await press(page, button(box(page), first));
      await box(page).getByText(/cannot be undone/).waitFor();
      assert.deepEqual([sent, (await withdrawal(store)).state], [[], "in_transfer"], "asked once more before anything is sent");
      await press(page, button(box(page), sure), twice); await told(page, says);
      assert.deepEqual([sent.length, await withdrawal(store)], [1, { state, closed_by: id("chief") }]);
      return window;
    });
  on(cases, "act-money-late", async () => {
    const window = await at("chief", "/staff/money?part=late"), { page, sent } = window;
    await press(page, button(page, "Given back, order " + late[0])); assert.deepEqual(sent, []); await press(page, button(box(page), "Yes, it went back"), twice);
    await told(page, "It is recorded that the buyer has the money back.");
    assert.deepEqual([sent.length, await as(null, "SELECT returned_by FROM souqak.late_payments WHERE order_id=$1", [late[0]])], [1, [{ returned_by: id("chief") }]]);
    return window;
  });
  const asked = /^The payment company was asked to send the money back\./;
  on(cases, "act-payments-again", async () => {
    // Two people have the list open. The second one presses on a line that is gone already: the company is still asked once.
    const [window, late] = [await at("chief", payments), await at("second", payments, "en", 390)], { page, sent } = window, line = page => button(main(page), "Ask again, order " + refused[0]);
    await press(page, line(page)); await box(page).getByText("Ask for this refund again?").waitFor(); await press(page, button(box(page), "Back"));
    assert.deepEqual(sent, [], "a question first");
    await press(page, line(page)); await press(page, button(box(page), "Yes, ask again"), twice); await told(page, asked); await line(page).waitFor({ state: "detached" });
    await press(late.page, line(late.page)); await press(late.page, button(box(late.page), "Yes, ask again")); await told(late.page, asked); await line(late.page).waitFor({ state: "detached" });
    const source = "refund:cancel:" + refused[0], one = { source, amount: 700, currency: "SAR" };
    assert.deepEqual([sent.map(({ action, key }) => [action, key]), await tries(refused[0])], [[["again", source]], [{ ...one, again: 0, state: "failed", asked_by: null }, { ...one, again: 1, state: "waiting", asked_by: id("chief") }]]);
    await late.context.close();
    return window;
  });
  on(cases, "act-payments-return", async () => {
    const window = await at("chief", payments, "en", 390), { page, sent } = window, line = button(main(page), "Send it back, order " + other[0]);
    await press(page, line); await box(page).getByText("12.50 USD").waitFor(); await press(page, button(box(page), "Yes, send it back"), twice);
    await told(page, asked); await line.waitFor({ state: "detached" });
    assert.deepEqual([sent.map(({ action, provider, eventId }) => [action, provider, eventId]), await tries(other[0])],
      [[["return", "test", "event-" + other[0]]], [{ source: "other:" + other[0], again: 0, amount: 1250, currency: "USD", state: "waiting", asked_by: id("chief") }]]);
    return window;
  });
  on(cases, "act-payments-none", async () => {
    const window = await at("chief", payments), { page } = window;
    for (const [key, says] of [[zero, "The company named an amount of 0"], [again, "Another amount of this payment went back or is on its way"], [silent, "Souqak keeps asking."], [unknown, "Souqak asked for 3 days and then stopped."]]) {
      const line = main(page).locator("li").filter({ hasText: key });
      await line.getByText(says).waitFor(); await line.getByText("At the payment company", { exact: true }).waitFor(); assert.equal(await line.getByRole("button").count(), 0, says);
    }
    return window;
  });
  on(cases, "act-money-reader", async () => {
    const window = await at("reader", "/staff/money"), { page, go } = window;
    for (const path of ["/staff/money", "/staff/money?part=late", payments]) { await go(path); await main(page).getByText("You may only read.").waitFor(); assert.equal(await button(main(page), /^(Close the withdrawal|Given back|Ask again|Send it back)/).count(), 0, path); }
    await go("/staff/money?part=check"); await main(page).getByText("A withdrawal that does not match the ledger").first().waitFor();
    return window;
  });

  // ---------------------------------------------------------------- Content
  const field = (page, name) => box(page).locator(`[name="${name}"]`), saved = "Saved. It is hidden until you publish it.";
  on(cases, "act-content-topic", async () => {
    const window = await at("chief", "/staff/content?part=topics"), { page, sent } = window;
    await press(page, button(main(page), "Add a topic")); await press(page, button(box(page), "Save")); await box(page).getByText("This field is needed.").first().waitFor();
    assert.ok(await page.evaluate(() => document.activeElement.getAttribute("aria-invalid") === "true"), "the keyboard is at the first field to repair");
    await field(page, "titleAr").fill("الإرجاع"); await field(page, "titleEn").fill("Returns"); await field(page, "icon").selectOption("undo");
    await press(page, button(box(page), "Close")); await main(page).getByText("You began to add something and have not saved it yet.").waitFor();
    await press(page, button(main(page), "Add a topic")); assert.equal(await field(page, "titleEn").inputValue(), "Returns", "the words stay");
    const before = sent.length; await press(page, button(box(page), "Save"), twice); await told(page, saved); assert.equal(sent.length, before + 1);
    await press(page, button(main(page), "Publish: Returns")); await told(page, "“Returns” is published."); assert.equal(await button(main(page), "Delete: Returns").count(), 0, "only what is hidden can be deleted");
    await press(page, button(main(page), "Hide: Returns")); await told(page, /hidden now\./);
    await press(page, button(main(page), "Delete: Returns")); await press(page, button(box(page), "Yes, delete it")); await told(page, "“Returns” was deleted.");
    await button(main(page), "Edit: Returns").waitFor({ state: "detached" });
    await press(page, button(main(page), "Delete: Delivery")); await press(page, button(box(page), "Yes, delete it")); await alert(page, "It cannot be deleted, because articles belong to it.");
    return quiet(window);
  });
  on(cases, "act-content-stale", async () => {
    const one = await topicOf("Payment"), window = await at("chief", "/staff/content?part=topics"), { page } = window;
    await press(page, button(main(page), "Edit: Payment")); await field(page, "titleEn").fill("How to pay");
    good(await saveContent(staff("second"), "topic", one.id, one.revision, { ...words("Paying"), icon: "credit-card", text: null }));
    await press(page, button(box(page), "Save")); await alert(page, "Nothing was saved, because this changed after you opened the page.");
    await press(page, button(box(page), "Refresh the list")); await alert(page, "This changed after you began to write.");
    assert.equal(await field(page, "titleEn").inputValue(), "How to pay");
    await press(page, button(box(page), "Keep what I wrote")); await press(page, button(box(page), "Save")); await told(page, saved);
    await button(main(page), "Edit: How to pay").waitFor();
    return quiet(window);
  });
  on(cases, "act-content-contact", async () => {
    const window = await at("chief", "/staff/content?part=contacts", "en", 390), { page, sent } = window;
    await press(page, button(main(page), "Add a way to reach us")); await field(page, "titleAr").fill("الهاتف"); await field(page, "titleEn").fill("Call us"); await field(page, "slot").selectOption("help-phone"); await field(page, "contact").fill("call us");
    await press(page, button(box(page), "Save")); await box(page).getByText("Write a full email address, or a phone number in digits.").waitFor(); assert.deepEqual(sent, []);
    await field(page, "contact").fill("+966 50 000 0000"); await press(page, button(box(page), "Save")); await told(page, saved);
    return window;
  });
  on(cases, "act-content-no-pictures", async () => { const window = await at("chief", "/staff/content"); await press(window.page, button(main(window.page), "Add to the home page"));
    await box(window.page).getByText("Pictures cannot be uploaded yet, because no place to keep files has been chosen.").waitFor(); return window; });

  // ---------------------------------------------------------------- Trouble
  on(cases, "trouble-session", async () => {
    const one = await waiting("Session cup"), window = await at("chief", listings), { context, page } = window, mine = await context.cookies();
    await press(page, button(page, "Review: Session cup")); await context.clearCookies(); await press(page, button(box(page), publish)); await alert(page, "Your session has ended.");
    assert.equal(await box(page).getByRole("link", { name: "Sign in" }).getAttribute("href"), "/sign-in?next=" + encodeURIComponent(listings));
    // Another person of the team signed in in another tab.
    await (await open("second")).context.close(); await context.addCookies([...sessions.get("second"), ...mine.filter(cookie => cookie.name === "souqak-lang")]);
    await press(page, button(box(page), publish)); await alert(page, "Another account is signed in on this browser now.");
    assert.deepEqual(await product(one), { published: false, waiting: true }, "nothing under anybody's name");
    return quiet(window);
  });
  on(cases, "trouble-right", async () => {
    const one = await waiting("Right cup"), window = await at("leaver", listings), { page } = window;
    await press(page, button(page, "Review: Right cup")); await setRights("leaver", ["staff.review.hide"]); await press(page, button(box(page), publish)); await alert(page, "Nothing was saved. You no longer have this right.");
    assert.equal((await product(one)).published, false);
    await setRights("leaver", []); assert.equal((await page.goto(origin + listings)).status(), 404, "without any right the page is gone");
    return quiet(window);
  });

  // ---------------------------------------------------------------- Keyboard
  for (const width of [1440, 390]) for (const [part, chosen] of halves) on(cases, `keyboard-${part}-${width}`, async () => {
    const window = await open("second", "ar", width), { page, go } = window;
    for (const path of chosen) {
      await go(path);
      const stops = await page.evaluate(() => [...document.querySelectorAll("header a, header button, nav[aria-labelledby] a, nav[aria-labelledby] button, main a, main button, main input, main select")].filter(e => e.checkVisibility() && !e.disabled)
        .map((e, i) => (e.dataset.stop = i, e.getAttribute("aria-label") || e.textContent.trim())));
      assert.ok(stops.every(Boolean), path + ": every stop has a name");
      const seen = [];
      for (let n = 0; n < 200 && seen.length < stops.length; n++) {
        await page.keyboard.press("Tab");
        const now = await page.evaluate(() => { const e = document.activeElement, s = getComputedStyle(e), b = e.getBoundingClientRect();
          return e.dataset.stop === undefined ? null : { stop: +e.dataset.stop, ring: s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0 || s.boxShadow !== "none", inView: b.bottom > 0 && b.top < innerHeight }; });
        if (now) { assert.ok(now.ring && now.inView, `${path}: a ring, in view: ${stops[now.stop]}`); seen.push(now.stop); }
      }
      assert.deepEqual(seen, stops.map((_, i) => i), path + ": every stop once, in page order");
    }
    if (part === "more") return window;
    await go(listings);
    const opener = button(main(page), /^مراجعة: /).first(), name = await opener.getAttribute("aria-label");
    await opener.focus(); await rest(page); await page.keyboard.press("Enter"); await box(page).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "إغلاق", "the button that saves nothing comes first");
    await rest(page); await page.keyboard.press("Escape"); await box(page).waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), name, "the keyboard comes back");
    return window;
  });

  // ---------------------------------------------------------------- Empty, failed, slow: only for one person each
  const lists = /list_applications|waiting_listings|list_all_reviews|list_staff|money_requests|money_late_payments|money_payment_troubles|money_differences|read_content/;
  for (const [lang, width] of [["en", 1440], ["ar", 390]]) {
    on(last, `state-empty-${lang}`, async () => {
      tricks.set(id("fresh"), { on: lists, change: emptied });
      const window = await open("fresh", lang, width), { page, go } = window;
      for (const path of paths) if (path !== "/staff/people") {
        await go(path);
        if (lang === "en" && nothing[path]) await main(page).getByText(nothing[path]).waitFor();
        if (path === home) assert.deepEqual([...new Set(await main(page).locator("li li b").allInnerTexts())], ["0"]);
        await sound(page, width, "main"); await shot(page, `empty${path.replace(/\W+/g, "-")}-${lang}-${width}`, true);
      }
      return window;
    });
    on(last, `state-failed-${lang}`, async () => {
      const window = await open("unlucky", lang, width), { page, go } = window, t = (ar, en) => lang === "ar" ? ar : en;
      tricks.set(id("unlucky"), { on: lists, broken: true });
      for (const path of paths) {
        await go(path);
        if (path === home) assert.deepEqual([...new Set(await main(page).locator("li li em").allInnerTexts()), await main(page).locator("li li b").count()], [t("لم يُحمَّل العدد", "Number not loaded"), 0], "never 0 for a number that failed");
        else await alert(page, t("تعذّر تحميل هذه القائمة", "This list did not load"));
        await sound(page, width, "main"); await shot(page, `failed${path.replace(/\W+/g, "-")}-${lang}-${width}`, true);
      }
      tricks.delete(id("unlucky"));
      await press(page, button(main(page), t("إعادة المحاولة", "Try again"))); await main(page).locator('[role="alert"]').waitFor({ state: "detached" });
      return quiet(window);
    });
  }
  on(last, "state-slow", async () => {
    tricks.set(id("patient"), { on: /list_all_reviews/, slow: 2500 });
    const window = await open("patient", "ar", 390), { page, ready } = window;
    await page.goto(origin + "/staff/reviews", { waitUntil: "commit" }); await main(page).locator('[aria-busy="true"]').waitFor(); await shot(page, "slow-reviews-ar-390"); await ready();
    return window;
  });

  await run(cases, last);
}
