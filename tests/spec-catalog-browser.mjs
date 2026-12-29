// The specification filter while the catalog changes under an open page, in the database mode.
// Synthetic data in memory, no database: `node tests/spec-catalog-browser.mjs`.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { chromium, expect } from "@playwright/test";
import { queryCatalog } from "../lib/public-catalog.ts";

for (const name of Object.keys(process.env)) if (/^(SOUQAK_|RENDER|VERCEL)/.test(name)) delete process.env[name];
process.env.NEXT_TELEMETRY_DISABLED = "1";

const entries = ["cup-one", "cup-two", "cup-three", "cup-four", "cup-five", "cup-red"].map((slug) => ({
  slug, brand: "Sample", store: "shop", category: "home", name: { ar: "كوب", en: "Cup" },
  description: { ar: "وصف", en: "Text" }, priceHalalas: 4500, originalHalalas: 5500,
  image: `/design/${slug}.webp`, rating: 4.5, published: true, activeStore: true,
}));
let withdrawn = [];
let revision = "a";
let factsFail = false;
const publish = (next, slugs = []) => {
  revision = next;
  withdrawn = slugs;
};
const visible = () => entries.filter(({ slug }) => !withdrawn.includes(slug));
const value = (valueSlug, position) => ({ slug: "color", valueSlug, position, nameAr: "اللون", nameEn: "Color",
  valueAr: valueSlug, valueEn: valueSlug, colour: null });
const facts = () => ({
  attributes: [value("blue", 1), value("red", 2)],
  products: visible().map(({ slug }) => ({ slug,
    choices: [{ soldOut: false, pairs: [slug === "cup-red" ? "color:red" : "color:blue"] }] })),
});
const within = (work) => Promise.race([work, new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
const unused = async () => { throw new Error("Not part of this test"); };

test("the specification filter follows a catalog that changes under the open page", { timeout: 150000 }, async (t) => {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;
  Object.assign(process.env, { SOUQAK_DASHBOARD_ORIGIN: origin, SOUQAK_ORIGIN: origin, SOUQAK_LOCAL_CATALOG: "local",
    SOUQAK_DATABASE_URL: "postgres://synthetic.invalid/none" }); // Never opened: souqakDatabase answers instead.
  globalThis.souqakCatalogRead = async () => {
    const items = visible();
    return { revision, query: (params) => queryCatalog(items, params) };
  };
  globalThis.souqakDatabase = Promise.resolve({ transaction: unused, forAccount: () => unused, close: async () => {},
    async query(_person, sql) {
      if (!sql.includes("public_filter_facts") || factsFail) throw new Error("Synthetic read failure");
      return { rows: [{ answer: facts() }] };
    } });
  const { default: next } = await import("next");
  const app = next({ dev: true, webpack: true, hostname: "127.0.0.1", port, httpServer: server, quiet: true });
  let browser;
  t.after(async () => {
    const closing = Date.now();
    await within(browser?.close());
    server.closeAllConnections();
    await within(new Promise((resolve) => server.close(resolve)));
    await within(app.close());
    console.log("Teardown", Date.now() - closing, "ms");
    // Next's development watcher can outlive close() and would keep this process, and a shared test slot, for ever.
    setTimeout(() => process.exit(), 2000).unref();
  });
  await app.prepare();
  const handle = app.getRequestHandler();
  server.on("request", (request, response) => void handle(request, response));
  await fetch(origin + "/?shop=1", { signal: AbortSignal.timeout(60000) }); // Compiles the page before the first timed step.
  browser = await chromium.launch({ channel: "chrome", headless: true, timeout: 20000 });

  async function open(lang, width, query) {
    publish("a");
    factsFail = false;
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 },
      isMobile: width === 390, hasTouch: width === 390, reducedMotion: "reduce" });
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
    await page.goto(origin + "/?" + query);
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
      await context.close();
    };
    return { page, counts, cards, focus, reads, done };
  }

  for (const [lang, width] of [["ar", 1366], ["en", 1366], ["ar", 390], ["en", 390]]) {
    await t.test(`${lang} ${width}: numbers follow a withdrawal, and a withdrawn value is gone`, async () => {
      const { counts, cards, focus, done } = await open(lang, width, "shop=1");
      await expect(cards).toHaveCount(6);
      publish("b", ["cup-one", "cup-red"]);
      await focus();
      await expect(cards).toHaveCount(4);
      await expect.poll(counts).toEqual(["color:blue 4"]);
      publish("c");
      await focus();
      await expect(cards).toHaveCount(6);
      await expect.poll(counts).toEqual(["color:blue 5", "color:red 1"]);
      await done();
    });

    await t.test(`${lang} ${width}: a second change during the specification read still ends in results`, async () => {
      const { page, counts, cards, focus, done } = await open(lang, width, "spec=color:blue");
      await expect(cards).toHaveCount(5);
      publish("b", ["cup-one"]);
      await page.route(/\/api\/catalog\?/, async (route) => {
        publish("c", ["cup-one", "cup-two"]);
        await route.continue();
      }, { times: 1 });
      await focus();
      await expect(cards).toHaveCount(3);
      await expect.poll(counts).toEqual(["color:blue 3", "color:red 1"]);
      await done();
    });
  }

  await t.test("a change that is taken back during the read ends in results", async () => {
    const { page, cards, focus, done } = await open("en", 1366, "spec=color:blue");
    // Only the read of the specifications sees another revision, so the check after it finds nothing new.
    publish("b", ["cup-one"]);
    await page.route(/\/api\/catalog\?/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), "x-catalog-revision": "c" } });
    }, { times: 1 });
    await focus();
    await expect(cards).toHaveCount(4);
    await done();
  });

  await t.test("failed numbers are left out and a chosen specification offers Retry", async () => {
    const plain = await open("en", 1366, "shop=1");
    factsFail = true;
    publish("b", ["cup-red"]);
    await plain.focus();
    await expect(plain.cards).toHaveCount(5);
    await expect.poll(plain.counts).toEqual([]);
    await plain.done();

    const chosen = await open("en", 1366, "spec=color:blue");
    factsFail = true;
    publish("b", ["cup-one"]);
    await chosen.focus();
    const retry = chosen.page.getByRole("button", { name: "Retry", exact: true });
    await expect(retry).toBeVisible();
    await expect(chosen.cards).toHaveCount(0);
    factsFail = false;
    await retry.click();
    await expect(chosen.cards).toHaveCount(4);
    await chosen.done();
  });
});
