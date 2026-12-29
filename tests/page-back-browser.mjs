// Back to the results in the database mode, with Chrome's back/forward cache on and off.
// Synthetic data in memory, no database: `npm run build`, then `node --test tests/page-back-browser.mjs`.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test, { after, before } from "node:test";
import { chromium, expect } from "@playwright/test";
import { queryCatalog } from "../lib/public-catalog.ts";
import { assertNoListener, cleanUp, endTree, within } from "./fixtures/cleanup.mjs";

for (const name of Object.keys(process.env)) if (/^(SOUQAK_|RENDER|VERCEL)/.test(name)) delete process.env[name];
process.env.NEXT_TELEMETRY_DISABLED = "1";

const all = Array.from({ length: 60 }, (_, index) => ({
  slug: "cup-" + (index + 1), brand: "Sample", store: "shop", category: "home", name: { ar: "كوب", en: "Cup" },
  description: { ar: "وصف", en: "Text" }, priceHalalas: 4500, originalHalalas: 5500,
  image: `/design/cup-${index + 1}.webp`, rating: 4.5, published: true, activeStore: true,
}));
let entries = all;
let revision = "a";
let broken = false;
let factsFail = false;
let gate = null;
let last;
const publish = (next, items) => {
  revision = next;
  entries = items;
};
const facts = () => ({
  attributes: [{ slug: "color", valueSlug: "blue", position: 1, nameAr: "اللون", nameEn: "Color",
    valueAr: "أزرق", valueEn: "Blue", colour: null }],
  products: entries.map(({ slug }) => ({ slug, choices: [{ soldOut: false, pairs: ["color:blue"] }] })),
});
const unused = async () => { throw new Error("Not part of this test"); };
const screens = [["ar", 1366], ["en", 1366], ["ar", 390], ["en", 390]];
const words = { ar: ["صفحات النتائج", "السابق", "التالي", "حاول مرة أخرى"], en: ["Result pages", "Previous", "Next", "Try again"] };
const browsers = {};
const browserServers = [];
let server, app, origin;

before(async () => {
  server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  origin = `http://127.0.0.1:${port}`;
  Object.assign(process.env, { SOUQAK_DASHBOARD_ORIGIN: origin, SOUQAK_ORIGIN: origin, SOUQAK_LOCAL_CATALOG: "local",
    SOUQAK_DATABASE_URL: "postgres://synthetic.invalid/none" }); // Never opened: souqakDatabase answers instead.
  globalThis.souqakCatalogRead = async () => {
    if (broken) throw new Error("Synthetic read failure");
    const items = entries;
    return { revision, query: (params) => queryCatalog(items, params) };
  };
  globalThis.souqakDatabase = Promise.resolve({ transaction: unused, forAccount: () => unused, close: async () => {},
    query: async (_person, sql) => {
      if (!sql.includes("public_filter_facts")) return unused();
      if (factsFail) throw new Error("Synthetic read failure");
      return { rows: [{ answer: facts() }] };
    } });
  const { default: next } = await import("next");
  app = next({ dev: false, hostname: "127.0.0.1", port, httpServer: server, quiet: true });
  await app.prepare();
  const handle = app.getRequestHandler();
  // Held here, because Playwright cannot hold a request of a page that came back from the cache.
  server.on("request", async (request, response) => {
    if (gate && request.url === "/api/catalog") {
      const { arrived, released } = gate;
      gate = null;
      arrived.resolve();
      await released.promise;
    }
    void handle(request, response);
  });
  // Playwright starts Chrome without the cache that every shopper has.
  // A browser server, because only that names its process for the cleanup.
  for (const [cache, ignoreDefaultArgs] of [["on", ["--disable-back-forward-cache"]], ["off", []]]) {
    const started = await chromium.launchServer({ channel: "chrome", headless: true, timeout: 20000, ignoreDefaultArgs });
    browserServers.push(started);
    browsers[cache] = await chromium.connect(started.wsEndpoint());
  }
}, { timeout: 60000 });

// The built app has no file watcher, so it can close in this process. Anything left open fails the run.
after(() => cleanUp([
  ["the browsers close", async () => {
    await Promise.all(Object.values(browsers).map((browser) => browser.close()));
    await Promise.all(browserServers.map((started) => started.close()));
  }],
  ["the browsers' processes end", () => Promise.all(browserServers.map((started) => endTree(started.process())))],
  ["the server closes", async () => {
    server?.closeAllConnections();
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
  }],
  ["the app closes", async () => app?.close()],
  ["nobody listens on the port", async () => { if (origin) await assertNoListener(new URL(origin).port); }],
]));

