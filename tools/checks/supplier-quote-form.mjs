// SUP-005 and SUP-006 in a real browser, signed in, on stored test quotes: a supplier prices a trader's request. After `next build`:
//   node tools/app-local.mjs 3165 tools/checks/supplier-quote-form.mjs
// The settings stand in supplier-browser.mjs. The expected amounts are worked out by hand, not with the app's own calculation.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readQuote } from "../../lib/server/quotes.ts";
import { addSuppliers } from "../../tests/fixtures/supplier-people.mjs";
import { openBrowser } from "./supplier-browser.mjs";

const list = "/supplier/quotes?store=sup-one", form = id => `/supplier/quotes/new?store=sup-one&quote=${id}`;
const later = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
const asked = [{ productId: "oak-chair", quantity: 12 }, { productId: "linen-sheet", quantity: 30 }, { productId: "desk-lamp", quantity: 5 }];
const notes = "التسليم صباحًا قبل الساعة 10\nالاتصال قبل الوصول، Gate 4\n\nشكرًا لكم";
const names = { ar: ["كرسي خشب بلوط", "ملاءة كتان", "مصباح مكتب"], en: ["Oak chair", "Linen sheet", "Desk lamp"] };

export default async function check({ origin, as }) {
  const world = await addSuppliers({ as, database: await globalThis.souqakDatabase });
  const { open, rest, sound, shot, run } = await openBrowser({ origin, world });
  const cases = {}, last = {};
  const button = (at, name) => at.getByRole("button", { name, exact: true });
  const writes = page => { const sent = []; page.on("request", request => request.method() === "POST" && request.url().includes("/api/supplier/quotes/") && sent.push(request.postDataJSON())); return sent; };
  const quiet = at => { at.errors.length = 0; return at; }; // the browser writes every refusal into its console
  /** What the person works with, in the words of one language. */
  function words(page, lang) {
    const t = (ar, en) => lang === "ar" ? ar : en;
    return {
      t, price: n => page.getByLabel(t("سعر الوحدة: ", "Price each: ") + names[lang][n], { exact: true }), quantity: n => page.getByLabel(t("الكمية: ", "Quantity: ") + names[lang][n], { exact: true }),
      money: text => `${text} ${t("ر.س", "SAR")}`, lines: () => page.locator("tbody tr td:last-child").allInnerTexts(),
      subtotal: () => page.locator("main dl > div:first-child dd").innerText(), total: () => page.locator("main dl > div:last-child dd").innerText(),
      lacking: () => page.locator("#lacking").innerText(), none: t("لا إجمالي بعد", "No total yet"),
      save: async () => { await button(page, t("حفظ كمسودة", "Save as a draft")).click(); await page.getByText(t("حُفظت المسودة", "The draft is saved")).waitFor(); await rest(page); },
      terms: () => Promise.all(["#until", "#days", "#shipping", "#discount", "#notes"].map(field => page.locator(field).inputValue())),
      back: async () => { await button(page, t("العودة", "Back")).click(); await rest(page); },
      next: async () => { await button(page, t("التالي", "Next")).click(); await rest(page); },
    };
  }
  /** A write straight to the address, as somebody could send it without the page. */
  const post = (page, account, store, id, body) => page.evaluate(async ([account, address, body]) => {
    const answer = await fetch(address, { method: "POST", headers: { "Content-Type": "application/json", "x-souqak-account": account }, body: JSON.stringify(body) });
    return { status: answer.status, body: await answer.json() };
  }, [account, `/api/supplier/quotes/${store}/${id}`, body]);
  const offer = price => ({ lines: asked.map(line => ({ ...line, unitPriceMinor: price })), currency: "SAR", discountMinor: 0, shippingMinor: null, validUntil: null, deliveryDaysMin: null, deliveryDaysMax: null, notes: "" });

  for (const lang of ["ar", "en"]) for (const width of [1366, 390]) cases[`journey-${lang}-${width}`] = async () => {
    const id = await world.quote("requested", 2, asked), before = await world.readQuote(id);
    const at = await open("supplier", lang, width), { page, drawer } = at, sent = writes(page), see = words(page, lang), { t, money } = see;
    // From the list, as a person comes here.
    await at.go(list + "&quote=" + id); await drawer.waitFor(); await rest(page);
    await drawer.getByRole("link", { name: t("إعداد العرض", "Prepare the quote") }).click(); await page.waitForURL(/quotes\/new/); await at.ready();
    assert.deepEqual([before.status, before.draft], ["requested", null]);
    // The day's prices of the products: 12 x 240, 30 x 90.50, 5 x 119.
    assert.deepEqual(await see.lines(), [money("2,880"), money("2,715"), money("595")]);
    assert.equal(await see.total(), money("6,190"));

    await see.quantity(0).fill("7"); await see.price(0).fill("199.95");
    await see.quantity(1).fill("٣"); await see.price(1).fill("٠٫٩٩");
    await see.quantity(2).fill("1000"); await see.price(2).fill("12.5");
    assert.deepEqual(await see.lines(), [money("1,399.65"), money("2.97"), money("12,500")]);
    assert.deepEqual([await see.subtotal(), await see.total(), await see.lacking()], [money("13,902.62"), money("13,902.62"), ""]);
    await shot(page, `S004-${lang}-${width}`, true); await sound(page, width, "main");

    await see.price(1).fill("12500.00");
    assert.ok(await see.price(1).evaluate(e => e.scrollWidth <= e.clientWidth), "a price of thousands is seen whole");
    await see.price(1).fill("");
    assert.deepEqual(await see.lines(), [money("1,399.65"), t("بلا سعر", "No price"), money("12,500")]);
    assert.deepEqual([await see.subtotal(), await see.total()], ["-", see.none]);
    assert.equal(await see.lacking(), t("بلا سعر بعد: ", "Still without a price: ") + names[lang][1], "the missing price is named");
    await shot(page, `S004-missing-${lang}-${width}`, true); await sound(page, width, "main");
    await see.save();
    let stored = await world.readQuote(id);
    assert.deepEqual(stored.draft.lines.map(line => [line.quantity, line.unitPriceMinor, line.totalMinor]), [[7, 19995, 139965], [3, null, null], [1000, 1250, 1250000]]);
    assert.deepEqual([stored.draft.subtotalMinor, stored.draft.totalMinor], [null, null]);
    await page.reload(); await at.ready();
    assert.deepEqual([await see.price(1).inputValue(), await see.total()], ["", see.none], "still missing after loading again");

    await see.price(1).fill("0");
    assert.deepEqual(await see.lines(), [money("1,399.65"), money("0"), money("12,500")]);
    assert.deepEqual([await see.total(), await see.lacking()], [money("13,899.65"), ""], "a typed zero is a price");

    for (const wrong of ["abc", "-3", "1.234", "24,50"]) {
      await see.price(1).fill(wrong);
      assert.deepEqual([(await see.lines())[1], await see.total()], [t("قيمة غير صحيحة", "Not a right value"), see.none], wrong);
    }
    const saves = sent.length;
    await button(page, t("حفظ كمسودة", "Save as a draft")).click(); await page.getByRole("alert").getByText(t("لم يُحفظ شيء", "Nothing was saved")).waitFor(); await rest(page);
    assert.deepEqual([sent.length, await see.price(1).inputValue(), await see.price(1).getAttribute("aria-invalid")], [saves, "24,50", "true"], "nothing is sent and nothing typed is lost");
    assert.equal((await world.readQuote(id)).revision, stored.revision);
    await shot(page, `S004-wrong-${lang}-${width}`, true); await sound(page, width, "main");
    await see.price(1).fill("0"); await see.quantity(2).fill("0");
    assert.equal(await see.total(), see.none, "a quantity of zero is not a quantity");
    await see.quantity(2).fill("1000000"); await see.price(2).fill("9999999999.99");
    assert.deepEqual([(await see.lines())[2], await see.total()], [t("مبلغ كبير جدًا", "Too large"), see.none]);
    await see.quantity(2).fill("1000"); await see.price(2).fill("12.5");

    await see.next();
    await page.fill("#until", later); await page.selectOption("#days", "5-7"); await page.fill("#shipping", "15.5"); await page.fill("#discount", "100"); await page.fill("#notes", notes);
    const terms = [later, "5-7", "15.50", "100", notes];
    await see.back(); await see.next();
    assert.deepEqual(await see.terms(), terms, "back and forward keeps the terms");
    assert.equal(await see.total(), money("13,815.15"), "13,899.65 - 100 + 15.50");
    await shot(page, `S005-${lang}-${width}`, true); await sound(page, width, "main");
    await see.save();
    stored = await world.readQuote(id);
    assert.deepEqual(stored.draft.lines.map(line => [line.quantity, line.unitPriceMinor, line.totalMinor]), [[7, 19995, 139965], [3, 0, 0], [1000, 1250, 1250000]]);
    assert.deepEqual([stored.draft.subtotalMinor, stored.draft.discountMinor, stored.draft.shippingMinor, stored.draft.totalMinor], [1389965, 10000, 1550, 1381515]);
    await page.reload(); await at.ready();
    assert.deepEqual([await see.lines(), await see.subtotal(), await see.total()], [[money("1,399.65"), money("0"), money("12,500")], money("13,899.65"), money("13,815.15")]);
    assert.deepEqual([await see.quantity(0).inputValue(), await see.price(0).inputValue(), await see.price(1).inputValue()], ["7", "199.95", "0"]);
    await see.next();
    assert.deepEqual(await see.terms(), terms, "the terms are there after loading again");
    // As a person comes back another day: from the list.
    await at.go(list + "&quote=" + id); await drawer.waitFor(); await rest(page);
    await drawer.getByRole("link", { name: t("متابعة العرض", "Continue the quote") }).click(); await page.waitForURL(/quotes\/new/); await at.ready(); await see.next();
    assert.deepEqual([await see.terms(), await see.total()], [terms, money("13,815.15")], "and from the list");
    await shot(page, `S005-reopened-${lang}-${width}`, true);

    assert.deepEqual([stored.status, stored.offers.length, sent.map(({ action }) => action)], ["requested", 0, ["draft", "draft"]], "nothing was sent to the trader");
    const seen = await readQuote(world.member("trader", "trader-3"), "vendor", id);
    assert.deepEqual([seen.ok, seen.value.quote.draft, seen.value.quote.offers], [true, null, []], "the trader sees no draft");
    return at;
  };

  cases["terms-day-over"] = async () => {
    const id = await world.quote("requested", 2, asked), over = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);
    await world.change(id, { action: "draft", revision: (await world.readQuote(id)).revision, offer: { ...offer(700), validUntil: over } });
    for (const [lang, width] of [["ar", 390], ["en", 1366]]) {
      const at = await open("supplier", lang, width), { page } = at, see = words(page, lang);
      await at.go(form(id)); await see.next();
      assert.equal(await page.inputValue("#until"), over, "the day of the draft stays");
      await page.getByText(see.t("هذا اليوم مضى", "This day is over")).waitFor();
      await shot(page, `S005-over-${lang}-${width}`, true); await sound(page, width, "main");
      // It is no reason to refuse a draft.
      await page.fill("#notes", lang); await see.save();
      const { draft } = await world.readQuote(id);
      assert.deepEqual([draft.validUntil, draft.notes], [over, lang]);
      await page.fill("#until", later);
      assert.equal(await page.getByText(see.t("هذا اليوم مضى", "This day is over")).count(), 0);
      assert.deepEqual(at.errors, []); await at.context.close();
    }
  };
  cases["terms-half-a-day"] = async () => {
    const id = await world.quote("requested", 2, asked), at = await open("supplier", "en"), { page } = at, see = words(page, "en"), sent = writes(page);
    await at.go(form(id)); await see.next();
    const half = () => page.locator("#until").evaluate(e => e.validity.badInput);
    await page.focus("#until"); await page.keyboard.type("01");
    assert.ok(await half(), "only the month is there");
    await see.back(); await see.next();
    assert.ok(await half(), "back and forward keeps it");
    for (const from of ["terms", "products"]) {
      if (from === "products") await see.back();
      await button(page, "Save as a draft").click(); await page.getByRole("alert").getByText("Nothing was saved").waitFor(); await rest(page);
      assert.deepEqual([sent.length, await page.evaluate(() => document.activeElement.id), await page.getAttribute("#until", "aria-invalid")], [0, "until", "true"], from);
    }
    await page.fill("#until", later); await see.save();
    assert.equal((await world.readQuote(id)).draft.validUntil, later);
    return at;
  };
  cases["only-a-request"] = async () => {
    const at = await open("supplier"), { page } = at, id = await world.quote("requested", 2, asked);
    await at.go(form(id));
    assert.equal(await page.locator("main").getByRole("button", { name: /إرسال|إضافة|تغيير التاجر/ }).count(), 0, "no sending, no choosing of products or trader");
    await world.quote("requested", 0, asked); // a supplier may only start a draft for a trader who has asked before
    for (const path of ["/supplier/quotes/new?store=sup-one", form(await world.quote("draft"))]) {
      await page.goto(origin + path); await page.waitForURL(url => url.pathname === "/supplier/quotes"); await at.ready();
    }
    return at;
  };
  cases["keyboard"] = async () => {
    const id = await world.quote("requested", 2, asked), at = await open("supplier", "en"), { page } = at, see = words(page, "en");
    await at.go(form(id));
    await see.price(0).focus(); await page.keyboard.press("Control+a"); await page.keyboard.type("10"); await page.keyboard.press("Tab"); await page.keyboard.press("Tab"); await page.keyboard.press("Tab"); await page.keyboard.press("Enter");
    assert.equal((await see.lines())[0], "130 SAR", "13 x 10 after the plus");
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), "none", "the focus is visible");
    await button(page, "Next").focus(); await page.keyboard.press("Enter"); await rest(page);
    assert.equal(await page.evaluate(() => document.activeElement.id), "step-title");
    return at;
  };
  cases["trouble-lost-answer"] = async () => {
    const id = await world.quote("requested", 2, asked), at = await open("supplier"), { page } = at, sent = writes(page), see = words(page, "ar");
    await at.go(form(id)); await see.price(0).fill("10");
    let lost = false;
    await page.route("**/api/supplier/quotes/sup-one/" + id, async route => { if (lost) return route.continue(); lost = true; await route.fetch(); await route.abort(); });
    await button(page, "حفظ كمسودة").click(); await page.getByText("لم يصلنا رد").waitFor(); await rest(page);
    await button(page, "أعد المحاولة").click(); await page.getByText("حُفظت المسودة").waitFor();
    assert.deepEqual([sent.length, sent[0]], [2, sent[1]], "the very same request");
    return quiet(at);
  };
  cases["trouble-stale"] = async () => {
    const id = await world.quote("requested", 2, asked), at = await open("supplier"), { page } = at, see = words(page, "ar");
    await at.go(form(id)); await see.price(0).fill("10");
    await world.change(id, { action: "draft", revision: (await world.readQuote(id)).revision, offer: offer(700) });
    await button(page, "حفظ كمسودة").click(); await page.getByRole("alert").getByText("تغيّر العرض قبل أن تحفظ").waitFor(); await rest(page);
    assert.equal(await see.price(0).inputValue(), "10", "what was typed stays");
    page.on("dialog", dialog => dialog.accept());
    await page.getByRole("link", { name: "افتح العرض كما هو الآن" }).click(); await page.waitForEvent("load"); await at.ready();
    assert.equal(await see.price(0).inputValue(), "7");
    return quiet(at);
  };

  const denied = { ar: "ليست لديك صلاحية لفتح هذه الصفحة", en: "You do not have the right to open this page" };
  /** The page says no, and nothing of the quote is anywhere in what came from the server. */
  async function refused(at, path, lang) {
    const answer = await at.page.goto(origin + path, { waitUntil: "load" }), html = await answer.text(); await at.ready();
    await at.page.locator("main").getByText(denied[lang]).waitFor();
    for (const word of [...names.ar, ...names.en, "بيت الضيافة", "unitPriceMinor"]) assert.ok(!html.includes(word), `the page holds "${word}"`);
  }
  cases["rights-read-only"] = async () => {
    const id = await world.quote("requested", 2, asked), { revision } = await world.readQuote(id);
    for (const [lang, width] of [["ar", 1366], ["en", 390]]) {
      const at = await open("supplierWithout", lang, width);
      await refused(at, form(id), lang); await shot(at.page, `S004-denied-${lang}-${width}`); await sound(at.page, width, "main");
      const answer = await post(at.page, world.people.supplierWithout.accountId, "sup-one", id, { action: "draft", key: randomUUID(), revision, offer: offer(100) });
      assert.deepEqual(answer, { status: 403, body: { error: "denied" } });
      await at.context.close();
    }
    assert.deepEqual([(await world.readQuote(id)).revision, (await world.readQuote(id)).draft], [revision, null]);
  };
  cases["rights-second-supplier"] = async () => {
    const id = await world.quote("requested", 2, asked), { revision } = await world.readQuote(id), at = await open("supplierEmpty"), { page } = at;
    await refused(at, form(id), "ar");
    const body = { action: "draft", key: randomUUID(), revision, offer: offer(100) }, me = world.people.supplierEmpty.accountId;
    assert.deepEqual(await post(page, me, "sup-one", id, body), { status: 403, body: { error: "denied" } });
    assert.deepEqual(await post(page, me, "sup-empty", id, body), { status: 404, body: { error: "missing" } });
    // Under their own store the quote is not there either.
    await page.goto(`${origin}/supplier/quotes/new?store=sup-empty&quote=${id}`); await page.waitForURL(url => url.pathname === "/supplier/quotes"); await at.ready();
    assert.ok(!(await page.content()).includes(names.ar[0]));
    assert.deepEqual([(await world.readQuote(id)).revision, (await world.readQuote(id)).draft], [revision, null]);
    return quiet(at);
  };
  // Alone at the end, because it takes a right away from one of the people.
  last["rights-write-only"] = async () => {
    const id = await world.quote("requested", 2, asked), { revision } = await world.readQuote(id), me = world.people.supplierWriter.accountId;
    await as(null, "UPDATE souqak.memberships SET permissions = ARRAY['supplier.quote.write'] WHERE user_id = $1 AND merchant_id = 'sup-one'", [me]);
    const at = await open("supplierWriter"), { page } = at;
    await refused(at, form(id), "ar");
    const body = { action: "draft", key: randomUUID(), revision, offer: offer(100) };
    const nothing = { status: 200, body: { result: { quote: null } } };
    assert.deepEqual(await post(page, me, "sup-one", id, body), nothing);
    assert.deepEqual(await post(page, me, "sup-one", id, body), nothing, "the same click again");
    const saved = await world.readQuote(id);
    assert.deepEqual([saved.draft.subtotalMinor, saved.draft.lines[0].unitPriceMinor], [4700, 100], "47 pieces for 1 riyal: it is saved");
    assert.deepEqual(await post(page, me, "sup-one", id, { ...body, key: randomUUID() }), { status: 409, body: { error: "stale" } });
    return quiet(at);
  };
  await run(cases, last);
}
