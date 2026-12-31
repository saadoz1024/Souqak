// The specification filter while the catalog changes under an open page, in the database mode.
// Synthetic data in memory, no database: `node tests/spec-catalog-browser.mjs`.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium, expect } from "@playwright/test";
import { catalogBrowserCleanup } from "./fixtures/catalog-browser-cleanup.mjs";
import { assertNoListener, cleanUp, endTree, within } from "./fixtures/cleanup.mjs";
import { restricted } from "./fixtures/spec-catalog-products.mjs";

test("the specification filter follows a catalog that changes under the open page", { timeout: 150000 }, async (t) => {
  let server, port, browserServer, browser;
  // Every step runs, also after a failed one, and each failure fails this test.
  t.after(() => cleanUp([
    ...catalogBrowserCleanup(browserServer, browser),
    ["the server closes", async () => { if (port) await tell({ close: true }); }],
    ["the server's processes end", () => endTree(server)],
    ["nobody listens on the port", async () => { if (port) await assertNoListener(port); }],
  ]));
  server = fork(fileURLToPath(new URL("fixtures/spec-catalog-server.mjs", import.meta.url)), {
    detached: process.platform !== "win32" });
  let asked = 0;
  const tell = async (message) => {
    const id = ++asked;
    const answer = new Promise((resolve, reject) => {
      const stop = (work) => (result) => {
        server.off("message", read);
        server.off("exit", gone);
        work(result);
      };
      const read = (reply) => {
        if (reply.id === id) (reply.error ? stop(reject) : stop(resolve))(reply.error && new Error(reply.error));
      };
      const gone = stop((code) => reject(new Error("The server process ended with " + code)));
      server.on("message", read);
      server.on("exit", gone);
    });
    server.send({ id, ...message });
    await answer;
  };
  const publish = (revision, withdrawn = []) => tell({ change: { revision, withdrawn } });
  const failFacts = (factsFail) => tell({ change: { factsFail } });
  [{ port }] = await within("Starting the server", () => Promise.race([once(server, "message"),
    once(server, "exit").then(([code]) => { throw new Error("The server process ended with " + code); })]), 60000);
  const origin = `http://127.0.0.1:${port}`;
  console.log("Server process", server.pid, "port", port);
  await fetch(origin + "/?shop=1", { signal: AbortSignal.timeout(60000) }); // Compiles the page before the first timed step.
  // A browser server, because only that names its process.
  browserServer = await chromium.launchServer({ channel: "chrome", headless: true, timeout: 20000 });
  browser = await chromium.connect(browserServer.wsEndpoint(), { timeout: 10000 });

  async function open(testContext, lang, width, query) {
    await publish("a");
    await failFacts(false);
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 },
      isMobile: width === 390, hasTouch: width === 390, reducedMotion: "reduce" });
    let closing;
    const close = () => closing ??= within("Closing the catalog context", () => context.close());
    testContext.after(close);
    await context.addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // The server draws the page before local-catalog.tsx listens. An earlier focus would reach nobody.
    await page.addInitScript(() => {
      const listen = window.addEventListener;
      window.addEventListener = function (type, listener, ...rest) {
        listen.call(this, type, listener, ...rest);
        if (type === "focus" && listener?.name === "validate") window.catalogListens = true;
      };
    });
    await page.goto(origin + "/?" + query, { waitUntil: "domcontentloaded" });
    const counts = () => page.locator('[data-spec="color"] input').evaluateAll((boxes) =>
      boxes.map((box) => box.value + " " + box.closest("label").querySelector(".facetCount").textContent));
    await expect.poll(counts).toEqual(["color:blue 5", "color:red 1"]);
    const cards = page.getByTestId("product-link").and(page.locator(":visible"));
    const focus = async () => {
      await page.waitForFunction(() => window.catalogListens);
      const check = page.waitForRequest((request) => {
        const url = new URL(request.url());
        return url.pathname === "/api/catalog" && !url.search;
      });
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await check;
      console.log(lang, width, query, "listener ready, catalog check sent after focus");
    };
    const reads = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname === "/api/catalog") reads.push(url.search);
    });
    const done = async () => {
      // Nothing may keep asking once the page has settled.
      const settled = reads.length;
      await page.waitForTimeout(700);
      assert.equal(reads.length, settled, "the page keeps reading the catalog: " + reads.join(" "));
      assert.deepEqual(errors, []);
      await close();
    };
    return { page, counts, cards, focus, reads, done };
  }

  const viewports = [["ar", 1366], ["en", 1366], ["ar", 390], ["en", 390]];
  const inactive = restricted.find(({ slug }) => slug === "inactive-cup");
  assert.ok(inactive);
  const captureDir = process.env.WEB_018_CAPTURE_DIR;
  async function positionProduct(product) {
    await product.evaluate((link) => {
      link.focus({ preventScroll: true });
      const top = window.scrollY + link.getBoundingClientRect().top - window.innerHeight / 3;
      window.scrollTo({ top: Math.max(1, top), behavior: "instant" });
    });
    await expect(product).toBeFocused();
    await expect(product).toBeInViewport();
  }

  for (const [lang, width] of viewports) {
    const variant = `${lang}-${width}`;
    const ar = lang === "ar";
    const cup = ar ? "كوب" : "Cup";
    const highestPrice = ar ? "الأعلى سعراً" : "Highest price";
    const capture = async (page, phase, slug) => {
      if (slug) {
        const image = page.locator(`#item-${slug} img`);
        await expect(image).toHaveAttribute("src", `/design/${slug}.webp`);
        await expect.poll(() => image.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
      }
      if (!captureDir) return;
      await expect(page.locator("html")).toHaveAttribute("dir", ar ? "rtl" : "ltr");
      await expect.poll(() => page.getByTestId("product-link").locator("img").evaluateAll((images) =>
        images.filter((img) => {
          const { top, bottom, left, right, width, height } = img.getBoundingClientRect();
          return width > 0 && height > 0 && bottom > 0 && top < innerHeight && right > 0 && left < innerWidth
            && (!img.complete || img.naturalWidth === 0);
        }).map((img) => img.getAttribute("src")))).toEqual([]);
      await page.screenshot({ path: join(captureDir, `${variant}-${phase}.png`), timeout: 10000 });
      const pages = page.getByRole("navigation", { name: ar ? "صفحات النتائج" : "Result pages", exact: true });
      if (await pages.isVisible()) await page.screenshot({
        path: join(captureDir, `${variant}-${phase}-pagination.png`), fullPage: true, timeout: 10000,
      });
    };

    await t.test(`WEB-033 ${variant} guest reset excludes a matching inactive-store listing`, async (journey) => {
      await publish("a");
      await failFacts(false);
      const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 },
        isMobile: width === 390, hasTouch: width === 390, reducedMotion: "reduce" });
      journey.after(() => within("Closing the catalog context", () => context.close()));
      await context.addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
      const page = await context.newPage();
      const query = inactive.name[lang];
      const sort = "price-asc";
      const filtered = new URLSearchParams({ q: query, category: "home", min: "10", max: "20", sort });
      const filteredUrl = origin + "/search?" + filtered;
      const resetUrl = origin + "/search?" + new URLSearchParams({ q: query, sort });
      await page.goto(filteredUrl);
      await expect(page).toHaveURL(filteredUrl);
      await expect(page.locator("html")).toHaveAttribute("dir", ar ? "rtl" : "ltr");
      const empty = page.getByTestId("empty");
      const status = empty.getByTestId("result-status");
      const reset = empty.getByTestId("reset");
      const resetLabel = ar ? "إعادة ضبط الفلاتر" : "Reset filters";
      await expect(status).toContainText(query);
      await expect(status).toContainText("(0)");
      await expect(reset).toHaveAccessibleName(resetLabel);

      const [result] = await Promise.all([
        page.waitForResponse((response) => {
          const request = response.request();
          return response.url() === resetUrl && request.isNavigationRequest() &&
            request.resourceType() === "document" && response.frame() === page.mainFrame();
        }),
        reset.press("Enter"),
      ]);
      assert.equal(result.status(), 200);
      await expect(page).toHaveURL(resetUrl);
      await expect(page.getByTestId("search")).toHaveValue(query);
      await expect(status).toBeVisible();
      await expect(status).toContainText(query);
      await expect(status).toContainText("(0)");
      await expect(page.getByTestId("product-link")).toHaveCount(0);
      await expect(reset).toHaveAccessibleName(ar ? "مسح البحث وعرض الكل" : "Clear search and show all");

      await page.goBack();
      await expect(page).toHaveURL(filteredUrl);
      await expect(reset).toHaveAccessibleName(resetLabel);
      await expect(reset).toBeFocused();
    });

    await t.test(`WEB-018 ${variant} guest Back restores the sorted and filtered results`, async (journey) => {
      const { page, cards, done } = await open(journey, lang, width,
        `q=${encodeURIComponent(cup)}&category=home&store=clay-house&min=45&max=50&spec=color:blue`);
      const readSlugs = () => cards.evaluateAll((links) =>
        links.map((link) => new URL(link.href).searchParams.get("product")));
      const descending = ["cup-five", "cup-four", "cup-three", "cup-two", "cup-one"];
      await expect.poll(readSlugs).toEqual([...descending].reverse());
      const sort = page.getByRole("combobox", { name: ar ? "ترتيب حسب" : "Sort by", exact: true })
        .and(page.locator("button"));
      await sort.click();
      await page.getByRole("option", { name: highestPrice }).click();
      await expect.poll(readSlugs).toEqual(descending);
      await expect(sort).toContainText(highestPrice);

      await page.waitForFunction(() => window.catalogListens);
      const offers = page.getByRole("button", { name: ar ? "العروض فقط" : "Offers only" });
      await offers.click();
      await expect(page).toHaveURL(/discount=any/);
      await expect.poll(readSlugs).toEqual(descending);
      await expect(offers).toHaveAttribute("aria-pressed", "true");
      const resultsUrl = page.url();
      const params = new URL(resultsUrl).searchParams;
      assert.deepEqual(Object.fromEntries(params), {
        q: cup, category: "home", store: "clay-house", min: "45", max: "50",
        spec: "color:blue", sort: "price-desc", discount: "any",
      });

      const product = page.locator("#item-cup-one");
      await positionProduct(product);
      await capture(page, "restore-before", "cup-one");
      const top = await page.evaluate(() => scrollY);
      assert.ok(top > 0, "opening the last card starts below the top of the list");
      await product.press("Enter");
      await expect(page).toHaveURL(/\?product=cup-one$/);
      await expect(page.getByTestId("product-title")).toHaveText(cup);
      await expect(page.locator(".detail [data-testid=product-price]")).toHaveAttribute("data-halalas", "4500");
      await page.goBack();
      await expect(page).toHaveURL(resultsUrl);
      await expect.poll(readSlugs).toEqual(descending);
      await expect(sort).toContainText(highestPrice);
      await expect(offers).toHaveAttribute("aria-pressed", "true");
      await expect(product).toBeFocused();
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(top);
      await capture(page, "restore-after", "cup-one");

      for (const slug of ["draft-cup", "inactive-cup"]) {
        const response = await page.request.get(origin + "/api/catalog?product=" + slug);
        assert.equal(response.status(), 404);
        assert.deepEqual(await response.json(), { count: 0, items: [] });
      }
      await done();
    });

    await t.test(`WEB-018 ${variant} input before hydration on Back keeps the shopper's place`, async (journey) => {
      const { page, cards, done } = await open(journey, lang, width, "spec=color:blue");
      await page.waitForFunction(() => window.catalogListens);
      await expect(cards).toHaveCount(5);
      // Local storefront history can have manual restoration after an Offers change.
      await page.evaluate(() => { history.scrollRestoration = "manual"; });
      const product = page.locator("#item-cup-five");
      await positionProduct(product);
      await capture(page, "early-input-before", "cup-five");
      const top = await page.evaluate(() => scrollY);
      assert.ok(top > 0);
      await product.press("Enter");
      await expect(page.getByTestId("product-title")).toHaveText(cup);

      // Keep the returning HTML interactive while its hydration scripts are held.
      const scripts = /\/_next\/static\/.*\.js(?:\?|$)/;
      const { promise, resolve } = Promise.withResolvers();
      await page.route(scripts, async (route) => {
        await promise;
        await route.continue();
      });
      try {
        await page.goBack({ waitUntil: "commit" });
        await expect(cards).toHaveCount(5);
        assert.deepEqual(await page.evaluate(() => ({
          type: performance.getEntriesByType("navigation")[0].type,
          hydrated: Boolean(window.catalogListens),
          saved: history.state?.linkView?.focus,
          savedTop: history.state?.linkView?.top,
        })), { type: "back_forward", hydrated: false, saved: "item-cup-five", savedTop: top });
        await page.evaluate(() => window.scrollTo(0, 0));
        if (width === 390) await page.touchscreen.tap(1, 1);
        else await page.mouse.click(1, 1);
        assert.deepEqual(await page.evaluate(() => ({
          active: navigator.userActivation.isActive,
          body: document.activeElement === document.body,
          top: scrollY,
        })), { active: true, body: true, top: 0 });
      } finally {
        resolve();
        await within("Releasing Back hydration scripts", () => page.unrouteAll({ behavior: "wait" }));
      }
      await page.waitForFunction(() => window.catalogListens);
      assert.deepEqual(await page.evaluate(() => ({
        body: document.activeElement === document.body,
        top: scrollY,
        saved: history.state?.linkView,
      })), { body: true, top: 0, saved: undefined });
      await capture(page, "early-input-after");
      await done();
    });
  }

  if (process.env.WEB_018_ONLY === "1") return;

  for (const [lang, width] of viewports) {
    await t.test(`${lang} ${width}: numbers follow a withdrawal, and a withdrawn value is gone`, async (journey) => {
      const { counts, cards, focus, done } = await open(journey, lang, width, "shop=1");
      await expect(cards).toHaveCount(6);
      await publish("b", ["cup-one", "cup-red"]);
      await focus();
      await expect(cards).toHaveCount(4);
      await expect.poll(counts).toEqual(["color:blue 4"]);
      await publish("c");
      await focus();
      await expect(cards).toHaveCount(6);
      await expect.poll(counts).toEqual(["color:blue 5", "color:red 1"]);
      await done();
    });

    await t.test(`${lang} ${width}: a second change during the specification read still ends in results`, async (journey) => {
      const { page, counts, cards, focus, done } = await open(journey, lang, width, "spec=color:blue");
      await expect(cards).toHaveCount(5);
      await publish("b", ["cup-one"]);
      await page.route(/\/api\/catalog\?/, async (route) => {
        await publish("c", ["cup-one", "cup-two"]);
        await route.continue();
      }, { times: 1 });
      await focus();
      await expect(cards).toHaveCount(3);
      await expect.poll(counts).toEqual(["color:blue 3", "color:red 1"]);
      await done();
    });
  }

  await t.test("a change that is taken back during the read ends in results", async (journey) => {
    const { page, cards, focus, done } = await open(journey, "en", 1366, "spec=color:blue");
    // Only the read of the specifications sees another revision, so the check after it finds nothing new.
    await publish("b", ["cup-one"]);
    await page.route(/\/api\/catalog\?/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), "x-catalog-revision": "c" } });
    }, { times: 1 });
    await focus();
    await expect(cards).toHaveCount(4);
    await done();
  });

  await t.test("failed numbers are left out and a chosen specification offers Retry", async (journey) => {
    const plain = await open(journey, "en", 1366, "shop=1");
    await failFacts(true);
    await publish("b", ["cup-red"]);
    await plain.focus();
    await expect(plain.cards).toHaveCount(5);
    await expect.poll(plain.counts).toEqual([]);
    await plain.done();

    const chosen = await open(journey, "en", 1366, "spec=color:blue");
    await failFacts(true);
    await publish("b", ["cup-one"]);
    await chosen.focus();
    const retry = chosen.page.getByRole("button", { name: "Retry", exact: true });
    await expect(retry).toBeVisible();
    await expect(chosen.cards).toHaveCount(0);
    await failFacts(false);
    await retry.click();
    await expect(chosen.cards).toHaveCount(4);
    await chosen.done();
  });
});