async function open(cache, lang, width, query) {
  publish("a", all);
  broken = false;
  factsFail = false;
  gate = null;
  await last?.close(); // A failed case leaves its pages open.
  const phone = width === 390;
  const context = await browsers[cache].newContext({ viewport: { width, height: phone ? 844 : 900 },
    isMobile: phone, hasTouch: phone, reducedMotion: "reduce" });
  last = context;
  await context.addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.scrollCalls = 0;
    window.actions = 0;
    for (const type of ["pointerdown", "keydown", "wheel"]) window.addEventListener(type, () => window.actions++, true);
    const { scrollTo } = window;
    window.scrollTo = (...place) => {
      window.scrollCalls++;
      scrollTo.apply(window, place);
    };
    window.addEventListener("pageshow", (event) => {
      window.fromCache = event.persisted;
    });
  });
  // Playwright reads a page as if the shopper had clicked in it. A page that was just loaded must not see that
  // before its scripts run, or it rightly leaves the shopper alone. These reads are not a gesture.
  const devtools = await context.newCDPSession(page);
  const read = async (expression) =>
    (await devtools.send("Runtime.evaluate", { expression, returnByValue: true, userGesture: false })).result.value;
  await page.goto(origin + "/?" + query);
  await page.waitForLoadState("networkidle");
  const [pager, , next, again] = words[lang];
  const nav = page.getByRole("navigation", { name: pager });
  const link = (name) => nav.getByRole("link", { name, exact: true });
  const main = page.locator("#main");
  const use = async (target) => {
    await target.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const top = await page.evaluate(() => scrollY);
    assert.ok(top > 0, "the list was scrolled");
    const from = page.url();
    if (phone) await target.tap();
    else await target.press("Enter");
    await expect(page).not.toHaveURL(from);
    await page.waitForLoadState("load");
    return { top, from };
  };
  // The browser's own Back and Forward. history.back() in the page would hand the click before it to a new page.
  const go = async (step) => {
    const { currentIndex, entries: visited } = await devtools.send("Page.getNavigationHistory");
    await devtools.send("Page.navigateToHistoryEntry", { entryId: visited[currentIndex + step].id });
  };
  /** Goes through the history and says whether the page came from the cache. */
  const travel = async (step, to) => {
    await go(step);
    await page.waitForURL(to, { waitUntil: "commit" });
    let cached;
    await expect.poll(async () => (cached = await read("window.fromCache").catch(() => null))).toEqual(expect.any(Boolean));
    if (!cached) {
      await page.waitForLoadState("networkidle");
      assert.equal(await read("navigator.userActivation.hasBeenActive"), false, "nobody has used the new page yet");
    }
    return cached;
  };
  const back = async (from) => {
    assert.equal(await travel(-1, from), cache === "on");
    console.log(cache, lang, width, "came from", cache === "on" ? "the back/forward cache" : "a new load");
  };
  const at = (top) => expect.poll(() => page.evaluate(() => scrollY)).toBe(top);
  const hold = () => {
    const held = { arrived: Promise.withResolvers(), released: Promise.withResolvers() };
    gate = held;
    return { arrived: () => within("The catalogue check", () => held.arrived.promise), release: held.released.resolve };
  };
  const done = async () => {
    await page.waitForTimeout(250);
    assert.deepEqual(errors, []);
    await context.close();
  };
  return { page, link, main, next, again, use, go, travel, back, read, at, hold, done };
}

