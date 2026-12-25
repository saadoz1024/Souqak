// The home of a vendor's store in a real browser, signed in, on real test orders: V053 for a store that was opened, V010 for
// one that was not. After `next build`:
//   SOUQAK_PICTURES=ready node tools/app-local.mjs 3150 tools/checks/vendor-home.mjs
// The settings stand in supplier-browser.mjs.
import assert from "node:assert/strict";
import { readOpening } from "../../lib/server/opening.ts";
import { stepsLeft } from "../../lib/vendor-home.ts";
import { money } from "../../lib/vendor-orders.ts";
import { addVendorOrders, plan } from "../../tests/fixtures/vendor-orders-people.mjs";
import { openBrowser, widths } from "./supplier-browser.mjs";

const home = "/vendor/home?store=", list = "/vendor/orders?store=ven-one";
const hidden = "لا يظهر لك هذا الجزء";

export default async function check({ origin, as, addPerson, database }) {
  const world = await addVendorOrders({ as, addPerson, database });
  const { open, sound, shot, firstBytes, run } = await openBrowser({ origin, world });
  const cases = {};
  const count = (...stages) => String(plan.filter(one => stages.includes(one)).length);
  const part = (page, name) => page.locator(`main section[aria-labelledby="home-${name}"]`);
  const figure = (page, name) => page.locator(`main [data-figure="${name}"]`);
  const number = (page, name) => figure(page, name).locator("b").innerText();
  const addresses = links => links.evaluateAll(all => all.map(one => one.getAttribute("href")));

  for (const lang of ["ar", "en"]) for (const width of widths) for (const [name, person, store] of [["V053", "seller", "ven-one"], ["V010", "sellerNew", "ven-new"]])
    cases[`look-${name}-${lang}-${width}`] = async () => {
      const at = await open(person, lang, width), { page } = at;
      await at.go(home + store);
      assert.equal(await page.locator("html").getAttribute("dir"), lang === "ar" ? "rtl" : "ltr");
      assert.equal(await page.locator("#home-setup").count(), name === "V010" ? 1 : 0);
      await shot(page, `${name}-${lang}-${width}`, true);
      await sound(page, width, "main");
      return at;
    };

  cases["state-open"] = async () => {
    const at = await open("seller"), { page } = at;
    await at.go(home + "ven-one");
    assert.deepEqual([await number(page, "new"), await number(page, "in_progress"), await number(page, "completed")],
      [count("new"), count("being_prepared", "ready_to_ship", "shipped"), count("completed")], "the numbers of the whole store");
    // The unpaid one was bought last, so it would stand on top.
    assert.deepEqual(await addresses(page.locator("tbody a")), world.orders.slice(-5).reverse().map(({ id }) => `${list}&order=${id}`), "the five newest that were paid");
    assert.equal(await number(page, "products"), "منتجان");
    const sold = await Promise.all(world.orders.filter(({ stage }) => stage !== "cancelled").map(({ id }) => world.read(id)));
    assert.equal(await number(page, "sales"), money(sold.reduce((sum, { totalMinor }) => sum + totalMinor, 0), "ar"), "every order but the rejected one");
    assert.equal(await part(page, "payments").locator("[data-money] b").count(), 2);
    await part(page, "payments").getByText("مبالغ تجريبية").waitFor();
    await part(page, "store").getByText("منذ سبتمبر 2026").waitFor();
    return at;
  };
  cases["state-new"] = async () => {
    const at = await open("sellerNew"), { page } = at, setup = part(page, "setup");
    await at.go(home + "ven-new");
    const { value: { missing } } = await readOpening(world.member("sellerNew", "ven-new"));
    assert.ok(missing.length, "this store still has steps left");
    await setup.getByRole("heading", { name: "أكمل إعداد متجرك" }).waitFor();
    assert.ok((await setup.innerText()).includes(stepsLeft(missing.length, "ar")), "the real number of steps");
    assert.deepEqual(await addresses(setup.locator("a")), ["/vendor/start?store=ven-new"]);
    await part(page, "store").getByText("لم يُفتح بعد").waitFor();
    await part(page, "orders").getByText("لا توجد طلبات بعد").waitFor();
    assert.equal(await number(page, "new"), "0", "read, and there is none");
    return at;
  };

  /** Both languages, wide and on a phone. `more` looks at the rest of the page, in Arabic. */
  const state = (person, path, name, words, more) => async () => {
    for (const [n, lang] of ["ar", "en"].entries()) for (const width of [1440, 390]) {
      const at = await open(person, lang, width), { page } = at;
      await at.go(path);
      await page.locator("main").getByText(words[n]).first().waitFor();
      await shot(page, `home-${name}-${lang}-${width}`, true);
      await sound(page, width, "main");
      if (!n) await more?.(at);
      assert.deepEqual(at.errors, []);
      await at.context.close();
    }
  };
  /** Says that it is not shown, and says no number. */
  const refused = async (...parts) => {
    for (const text of await Promise.all(parts.map(one => one.innerText()))) {
      assert.ok(text.includes("لا يظهر لك"), text);
      assert.doesNotMatch(text, /[0-9٠-٩]/, "what was refused is never a number");
    }
  };
  cases["state-reads-only"] = state("sellerReads", home + "ven-one", "reads-only", [hidden, "This part is not shown to you"], async ({ page }) => {
    assert.equal(await number(page, "new"), count("new"));
    assert.equal(await page.locator("tbody tr").count(), 5);
    await refused(part(page, "payments"), figure(page, "products"), figure(page, "sales"));
    assert.equal(await page.locator("#home-quick").count(), 0, "nothing that would be refused");
  });
  cases["state-without"] = state("sellerWithout", home + "ven-one", "without", [hidden, "This part is not shown to you"], async ({ page }) => {
    assert.equal(await figure(page, "new").count(), 0);
    await refused(part(page, "orders"), part(page, "payments"), figure(page, "sales"));
    assert.equal(await part(page, "orders").locator("a").count(), 0, "no way to a list that is refused");
    assert.equal(await number(page, "products"), "منتجان", "the part this person may see");
  });
  cases["state-stopped"] = state("sellerStopped", home + "ven-stopped", "stopped", ["متجرك مغلق حاليًا", "Your store is closed at the moment"], async ({ page }) => {
    assert.equal(await page.locator("#home-setup, #home-quick").count(), 0);
  });
  cases["state-stranger"] = state("sellerEmpty", home + "ven-one", "stranger", ["ليست لديك صلاحية لرؤية هذه الصفحة", "You do not have the right to see this page"], async ({ page }) => {
    assert.ok(!(await page.locator("main").innerText()).includes("الواحة"), "not even the store's name");
  });
  cases["state-choose"] = state("sellerTwo", "/vendor/home", "choose", ["اختر المتجر", "Choose the store"], async ({ page }) => {
    assert.deepEqual((await addresses(page.locator("main li a"))).sort(), [home + "ven-empty", home + "ven-one"]);
  });
  cases["state-one"] = async () => {
    const at = await open("seller"), { page } = at;
    await page.goto(origin + "/vendor/home");
    await page.waitForURL(url => url.pathname + url.search === home + "ven-one"); await at.ready();
    assert.equal(await page.locator("tbody tr").count(), 5, "the only store needs no choice");
    return at;
  };
  cases["state-no-store"] = async () => {
    const at = await open("buyer"), { page } = at;
    await page.goto(origin + "/vendor/home");
    await page.waitForURL(url => url.pathname === "/vendor/start"); await at.ready();
    return at;
  };
  cases["state-guest"] = async () => {
    const at = await open(null), { page } = at;
    await page.goto(origin + home + "ven-one");
    await page.waitForURL(url => url.pathname === "/sign-in" && url.searchParams.get("next") === home + "ven-one");
    return at;
  };
  cases["state-loading"] = async () => {
    const at = await open("seller");
    assert.ok((await firstBytes(at.context, home + "ven-one")).includes("جارٍ التحميل"), "the first bytes already say that it loads");
    return at;
  };

  cases["act-links"] = async () => {
    const at = await open("seller"), { page, drawer } = at, { id } = world.orders.at(-1);
    await at.go(home + "ven-one");
    // These three pages come with other tasks, so only their addresses are looked at.
    assert.deepEqual(await addresses(part(page, "quick").locator("a")),
      ["/vendor/products/new", "/vendor/settings/store", "/vendor/settings/shipping"].map(path => path + "?store=ven-one"));
    await page.locator("tbody a").first().click();
    await page.waitForURL(url => url.pathname + url.search === `${list}&order=${id}`); await at.ready();
    await drawer.getByText(id.toUpperCase()).waitFor();
    await at.go(home + "ven-one");
    await part(page, "orders").getByRole("link", { name: "عرض الكل" }).click();
    await page.waitForURL(url => url.pathname + url.search === list); await at.ready();
    assert.equal(await page.locator("dialog[open]").count(), 0);
    return at;
  };
  cases["act-keyboard"] = async () => {
    const at = await open("seller", "en"), { page } = at, links = page.locator("main a");
    await at.go(home + "ven-one");
    await links.first().focus();
    await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab"); // by key, as a person comes here
    const wanted = await addresses(links), seen = [];
    for (const _ of wanted) {
      seen.push(await page.evaluate(() => { const e = document.activeElement; return [e.getAttribute("href"), getComputedStyle(e).outlineStyle !== "none"]; }));
      await page.keyboard.press("Tab");
    }
    assert.deepEqual(seen, wanted.map(href => [href, true]), "every link in the order of the page, each with a ring");
    return at;
  };

  // Alone: the first two change something for the whole app.
  await run(cases, {
    "state-failed-part": async () => {
      const at = await open("seller"), { page } = at;
      await as(null, "ALTER FUNCTION souqak.money_overview(date,date) RENAME TO money_overview_off");
      try {
        await at.go(home + "ven-one");
        await part(page, "payments").getByText("تعذّر تحميل هذا الجزء الآن").waitFor();
        assert.equal(await page.locator("main").getByText("تعذّر تحميل").count(), 1, "only the part that failed");
        assert.equal(await part(page, "payments").locator("[data-money]").count(), 0, "and it is not 0");
        assert.deepEqual([await number(page, "new"), await page.locator("tbody tr").count()], [count("new"), 5], "the rest stands");
        await shot(page, "home-failed-part-ar-1440", true);
      } finally { await as(null, "ALTER FUNCTION souqak.money_overview_off(date,date) RENAME TO money_overview"); }
      return at;
    },
    "state-public": async () => {
      const at = await open("seller"), { page } = at, visit = part(page, "store").getByRole("link", { name: "عرض المتجر" });
      await at.go(home + "ven-one");
      assert.equal(await visit.count(), 0, "shoppers cannot open that page yet");
      process.env.SOUQAK_PUBLIC_STORES = "1";
      try {
        await at.go(home + "ven-one");
        assert.equal(await visit.getAttribute("href"), "/stores/ven-one");
      } finally { delete process.env.SOUQAK_PUBLIC_STORES; }
      return at;
    },
    // Last, because it is one more new order. The row cuts such a name on purpose, and `sound` would find that.
    "state-long": async () => {
      const { shipTo: { name } } = await world.read(await world.order({ to: "long" }));
      for (const width of [1440, 390]) {
        const at = await open("seller", "ar", width), { page } = at;
        await at.go(home + "ven-one");
        assert.equal(await page.locator("tbody td:nth-child(2) span").first().getAttribute("title"), name, "the row keeps the whole name");
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scrolling");
        await shot(page, `V053-long-ar-${width}`, true);
        assert.deepEqual(at.errors, []);
        await at.context.close();
      }
    },
  });
}
