// V013, V014 and V015 in a real browser, signed in, on real rows of the order record. After `next build`:
//   SOUQAK_CUSTOMER_LISTS=1 SOUQAK_PICTURES=ready node tools/app-local.mjs 3162 tools/checks/customers.mjs
// The settings stand in supplier-browser.mjs.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { money } from "../../lib/supplier-orders.ts";
import { openBrowser, out, widths } from "./supplier-browser.mjs";

const path = "/vendor/customers", list = path + "?store=test-one", nobody = "00000000-0000-4000-8000-000000000000";
/** Noon in Riyadh, that many days ago. */
const before = days => new Date(Date.now() + (3 - days * 24) * 3_600_000).toISOString().slice(0, 10) + "T09:00:00Z";

// The name, the city and the orders: how many days ago, how much, and how it stands.
export const shoppers = [
  ["سارة محمد", "الرياض", [[1, 24_000, "completed"], [9, 3_000, "cancelled"]]],
  ["Dana Ali", "الدمام", [[2, 15_199, "accepted"]]],
  ["خالد العتيبي", "جدة", Array.from({ length: 56 }, (_, n) => [n + 3, 1_000 + n, "completed"])],
  ["نورة القحطاني", "جدة", [[200, 9_900, "completed"]]],
  ...Array.from({ length: 10 }, (_, n) => [`Test Customer ${n + 1}`, "الرياض", [[n + 4, 5_000, "completed"]]]),
];
// Each case that changes something has a customer of its own, in a store that no other case counts.
const changed = ["عميل الحظر", "عميل التزامن", "عميل الانقطاع", "عميل الجلسة", "عميل الحساب"];

/** As in tests/reports.mjs: paid orders, each with its part in one store. */
export async function addCustomers(as, store, rows) {
  for (const [name, city, orders] of rows) {
    const account = randomUUID(), home = JSON.stringify({ name, city, phone: "+966500000000" });
    await as(null, "INSERT INTO souqak.identities (user_id) VALUES ($1)", [account]);
    for (const [days, amount, status] of orders) {
      const at = before(days), id = "ord-260101-" + randomUUID().replace(/[^0-9a-f]/g, "").slice(0, 8);
      await as(null, `INSERT INTO souqak.shopper_orders (id, account_id, request_key, request_digest, basket_revision, status, held_until, delivery, ship_to, bill_to,
          items_minor, savings_minor, discount_minor, shipping_minor, tax_minor, total_minor, placed_at, paid_at)
        VALUES ($1,$2,$3,'d',1,'paid',$4,'standard',$5::jsonb,$5::jsonb,$6,0,0,0,0,$6,$4,$4)`, [id, account, randomUUID(), at, home, amount]);
      await as(null, `INSERT INTO souqak.shopper_order_stores (order_id, merchant_id, store_name_ar, store_name_en, status,
          items_minor, savings_minor, discount_minor, shipping_minor, tax_minor, total_minor, expected_on, received_at, placed_at)
        VALUES ($1,$2,'متجر','Store',$3,$4,0,0,0,0,$4,'2027-12-30',$5,$6)`, [id, store, status, amount, status === "completed" ? at : null, at]);
    }
  }
}