for (const cache of ["on", "off"]) for (const [lang, width] of screens) {
  const name = `cache ${cache} ${lang} ${width}: `;
  test(name + "Back returns to the page link and the place", { timeout: 40000 }, async () => {
    // A page of its own for each link: Chrome does not always freeze the same page twice.
    for (const text of [words[lang][1], words[lang][2], "3"]) {
      const shop = await open(cache, lang, width, "shop=1&page=2");
      const { top, from } = await shop.use(shop.link(text));
      const to = shop.page.url();
      await shop.back(from);
      await expect(shop.link(text)).toBeFocused();
      await shop.at(top);
      if (text === "3") {
        // Forward and Back again, without another click.
        await shop.travel(1, to);
        await shop.page.waitForTimeout(300);
        await shop.travel(-1, from);
        await expect(shop.link(text)).toBeFocused();
        await shop.at(top);
      }
      await shop.done();
    }
  });

  test(name + "Back from a product returns to its card", { timeout: 40000 }, async () => {
    for (const [query, slug] of [["shop=1", "cup-14"], ["shop=1&page=2", "cup-32"]]) {
      const shop = await open(cache, lang, width, query);
      const card = shop.page.locator("#item-" + slug);
      const { top, from } = await shop.use(card);
      await shop.page.getByTestId("product-title").waitFor();
      await shop.back(from);
      await expect(card).toBeFocused();
      await shop.at(top);
      await shop.done();
    }
  });

  test(name + "a changed catalogue is checked before anything shows", { timeout: 40000 }, async () => {
    // With a specification the list has to be read again after the check.
    for (const query of ["shop=1&page=2", "spec=color:blue&page=2"]) {
      const shop = await open(cache, lang, width, query);
      const { top, from } = await shop.use(shop.link(shop.next));
      publish("b", all.filter(({ slug }) => slug !== "cup-20").map((item) => ({ ...item, priceHalalas: 4200 })));
      const check = cache === "on" ? shop.hold() : null;
      await shop.back(from);
      if (check) {
        await check.arrived();
        assert.equal(await shop.page.locator("[data-halalas]:visible").count(), 0, "nothing old may show");
        check.release();
      }
      await expect(shop.link(shop.next)).toBeFocused();
      await shop.at(top);
      await expect(shop.page.locator("#item-cup-20")).toHaveCount(0);
      expect(new Set(await shop.page.locator('main [data-testid="product-price"]:visible').evaluateAll((prices) =>
        prices.map((price) => price.dataset.halalas)))).toEqual(new Set(["4200"]));
      await shop.done();
    }
  });

  test(name + "a link or product that is gone gives the focus to the page", { timeout: 40000 }, async () => {
    for (const [target, left] of [["page", 10], ["product", 59], ["everything", 0]]) {
      const shop = await open(cache, lang, width, "shop=1");
      const card = shop.page.locator("#item-cup-14");
      const { from } = await shop.use(target === "product" ? card : shop.link(shop.next));
      publish("b", target === "product" ? all.filter(({ slug }) => slug !== "cup-14") : all.slice(0, left));
      await shop.back(from);
      await expect(shop.main).toBeFocused();
      await expect(shop.page.getByTestId("product-link")).toHaveCount(Math.min(left, 18));
      await expect(card).toHaveCount(0);
      await expect(shop.page.getByTestId("empty")).toBeVisible({ visible: left === 0 });
      await shop.done();
    }
  });

  test(name + "a failed check and Try again still return to the place", { timeout: 40000 }, async () => {
    const shop = await open(cache, lang, width, "shop=1&page=2");
    const { top, from } = await shop.use(shop.link(shop.next));
    // A new load has no check of its own, so there the next focus of the window brings one.
    if (cache === "on") broken = true;
    await shop.back(from);
    if (cache === "off") {
      await expect(shop.link(shop.next)).toBeFocused();
      broken = true;
      await shop.page.evaluate(() => window.dispatchEvent(new Event("focus")));
    }
    const again = shop.page.getByRole("link", { name: shop.again, exact: true });
    await again.waitFor();
    assert.equal(await shop.page.getByTestId("product-link").count(), 0);
    broken = false;
    const loaded = shop.page.waitForEvent("load");
    if (width === 390) await again.tap();
    else await again.press("Enter");
    await loaded;
    await shop.page.waitForLoadState("networkidle");
    await expect(shop.link(shop.next)).toBeFocused();
    await shop.at(top);
    await shop.done();
  });

  // Only a new load can meet this: a page from the cache is already there and checks itself.
  if (cache === "off") test(name + "a page that failed during Back and Try again still return to the place", { timeout: 40000 }, async () => {
    const shop = await open(cache, lang, width, "shop=1&page=2");
    const { top, from } = await shop.use(shop.link(shop.next));
    broken = true;
    await shop.back(from);
    const again = shop.page.getByRole("link", { name: shop.again, exact: true });
    await again.waitFor();
    assert.equal(await shop.page.locator("#main").count(), 0, "the server sent the plain page");
    broken = false;
    const loaded = shop.page.waitForEvent("load");
    if (width === 390) await again.tap();
    else await again.press("Enter");
    await loaded;
    await shop.page.waitForLoadState("networkidle");
    await expect(shop.page.getByTestId("product-link")).toHaveCount(18);
    await expect(shop.link(shop.next)).toBeFocused();
    await shop.at(top);
    await shop.done();
  });

  test(name + "a list that failed and its Retry still return to the place", { timeout: 40000 }, async () => {
    const shop = await open(cache, lang, width, "spec=color:blue&page=2");
    const { page } = shop;
    const { top, from } = await shop.use(shop.link(shop.next));
    // From the cache the list is only read again after a change.
    publish("b", all);
    factsFail = true;
    await shop.back(from);
    const retry = page.getByTestId("retry");
    await retry.waitFor();
    assert.equal(await page.getByTestId("product-link").count(), 0);
    await page.waitForTimeout(400);
    const seen = await page.locator('.catalogNotice[role="alert"]').evaluate((notice) => {
      const { top, bottom } = notice.getBoundingClientRect();
      return top >= 0 && bottom <= innerHeight;
    });
    // Looking for the button is not moving on, and a second failure changes nothing.
    if (width !== 390) await page.keyboard.press("Tab");
    for (const fails of [true, false]) {
      factsFail = fails;
      const answer = page.waitForResponse((response) => response.url().includes("/api/catalog?"));
      if (width === 390) await retry.tap();
      else await retry.press("Enter");
      assert.equal((await answer).status(), fails ? 503 : 200);
      if (fails) await retry.waitFor();
    }
    await expect(page.getByTestId("product-link")).toHaveCount(18);
    await expect(shop.link(shop.next)).toBeFocused();
    await shop.at(top);
    assert.ok(seen, "the error was in view after Back");
    await shop.done();
  });

  test(name + "a list that failed and then Offers only stays at the top of the new list", { timeout: 40000 }, async () => {
    const shop = await open(cache, lang, width, "spec=color:blue&page=2");
    const { page } = shop;
    const { from } = await shop.use(shop.link(shop.next));
    publish("b", all);
    factsFail = true;
    await shop.back(from);
    await page.getByTestId("retry").waitFor();
    factsFail = false;
    await page.evaluate(() => { window.sameDocument = true; });
    const offers = page.locator("#offers-only");
    if (width === 390) await offers.tap();
    else await offers.press("Enter");
    // Not waitForURL: it also waits for a load, which a page from the cache never has.
    await expect.poll(() => page.evaluate(() => location.search)).toBe("?spec=color%3Ablue&discount=any");
    await expect(page.getByTestId("product-link")).toHaveCount(18);
    // The new list has a link with the id of the old place too.
    await expect(shop.link(shop.next)).toBeVisible();
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => window.sameDocument), true, "the discount changed in the same document");
    await expect(page.locator("#main")).toBeFocused();
    assert.equal(await page.evaluate(() => scrollY), 0);
    await shop.done();
  });

  test(name + "a shopper who already acted is left alone", { timeout: 40000 }, async () => {
    for (const action of cache === "on" ? ["Tab", "click", "scroll"] : ["Tab", "click"]) {
      const shop = await open(cache, lang, width, "shop=1&page=2");
      const { page } = shop;
      const { top, from } = await shop.use(shop.link(shop.next));
      let release;
      if (cache === "on") {
        const check = shop.hold();
        release = check.release;
        await shop.back(from);
        await check.arrived();
      } else {
        // The page shows before its scripts have come.
        const scripts = Promise.withResolvers();
        release = scripts.resolve;
        await page.route(/\/_next\/static\/.*\.js/, async (route) => {
          await scripts.promise;
          await route.continue();
        });
        await shop.go(-1);
        await page.waitForURL(from, { waitUntil: "domcontentloaded" });
        assert.equal(await shop.read('performance.getEntriesByType("navigation")[0].type'), "back_forward");
        assert.equal(await shop.read("navigator.userActivation.hasBeenActive"), false, "nobody has used the new page yet");
      }
      const before = await shop.read("window.actions");
      if (action === "Tab") await page.keyboard.press("Tab");
      else if (action === "click") await page.mouse.click(2, 300);
      else await page.mouse.wheel(0, 100);
      // Playwright does not wait for the page to get a wheel turn.
      await expect.poll(() => shop.read("window.actions")).toBeGreaterThan(before);
      if (cache === "off") {
        // Chrome puts a new page back in its own place once it has loaded, unless the shopper scrolled it.
        const start = await shop.read("scrollY");
        await page.mouse.wheel(0, -100);
        await expect.poll(() => shop.read("scrollY")).toBe(start - 100);
      }
      const held = await shop.read("scrollY");
      release();
      if (cache === "off") await page.waitForLoadState("networkidle");
      await expect(shop.link(shop.next)).toBeVisible();
      await page.waitForTimeout(400);
      await expect(shop.link(shop.next)).not.toBeFocused();
      if (cache === "on") assert.notEqual(await page.evaluate(() => scrollY), top);
      else {
        assert.equal(await page.evaluate(() => scrollY), held);
        assert.equal(await page.evaluate(() => window.scrollCalls), 0, "the page does not scroll by itself");
      }
      await shop.done();
    }
  });
}
