// S010 and S011 in a real browser, signed in, on real test orders. After `next build`:
//   SOUQAK_PICTURES=ready node tools/app-local.mjs 3161 tools/checks/supplier-orders.mjs
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_STEPS=<pattern> runs only the cases with such a name, so that parts can run
// side by side on ports of their own. SOUQAK_TIMES=<n> runs each of them n times.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { get } from "node:http";
import AxeBuilder from "@axe-core/playwright";
import { addSuppliers, notes, plan } from "../../tests/fixtures/supplier-people.mjs";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
const list = "/supplier/orders?store=sup-one";

export default async function check({ origin, as }) {
  if (out) mkdirSync(out, { recursive: true });
  const database = await globalThis.souqakDatabase;
  const world = await addSuppliers({ as, database });
  const browser = await launch(), sessions = new Map(), failures = [];
  let count = 0;

  async function open(name, lang = "ar", width = 1440) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", acceptDownloads: true, ...(width < 500 && { isMobile: true, hasTouch: true }) });
    if (name && !sessions.has(name)) {
      const page = await context.newPage();
      await page.goto(origin + "/sign-in", { waitUntil: "load" });
      await settle(page);
      await page.fill("#email", world.people[name].email);
      await page.fill("#password", world.people[name].password);
      await page.press("#password", "Enter");
      await page.waitForURL(url => url.pathname !== "/sign-in");
      sessions.set(name, (await context.cookies()).filter(one => one.name !== "souqak-lang"));
      await page.close();
    }
    await context.addCookies([...(name ? sessions.get(name) : []), { name: "souqak-lang", value: lang, url: origin }]);
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(12_000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    const go = async path => { await page.goto(origin + path, { waitUntil: "load" }); // The loading page and the real one stand beside each other for a moment.
      await page.waitForFunction(() => document.querySelectorAll("main h1").length === 1 && !document.querySelector('main [aria-busy="true"]')); await settle(page); };
    return { context, page, errors, go, drawer: page.locator("dialog[open]").first(), row: id => page.locator("#open-" + id) };
  }
  const rest = page => page.waitForTimeout(900); // longer than the pause of question.ts
  async function sound(page, width, where) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    const cut = await page.evaluate(where => [...document.querySelectorAll(where + " *")].filter(e => e.checkVisibility() && !e.children.length && e.textContent.trim() && !e.closest(".spoken, thead")
      && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== "visible").map(e => e.textContent), where);
    assert.deepEqual(cut, [], "nothing is cut");
    if (width < 1100) assert.deepEqual(await page.evaluate(where => [...document.querySelectorAll(`${where} a, ${where} button, ${where} select, ${where} input`)]
      .filter(e => e.checkVisibility() && (e.closest("label") ?? e).getBoundingClientRect().height < 44).map(e => e.outerHTML.slice(0, 90)), where), [], "at least 44 px");
    const { violations } = await new AxeBuilder({ page }).include(where).analyze();
    assert.deepEqual(violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 140)), []);
  }
  const cases = {};
  const newest = stage => world.orders.findLast(one => one.stage === stage).id;

  for (const lang of ["ar", "en"]) for (const width of [1440, 1366, 1280, 1024, 768, 390, 360]) cases[`look-${lang}-${width}`] = async () => {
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

  // Close and at once Forward, again and again: once in eight times the order stayed hidden.
  cases["act-forward"] = async () => {
    const at = await open("supplier"), { page, drawer } = at;
    await at.go(list);
    await at.row(newest("new")).click(); await drawer.waitFor(); await rest(page);
    for (let n = 0; n < 12; n++) {
      await page.keyboard.press("Escape");
      await page.waitForURL(url => !url.search.includes("order="));
      await page.goForward(); await drawer.waitFor({ timeout: 4000 }); await rest(page);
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
    const cookie = (await at.context.cookies()).map(({ name, value }) => `${name}=${value}`).join("; ");
    // Not fetch: Next replaces it in this process, and its copy of the body never ends.
    const first = await new Promise((done, failed) => {
      const asked = get(origin + list, { headers: { cookie } }, answer => answer.once("data", part => { done(String(part)); asked.destroy(); }));
      asked.once("error", failed);
    });
    assert.ok(first.includes("جارٍ التحميل"), "the first bytes already say that it loads");
    return at;
  };

  const chosen = Object.entries(cases).filter(([name]) => wanted.test(name)).flatMap(one => Array(Number(process.env.SOUQAK_TIMES ?? 1)).fill(one));
  try {
    // Two at a time: each case has a browser window and an order of its own.
    const queue = [...chosen];
    await Promise.all([1, 2].map(async () => {
      for (let one; (one = queue.shift());) {
        const [name, run] = one, began = Date.now();
        try {
          const late = new Promise((_, stop) => setTimeout(stop, 60_000, Error("longer than a minute")).unref());
          const at = await Promise.race([run(), late]);
          if (at) { assert.deepEqual(at.errors, []); await at.context.close(); }
          count++;
          console.log(`ok   ${name} ${((Date.now() - began) / 1000).toFixed(1)}s`);
        } catch (error) { failures.push(name); const line = error.stack?.match(/supplier-orders\.mjs:(\d+)/)?.[1]; console.log(`FAIL ${name}, line ${line}\n     ${error.message.split("\n").slice(0, 12).join("\n     ")}`); }
      }
    }));
    // Last and alone, because the whole app loses its database.
    if (wanted.test("state-failed")) {
      const at = await open("supplier");
      globalThis.souqakDatabase = Promise.reject(Error("Test: no database"));
      globalThis.souqakDatabase.catch(() => {});
      try {
        await at.go(list);
        await at.page.getByText("تعذّر تحميل هذه الصفحة الآن").waitFor();
        if (out) await at.page.screenshot({ path: `${out}/failed-ar-1440.png` });
        count++; console.log("ok   state-failed");
      } catch (error) { failures.push("state-failed"); console.log("FAIL state-failed\n     " + error.message); }
      globalThis.souqakDatabase = Promise.resolve(database);
    }
  } finally { await browser.close(); }
  console.log(`${count} passed, ${failures.length} failed`);
  assert.deepEqual(failures, []);
}
