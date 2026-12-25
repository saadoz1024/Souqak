// S010 and S011 in a real browser, signed in, on real test orders. After `next build`:
//   SOUQAK_PICTURES=ready node tools/app-local.mjs 3161 tools/checks/supplier-orders.mjs
// The settings stand in supplier-browser.mjs.
import assert from "node:assert/strict";
import { addSuppliers, notes, plan } from "../../tests/fixtures/supplier-people.mjs";
import { openBrowser, out, widths } from "./supplier-browser.mjs";

const list = "/supplier/orders?store=sup-one";

export default async function check({ origin, as }) {
  const database = await globalThis.souqakDatabase;
  const world = await addSuppliers({ as, database });
  const { open, rest, sound, firstBytes, run, sessions } = await openBrowser({ origin, world });
  const cases = {};
  const newest = stage => world.orders.findLast(one => one.stage === stage).id;

  for (const lang of ["ar", "en"]) for (const width of widths) cases[`look-${lang}-${width}`] = async () => {
    const at = await open("supplier", lang, width), { page } = at;
    await at.go(list);
    assert.equal(await page.locator("html").getAttribute("dir"), lang === "ar" ? "rtl" : "ltr");
    assert.equal(await page.locator("tbody tr").count(), 10);
    if (out) await page.screenshot({ path: `${out}/S010-${lang}-${width}.png`, fullPage: true });
    await sound(page, width, "main");
    // The ninth order has notes; the page reads it by its address.
    await at.go(list + "&order=" + world.orders[9].id);
    await at.drawer.waitFor();
    assert.ok((await at.drawer.innerText()).includes(notes.split("\n")[0]), "the trader's notes");
    await rest(page);
    if (out) {
      await page.screenshot({ path: `${out}/S011-${lang}-${width}.png` });
      await page.setViewportSize({ width, height: 1500 });
      await page.screenshot({ path: `${out}/S011-${lang}-${width}-long.png` });
      await page.setViewportSize({ width, height: width > 500 ? 1024 : 844 });
    }
    await sound(page, width, "dialog[open]");
    return at;
  };

  // Every action with a double click. Each case has an order of its own.
  cases["act-steps"] = async () => {
    const id = await world.order(), at = await open("supplier"), { page, drawer } = at, posts = [];
    page.on("request", request => request.method() === "POST" && request.url().includes("/api/supplier/orders/") && posts.push(request.postDataJSON().action));
    await at.go(list);
    await at.row(id).dblclick();
    await drawer.waitFor(); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 1, "a double click opens it and does not close it");
    assert.ok(page.url().includes("order=" + id));
    const status = drawer.getByRole("button", { name: "تغيير الحالة" });
    for (const [step, word] of [["قبول الطلب", "قيد التجهيز"], ["جاهز للشحن", "جاهز للشحن"], ["تم الشحن", "تم الشحن"]]) {
      await status.dblclick(); await rest(page);
      assert.equal(await status.getAttribute("aria-expanded"), "true", "a double click opens the choice once");
      await drawer.locator("#order-steps").getByRole("button", { name: step, exact: true }).dblclick();
      await drawer.locator("header").getByText(word, { exact: true }).waitFor(); await rest(page);
    }
    assert.deepEqual(posts, ["accept", "pack", "ship"], "one request for each step");
    assert.equal((await world.read(id)).parcels.length, 1);
    assert.equal(await drawer.locator("footer button").count(), 0, "nothing more to do");
    await drawer.getByRole("button", { name: "إغلاق" }).dblclick();
    await page.waitForURL(url => !url.search.includes("order=")); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 0, "the second press opens nothing");
    assert.ok((await page.locator("tbody tr", { has: at.row(id) }).innerText()).includes("تم الشحن"), "the list shows the new state");
    return at;
  };
  cases["act-reject"] = async () => {
    const id = await world.order(), at = await open("supplier", "ar", 390), { page, drawer } = at, posts = [];
    page.on("request", request => request.method() === "POST" && request.url().includes(id) && posts.push(request.postDataJSON()));
    await at.go(list + "&order=" + id); await drawer.waitFor(); await rest(page);
    await drawer.getByRole("button", { name: "رفض الطلب" }).dblclick(); await rest(page);
    const ask = page.locator("dialog dialog[open]");
    await ask.waitFor();
    await ask.getByRole("button", { name: "رفض الطلب" }).click();
    await ask.getByRole("alert").waitFor();
    assert.deepEqual(posts, [], "no reason, no request"); await rest(page);
    if (out) await page.screenshot({ path: `${out}/S011-reject-ar-390.png` });
    await sound(page, 390, "dialog dialog[open]");
    await ask.locator("textarea").fill("المنتج غير متوفر الآن");
    await page.keyboard.press("Escape");
    await ask.waitFor({ state: "detached" }).catch(() => {});
    assert.equal(await page.locator("dialog[open]").count(), 1, "Escape closes the question only"); await rest(page);
    await drawer.getByRole("button", { name: "رفض الطلب" }).click(); await rest(page);
    assert.equal(await ask.locator("textarea").inputValue(), "المنتج غير متوفر الآن", "the words are still there");
    await ask.getByRole("button", { name: "رفض الطلب" }).dblclick();
    await drawer.locator("header").getByText("ملغي", { exact: true }).waitFor();
    assert.deepEqual(posts.map(post => [post.action, post.reason]), [["decline", "المنتج غير متوفر الآن"]]);
    assert.equal((await world.read(id)).declineReason, "المنتج غير متوفر الآن");
    return at;
  };
  cases["act-list"] = async () => {
    const at = await open("supplier"), { page } = at;
    await at.go(list);
    const files = [];
    page.on("request", request => request.url().includes("orders-export") && files.push(1));
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "تصدير" }).dblclick()]);
    assert.match(file.suggestedFilename(), /^supplier-orders-.*\.csv$/); await rest(page);
    assert.equal(files.length, 1, "a double click takes one file");
    await page.getByRole("link", { name: "التالي" }).dblclick();
    await page.waitForURL(/page=2/); await rest(page);
    assert.match(page.url(), /page=2$/);
    await page.goBack(); await page.waitForURL(url => !url.search.includes("page"));
    await page.locator("main select").first().selectOption("completed");
    await page.waitForURL(/stage=completed/); await page.locator('main [aria-busy="true"]').waitFor({ state: "detached" });
    assert.equal(await page.locator("tbody tr").count(), 2);
    assert.equal(await page.locator('[data-stage="being_prepared"] b').innerText(), String((await database.query(null, "SELECT 1")).rows.length && plan.filter(one => one === "being_prepared").length), "the figures stay those of the store");
    await page.locator("main select").first().selectOption("");
    await page.waitForURL(url => !url.search.includes("stage"));
    await page.locator('main input[type="search"]').fill("najd");
    await page.waitForURL(/search=najd/); await page.locator('main [aria-busy="true"]').waitFor({ state: "detached" });
    assert.ok((await page.locator("tbody tr td:nth-child(2)").allInnerTexts()).every(name => name.includes("Najd Home")));
    await page.locator('main input[type="search"]').fill("لا أحد");
    await page.getByText("لا توجد طلبات مطابقة").waitFor(); await rest(page);
    await page.getByRole("button", { name: "عرض كل الطلبات" }).dblclick();
    await page.locator("tbody tr").first().waitFor(); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 0);
    await page.locator('select[aria-labelledby="size-label"]').selectOption("20");
    await page.waitForURL(/size=20/); await page.locator("tbody tr").nth(10).waitFor();
    return at;
  };
  cases["act-keyboard"] = async () => {
    const id = await world.order(), at = await open("supplier", "en"), { page, drawer } = at;
    await at.go(list);
    await at.row(id).focus();
    await page.keyboard.press("Enter"); await drawer.waitFor(); await rest(page);
    assert.equal(await page.evaluate(() => document.activeElement.id), "order-title");
    const seen = [];
    for (let n = 0; n < 4; n++) { await page.keyboard.press("Tab"); seen.push(await page.evaluate(() => { const e = document.activeElement; return [e.textContent.trim() || e.getAttribute("aria-label"), getComputedStyle(e).outlineStyle !== "none"]; })); }
    assert.ok(["Close", "Change status", "Reject the order"].every(name => seen.some(([text, ring]) => text === name && ring)), JSON.stringify(seen));
    await drawer.getByRole("button", { name: "Change status" }).focus();
    await page.keyboard.press("Enter"); await rest(page);
    await page.keyboard.press("Escape"); await rest(page);
    assert.equal(await drawer.locator("#order-steps").isVisible(), false);
    assert.ok(await drawer.isVisible(), "Escape closes the choice first");
    await page.keyboard.press("Enter"); await rest(page);
    await page.keyboard.press("Tab"); await page.keyboard.press("Enter");
    await drawer.locator("header").getByText("Being prepared", { exact: true }).waitFor(); await rest(page);
    await page.keyboard.press("Escape");
    await page.waitForURL(url => !url.search.includes("order="));
    assert.equal(await page.evaluate(() => document.activeElement.id), "open-" + id, "back where it was");
    await page.goForward(); await drawer.waitFor(); await rest(page);
    await page.goBack(); await drawer.waitFor({ state: "detached" }).catch(() => {});
    assert.equal(await page.locator("dialog[open]").count(), 0, "Back closes it");
    return at;
  };

  // The same, but Forward always comes before the page has drawn what Back asked for. Without the repair it fails each time.
  cases["act-forward-at-once"] = async () => {
    const at = await open("supplier"), { page, drawer } = at;
    await at.go(list);
    await page.evaluate(() => { window.steps = []; addEventListener("popstate", () => steps.push(location.search), { capture: true }); });
    for (let n = 0; n < 3; n++) {
      await at.row(newest("new")).click(); await drawer.waitFor(); await rest(page);
      await page.evaluate(() => { steps.length = 0;
        addEventListener("popstate", () => { history.forward(); const end = performance.now() + 150; while (performance.now() < end); }, { capture: true, once: true }); });
      await page.keyboard.press("Escape"); await page.waitForFunction(() => steps.length === 2);
      assert.deepEqual(await page.evaluate(() => steps.map(one => one.includes("order="))), [false, true], "Back, then Forward");
      await drawer.waitFor({ timeout: 4000 }); await rest(page);
      await page.keyboard.press("Escape"); await page.waitForURL(url => !url.search.includes("order=")); await rest(page);
    }
    return at;
  };
  // Close and at once Forward, again and again: once in eight times the order stayed hidden.
  cases["act-forward"] = async () => {
    const at = await open("supplier"), { page, drawer } = at;
    await at.go(list);
    for (let n = 0; n < 8; n++) {
      await at.row(newest("new")).click(); await drawer.waitFor(); await rest(page);
      await page.keyboard.press("Escape");
      await page.waitForURL(url => !url.search.includes("order="));
      await page.goForward(); await drawer.waitFor({ timeout: 4000 }); await rest(page);
      // This time the address is replaced, so the next round opens the order anew.
      await page.keyboard.press("Escape"); await page.waitForURL(url => !url.search.includes("order=")); await rest(page);
    }
    return at;
  };

  cases["trouble-stale"] = async () => {
    const id = await world.order(), at = await open("supplier"), { page, drawer } = at;
    await at.go(list + "&order=" + id); await drawer.waitFor(); await rest(page);
    await world.move(id, "accept");
    await drawer.getByRole("button", { name: "تغيير الحالة" }).click(); await rest(page);
    await drawer.locator("#order-steps button").click();
    await drawer.getByRole("alert").getByText("تغيّر الطلب قبل أن تحفظ").waitFor();
    await drawer.locator("header").getByText("قيد التجهيز", { exact: true }).waitFor();
    at.errors.length = 0; // the browser writes every 409 into its console
    return at;
  };
  cases["trouble-lost-answer"] = async () => {
    const id = await world.order(), at = await open("supplier"), { page, drawer } = at, keys = [];
    await at.go(list + "&order=" + id); await drawer.waitFor(); await rest(page);
    await page.route("**/api/supplier/orders/sup-one/" + id, async route => {
      if (route.request().method() !== "POST") return route.continue();
      keys.push(route.request().postDataJSON().key);
      if (keys.length > 1) return route.continue();
      await route.fetch(); // saved, but the answer never arrives
      await route.abort();
    });
    for (const _ of [1, 2]) {
      await drawer.getByRole("button", { name: "تغيير الحالة" }).click(); await rest(page);
      await drawer.locator("#order-steps").getByRole("button", { name: "قبول الطلب" }).click(); await rest(page);
    }
    await drawer.locator("header").getByText("قيد التجهيز", { exact: true }).waitFor();
    assert.equal(keys.length, 2);
    assert.equal(keys[0], keys[1], "the same request again");
    at.errors.length = 0;
    return at;
  };
  // The answer comes after the order was closed, by every way there is. Nobody may believe then that the step was done.
  const gone = url => !url.search.includes("order=");
  async function accept({ page, drawer }) {
    await drawer.getByRole("button", { name: "تغيير الحالة" }).click(); await rest(page);
    await drawer.locator("#order-steps").getByRole("button", { name: "قبول الطلب" }).click();
  }
  // Refused, because somebody else was faster. Or saved, and the answer never arrives.
  for (const kind of ["refused", "lost"]) cases["trouble-closed-" + kind] = async () => {
    const at = await open("supplier"), { page, drawer } = at;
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
      await at.row(id).click(); await drawer.waitFor(); await rest(page);
      if (kind === "refused") await world.move(id, "accept");
      await page.route("**/api/supplier/orders/sup-one/" + id, async route => {
        if (route.request().method() !== "POST") return route.continue();
        await held;
        if (kind === "refused") return route.continue();
        await route.fetch();
        await route.abort();
      });
      await accept(at);
      await drawer.getByText("جارٍ الحفظ").waitFor();
      await leave();
      await page.waitForURL(gone); await rest(page);
      assert.equal(await page.locator("dialog[open]").count(), 0, way);
      answer();
      await line.getByText(kind === "refused" ? "تغيّر الطلب قبل أن تحفظ" : "قد يكون التغيير حُفظ").waitFor(); await rest(page);
      if (out && way === "cross") await page.screenshot({ path: `${out}/S010-closed-${kind}-ar-1440.png` });
      await at.row(id).click(); await drawer.locator("header").getByText("قيد التجهيز", { exact: true }).waitFor(); await rest(page);
      await page.keyboard.press("Escape"); await page.waitForURL(gone); await rest(page);
      assert.equal(await line.count(), 0, "opened again, so the words have done their work");
    }
    at.errors.length = 0;
    return at;
  };
  // The order changed, and nobody could read how. The old state on the screen must not be called the present one.
  cases["trouble-unread"] = async () => {
    const id = await world.order(), at = await open("supplier"), { page, drawer } = at, alert = drawer.getByRole("alert"), address = "**/api/supplier/orders/sup-one/" + id;
    await at.go(list);
    await at.row(id).click(); await drawer.waitFor(); await rest(page);
    await world.move(id, "accept");
    await page.route(address, route => route.request().method() === "GET" ? route.abort() : route.continue());
    await accept(at);
    await alert.getByText("أغلقه ثم افتحه مرة أخرى").waitFor(); await rest(page);
    assert.ok(!(await alert.innerText()).includes("هذه حالته الآن"));
    await page.unroute(address);
    await page.keyboard.press("Escape"); await page.waitForURL(gone); await rest(page);
    await at.row(id).click(); await drawer.locator("header").getByText("قيد التجهيز", { exact: true }).waitFor();
    at.errors.length = 0;
    return at;
  };
  cases["trouble-session"] = async () => {
    const id = await world.order(), at = await open("supplier"), { page, drawer, context } = at;
    await at.go(list + "&order=" + id); await drawer.waitFor(); await rest(page);
    await context.clearCookies({ name: /session/ });
    await drawer.getByRole("button", { name: "تغيير الحالة" }).click(); await rest(page);
    await drawer.locator("#order-steps button").click();
    await drawer.getByRole("alert").getByText("انتهت جلستك").waitFor();
    assert.equal((await world.read(id)).stage, "new");
    await page.waitForTimeout(300); at.errors.length = 0;
    return at;
  };
  cases["trouble-other-account"] = async () => {
    const id = await world.order(), second = await open("supplierTwo"); await second.context.close();
    const at = await open("supplier"), { page, drawer, context } = at;
    await at.go(list + "&order=" + id); await drawer.waitFor(); await rest(page);
    await context.clearCookies({ name: /session/ }); await context.addCookies(sessions.get("supplierTwo"));
    await drawer.getByRole("button", { name: "تغيير الحالة" }).click(); await rest(page);
    await drawer.locator("#order-steps button").click();
    await page.locator("main").getByText("سُجّل الدخول الآن بحساب آخر").waitFor();
    assert.equal(await page.locator("tbody tr").count(), 0, "nothing of the first person stays");
    assert.equal((await world.read(id)).stage, "new");
    at.errors.length = 0;
    return at;
  };
  cases["trouble-offline"] = async () => {
    const at = await open("supplier"), { page, context } = at;
    await at.go(list);
    await context.setOffline(true);
    await page.getByRole("link", { name: "التالي" }).click();
    await page.getByText("تعذّر الوصول إلى سوقك").waitFor();
    assert.equal(await page.locator("tbody tr").count(), 10);
    await context.setOffline(false); at.errors.length = 0;
    return at;
  };

  const state = (person, path, text, more) => async () => {
    for (const lang of ["ar", "en"]) for (const width of [1440, 390]) {
      const at = await open(person, lang, width), { page } = at;
      await at.go(path);
      await page.locator("main").getByText(text[lang === "ar" ? 0 : 1]).first().waitFor();
      if (out) await page.screenshot({ path: `${out}/${more?.name ?? "S010"}-${lang}-${width}.png` });
      await sound(page, width, "main");
      await more?.then?.(at);
      assert.deepEqual(at.errors, []);
      await at.context.close();
    }
  };
  cases["state-empty"] = state("supplierEmpty", "/supplier/orders", ["لا توجد طلبات بعد", "No orders yet"], { name: "empty", then: async ({ page }) => assert.match(page.url(), /store=sup-empty/) });
  cases["state-denied"] = state("supplierWithout", list, ["ليست لديك صلاحية لفتح هذه الصفحة", "You do not have the right to open this page"], { name: "denied" });
  cases["state-stranger"] = state("supplierEmpty", list, ["ليست لديك صلاحية لفتح هذه الصفحة", "You do not have the right to open this page"], { name: "stranger" });
  cases["state-choose"] = state("supplierTwo", "/supplier/orders", ["اختر المتجر", "Choose the store"], { name: "choose" });
  cases["state-missing"] = state("supplier", list + "&order=so-2026-99999", ["لم نجد هذا الطلب", "We could not find this order"], { name: "missing" });
  cases["state-reads-only"] = async () => {
    const at = await open("supplierReads"), { page, drawer } = at;
    await at.go(list + "&order=" + newest("new")); await drawer.waitFor();
    assert.equal(await page.getByRole("button", { name: "تصدير" }).count(), 0);
    assert.equal(await drawer.locator("footer button").count(), 0);
    await drawer.getByText("ليست لديك صلاحية لتغيير حالة الطلب").waitFor();
    assert.equal(await drawer.getByText("ملاحظات التاجر").count(), 0, "the notes need the right to read quotes");
    return at;
  };
  cases["state-guest"] = async () => {
    const at = await open(null), { page } = at;
    await page.goto(origin + list);
    await page.waitForURL(url => url.pathname === "/sign-in" && url.searchParams.get("next") === list);
    return at;
  };
  cases["state-loading"] = async () => {
    const at = await open("supplier");
    const first = await firstBytes(at.context, list);
    assert.ok(first.includes("جارٍ التحميل"), "the first bytes already say that it loads");
    return at;
  };

  await run(cases, { "state-failed": async () => {
    // Alone, because the whole app loses its database.
    const at = await open("supplier"), whole = globalThis.souqakDatabase;
    globalThis.souqakDatabase = Promise.reject(Error("Test: no database"));
    globalThis.souqakDatabase.catch(() => {});
    try {
      await at.go(list);
      await at.page.getByText("تعذّر تحميل هذه الصفحة الآن").waitFor();
      if (out) await at.page.screenshot({ path: `${out}/failed-ar-1440.png` });
    } finally { globalThis.souqakDatabase = whole; }
    at.errors.length = 0;
    return at;
  } });
}