export default async function check({ origin, people, as, addPerson }) {
  assert.equal(process.env.SOUQAK_CUSTOMER_LISTS, "1", "start this with SOUQAK_CUSTOMER_LISTS=1");
  await as(null, "INSERT INTO souqak.stores VALUES ('test-blocks', true)");
  await addPerson("keeper", { "test-blocks": "all" });
  await addPerson("looks", { "test-one": "read" });
  await as(null, "UPDATE souqak.memberships SET permissions=$1 WHERE user_id=$2", [["vendor.customer.read"], people.looks.accountId]);
  await addCustomers(as, "test-one", shoppers);
  await addCustomers(as, "test-blocks", changed.map((name, n) => [name, "جدة", [[n + 1, 7_000, "completed"]]]));

  const { open, rest, sound, run, sessions } = await openBrowser({ origin, world: { people } });
  const cases = {};
  const idOf = async (page, name) => (await page.locator("tbody tr", { hasText: name }).locator("button").getAttribute("id")).slice("open-".length);
  const quiet = page => page.locator('main [aria-busy="true"]').waitFor({ state: "detached" });
  const question = page => page.locator("dialog dialog[open]");
  const active = page => page.evaluate(() => document.activeElement.id);
  /** The page of one customer, opened by its address. `posts`: what is asked of the server from now on. */
  async function openCustomer(at, name, store = "test-one") {
    await at.go(`${path}?store=${store}`);
    const id = await idOf(at.page, name), where = `${path}/${id}?store=${store}`, posts = [];
    at.page.on("request", request => request.method() === "POST" && request.url().endsWith(`/api/vendor/customers/${store}/${id}`) && posts.push(request.postDataJSON()));
    await at.go(where); await at.drawer.waitFor(); await rest(at.page);
    return { id, where, posts };
  }
  /** V015, with a reason. */
  async function block({ page, drawer }, reason) {
    await drawer.locator("footer").getByRole("button", { name: "حظر العميل", exact: true }).click(); await rest(page);
    await question(page).locator("textarea").fill(reason);
    await question(page).getByRole("button", { name: "حظر العميل", exact: true }).click();
  }

  for (const lang of ["ar", "en"]) for (const width of widths) cases[`look-${lang}-${width}`] = async () => {
    const at = await open("vendor", lang, width), { page, drawer } = at;
    await at.go(list);
    assert.equal(await page.locator("html").getAttribute("dir"), lang === "ar" ? "rtl" : "ltr");
    assert.equal(await page.locator("tbody tr").count(), 10);
    if (out) await page.screenshot({ path: `${out}/V013-${lang}-${width}.png`, fullPage: true });
    await sound(page, width, "main");
    await openCustomer(at, "خالد العتيبي");
    if (out) await page.screenshot({ path: `${out}/V014-${lang}-${width}.png` });
    await sound(page, width, "dialog[open]");
    await drawer.locator("footer button").click(); await question(page).waitFor(); await rest(page);
    assert.ok(await page.evaluate(() => document.activeElement.hasAttribute("data-safe")), "the safe button has the keyboard");
    if (out) await page.screenshot({ path: `${out}/V015-${lang}-${width}.png` });
    await sound(page, width, "dialog dialog[open]");
    return at;
  };

  // Where two names of tabs almost touch, they read as one.
  for (const lang of ["ar", "en"]) for (const width of [390, 360]) cases[`look-tabs-${lang}-${width}`] = async () => {
    const at = await open("vendor", lang, width);
    await at.go(list);
    const gaps = await at.page.evaluate(() => {
      const names = [...document.querySelectorAll('main a[class*="tab"], main [class*="tabs"] a')].map(e => { const words = new Range(); words.selectNodeContents(e); return words.getBoundingClientRect(); }).sort((a, b) => a.left - b.left);
      return names.slice(1).map((one, i) => Math.round(one.left - names[i].right));
    });
    assert.equal(gaps.length, 3); assert.ok(Math.min(...gaps) >= 8, "px between the names of the tabs: " + gaps);
    return at;
  };

  cases["act-figures"] = async () => {
    const at = await open("vendor"), { page } = at;
    await at.go(list);
    // Counted another way than the server does: a cancelled order is none.
    const kept = shoppers.map(([, , orders]) => orders.filter(([, , status]) => status !== "cancelled").map(([days]) => days));
    const month = days => before(days).slice(0, 7);
    for (const [name, value] of [["إجمالي العملاء", kept.length], ["عملاء نشطين", kept.filter(days => Math.min(...days) <= 90).length],
      ["عملاء جدد (هذا الشهر)", kept.filter(days => month(Math.max(...days)) === month(0)).length], ["متوسط عدد الطلبات", (kept.flat().length / kept.length).toFixed(1)]])
      assert.equal((await page.locator("main li", { hasText: name }).locator("b").innerText()).trim(), String(value), name);
    return at;
  };
  // Every press is a double click: the second one must not reach what has just come under the pointer.
  cases["act-list"] = async () => {
    const at = await open("vendor"), { page } = at, rows = page.locator("tbody tr");
    const tab = name => page.getByRole("navigation", { name: "حالة العملاء" }).getByRole("link", { name });
    await at.go(list);
    assert.match(await tab(/^الكل/).innerText(), /\(14\)/);
    await tab(/^غير نشط/).dblclick(); await page.waitForURL(/state=inactive/); await quiet(page); await rest(page);
    assert.equal(await rows.count(), 1); assert.ok((await rows.innerText()).includes("نورة القحطاني"));
    assert.equal(await tab(/^غير نشط/).getAttribute("aria-current"), "true");
    assert.equal(await page.getByLabel("الحالة:").inputValue(), "inactive", "the tabs and the list of states say the same");
    await page.getByLabel("الحالة:").selectOption(""); await page.waitForURL(url => !url.search.includes("state")); await quiet(page);
    await page.getByLabel("المدينة:").selectOption("جدة"); await page.waitForURL(url => url.searchParams.get("city") === "جدة"); await quiet(page);
    assert.equal(await rows.count(), 2); assert.match(await tab(/^الكل/).innerText(), /\(2\)/);
    await page.getByLabel("المدينة:").selectOption(""); await page.waitForURL(url => !url.search.includes("city")); await quiet(page);
    await page.locator('main input[type="search"]').fill("dana"); await page.waitForURL(/search=dana/); await quiet(page);
    assert.equal(await rows.count(), 1); assert.ok((await rows.innerText()).includes("Dana Ali"));
    await page.locator('main input[type="search"]').fill("لا أحد");
    await page.getByText("لا يوجد عملاء مطابقون").waitFor(); await rest(page);
    await page.getByRole("button", { name: "عرض كل العملاء" }).dblclick(); await rows.nth(9).waitFor(); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 0, "the second press opens nobody");
    await page.getByRole("link", { name: "التالي" }).dblclick(); await page.waitForURL(/page=2/); await quiet(page); await rest(page);
    assert.match(page.url(), /page=2$/); assert.equal(await rows.count(), 4);
    await page.goBack(); await page.waitForURL(url => !url.search.includes("page")); await quiet(page);
    await page.locator('select[aria-labelledby="size-label"]').selectOption("20"); await page.waitForURL(/size=20/); await rows.nth(13).waitFor();
    return at;
  };
  cases["act-open"] = async () => {
    const at = await open("vendor"), { page, drawer } = at;
    await at.go(list);
    const id = await idOf(page, "سارة محمد"), onList = url => url.pathname === path;
    await at.row(id).dblclick(); await drawer.waitFor(); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 1, "a double click opens it and does not close it");
    assert.equal(new URL(page.url()).pathname, path + "/" + id);
    const said = await drawer.innerText();
    for (const words of ["عميل نشط", "سارة محمد", "الرياض", money(24_000, "ar"), money(3_000, "ar"), "مكتمل", "ملغى", "#ORD-260101-"]) assert.ok(said.includes(words), words);
    assert.ok(!said.includes("##"), "one sign before the number of an order");
    assert.match(said, /عدد الطلبات\s+1\s/, "a cancelled order does not count"); assert.match(said, /الطلبات\s*\(2\)/, "but it is listed");
    assert.equal(await drawer.getByRole("button", { name: "عرض كل الطلبات" }).count(), 0, "both orders are here already");
    await drawer.getByRole("button", { name: "إغلاق" }).dblclick(); await page.waitForURL(onList); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 0, "the second press opens nothing");
    assert.equal(await active(page), "open-" + id, "back where it was");
    await page.goForward(); await drawer.waitFor(); await rest(page);
    await page.keyboard.press("Escape"); await page.waitForURL(onList); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 0); assert.equal(await active(page), "open-" + id);
    return at;
  };
  cases["act-orders"] = async () => {
    const at = await open("vendor"), { page, drawer } = at, asked = [], rows = drawer.locator("li");
    const { id } = await openCustomer(at, "خالد العتيبي");
    page.on("request", request => request.url().includes(`/api/vendor/customers/test-one/${id}?`) && asked.push(new URL(request.url()).search));
    assert.equal(await rows.count(), 10);
    await drawer.getByRole("button", { name: "عرض كل الطلبات" }).dblclick(); await rows.nth(49).waitFor(); await rest(page);
    assert.equal(await rows.count(), 50); assert.deepEqual(asked, ["?page=1&size=50"], "a double click asks once");
    await drawer.getByRole("button", { name: "عرض المزيد من الطلبات" }).click(); await rows.nth(55).waitFor();
    assert.deepEqual(asked, ["?page=1&size=50", "?page=2&size=50"]);
    assert.equal(new Set(await rows.allInnerTexts()).size, 56, "each order once");
    assert.equal(await drawer.getByRole("button", { name: /الطلبات$/ }).count(), 0, "nothing more to show");
    assert.equal(await page.evaluate(() => document.activeElement.tagName), "H3", "the keyboard keeps its place");
    return at;
  };
  cases["act-block"] = async () => {
    const at = await open("keeper", "ar", 390), { page, drawer } = at, why = "لم يستلم ثلاث طلبات";
    const { id, where, posts } = await openCustomer(at, "عميل الحظر", "test-blocks");
    const press = drawer.locator("footer").getByRole("button", { name: "حظر العميل", exact: true }), ask = question(page);
    await press.dblclick(); await ask.waitFor(); await rest(page);
    await ask.getByRole("button", { name: "حظر العميل" }).click(); await ask.getByRole("alert").getByText("اكتب سبب الحظر").waitFor();
    assert.deepEqual(posts, [], "no reason, no request"); await rest(page);
    if (out) await page.screenshot({ path: `${out}/V015-no-reason-ar-390.png` });
    await sound(page, 390, "dialog dialog[open]");
    await ask.locator("textarea").fill(why); await page.keyboard.press("Escape"); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 1, "Escape closes the question only");
    await press.click(); await rest(page);
    assert.equal(await ask.locator("textarea").inputValue(), why, "the words are still there");
    await ask.getByRole("button", { name: "حظر العميل" }).dblclick();
    await drawer.locator("header").getByText("عميل محظور", { exact: true }).waitFor(); await rest(page);
    assert.deepEqual(posts.map(({ action, reason }) => [action, reason]), [["block", why]], "one request");
    if (out) await page.screenshot({ path: `${out}/V014-blocked-ar-390.png` });
    await sound(page, 390, "dialog[open]");
    const mark = async () => (await page.locator("tbody tr", { has: at.row(id) }).innerText());
    await drawer.getByRole("button", { name: "إغلاق" }).click(); await page.waitForURL(url => url.pathname === path); await quiet(page); await rest(page);
    assert.ok((await mark()).includes("محظور"), "the list shows it");
    // Read again from the database.
    await at.go(where); await drawer.getByText(why).waitFor(); await rest(page);
    await drawer.getByRole("button", { name: "إلغاء حظر العميل" }).dblclick();
    await drawer.locator("header").getByText("عميل نشط", { exact: true }).waitFor(); await rest(page);
    assert.deepEqual(posts.map(({ action }) => action), ["block", "unblock"]);
    assert.equal(await ask.count(), 0, "the second press does not ask to block again");
    await at.go(where); assert.equal(await drawer.getByText(why).count(), 0); assert.ok(await press.isVisible());
    return at;
  };
  cases["act-export"] = async () => {
    const at = await open("vendor"), { page } = at, sent = [];
    page.on("request", request => request.url().endsWith("/api/vendor/customers/test-one/export") && sent.push(request.postDataJSON()));
    await at.go(list + "&city=" + encodeURIComponent("جدة"));
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "تصدير" }).dblclick()]);
    assert.match(file.suggestedFilename(), /^customers-.*\.csv$/); await rest(page);
    assert.deepEqual(sent, [{ language: "ar", city: "جدة" }], "a double click takes one file");
    const rows = readFileSync(await file.path(), "utf8");
    assert.deepEqual(shoppers.filter(([name]) => rows.includes(name)).map(([, city]) => city), ["جدة", "جدة"], "only what the list shows");
    assert.ok(!rows.includes("+966"), "no phone number");
    await page.getByRole("status").getByText("عدد العملاء في الملف: 2").waitFor();
    return at;
  };
  cases["act-keyboard"] = async () => {
    const at = await open("vendor", "en"), { page, drawer } = at;
    await at.go(list);
    const id = await idOf(page, "سارة محمد");
    await at.row(id).focus(); await page.keyboard.press("Enter"); await drawer.waitFor(); await rest(page);
    assert.equal(await active(page), "customer-title");
    const seen = [];
    for (let n = 0; n < 3; n++) { await page.keyboard.press("Tab"); seen.push(await page.evaluate(() => { const e = document.activeElement; return [e.getAttribute("aria-label") || e.textContent.trim(), getComputedStyle(e).outlineStyle !== "none"]; })); }
    assert.ok(["Close", "Block customer"].every(name => seen.some(([text, ring]) => text === name && ring)), JSON.stringify(seen));
    await page.keyboard.press("Enter"); await question(page).waitFor(); await rest(page);
    await page.keyboard.press("Escape"); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 1, "Escape closes the question first");
    await page.keyboard.press("Escape"); await page.waitForURL(url => url.pathname === path); await rest(page);
    assert.equal(await active(page), "open-" + id, "back where it was");
    await page.goForward(); await drawer.waitFor(); await rest(page);
    await page.goBack(); await page.waitForURL(url => url.pathname === path); await rest(page);
    assert.equal(await page.locator("dialog[open]").count(), 0, "Back closes it");
    return at;
  };

  cases["trouble-stale"] = async () => {
    const at = await open("keeper"), other = await open("keeper"), { page, drawer } = at;
    await openCustomer(at, "عميل التزامن", "test-blocks"); await openCustomer(other, "عميل التزامن", "test-blocks");
    await block(other, "السبب الأول"); await other.drawer.locator("header").getByText("عميل محظور", { exact: true }).waitFor(); await other.context.close();
    await block(at, "سبب آخر");
    await drawer.getByRole("alert").getByText("تغيّرت حالة العميل قبل أن تحفظ").waitFor();
    await drawer.locator("header").getByText("عميل محظور", { exact: true }).waitFor(); await drawer.getByText("السبب الأول").waitFor();
    assert.equal(await question(page).count(), 0);
    at.errors.length = 0; // the browser writes every 409 into its console
    return at;
  };
  cases["trouble-lost-answer"] = async () => {
    const at = await open("keeper"), { page, drawer } = at, { id } = await openCustomer(at, "عميل الانقطاع", "test-blocks"), sent = [];
    await page.route("**/api/vendor/customers/test-blocks/" + id, async route => {
      if (route.request().method() !== "POST") return route.continue();
      sent.push(route.request().postDataJSON());
      if (sent.length > 1) return route.continue();
      await route.fetch(); // saved, but the answer never arrives
      await route.abort();
    });
    await block(at, "سبب واحد");
    await question(page).getByRole("alert").getByText("انقطع الاتصال").waitFor(); await rest(page);
    await question(page).getByRole("button", { name: "حظر العميل", exact: true }).click();
    await drawer.locator("header").getByText("عميل محظور", { exact: true }).waitFor();
    assert.equal(sent.length, 2); assert.deepEqual(sent[0], sent[1], "the same request again");
    at.errors.length = 0;
    return at;
  };
  cases["trouble-session"] = async () => {
    const at = await open("keeper"), { page, context } = at, { where } = await openCustomer(at, "عميل الجلسة", "test-blocks");
    await context.clearCookies({ name: /session/ });
    await block(at, "سبب");
    const alert = question(page).getByRole("alert"); await alert.getByText("انتهت جلستك").waitFor();
    assert.equal(await alert.getByRole("link", { name: "تسجيل الدخول" }).getAttribute("href"), `/sign-in?next=${encodeURIComponent(where)}&ended=1`);
    assert.equal(await question(page).locator("textarea").inputValue(), "سبب", "the words stay");
    await page.waitForTimeout(300); at.errors.length = 0;
    return at;
  };
  cases["trouble-other-account"] = async () => {
    const second = await open("twoStores"); await second.context.close();
    const at = await open("keeper"), { page, context } = at, { where } = await openCustomer(at, "عميل الحساب", "test-blocks");
    await context.clearCookies({ name: /session/ }); await context.addCookies(sessions.get("twoStores"));
    await block(at, "سبب");
    await page.locator("main").getByText("سُجّل الدخول الآن بحساب آخر").waitFor();
    assert.equal(await page.locator("tbody tr, dialog[open]").count(), 0, "nothing of the first person stays");
    const again = await open("keeper"); await again.go(where);
    assert.ok(await again.drawer.locator("header").getByText("عميل نشط", { exact: true }).isVisible(), "nothing was saved"); await again.context.close();
    at.errors.length = 0;
    return at;
  };
  cases["trouble-offline"] = async () => {
    const at = await open("vendor"), { page, context } = at;
    await at.go(list); await context.setOffline(true);
    await page.getByRole("link", { name: "التالي" }).click(); await page.getByText("تعذّر الوصول إلى سوقك").waitFor();
    assert.equal(await page.locator("tbody tr").count(), 10);
    await context.setOffline(false); at.errors.length = 0;
    return at;
  };

  const state = (person, where, words, name, then) => async () => {
    for (const lang of ["ar", "en"]) for (const width of [1440, 390]) {
      const at = await open(person, lang, width), { page } = at;
      await at.go(where);
      await page.getByText(words[lang === "ar" ? 0 : 1]).first().waitFor();
      if (out) await page.screenshot({ path: `${out}/customers-${name}-${lang}-${width}.png` });
      await sound(page, width, "main");
      await then?.(at);
      assert.deepEqual(at.errors, []);
      await at.context.close();
    }
  };
  cases["state-empty"] = state("twoStores", path + "?store=test-two", ["يظهر العميل هنا بعد أول طلب له من متجرك", "A customer appears here after their first order"], "empty");
  cases["state-denied"] = state("twoStores", path + "?store=test-three", ["ليست لديك صلاحية لهذا الإجراء", "You do not have the right to do this"], "denied");
  cases["state-stranger"] = state("closedStore", list, ["ليست لديك صلاحية لرؤية هذه الصفحة", "You do not have the right to see this page"], "stranger");
  cases["state-choose"] = state("twoStores", path, ["اختر المتجر", "Choose the store"], "choose");
  cases["state-missing"] = state("vendor", `${path}/${nobody}?store=test-one`, ["لم نجد هذا العميل في متجرك", "We could not find this customer in your store"], "missing",
    async ({ page }) => assert.equal(await page.locator("tbody tr").count(), 10, "the list stays"));
  cases["state-looks-only"] = async () => {
    const at = await open("looks"), { page, drawer } = at;
    await openCustomer(at, "سارة محمد");
    assert.equal(await page.getByRole("button", { name: "تصدير", includeHidden: true }).count(), 0);
    assert.equal(await drawer.locator("footer button").count(), 0, "no right to block, no button");
    return at;
  };
  cases["state-guest"] = async () => {
    const at = await open(null), { page } = at;
    await page.goto(origin + list);
    await page.waitForURL(url => url.pathname === "/sign-in" && url.searchParams.get("next") === list);
    return at;
  };

  // Alone, because they change the whole app.
  await run(cases, {
    "state-closed": async () => {
      delete process.env.SOUQAK_CUSTOMER_LISTS;
      try { await state("vendor", list, ["قائمة العملاء غير متاحة هنا بعد", "The customer list is not available here yet"], "closed")(); }
      finally { process.env.SOUQAK_CUSTOMER_LISTS = "1"; }
    },
    "state-failed": async () => {
      const at = await open("vendor"), whole = globalThis.souqakDatabase;
      globalThis.souqakDatabase = Promise.reject(Error("Test: no database"));
      globalThis.souqakDatabase.catch(() => {});
      try {
        await at.go(list); await at.page.getByText("تعذّر تحميل هذه الصفحة الآن").waitFor();
        if (out) await at.page.screenshot({ path: `${out}/customers-failed-ar-1440.png` });
      } finally { globalThis.souqakDatabase = whole; }
      at.errors.length = 0;
      return at;
    },
  });
}
