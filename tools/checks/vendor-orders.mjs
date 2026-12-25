// The orders of a vendor's store in a real browser, signed in, on real test orders: V011 the list, V012 one order beside it.
// After `next build`:
//   SOUQAK_PICTURES=ready node tools/app-local.mjs 3151 tools/checks/vendor-orders.mjs
// The settings stand in supplier-browser.mjs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { money } from "../../lib/vendor-orders.ts";
import { addVendorOrders } from "../../tests/fixtures/vendor-orders-people.mjs";
import { openBrowser, out, widths } from "./supplier-browser.mjs";

const list = "/vendor/orders?store=ven-one", address = id => `${list}&order=${id}`;

export default async function check({ origin, as, addPerson, database }) {
  // The file with the customers' names is closed on every server until its owner opens it.
  process.env.SOUQAK_CUSTOMER_LISTS = "1";
  const world = await addVendorOrders({ as, addPerson, database });
  const { open, rest, sound, shot, firstBytes, run, sessions } = await openBrowser({ origin, world });
  const cases = {};
  const newest = stage => world.orders.findLast(one => one.stage === stage).id;
  /** The list with this order beside it, as a link opens it. */
  const openAt = async (at, id) => { await at.go(address(id)); await at.drawer.waitFor(); await rest(at.page); };
  /** The button of one step in the open order. */
  const step = (at, name) => at.drawer.locator(`footer [data-step="${name}"]`);
  /** Waits for this stage beside the title of the open order. */
  const shows = async (at, word) => { await at.drawer.locator("header").getByText(word, { exact: true }).waitFor(); await rest(at.page); };
  /** What the browser sends to change this order. */
  const sent = (page, id) => {
    const posts = [];
    page.on("request", request => request.method() === "POST" && request.url().endsWith("/api/vendor/orders/ven-one/" + id) && posts.push(request.postDataJSON()));
    return posts;
  };
  /** The answer to a choice has arrived. */
  const still = async page => { await page.locator('main [aria-busy="true"]').waitFor({ state: "detached" }); await rest(page); };
  const inside = page => page.locator("dialog dialog[open]");

  for (const lang of ["ar", "en"]) for (const width of widths) cases[`look-${lang}-${width}`] = async () => {
    const at = await open("seller", lang, width), { page } = at;
    await at.go(list);
    assert.equal(await page.locator("html").getAttribute("dir"), lang === "ar" ? "rtl" : "ltr");
    assert.equal(await page.locator("tbody tr").count(), 10);
    await shot(page, `V011-${lang}-${width}`, true);
    await sound(page, width, "main");
    // One with every button, and one with a parcel.
    for (const stage of ["new", "shipped"]) {
      await openAt(at, newest(stage));
      await shot(page, `V012-${stage}-${lang}-${width}`);
      if (out) {
        await page.setViewportSize({ width, height: 1500 });
        await shot(page, `V012-${stage}-${lang}-${width}-long`);
        await page.setViewportSize({ width, height: width > 500 ? 1024 : 844 });
      }
      await sound(page, width, "dialog[open]");
    }
    return at;
  };

  // Every action with a double click. Each case has an order of its own.
  cases["act-steps"] = async () => {
    const id = await world.order(), at = await open("seller"), { page, drawer } = at, posts = sent(page, id);
    await at.go(list);
    await at.row(id).dblclick();
    await drawer.waitFor(); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 1, "a double click opens it and does not close it");
    assert.ok(page.url().endsWith(address(id)));
    for (const [name, word] of [["accept", "قيد التجهيز"], ["pack", "جاهز للشحن"], ["ship", "تم الشحن"]]) { await step(at, name).dblclick(); await shows(at, word); }
    assert.deepEqual(posts.map(({ action }) => action), ["accept", "pack", "ship"], "one request for each step");
    assert.equal((await world.read(id)).parcels.length, 1);
    assert.equal(await drawer.locator("footer button").count(), 0, "nothing more to do");
    await drawer.getByRole("button", { name: "إغلاق" }).dblclick();
    await page.waitForURL(url => !url.search.includes("order=")); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 0, "the second press opens nothing");
    assert.ok((await page.locator("tbody tr", { has: at.row(id) }).innerText()).includes("تم الشحن"), "the list shows the new state");
    return at;
  };
  cases["act-part"] = async () => {
    const id = await world.order({ lines: { "ven-cup": 2 } }), at = await open("seller", "ar", 390), { page, drawer } = at, posts = sent(page, id);
    const menu = drawer.getByRole("button", { name: "تغيير الحالة" }), form = inside(page), save = form.getByRole("button", { name: "تجهيز الطرد" });
    await world.move(id, "accept");
    await openAt(at, id);
    await menu.dblclick(); await rest(page);
    assert.equal(await menu.getAttribute("aria-expanded"), "true", "a double click opens the choice once");
    await step(at, "part").dblclick(); await rest(page);
    await shot(page, "V012-part-ar-390");
    await sound(page, 390, "dialog dialog[open]");
    for (const [typed, said] of [["", "اكتب قطعة واحدة على الأقل"], ["3", "اكتب رقمًا لا يزيد على ما بقي من المنتج"]]) {
      await form.locator("input").fill(typed);
      await save.click(); await form.getByRole("alert").getByText(said).waitFor(); await rest(page);
    }
    assert.deepEqual(posts, [], "what is wrong is not sent");
    await form.locator("input").fill("١");
    await save.dblclick();
    await drawer.getByText("جُهّز الطرد، وبقي جزء من الطلب").waitFor(); await shows(at, "قيد التجهيز");
    // The packed piece leaves first, and the order stays open for the other one.
    await menu.click(); await rest(page);
    await step(at, "ship").dblclick();
    await drawer.getByText("سُجّلت الطرود الجاهزة مشحونة، وبقي جزء من الطلب").waitFor(); await shows(at, "قيد التجهيز");
    assert.equal(await step(at, "decline").count(), 0, "a part is on its way, so the order cannot be rejected");
    assert.equal(await step(at, "pack").innerText(), "تجهيز الباقي للشحن");
    await step(at, "pack").dblclick(); await shows(at, "جاهز للشحن");
    assert.deepEqual(posts.map(({ action, lines }) => [action, lines?.map(({ quantity }) => quantity)]), [["pack", [1]], ["ship", undefined], ["pack", undefined]]);
    assert.deepEqual((await world.read(id)).parcels.map(({ lines, shippedAt }) => [lines[0].quantity, !!shippedAt]), [[1, true], [1, false]]);
    return at;
  };
  cases["act-reject"] = async () => {
    const id = await world.order(), at = await open("seller", "ar", 390), { page, drawer } = at, posts = sent(page, id), why = "المنتج غير متوفر الآن";
    const ask = inside(page), yes = ask.getByRole("button", { name: "رفض الطلب" });
    await openAt(at, id);
    await step(at, "decline").dblclick(); await rest(page);
    await yes.click();
    await ask.getByRole("alert").getByText("اكتب سبب الرفض").waitFor();
    assert.deepEqual(posts, [], "no reason, no request"); await rest(page);
    await shot(page, "V012-reject-ar-390");
    await sound(page, 390, "dialog dialog[open]");
    await ask.locator("textarea").fill(why);
    await page.keyboard.press("Escape"); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 1, "Escape closes the question only");
    await step(at, "decline").click(); await rest(page);
    assert.equal(await ask.locator("textarea").inputValue(), why, "the words are still there");
    await yes.dblclick(); await shows(at, "ملغى");
    assert.deepEqual(posts.map(({ action, reason }) => [action, reason]), [["decline", why]]);
    assert.equal((await world.read(id)).declineReason, why);
    assert.equal(await drawer.locator("footer button").count(), 0, "nothing more to do");
    return at;
  };

  /** The pressed tabs with their numbers, the choice above them, the length of the list and the stages in it, all of one moment. */
  const seen = page => page.evaluate(() => ({
    tabs: [...document.querySelectorAll('[data-tab][aria-pressed="true"]')].map(one => [one.dataset.tab, one.querySelector("bdi").textContent]),
    choice: document.querySelector('main select[aria-label="حالة الطلب"]').value,
    total: document.querySelector('main p[role="status"]').textContent.match(/(\d+) نتيجة/)[1],
    stages: [...new Set([...document.querySelectorAll("tbody tr")].map(row => row.cells[5].textContent))],
  }));
  cases["act-tabs"] = async () => {
    const at = await open("seller"), { page } = at, tab = name => page.locator(`[data-tab="${name}"]`);
    const words = { new: ["جديد"], in_progress: ["قيد التجهيز", "جاهز للشحن", "تم الشحن"], completed: ["مكتمل"], cancelled: ["ملغى"] };
    await at.go(list);
    for (const [name, allowed] of Object.entries(words)) {
      await tab(name).dblclick();
      await page.waitForURL(url => url.searchParams.get("stage") === name); await still(page);
      const { tabs, choice, total, stages } = await seen(page);
      assert.deepEqual([tabs, choice], [[[name, total]], name], "a double click chooses once, and the tab has the number of the list");
      assert.ok(stages.length && stages.every(one => allowed.includes(one)), `${name}: ${stages}`);
    }
    await tab("cancelled").dblclick();
    await page.waitForURL(url => !url.searchParams.has("stage")); await still(page);
    let now = await seen(page);
    assert.deepEqual([now.tabs, now.choice], [[], ""], "pressed again it shows all");
    await page.locator('main select[aria-label="حالة الطلب"]').selectOption("being_prepared");
    await page.waitForURL(/stage=being_prepared/); await still(page);
    now = await seen(page);
    assert.deepEqual([now.tabs.map(([name]) => name), now.choice, now.stages], [["in_progress"], "being_prepared", ["قيد التجهيز"]], "the choice above moves the tab with it");
    return at;
  };
  cases["act-search"] = async () => {
    const at = await open("seller"), { page } = at, find = page.locator('main input[type="search"]'), id = newest("completed");
    await at.go(list);
    // The buyer wrote the name with its marks and its hamza.
    await find.fill("احمد");
    await page.waitForURL(url => url.searchParams.get("search") === "احمد"); await still(page);
    const names = await page.locator("tbody td:nth-child(2)").allInnerTexts();
    assert.ok(names.length && names.every(name => name.includes("المنصور")), String(names));
    await find.fill("#" + id.toUpperCase());
    await page.waitForURL(url => !!url.searchParams.get("search")?.startsWith("#")); await still(page);
    assert.deepEqual([await page.locator("tbody tr").count(), await at.row(id).count()], [1, 1], "the number as it is shown");
    await find.fill("لا أحد");
    await page.getByText("لا توجد طلبات مطابقة").waitFor(); await rest(page);
    await page.getByRole("button", { name: "عرض كل الطلبات" }).dblclick();
    await page.waitForURL(url => !url.searchParams.has("search")); await still(page);
    assert.equal(await page.locator("dialog[open]").count(), 0, "the second press opens nothing");
    assert.equal(await find.inputValue(), "");
    return at;
  };
  cases["act-export"] = async () => {
    const at = await open("seller"), { page } = at, asked = [];
    await at.go(list + "&stage=completed");
    await page.locator('main select[aria-label="الفترة"]').selectOption("1");
    await page.waitForURL(/days=1/); await still(page);
    assert.equal(await page.locator("tbody tr").count(), 2, "both were bought today");
    page.on("request", request => request.url().endsWith("/orders-export") && asked.push(request.postDataJSON()));
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "تصدير" }).dblclick()]);
    await page.getByText("عدد الطلبات في الملف: 2").waitFor(); await rest(page);
    const today = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
    assert.deepEqual(asked, [{ language: "ar", status: "completed", from: today, to: today }], "a double click takes one file, of what the list shows");
    assert.equal(file.suggestedFilename(), `orders-${today}.csv`);
    const rows = await readFile(await file.path(), "utf8");
    assert.ok(world.orders.every(({ stage, id }) => rows.includes(id.toUpperCase()) === (stage === "completed")), rows);
    return at;
  };
  cases["act-pages"] = async () => {
    const at = await open("seller"), { page } = at;
    await at.go(list);
    await page.getByRole("link", { name: "التالي" }).dblclick();
    await page.waitForURL(/page=2/); await still(page);
    assert.match(page.url(), /page=2$/, "a double click goes one page on");
    assert.ok(await page.locator("tbody tr").count() >= 2, "there are twelve orders at least");
    await page.goBack();
    await page.waitForURL(url => !url.searchParams.has("page"));
    await page.locator('select[aria-labelledby="size-label"]').selectOption("20");
    await page.waitForURL(/size=20/); await page.locator("tbody tr").nth(10).waitFor();
    await at.go(list + "&page=99");
    await page.waitForURL(url => url.searchParams.get("page") !== "99");
    assert.ok(await page.locator("tbody tr").count(), "a page that is gone shows the last one there is");
    return at;
  };

  cases["act-keyboard"] = async () => {
    const id = await world.at("being_prepared", { lines: { "ven-cup": 2 } }), at = await open("seller", "en"), { page, drawer } = at;
    const press = async key => { await page.keyboard.press(key); await rest(page); };
    const here = () => page.evaluate(() => document.activeElement.id || document.activeElement.dataset.step);
    await at.go(list);
    await at.row(id).focus();
    await press("Enter"); await step(at, "pack").waitFor(); await rest(page);
    assert.equal(await here(), "order-title");
    const passed = [];
    for (let n = 0; n < 5; n++) {
      await page.keyboard.press("Tab");
      passed.push(await page.evaluate(() => { const e = document.activeElement; return [e.textContent.trim() || e.getAttribute("aria-label"), getComputedStyle(e).outlineStyle !== "none"]; }));
    }
    assert.ok(["Close", "Ready to ship", "Reject the order", "Change status"].every(name => passed.some(([text, ring]) => text === name && ring)), JSON.stringify(passed));
    await drawer.getByRole("button", { name: "Change status" }).focus();
    await press("Enter"); await press("Escape");
    assert.equal(await drawer.locator("#order-steps").isVisible(), false);
    assert.ok(await drawer.isVisible(), "Escape closes the choice first");
    await press("Enter");
    await page.keyboard.press("Tab"); await page.keyboard.press("Tab");
    assert.equal(await here(), "part");
    await press("Enter"); await inside(page).waitFor(); await press("Escape");
    assert.equal(await page.locator("dialog[open]").count(), 1, "Escape closes the form only");
    await step(at, "pack").focus();
    await press("Enter"); await shows(at, "Ready to ship");
    assert.equal(await here(), "ship", "the next step has the keyboard's place");
    await page.keyboard.press("Escape");
    await page.waitForURL(url => !url.search.includes("order="));
    assert.equal(await here(), "open-" + id, "back where it was");
    await page.goForward(); await drawer.waitFor(); await rest(page);
    await page.goBack(); await drawer.waitFor({ state: "detached" }).catch(() => {});
    assert.equal(await page.locator("dialog[open]").count(), 0, "Back closes it");
    return at;
  };
  // Forward comes before the page has drawn what Back asked for. Without the repair in vendor-orders.tsx the order stays hidden.
  cases["act-forward-at-once"] = async () => {
    const id = await world.order(), at = await open("seller"), { page, drawer } = at;
    await at.go(list);
    await page.evaluate(() => { window.steps = []; addEventListener("popstate", () => steps.push(location.search), { capture: true }); });
    for (let n = 0; n < 3; n++) {
      await at.row(id).click(); await drawer.waitFor(); await rest(page);
      await page.evaluate(() => { steps.length = 0;
        addEventListener("popstate", () => { history.forward(); const end = performance.now() + 150; while (performance.now() < end); }, { capture: true, once: true }); });
      await page.keyboard.press("Escape"); await page.waitForFunction(() => steps.length === 2);
      assert.deepEqual(await page.evaluate(() => steps.map(one => one.includes("order="))), [false, true], "Back, then Forward");
      await drawer.waitFor({ timeout: 4000 }); await rest(page);
      await page.keyboard.press("Escape"); await page.waitForURL(url => !url.search.includes("order=")); await rest(page);
    }
    return at;
  };
  cases["act-forward"] = async () => {
    const id = await world.order(), at = await open("seller"), { page, drawer } = at;
    await at.go(list);
    for (let n = 0; n < 8; n++) {
      await at.row(id).click(); await drawer.waitFor(); await rest(page);
      await page.keyboard.press("Escape");
      await page.waitForURL(url => !url.search.includes("order="));
      await page.goForward(); await drawer.waitFor({ timeout: 4000 }); await rest(page);
      // This time the address is replaced, so the next round opens the order anew.
      await page.keyboard.press("Escape"); await page.waitForURL(url => !url.search.includes("order=")); await rest(page);
    }
    return at;
  };

  cases["trouble-stale"] = async () => {
    const id = await world.order(), at = await open("seller"), other = await open("sellerToo");
    await openAt(at, id); await openAt(other, id);
    await step(other, "accept").click(); await shows(other, "قيد التجهيز");
    await step(at, "accept").click();
    await at.drawer.getByRole("alert").getByText("تغيّر الطلب قبل أن تحفظ").waitFor(); await shows(at, "قيد التجهيز");
    assert.equal(await step(at, "pack").count(), 1, "it goes on from how the order stands now");
    assert.deepEqual(other.errors, []); await other.context.close();
    at.errors.length = 0; // the browser writes every 409 into its console
    return at;
  };
  cases["trouble-lost-answer"] = async () => {
    const id = await world.order(), at = await open("seller"), { page, drawer } = at, keys = [];
    await openAt(at, id);
    await page.route("**/api/vendor/orders/ven-one/" + id, async route => {
      if (route.request().method() !== "POST") return route.continue();
      keys.push(route.request().postDataJSON().key);
      if (keys.length > 1) return route.continue();
      await route.fetch(); // saved, but the answer never arrives
      await route.abort();
    });
    await step(at, "accept").click();
    await drawer.getByRole("alert").getByText("انقطع الاتصال").waitFor(); await rest(page);
    assert.equal((await world.read(id)).stage, "being_prepared");
    await step(at, "accept").click(); await shows(at, "قيد التجهيز");
    assert.deepEqual(keys, [keys[0], keys[0]], "the same request again");
    at.errors.length = 0;
    return at;
  };
  // The answer comes after the order was closed, by every way there is. Nobody may believe then that the step was done.
  // Refused, because somebody else was faster. Or saved, and the answer never arrives.
  for (const kind of ["refused", "lost"]) cases["trouble-closed-" + kind] = async () => {
    const at = await open("seller"), { page, drawer } = at, gone = url => !url.search.includes("order=");
    const ways = {
      cross: () => drawer.getByRole("button", { name: "إغلاق" }).click(),
      escape: () => page.keyboard.press("Escape"),
      beside: async () => { const { x, width } = await drawer.locator("> div").first().boundingBox(); await page.mouse.click(x > 40 ? 20 : x + width + 20, 500); },
      back: () => page.goBack(),
    };
    for (const [way, leave] of Object.entries(ways)) {
      const id = await world.order(), line = page.locator("main li", { hasText: id.toUpperCase() });
      let answer;
      const held = new Promise(resolve => { answer = resolve; });
      await at.go(list);
      await at.row(id).click(); await drawer.waitFor(); await step(at, "accept").waitFor(); await rest(page);
      if (kind === "refused") await world.move(id, "accept");
      await page.route("**/api/vendor/orders/ven-one/" + id, async route => {
        if (route.request().method() !== "POST") return route.continue();
        await held;
        if (kind === "refused") return route.continue();
        await route.fetch();
        await route.abort();
      });
      await step(at, "accept").click();
      await drawer.getByText("جارٍ الحفظ").waitFor();
      await leave();
      await page.waitForURL(gone); await rest(page);
      assert.equal(await page.locator("dialog[open]").count(), 0, way);
      answer();
      await line.getByText(kind === "refused" ? "تغيّر الطلب قبل أن تحفظ" : "قد يكون التغيير حُفظ").waitFor(); await rest(page);
      if (way === "cross") await shot(page, `V011-closed-${kind}-ar-1440`);
      await at.row(id).click(); await shows(at, "قيد التجهيز");
      await page.keyboard.press("Escape"); await page.waitForURL(gone); await rest(page);
      assert.equal(await line.count(), 0, "opened again, so the words have done their work");
    }
    at.errors.length = 0;
    return at;
  };
  // The order changed, and nobody could read how. The old state on the screen must not be called the present one.
  cases["trouble-unread"] = async () => {
    const id = await world.order(), at = await open("seller"), { page, drawer } = at, alert = drawer.getByRole("alert"), address = "**/api/vendor/orders/ven-one/" + id;
    await at.go(list);
    await at.row(id).click(); await drawer.waitFor(); await step(at, "accept").waitFor(); await rest(page);
    await world.move(id, "accept");
    await page.route(address, route => route.request().method() === "GET" ? route.abort() : route.continue());
    await step(at, "accept").click();
    await alert.getByText("أغلقه ثم افتحه مرة أخرى").waitFor(); await rest(page);
    assert.ok(!(await alert.innerText()).includes("هذه حالته الآن"));
    await page.unroute(address);
    await page.keyboard.press("Escape"); await page.waitForURL(url => !url.search.includes("order=")); await rest(page);
    await at.row(id).click(); await shows(at, "قيد التجهيز");
    at.errors.length = 0;
    return at;
  };
  cases["trouble-session"] = async () => {
    const id = await world.order(), at = await open("seller"), { page, drawer, context } = at, alert = drawer.getByRole("alert");
    await openAt(at, id);
    await context.clearCookies({ name: /session/ });
    await step(at, "accept").click();
    await alert.getByText("انتهت جلستك").waitFor();
    assert.equal(await alert.getByRole("link").getAttribute("href"), `/sign-in?next=${encodeURIComponent(address(id))}&ended=1`, "and back to this order");
    assert.equal((await world.read(id)).stage, "new");
    await page.waitForTimeout(300); at.errors.length = 0;
    return at;
  };
  // The second person has the same rights in the same store. The page is still the first one's.
  cases["trouble-other-account"] = async () => {
    const id = await world.order(), second = await open("sellerToo"); await second.context.close();
    const at = await open("seller"), { page, context } = at;
    await openAt(at, id);
    await context.clearCookies({ name: /session/ }); await context.addCookies(sessions.get("sellerToo"));
    await step(at, "accept").click();
    await page.locator("main").getByText("سُجّل الدخول الآن بحساب آخر").first().waitFor();
    assert.equal(await page.locator("tbody tr").count(), 0, "nothing of the first person stays");
    assert.equal((await world.read(id)).stage, "new");
    at.errors.length = 0;
    return at;
  };
  cases["trouble-offline"] = async () => {
    const at = await open("seller"), { page, context } = at, next = page.getByRole("link", { name: "التالي" });
    await at.go(list);
    await context.setOffline(true);
    await next.click();
    await page.getByText("تعذّر الوصول إلى سوقك").waitFor();
    assert.equal(await page.locator("tbody tr").count(), 10);
    await context.setOffline(false); await rest(page);
    await next.click(); await page.waitForURL(/page=2/);
    at.errors.length = 0;
    return at;
  };

  cases["state-details"] = async () => {
    const id = newest("shipped"), order = await world.read(id), at = await open("seller"), { page, drawer } = at;
    await openAt(at, id);
    const text = await drawer.innerText(), whole = await page.content();
    for (const one of [id.toUpperCase(), "المنصور", "شارع البحر 4", "جدة", "كوب سيراميك", money(order.totalMinor, "ar"), order.parcels[0].number, "سُلّم للشحن"]) assert.ok(text.includes(one), `${one} is not in:\n${text}`);
    // Not only out of sight: the browser was never sent them.
    for (const one of ["966500000000", world.people.buyer.email]) assert.ok(!whole.includes(one), "the customer's phone and e-mail stay on the server");
    return at;
  };
  /** Both languages, wide and on a phone. `more` goes on in Arabic. */
  const state = (person, path, name, words, more) => async () => {
    for (const [n, lang] of ["ar", "en"].entries()) for (const width of [1440, 390]) {
      const at = await open(person, lang, width), { page } = at;
      await at.go(path);
      await page.locator("main").getByText(words[n]).first().waitFor();
      await shot(page, `orders-${name}-${lang}-${width}`);
      await sound(page, width, "main");
      if (!n) await more?.(at);
      assert.deepEqual(at.errors, []);
      await at.context.close();
    }
  };
  const refused = ["ليست لديك صلاحية لرؤية هذه الصفحة", "You do not have the right to see this page"];
  cases["state-empty"] = state("sellerEmpty", "/vendor/orders", "empty", ["لا توجد طلبات بعد", "No orders yet"], async ({ page }) => assert.match(page.url(), /\?store=ven-empty$/));
  cases["state-denied"] = state("sellerWithout", list, "denied", refused);
  cases["state-stranger"] = state("sellerEmpty", list, "stranger", refused);
  cases["state-choose"] = state("sellerTwo", "/vendor/orders", "choose", ["اختر المتجر", "Choose the store"]);
  // Bought and never paid: the store is told no more than of an order that does not exist.
  cases["state-missing"] = state("seller", address(world.unpaid), "missing", ["لم نجد هذا الطلب في متجرك", "We could not find this order in your store"], async ({ page }) => {
    await page.getByRole("button", { name: "إغلاق الرسالة" }).click();
    await page.waitForURL(url => !url.search.includes("order="));
  });
  cases["state-reads-only"] = async () => {
    const at = await open("sellerReads"), { page, drawer } = at;
    await at.go(list);
    assert.equal(await page.getByRole("button", { name: "تصدير" }).count(), 0);
    await openAt(at, newest("new"));
    await drawer.getByText("ليست لديك صلاحية لتغيير حالة الطلب").waitFor();
    assert.equal(await drawer.locator("footer button").count(), 0);
    return at;
  };
  // The direct address of an order, as a message has it: with the shown number, and for a person of two stores.
  cases["state-direct"] = async () => {
    const { id } = world.orders[0];
    for (const [person, shown] of [["seller", id], ["sellerTwo", id.toUpperCase()]]) {
      const at = await open(person), { page } = at;
      await page.goto(origin + "/vendor/orders/" + shown);
      await page.waitForURL(url => url.pathname + url.search === address(id)); await at.ready();
      await at.drawer.locator("header").getByText(id.toUpperCase()).waitFor();
      assert.deepEqual(at.errors, []);
      await at.context.close();
    }
    const at = await open("seller");
    assert.equal((await at.page.goto(origin + "/vendor/orders/ord-1")).status(), 404);
    at.errors.length = 0; // the browser writes every 404 into its console
    return at;
  };
  cases["state-guest"] = async () => {
    const at = await open(null), { page } = at;
    await page.goto(origin + list);
    await page.waitForURL(url => url.pathname === "/sign-in" && url.searchParams.get("next") === list);
    return at;
  };
  cases["state-loading"] = async () => {
    const at = await open("seller");
    assert.ok((await firstBytes(at.context, list)).includes("جارٍ التحميل"), "the first bytes already say that it loads");
    return at;
  };

  // Alone: the first three take something away from the whole app.
  await run(cases, {
    "state-export-closed": async () => {
      const at = await open("seller"), { page } = at;
      delete process.env.SOUQAK_CUSTOMER_LISTS;
      try {
        await at.go(list);
        assert.deepEqual([await page.locator("tbody tr").count(), await page.getByRole("button", { name: "تصدير" }).count()], [10, 0], "no button for what is always refused");
      } finally { process.env.SOUQAK_CUSTOMER_LISTS = "1"; }
      return at;
    },
    "state-failed-order": async () => {
      const at = await open("seller"), { page } = at;
      await as(null, "ALTER FUNCTION souqak.read_fulfilment(text,text) RENAME TO read_fulfilment_off");
      try {
        await at.go(address(newest("new")));
        await page.getByText("تعذّر تحميل هذا الطلب الآن").waitFor();
        assert.deepEqual([await page.locator("tbody tr").count(), await page.locator("dialog[open]").count()], [10, 0], "the list stands");
      } finally { await as(null, "ALTER FUNCTION souqak.read_fulfilment_off(text,text) RENAME TO read_fulfilment"); }
      return at;
    },
    "state-failed": async () => {
      const at = await open("seller"), whole = globalThis.souqakDatabase;
      globalThis.souqakDatabase = Promise.reject(Error("Test: no database"));
      globalThis.souqakDatabase.catch(() => {});
      try {
        await at.go(list);
        await at.page.getByText("تعذّر تحميل هذه الصفحة الآن").waitFor();
        await shot(at.page, "orders-failed-ar-1440");
      } finally { globalThis.souqakDatabase = whole; }
      at.errors.length = 0;
      return at;
    },
    // The list cuts such a name on purpose, and `sound` would find that in every other case.
    "state-long": async () => {
      const id = await world.order({ to: "long" }), { shipTo: { name } } = await world.read(id);
      for (const width of [1440, 390]) {
        const at = await open("seller", "ar", width), { page, drawer } = at;
        await at.go(list);
        assert.equal(await page.locator("tbody tr", { has: at.row(id) }).locator("td:nth-child(2) span").getAttribute("title"), name, "the list keeps the whole name");
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scrolling");
        await shot(page, `V011-long-ar-${width}`, true);
        await openAt(at, id);
        await drawer.getByText(name).waitFor();
        await shot(page, `V012-long-ar-${width}`);
        await sound(page, width, "dialog[open]");
        assert.deepEqual(at.errors, []);
        await at.context.close();
      }
    },
  });
}
